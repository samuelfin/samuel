import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FEDFUNDS, NIGERIA_ENERGY } from "@/lib/catalog/indicators";
import { SeriesHistory } from "./series-history";

it("labels an undated chart point and its table cell without substituting a review or retrieval date", () => {
  const series = NIGERIA_ENERGY.find(s => s.id === "eia-nga-production")!;
  const render = (publishedAt: string | null) => renderToStaticMarkup(createElement(SeriesHistory, {
    annual: false, series,
    points: [{
      id: "test", seriesId: series.id, name: series.name, providerId: "eia",
      value: "1", unit: "barrels_per_day", magnitude: "thousands",
      periodStart: "2001-01-01", periodEnd: "2001-01-31", publishedAt,
      reviewedAt: "2001-04-01T00:00:00Z", retrievedAt: "2001-03-01T00:00:00Z",
      sourcePage: 1, sourceTitle: "Test", sourceUri: "https://example.org", correctionReason: null,
    }],
  }));
  const pending = render(null);
  expect(pending.match(/Period ending 2001-01-31/g)).toHaveLength(2);
  expect(pending.match(/Publication date pending verification/g)).toHaveLength(2);
  expect(pending).toContain("Value reviewed 1 Apr 2001");
  expect(pending).not.toContain("1 Mar 2001");
  const confirmed = render("2001-02-01T00:00:00Z");
  expect(confirmed).toContain("1 Feb 2001");
  expect(confirmed).not.toContain("pending verification");
});

it("credits FEDFUNDS in monthly percent without unrelated provider labels", () => {
  const html = renderToStaticMarkup(createElement(SeriesHistory, {
    annual: false, series: FEDFUNDS,
    points: [{
      id: "test", seriesId: FEDFUNDS.id, name: FEDFUNDS.name, providerId: "fred",
      value: "1.20", unit: "percent", magnitude: "units", periodStart: "2001-01-01",
      periodEnd: "2001-01-31", publishedAt: "2001-02-01",
      retrievedAt: "2001-03-01", sourcePage: 1, sourceTitle: "Test",
      sourceUri: "https://fred.stlouisfed.org/series/FEDFUNDS", correctionReason: null,
    }],
  }));
  expect(html).toContain("1.20%");
  expect(html).toContain("FEDFUNDS via FRED");
  expect(html).not.toMatch(/World Bank|EIA|barrels|WDI/);
});
