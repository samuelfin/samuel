import { expect, it } from "vitest";
import { newsFeed } from "./news-feed";
import type { PublicAnnouncement, PublicEditorial } from "./public";

it("merges published news by date, excluding duplicates, withdrawals and unsafe links", () => {
  const announcement = { headline: "Disclosure", sourceUri: "https://example.org/source",
    status: "published", announcedAt: "2026-01-02" } as PublicAnnouncement;
  const article = { title: "Analysis", slug: "analysis", status: "published",
    publishedAt: "2026-01-03", kind: "analyst_opinion", aiAssisted: true } as PublicEditorial;
  const result = newsFeed([announcement, { ...announcement, headline: "Invalid", sourceUri: "javascript:void(0)" },
    { ...announcement, headline: "Removed", status: "withdrawn" }, { ...announcement, headline: " ANALYSIS " }],
    [article, { ...article, title: "Unreleased", status: "draft" }]);
  expect(result.map(item => item.href)).toEqual(["/research/analysis", announcement.sourceUri]);
  expect(result[0].label).toContain("AI-assisted");
});
