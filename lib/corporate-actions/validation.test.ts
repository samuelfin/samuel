import { describe, expect, it } from "vitest";
import { validateCorporateActionInput } from "./validation";

const UUID = "00000000-0000-0000-0000-000000000001";

function base(over: Record<string, unknown> = {}) {
  return {
    instrumentId: UUID,
    actionType: "cash_dividend",
    dividendKind: "final",
    periodType: "FY",
    periodEnd: "2025-12-31",
    currency: "NGN",
    grossPerShare: 1.5,
    documentId: UUID,
    sourcePage: 1,
    dates: { declared: { on: "2025-02-27", precision: "day" } },
    ...over,
  };
}

describe("validateCorporateActionInput", () => {
  it("accepts a valid cash dividend", () => {
    const result = validateCorporateActionInput(base());
    expect(result.ok).toBe(true);
  });

  it("rejects a cash dividend with no period end", () => {
    const result = validateCorporateActionInput(base({ periodEnd: null }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /periodEnd/i.test(e))).toBe(true);
  });

  it("rejects a ratio type with no ratio", () => {
    const result = validateCorporateActionInput({
      instrumentId: UUID,
      actionType: "bonus_issue",
      documentId: UUID,
      sourcePage: 1,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => /ratioNew/i.test(e))).toBe(true);
      expect(result.errors.some((e) => /ratioPerExisting/i.test(e))).toBe(true);
    }
  });

  it("rejects a date whose precision is missing", () => {
    const result = validateCorporateActionInput(
      base({ dates: { declared: { on: "2025-02-27" } } }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /precision/i.test(e))).toBe(true);
  });

  it("rejects a wht_rate outside 0 to 1", () => {
    const over = validateCorporateActionInput(base({ whtRate: 1.5 }));
    expect(over.ok).toBe(false);
    const under = validateCorporateActionInput(base({ whtRate: -0.1 }));
    expect(under.ok).toBe(false);
  });

  it("rejects control characters in a note or correction reason", () => {
    const noteResult = validateCorporateActionInput(base({ note: "has\x00null" }));
    expect(noteResult.ok).toBe(false);
    if (!noteResult.ok) expect(noteResult.errors.some((e) => /note/i.test(e))).toBe(true);

    const reasonResult = validateCorporateActionInput(
      base({
        supersedesId: UUID,
        changedFields: ["gross_per_share"],
        correctionReason: "tab\there",
      }),
    );
    expect(reasonResult.ok).toBe(false);
    if (!reasonResult.ok) expect(reasonResult.errors.some((e) => /correctionReason/i.test(e))).toBe(true);
  });

  it("rejects a superseding input with no changed fields or no reason", () => {
    const noFields = validateCorporateActionInput(
      base({ supersedesId: UUID, correctionReason: "Updated gross" }),
    );
    expect(noFields.ok).toBe(false);

    const noReason = validateCorporateActionInput(
      base({ supersedesId: UUID, changedFields: ["gross_per_share"] }),
    );
    expect(noReason.ok).toBe(false);
  });
});
