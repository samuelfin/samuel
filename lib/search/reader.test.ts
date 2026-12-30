import { describe, expect, it } from "vitest";
import { publicationLink, readerMatches } from "./reader";

const directory = {
  companies: [{ name: "Test Issuer", slug: "test-issuer", sector: "Test Sector" }],
  sectors: [{ name: "Test Sector", id: "test_sector" }],
  publications: [{
    title: "Test review", companyName: "Test Issuer", status: "published",
    kind: "analysis", ai_assisted: true, href: "/research/test-review",
  }],
};

describe("reader search", () => {
  it("matches companies, sectors, topics and company research without exposing private routes", () => {
    expect(readerMatches("ISSUER test", directory).map(r => r.href)).toEqual(["/companies/test-issuer", "/research/test-review"]);
    expect(readerMatches("sector", directory).some(r => r.href === "/sectors/test_sector")).toBe(true);
    expect(readerMatches("inflation", directory).some(r => r.href === "/economy/cpi-headline-yoy")).toBe(true);
    expect(readerMatches("Test review", directory)[0].category).toContain("AI-assisted");
    expect(readerMatches("???", directory)).toEqual([]);
    const inflation = readerMatches("inflation", directory);
    const headline = inflation.findIndex(r => r.href === "/economy/cpi-headline-yoy");
    expect(inflation.slice(0, headline).every(r => /inflation/i.test(r.title))).toBe(true);
  });

  it("excludes drafts, withdrawals, malicious paths and untrusted links", () => {
    const entry = directory.publications[0];
    for (const status of ["withdrawn", "pending", "draft"]) {
      expect(readerMatches("review", { ...directory, publications: [{ ...entry, status }] })).toEqual([]);
    }
    for (const href of ["javascript:alert(1)", "//bad.invalid", "/admin", "/research/../admin", null]) {
      expect(publicationLink({ ...entry, href })).toBeNull();
    }
    for (const href of ["javascript:alert(1)", "https://user:pass@example.org", "data:text/html,x"]) {
      expect(publicationLink({ ...entry, kind: "announcement", href })).toBeNull();
    }
    expect(publicationLink({ ...entry, kind: "announcement", href: "https://example.org/a" })).toBe("https://example.org/a");
    expect(readerMatches("test", { ...directory, companies: [{ ...directory.companies[0], slug: "../admin" }] })
      .some(m => m.category === "Company")).toBe(false);
  });
});
