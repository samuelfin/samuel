import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { PublicIndicator } from "@/lib/data/public";
import { EconomicSnapshot } from "./economic-snapshot";

const point: PublicIndicator = {
  id: "test", seriesId: "wb-nga-growth", providerId: "world_bank", name: "Test",
  unit: "percent", magnitude: "units", value: "0", periodStart: "2001-01-01",
  periodEnd: "2001-12-31", publishedAt: "2002-03-01", retrievedAt: "2002-05-01",
  sourcePage: null, sourceTitle: "Test source", sourceUri: "https://example.org/data", correctionReason: null,
};

function render(items: PublicIndicator[], failed = false) {
  return renderToStaticMarkup(createElement(EconomicSnapshot, { items, failed }));
}

it("keeps a verified zero, the reference year and a direct source even when a different series fails", () => {
  const html = render([point], true);
  expect(html).toContain("0.00%");
  expect(html).toContain(">2001</time>");
  expect(html).toContain(point.sourceUri);
  expect(html).toContain("temporarily unavailable");
  expect(html).not.toContain("N/A");
});

it("distinguishes the period of a reviewed rate from its unknown publication date", () => {
  const html = render([{ ...point, seriesId: "fred-us-fedfunds", providerId: "fred",
    publishedAt: null, reviewedAt: "2002-08-03", periodStart: "2001-12-01" }]);
  expect(html).toContain("Dec 2001");
  expect(html).toContain("Publication date pending verification");
  expect(html).not.toContain("Published 2002");
});

it("does not display malformed values, incorrect scales or unsafe sources", () => {
  for (const input of [{ value: "" }, { magnitude: "millions" }, { sourceUri: "javascript:void(0)" }, { providerId: "ngx" }]) {
    const html = render([{ ...point, ...input }]);
    expect(html).toContain("Pending verification");
    expect(html).not.toContain("metric-value");
  }
});

it("converts thousands of barrels per day to millions and preserves the reported value", () => {
  const html = render([{ ...point, seriesId: "eia-nga-production", providerId: "eia",
    unit: "barrels_per_day", magnitude: "thousands", value: "1234.56789" }]);
  expect(html).toContain("1.235<small>m bbl/day");
  expect(html).toContain("1234.56789 bbl/day (thousands)");
});
