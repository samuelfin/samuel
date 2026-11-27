import { describe, expect, it } from "vitest";
import {
  documentOwnDate,
  filedUnderFormerNameNote,
  formerlyLine,
  noticeHref,
  renameInForceFor,
  renamesByCompany,
} from "./renames";
import type { CompanyDocument, CompanyRename } from "@/lib/data/companies";

function rename(overrides: Partial<CompanyRename> = {}): CompanyRename {
  return {
    id: "r1",
    companyId: "c1",
    formerName: "Lafarge Africa Plc",
    formerSymbol: "WAPCO",
    formerSlug: "lafarge-africa-plc",
    effectiveOn: "2026-07-09",
    effectivePrecision: "day",
    noticeTitle: "NGX market bulletin NGXREG/IRD/MB76/26/07/09",
    noticeUri: "https://ngxgroup.example/bulletin.pdf",
    noticePage: 1,
    ...overrides,
  };
}

function document(overrides: Partial<CompanyDocument> = {}): CompanyDocument {
  return {
    id: "d1",
    title: "Annual Report 2025",
    kind: "annual_report",
    publishedAt: null,
    periodEnd: null,
    reviewedAt: null,
    sourceUri: null,
    ...overrides,
  };
}

describe("the Formerly line", () => {
  it("names the former name, its ticker and when the name changed", () => {
    expect(formerlyLine(rename())).toBe("Formerly Lafarge Africa Plc (WAPCO) · renamed 9 July 2026");
  });

  it("keeps the precision the notice gave rather than inventing a day", () => {
    expect(formerlyLine(rename({ effectivePrecision: "month" }))).toBe(
      "Formerly Lafarge Africa Plc (WAPCO) · renamed July 2026",
    );
    expect(formerlyLine(rename({ effectivePrecision: "year" }))).toBe(
      "Formerly Lafarge Africa Plc (WAPCO) · renamed 2026",
    );
  });

  it("leaves the ticker out when none was recorded", () => {
    expect(formerlyLine(rename({ formerSymbol: null }))).toBe("Formerly Lafarge Africa Plc · renamed 9 July 2026");
  });

  it("says the same thing in a sentence for a filing note", () => {
    expect(filedUnderFormerNameNote(rename({ effectivePrecision: "month" }))).toBe(
      "Filed as Lafarge Africa Plc. The company was renamed July 2026 and is the same company.",
    );
  });
});

describe("the link to the notice", () => {
  it("accepts http and https", () => {
    expect(noticeHref("https://ngxgroup.example/bulletin.pdf")).toBe("https://ngxgroup.example/bulletin.pdf");
    expect(noticeHref("http://ngxgroup.example/bulletin.pdf")).toBe("http://ngxgroup.example/bulletin.pdf");
    expect(noticeHref("  https://ngxgroup.example/b.pdf  ")).toBe("https://ngxgroup.example/b.pdf");
  });

  it("refuses a javascript: URI, so the line renders without a link", () => {
    // A row in the database must never be able to make the page run code.
    expect(noticeHref("javascript:alert(document.cookie)")).toBeNull();
    expect(noticeHref("JavaScript:alert(1)")).toBeNull();
    expect(noticeHref("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(noticeHref("vbscript:msgbox(1)")).toBeNull();
  });

  it("refuses anything that is not an absolute address at all", () => {
    expect(noticeHref("/storage/private/bulletin.pdf")).toBeNull();
    expect(noticeHref("ngxgroup.example/bulletin.pdf")).toBeNull();
    expect(noticeHref("")).toBeNull();
    expect(noticeHref(null)).toBeNull();
    expect(noticeHref(undefined)).toBeNull();
  });
});

describe("placing a filing before or after a rename", () => {
  it("uses the date the document was published", () => {
    const filing = document({ publishedAt: "2025-04-30T00:00:00Z" });
    expect(documentOwnDate(filing)).toBe("2025-04-30");
    expect(renameInForceFor(filing, [rename()])?.formerName).toBe("Lafarge Africa Plc");
  });

  it("falls back to the period it reports on when it was never published", () => {
    const filing = document({ periodEnd: "2025-12-31" });
    expect(documentOwnDate(filing)).toBe("2025-12-31");
    expect(renameInForceFor(filing, [rename()])?.formerName).toBe("Lafarge Africa Plc");
  });

  it("shows no note when the document carries neither date", () => {
    // Our review date is not the document's. A filing we cannot place gets no
    // claim about which name it was filed under.
    const filing = document({ reviewedAt: "2026-11-27T00:00:00Z" });
    expect(documentOwnDate(filing)).toBeNull();
    expect(renameInForceFor(filing, [rename()])).toBeNull();
  });

  it("ignores the review date even when the document has its own", () => {
    const filing = document({ publishedAt: "2025-04-30T00:00:00Z", reviewedAt: "2026-11-27T00:00:00Z" });
    expect(documentOwnDate(filing)).toBe("2025-04-30");
  });

  it("gives no note to a filing published after the rename", () => {
    const filing = document({ publishedAt: "2026-09-30T00:00:00Z" });
    expect(renameInForceFor(filing, [rename()])).toBeNull();
  });

  it("gives no note to a filing published on the day the rename took effect", () => {
    const filing = document({ publishedAt: "2026-07-09T00:00:00Z" });
    expect(renameInForceFor(filing, [rename()])).toBeNull();
  });

  it("names the name the company carried then, where it was renamed twice", () => {
    const first = rename({ id: "r1", formerName: "West African Portland Cement Plc", effectiveOn: "2014-07-01" });
    const second = rename({ id: "r2", formerName: "Lafarge Africa Plc", effectiveOn: "2026-07-09" });
    expect(renameInForceFor(document({ publishedAt: "2013-05-01T00:00:00Z" }), [second, first])?.id).toBe("r1");
    expect(renameInForceFor(document({ publishedAt: "2020-05-01T00:00:00Z" }), [second, first])?.id).toBe("r2");
    expect(renameInForceFor(document({ publishedAt: "2027-05-01T00:00:00Z" }), [second, first])).toBeNull();
  });
});

describe("grouping renames for a directory", () => {
  it("keys them by company, newest first", () => {
    const grouped = renamesByCompany([
      rename({ id: "a", companyId: "c1", effectiveOn: "2014-07-01" }),
      rename({ id: "b", companyId: "c1", effectiveOn: "2026-07-09" }),
      rename({ id: "c", companyId: "c2" }),
    ]);
    expect(grouped.get("c1")?.map((r) => r.id)).toEqual(["b", "a"]);
    expect(grouped.get("c2")?.map((r) => r.id)).toEqual(["c"]);
    expect(grouped.get("c3")).toBeUndefined();
  });
});
