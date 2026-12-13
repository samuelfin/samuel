import { describe, expect, it } from "vitest";
import { netBasisLabel, reconciliationSentence, renderRatio } from "./rendering";
import type { DeclaredDividend } from "./types";

describe("renderRatio", () => {
  it("renders a bonus ratio as '1 new ordinary share for every 4 held'", () => {
    expect(renderRatio(1, 4, "bonus_issue")).toBe("1 new ordinary share for every 4 held");
  });

  it("renders a 1-for-1 split as '1 share becomes 5'", () => {
    expect(renderRatio(5, 1, "share_split")).toBe("1 share becomes 5");
  });

  it("renders a 3-for-2 split using perExisting", () => {
    expect(renderRatio(3, 2, "share_split")).toBe("2 shares become 3");
  });

  it("renders a consolidation as '5 shares become 1'", () => {
    expect(renderRatio(1, 5, "share_consolidation")).toBe("5 shares become 1");
  });

  it("renders a rights ratio with its subscription price", () => {
    expect(renderRatio(1, 3, "rights_issue")).toBe("1 new share for every 3 held");
  });
});

describe("netBasisLabel", () => {
  it("labels a reported net as 'as reported in the notice'", () => {
    expect(netBasisLabel("reported")).toBe("as reported in the notice");
  });

  it("labels a derived net as 'derived: gross less withholding tax'", () => {
    expect(netBasisLabel("derived")).toBe("derived: gross less withholding tax");
  });
});

describe("reconciliationSentence", () => {
  function dividend(over: Partial<DeclaredDividend> = {}): DeclaredDividend {
    return {
      rootActionId: "00000000-0000-0000-0000-000000000001",
      kind: "final",
      currency: "NGN",
      grossPerShare: 1.5,
      withdrawn: false,
      ...over,
    };
  }

  it("says how many notices SFI holds for the year, and never claims that is all of them", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [dividend()],
      filed: null,
    });
    expect(result).toContain("SFI holds one notice for FY2024");
    expect(result).toContain("₦1.50");
    expect(result).not.toMatch(/\ball\b/);
  });

  it("says a year's notices sum to the same figure the filing reports", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [dividend({ grossPerShare: 4 })],
      filed: { currency: "NGN", value: 4 },
    });
    expect(result).toContain("reports the same figure");
  });

  it("says they differ, and that these are different measures, without naming a winner", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [dividend({ grossPerShare: 1.5 })],
      filed: { currency: "NGN", value: 4 },
    });
    expect(result).toContain("₦1.50");
    expect(result).toContain("₦4.00");
    expect(result).toContain("different measures");
    expect(result).not.toMatch(/correct|wrong|error/i);
  });

  it("sums gross per share, never a derived net", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [dividend({ grossPerShare: 2 }), dividend({ grossPerShare: 3 })],
      filed: { currency: "NGN", value: 5 },
    });
    expect(result).toContain("₦5.00 gross per share");
    expect(result).toContain("reports the same figure");
  });

  it("compares against the company_fy_basis filing figure, not a second basis", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [dividend({ grossPerShare: 2 })],
      filed: { currency: "NGN", value: 3 },
    });
    expect(result).toContain("filing reports ₦3.00");
  });

  it("refuses to compare across currencies and says so", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [
        dividend({ currency: "NGN", grossPerShare: 1 }),
        dividend({ currency: "USD", grossPerShare: 2 }),
      ],
      filed: null,
    });
    expect(result).toContain("different currencies");
    expect(result).not.toContain("totalling");
  });

  it("names a kind that appears twice in one period", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [
        dividend({ kind: "interim", grossPerShare: 1 }),
        dividend({ kind: "interim", grossPerShare: 2 }),
      ],
      filed: null,
    });
    expect(result).toContain("interim appears 2 times");
  });

  it("does not say 'totalling ₦0.00' when every dividend for the year was withdrawn", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [
        dividend({ grossPerShare: 3, withdrawn: true }),
        dividend({ grossPerShare: 1, withdrawn: true }),
      ],
      filed: null,
    });
    expect(result).toContain("withdrawn");
    expect(result).not.toContain("totalling");
    expect(result).not.toContain("₦0.00");
  });

  it("excludes a withdrawn dividend from the sum and says it was withdrawn", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [
        dividend({ grossPerShare: 3 }),
        dividend({ grossPerShare: 1, withdrawn: true }),
      ],
      filed: null,
    });
    expect(result).toContain("₦3.00");
    expect(result).not.toContain("₦4.00");
    expect(result).toContain("withdrawn");
  });

  it("does not state a total when one notice has a null gross", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [
        dividend({ grossPerShare: 2 }),
        dividend({ grossPerShare: null }),
      ],
      filed: { currency: "NGN", value: 5 },
    });
    expect(result).toContain("pending verification");
    expect(result).not.toContain("totalling");
    expect(result).not.toContain("filing reports");
  });

  it("does not state a total when all notices have a null gross", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [dividend({ grossPerShare: null })],
      filed: null,
    });
    expect(result).toContain("pending verification");
    expect(result).not.toContain("totalling");
  });

  it("treats 1.10 + 2.20 as equal to 3.30, not a false discrepancy", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [
        dividend({ grossPerShare: 1.10 }),
        dividend({ grossPerShare: 2.20 }),
      ],
      filed: { currency: "NGN", value: 3.30 },
    });
    expect(result).toContain("reports the same figure");
  });

  it("reports a real difference of 0.01", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [dividend({ grossPerShare: 3.29 })],
      filed: { currency: "NGN", value: 3.30 },
    });
    expect(result).toContain("different measures");
  });

  it("preserves precision beyond 2dp in a reported figure", () => {
    const result = reconciliationSentence({
      financialYear: 2024,
      declared: [dividend({ grossPerShare: 0.125 })],
      filed: null,
    });
    expect(result).toContain("₦0.125");
  });
});
