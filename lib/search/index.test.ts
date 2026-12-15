import { describe, expect, it } from "vitest";
import { buildSearchIndex, looksLikeSymbol, normalize, search } from "./index";
import type { CompanySearchEntry } from "./index";

const index = buildSearchIndex();

describe("search", () => {
  it("puts an exact function code first", () => {
    const groups = search(index, "eco");
    expect(groups[0].category).toBe("Function");
    expect(groups[0].results[0].href).toBe("/terminal/economy");
  });

  it("finds indicators by name", () => {
    const labels = search(index, "inflation").flatMap((g) => g.results.map((r) => r.label));
    expect(labels).toContain("Headline inflation");
    expect(labels).toContain("Food inflation");
  });

  it("groups results by category without duplicates", () => {
    const categories = search(index, "ngx").map((g) => g.category);
    expect(new Set(categories).size).toBe(categories.length);
  });

  it("caps results per category", () => {
    for (const group of search(index, "n", 3)) expect(group.results.length).toBeLessThanOrEqual(3);
  });

  it("returns nothing for blank or unmatched queries", () => {
    expect(search(index, "   ")).toEqual([]);
    expect(search(index, "zzzzqqq")).toEqual([]);
  });

  it("links every entry to an internal route", () => {
    for (const entry of index) expect(entry.href.startsWith("/")).toBe(true);
  });
});

describe("helpers", () => {
  it("normalises ampersands and punctuation", () => {
    expect(normalize("Oil & Gas")).toBe("oil and gas");
    expect(normalize("Construction/Real Estate")).toBe("construction real estate");
  });

  it("recognises ticker-shaped queries", () => {
    expect(looksLikeSymbol("MTNN")).toBe(true);
    expect(looksLikeSymbol("mtnn")).toBe(false);
    expect(looksLikeSymbol("A")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Companies, including what they used to be called
// ---------------------------------------------------------------------------

const PILOT: CompanySearchEntry[] = [
  {
    slug: "hbm-nigeria-plc",
    name: "HBM Nigeria Plc",
    symbol: "HBMNG",
    formerNames: ["Lafarge Africa Plc"],
    formerSymbols: ["WAPCO"],
  },
  {
    slug: "first-holdco-plc",
    name: "First HoldCo Plc",
    symbol: "FIRSTHOLDCO",
    formerNames: ["FBN Holdings Plc"],
    formerSymbols: ["FBNH"],
  },
  { slug: "gtco", name: "Guaranty Trust Holding Company Plc", symbol: "GTCO", formerNames: [], formerSymbols: [] },
];

const withCompanies = buildSearchIndex(PILOT);

function firstHit(query: string): string | undefined {
  return search(withCompanies, query).flatMap((g) => g.results)[0]?.href;
}

describe("searching for a company", () => {
  it("finds it by the name it has now", () => {
    expect(firstHit("HBM Nigeria")).toBe("/companies/hbm-nigeria-plc");
  });

  it("finds it by its ticker", () => {
    expect(firstHit("GTCO")).toBe("/companies/gtco");
    expect(firstHit("HBMNG")).toBe("/companies/hbm-nigeria-plc");
  });

  it("finds it by the name it used to have", () => {
    expect(firstHit("Lafarge")).toBe("/companies/hbm-nigeria-plc");
    expect(firstHit("FBN")).toBe("/companies/first-holdco-plc");
  });

  it("finds it by the ticker it used to have", () => {
    expect(firstHit("WAPCO")).toBe("/companies/hbm-nigeria-plc");
    expect(firstHit("FBNH")).toBe("/companies/first-holdco-plc");
  });

  it("says in the result what the company used to be called", () => {
    const hit = search(withCompanies, "HBM Nigeria").flatMap((g) => g.results)[0];
    expect(hit.detail).toBe("HBMNG · formerly Lafarge Africa Plc");
    expect(hit.category).toBe("Company");
  });

  it("gives a company with no former name no formerly line", () => {
    const hit = search(withCompanies, "Guaranty").flatMap((g) => g.results)[0];
    expect(hit.detail).toBe("GTCO");
  });

  it("lets a symbol somebody holds today beat the company that used to hold it", () => {
    // A ticker is reassigned often enough that this is a real case. The live
    // holder's code match scores above the former holder's keyword match.
    const reassigned: CompanySearchEntry[] = [
      ...PILOT,
      { slug: "new-wapco-holder-plc", name: "New WAPCO Holder Plc", symbol: "WAPCO", formerNames: [], formerSymbols: [] },
    ];
    const index = buildSearchIndex(reassigned);
    expect(search(index, "WAPCO").flatMap((g) => g.results)[0].href).toBe("/companies/new-wapco-holder-plc");
  });

  it("searches no company at all when none was passed in", () => {
    // An unapproved company, or a reader who may see none, reaches the same
    // place: the catalogue, and nothing about any company.
    const bare = buildSearchIndex();
    expect(bare.some((entry) => entry.category === "Company")).toBe(false);
    expect(search(bare, "Lafarge")).toEqual([]);
    expect(search(bare, "WAPCO")).toEqual([]);
  });

  it("leaves every company result pointing at that company's own page", () => {
    for (const entry of withCompanies.filter((e) => e.category === "Company")) {
      expect(entry.href).toMatch(/^\/companies\/[a-z0-9-]+$/);
    }
  });
});
