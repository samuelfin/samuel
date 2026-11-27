import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The "Formerly …" surfaces, checked by reading the source.
 *
 * These are properties a unit test cannot see, because they are about how the
 * page is written rather than what a function returns: that the directory asks
 * for renames once rather than once per company, that a former ticker is only
 * ever tried after the live one, and that the redirect it produces stays
 * temporary. Each has a specific failure in mind, named in the test.
 *
 * In the style of lib/metrics/projection.test.ts, which guards the rule that no
 * TypeScript does arithmetic on a figure.
 */

function read(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

const shared = read("../../app/(terminal)/companies/[slug]/shared.tsx");
const directory = read("../../app/(terminal)/companies/page.tsx");
const shell = read("../../components/terminal/terminal-shell.tsx");
const line = read("../../components/terminal/formerly-line.tsx");
const annualReports = read("../../app/(terminal)/companies/[slug]/annual-reports/page.tsx");

describe("resolving a former ticker", () => {
  it("asks who holds the symbol now before asking who used to", () => {
    // Backwards, a reader typing a reassigned ticker would be handed last
    // year's owner — a wrong company, which is the one thing this register
    // must never serve.
    const live = shared.indexOf("slugForSymbol(symbol)");
    const former = shared.indexOf("currentSlugForFormerSymbol(symbol)");
    expect(live).toBeGreaterThan(-1);
    expect(former).toBeGreaterThan(-1);
    expect(live).toBeLessThan(former);
  });

  it("keeps the former-ticker redirect temporary", () => {
    // A ticker can be reassigned. A permanent redirect would be cached by
    // browsers and proxies for good, and would then be wrong for good.
    const branch = shared.slice(shared.indexOf("currentSlugForFormerSymbol(symbol)"));
    const decision = branch.slice(0, branch.indexOf("}"));
    expect(decision).toContain("permanent: false");
    expect(decision).not.toContain("permanent: true");
  });

  it("still redirects a former slug permanently, because a page really moved", () => {
    const branch = shared.slice(shared.indexOf("currentSlugForFormerSlug(slug)"));
    expect(branch.slice(0, branch.indexOf("}"))).toContain("permanent: true");
  });
});

describe("loading renames", () => {
  it("asks the directory's question once, not once per company", () => {
    // Eighteen companies today. One query per row is the kind of thing that
    // works in the pilot and falls over at scale.
    expect(directory).toContain("listRenamesForCompanies");
    expect(directory).not.toMatch(/listRenamesForCompany\b/);
    // No query inside the row builder: the renames are already in hand by the
    // time the table is built. ("awaiting its offer" in a comment nearby is why
    // this looks for the keyword rather than the word.)
    const rows = directory.slice(directory.indexOf("rows={"));
    expect(rows).not.toMatch(/\bawait\s/);
  });

  it("memoises the company page's lookup for the request", () => {
    // The frame and any panel that wants former names share one query.
    expect(shared).toContain("cache(listRenamesForCompany)");
  });

  it("loads the searchable companies once in the shell", () => {
    const calls = shell.match(/listCompanySearchEntries\(/g) ?? [];
    expect(calls).toHaveLength(1);
  });

  it("never lets a failed rename lookup take a page down", () => {
    // A former name is useful; it is not worth a blank terminal.
    expect(shell).toContain("catch");
    expect(annualReports).toContain("panel(");
  });
});

describe("the link to the notice", () => {
  it("goes through the http(s) check rather than straight to the stored address", () => {
    expect(line).toContain("noticeHref(rename.noticeUri)");
    expect(line).not.toMatch(/href=\{rename\.noticeUri\}/);
  });

  it("opens in a new tab without handing the opener over", () => {
    expect(line).toContain('rel="noopener noreferrer"');
    expect(line).toContain('target="_blank"');
  });
});

describe("the Annual Reports note", () => {
  it("is placed by the document's own dates, never by our review date", () => {
    const panels = read("../../components/terminal/company-panels.tsx");
    const note = panels.slice(panels.indexOf("renameInForceFor(document, renames)") - 400);
    expect(note).toContain("renameInForceFor(document, renames)");
    // reviewedAt is still shown in the table's own "Published" column fallback,
    // but it must not decide which side of a rename a filing falls on.
    const placement = read("./renames.ts");
    expect(placement).not.toContain("reviewedAt ??");
    expect(placement).toContain("publishedAt");
    expect(placement).toContain("periodEnd");
  });
});
