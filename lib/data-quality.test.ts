import { describe, expect, it } from "vitest";
import { candidateWarnings, licenceState, qualityAlerts } from "./data-quality";

const candidate = { series: "usdngn-official", start: "2001-01-05", end: "2001-01-05", reported: "1400" };
const prior = { start: "2001-01-04", end: "2001-01-04", value: "1390" };

describe("candidate warnings", () => {
  it("stays quiet for an ordinary move", () => {
    expect(candidateWarnings(candidate, [prior])).toEqual([]);
    expect(candidateWarnings(candidate, [])).toEqual([]);
  });
  it("flags scale errors in either direction", () => {
    const oil = { ...candidate, series: "crude-oil-production" };
    expect(candidateWarnings({ ...oil, reported: "1400000" }, [{ ...prior, value: "1400" }])[0]).toMatch(/scale/i);
    expect(candidateWarnings({ ...oil, reported: "1.4" }, [{ ...prior, value: "1400" }])[0]).toMatch(/scale/i);
  });
  it("flags a percentage entered as a decimal", () => {
    expect(candidateWarnings({ ...candidate, series: "cpi-headline-yoy", reported: "0.151" }, [{ ...prior, value: "15.4" }])[0]).toMatch(/decimal/i);
  });
  it("does not call low real growth a decimal", () => {
    expect(candidateWarnings({ ...candidate, series: "gdp-real-growth-yoy", reported: "0.6" }, [{ ...prior, value: "3.1" }])).toEqual([]);
  });
  it("flags a large exchange-rate move for investigation", () => {
    expect(candidateWarnings({ ...candidate, reported: "1600" }, [prior])[0]).toMatch(/15\.1%/);
  });
  it("names a revision of an already published period", () => {
    expect(candidateWarnings(candidate, [{ start: candidate.start, end: candidate.end, value: "1395" }])[0]).toMatch(/revis/i);
  });
  it("compares with the nearest earlier period, not a later one", () => {
    expect(candidateWarnings(candidate, [{ start: "2001-01-08", end: "2001-01-08", value: "9000" }, prior])).toEqual([]);
  });
});

describe("licence state", () => {
  const l = { status: "active", valid_from: "2001-01-01", valid_to: "2001-12-31" };
  it("follows dates even when the stored status is stale", () => {
    expect(licenceState(l, "2001-06-01")).toBe("Active");
    expect(licenceState(l, "2001-11-15")).toBe("Expiring");
    expect(licenceState(l, "2002-01-01")).toBe("Expired");
    expect(licenceState(l, "2000-12-31")).toBe("Not started");
    expect(licenceState({ ...l, status: "draft" }, "2001-06-01")).toBe("Draft");
    expect(licenceState({ ...l, valid_to: null }, "2001-06-01")).toBe("Active");
  });
});

it("raises one alert for each problem and none for healthy data", () => {
  const healthy = { indicators: [{ name: "A", status: "Current" as const }], jobs: [], licences: [], pending: 0, failedChecks: 0 };
  expect(qualityAlerts(healthy)).toEqual([]);
  const alerts = qualityAlerts({
    indicators: [{ name: "Rate", status: "Delayed" }, { name: "CPI", status: "Update due" }, { name: "MPR", status: "Pending verification" }],
    jobs: [{ dataset: "cbn.publications", status: "failed" }],
    licences: [{ name: "CBN", state: "Expiring" }], pending: 2, failedChecks: 1,
  });
  expect(alerts.map(a => a.level)).toEqual(["high", "high", "medium", "medium", "medium", "medium", "low"]);
});
