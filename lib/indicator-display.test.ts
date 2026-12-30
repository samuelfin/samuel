import { expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarketIndicatorStrip } from "@/components/public/market-indicator-strip";
import { MacroSnapshot } from "@/components/public/macro-snapshot";
import { CHECK_INTERVAL } from "@/components/public/snapshot-refresh";
import type { PublicIndicator } from "./data/public";
import { displayFigure, freshness, figureStatus, missingWorkingDays, periodLabel, publishedDate, releaseWindow, seriesTitle, validObservation } from "./indicator-display";

const now = Date.parse("2001-01-05T15:00Z");
const point: PublicIndicator = {
  id: "fixture", name: "Test", seriesId: "usdngn-official", providerId: "cbn",
  value: "1234.56789", unit: "NGN_per_USD", magnitude: "units",
  periodStart: "2001-01-05", periodEnd: "2001-01-05", sourceTitle: "Fixture",
  publishedAt: "2001-01-05", retrievedAt: "2001-01-05T14:00Z",
  sourceUri: "https://www.cbn.gov.ng/example", sourcePage: null, correctionReason: null,
};
const annual = { ...point, seriesId: "wb-nga-fx-rate", providerId: "world_bank",
  sourceUri: "https://data.worldbank.org/example", periodStart: "2000-01-01", periodEnd: "2000-12-31" };

it("keeps annual FX separate from the daily slot without a visible ticker button", () => {
  expect(CHECK_INTERVAL).toBe(300000);
  expect(periodLabel(annual)).toBe("2000 annual average");
  expect(seriesTitle({ id: "wb-nga-fx-rate", name: "Nigeria official exchange rate" })).toMatch(/annual average/);
  expect(freshness(annual, now)).toBe("Historical");
  const html = renderToStaticMarkup(createElement(MarketIndicatorStrip, { indicators: [annual], checked: now }));
  expect(html).not.toContain("<button");
  expect(html.match(/Pending verification/g)).toHaveLength(1);
  const mixed = renderToStaticMarkup(createElement(MarketIndicatorStrip, { indicators: [annual, point], checked: now }));
  expect(mixed).not.toContain("Pending verification");
  expect(mixed).toContain("₦1,234.57");
  expect(mixed).not.toContain("annual average");
  expect(html).not.toContain("1,234");
});

it("uses the reporting period in Lagos, never the refresh time, for daily freshness", () => {
  expect(displayFigure(point)).toBe("₦1,234.57 / US$");
  expect(freshness(point, now)).toBe("Current");
  // Friday's rate stays current over the weekend and until Monday's release is a day late.
  expect(freshness(point, Date.parse("2001-01-07T12:00Z"))).toBe("Current");
  expect(freshness(point, Date.parse("2001-01-08T12:00Z"))).toBe("Current");
  expect(freshness(point, Date.parse("2001-01-09T12:00Z"))).toBe("Update due");
  expect(freshness(point, Date.parse("2001-01-11T12:00Z"))).toBe("Delayed");
});

it("rejects spoofed sources, mismatched definitions, future dates and malformed figures", () => {
  for (const change of [
    { sourceUri: "https://cbn.gov.ng.example.org" }, { sourceUri: "https://cbn.gov.ng@evil.invalid" },
    { sourceUri: "javascript:void(0)" }, { sourceUri: "http://cbn.gov.ng" }, { providerId: "world_bank" },
    { magnitude: "thousands" }, { unit: "USD" }, { publishedAt: null }, { retrievedAt: "2002-01-01" },
    { periodStart: "2001-01-01" }, { periodEnd: "2001-02-31" }, { value: "0" }, { value: "1e3" },
  ]) expect(validObservation({ ...point, ...change }, now)).toBe(false);
});

it("checks calendar quarters and preserves verified zero growth", () => {
  const gdp = { ...point, seriesId: "gdp-real-growth-yoy", providerId: "nbs", unit: "percent",
    sourceUri: "https://nigerianstat.gov.ng/example", periodStart: "2000-10-01", periodEnd: "2000-12-31", value: "0" };
  expect(validObservation(gdp, now)).toBe(true);
  expect(validObservation({ ...gdp, periodStart: "2000-11-01" }, now)).toBe(false);
  expect(displayFigure(gdp)).toBe("0.00%");
  expect(periodLabel(gdp)).toBe("Q4 2000");
  expect(freshness(gdp, now)).toBe("Current");
  expect(freshness(gdp, Date.parse("2001-05-01"))).toBe("Current");
  expect(freshness(gdp, Date.parse("2001-06-05"))).toBe("Update due");
  expect(freshness(gdp, Date.parse("2001-08-01"))).toBe("Delayed");
});

it("does not count weekends or fixed Nigerian holidays as missed trading days", () => {
  // 24 Dec 2026 is a Thursday; 25 and 26 are holidays and 27 is a Sunday.
  expect(missingWorkingDays("2026-12-24", "2026-12-28")).toBe(0);
  expect(missingWorkingDays("2026-12-24", "2026-12-29")).toBe(1);
  expect(missingWorkingDays("2026-12-29", "2026-12-29")).toBe(0);
});

it("reports the date the next monthly release is looked for", () => {
  const cpi = { ...point, seriesId: "cpi-headline-yoy", providerId: "nbs", unit: "percent",
    sourceUri: "https://nigerianstat.gov.ng/example", periodStart: "2000-11-01", periodEnd: "2000-11-30", value: "15.1" };
  expect(releaseWindow(cpi)).toEqual({ due: "2001-01-20", late: "2001-01-30" });
  expect(freshness(cpi, Date.parse("2001-01-19T12:00Z"))).toBe("Current");
  expect(freshness(cpi, Date.parse("2001-01-21T12:00Z"))).toBe("Update due");
  expect(freshness(cpi, Date.parse("2001-01-31T12:00Z"))).toBe("Delayed");
});

it("scales exactly and keeps the sign outside the currency symbol", () => {
  const usd = { ...annual, unit: "USD", seriesId: "wb-nga-fdi" };
  expect(displayFigure({ ...usd, value: "290794361542.112" })).toBe("$290.79bn");
  expect(displayFigure({ ...usd, value: "-1250000000" })).toBe("−$1.25bn");
  expect(displayFigure({ ...annual, unit: "count", seriesId: "wb-nga-population", value: "237527782" })).toBe("237.53m");
  expect(displayFigure({ ...annual, value: "1518.38094813367" })).toBe("₦1,518.38 / US$");
  // The catalogue stores this series in millions of barrels, so the reviewer enters 1.43.
  expect(displayFigure({ ...point, seriesId: "crude-oil-production", value: "1.4306" })).toBe("1.431m bbl/day");
  expect(displayFigure({ ...annual, seriesId: "eia-nga-production", value: "1430.6" })).toBe("1.431m bbl/day");
});

it("dates a midnight release in Lagos, and leaves date-only values alone", () => {
  expect(publishedDate({ ...point, publishedAt: "2026-12-14T23:00:00+00:00" })).toBe("2026-12-15");
  expect(publishedDate({ ...point, publishedAt: "2026-12-15" })).toBe("2026-12-15");
  expect(publishedDate({ ...point, publishedAt: null })).toBeNull();
  expect(publishedDate({ ...annual, seriesId: "wb-nga-gdp-usd", publishedAt: "2026-12-15T00:00:00+00:00" })).toBeNull();
});

it("tells an outage, a held figure and a missing figure apart", () => {
  expect(figureStatus(point, now)).toBe("Current");
  expect(figureStatus(undefined, now)).toBe("Pending verification");
  expect(figureStatus(undefined, now, { held: true })).toBe("Under review");
  expect(figureStatus(undefined, now, { failed: true })).toBe("Temporarily unavailable");
  const props = { indicators: [], checked: now, unavailable: ["usdngn-official"] };
  const card = renderToStaticMarkup(createElement(MacroSnapshot, props));
  expect(card).toMatch(/usdngn-official">[^<]*<\/a><strong[^>]*>Temporarily unavailable/);
  expect(card).toMatch(/\/economy\/mpr">[^<]*<\/a><strong[^>]*>Pending verification/);
  const strip = renderToStaticMarkup(createElement(MarketIndicatorStrip, { indicators: [], checked: now, failed: true }));
  expect(strip).toContain("Temporarily unavailable");
  expect(strip).not.toContain("Pending verification");
});

it("labels complete periods in full", () => {
  expect(periodLabel(point)).toBe("5 January 2001");
  expect(periodLabel({ ...point, seriesId: "cpi-headline-yoy", periodEnd: "2026-08-31" })).toBe("August 2026");
});

it("shows period, source, verification and status on a card, and never values an unlicensed market figure", () => {
  const render = (checked: number, indicators: PublicIndicator[], review: string[] = []) =>
    renderToStaticMarkup(createElement(MacroSnapshot, { indicators, checked, review }));
  const html = render(now, [point]);
  for (const text of ["₦1,234.57", "5 January 2001", "Verified · Central Bank of Nigeria", "Current</span>", point.sourceUri, "View original source"])
    expect(html).toContain(text);
  expect(html).toMatch(/NGX All-Share Index<\/span><strong[^>]*>Pending verification/);
  expect(html).toMatch(/Brent crude oil<\/span><strong[^>]*>Pending verification/);
  // An old figure keeps its own date and says it is late.
  const late = render(Date.parse("2001-02-01T12:00Z"), [point]);
  expect(late).toContain("5 January 2001");
  expect(late).toContain("Delayed</span>");
  expect(late).not.toContain("Current</span>");
  // An annual average can never fill the daily slot, and a held figure is not shown.
  expect(render(now, [annual])).not.toContain("1,234");
  const held = render(now, [], ["usdngn-official"]);
  expect(held).toContain("Under review");
  expect(held).not.toContain("₦");
});
