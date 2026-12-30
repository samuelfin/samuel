import { INDICATORS, unitLabel } from "./catalog/indicators";
import type { PublicIndicator } from "./data/public";
import { formatDecimal, isDecimalString } from "./format";

export const headlines = [
  "usdngn-official", "mpr", "cpi-headline-yoy", "cpi-food-yoy",
  "gdp-real-growth-yoy", "fx-reserves-gross", "crude-oil-production",
];
const hosts: Record<string, string[]> = {
  cbn: ["cbn.gov.ng"], nbs: ["nigerianstat.gov.ng"], nuprc: ["nuprc.gov.ng"],
  dmo: ["dmo.gov.ng"], world_bank: ["worldbank.org"], eia: ["eia.gov"],
  fred: ["fred.stlouisfed.org"],
};
const day = 86400000;
const dateKey = (now: number) => new Date(now + 3600000).toISOString().slice(0, 10);
const definition = (p: PublicIndicator) => INDICATORS.find(s => s.id === p.seriesId);

function validPeriod(p: PublicIndicator, now: number) {
  const start = Date.parse(p.periodStart), end = Date.parse(p.periodEnd);
  if (![start, end].every(Number.isFinite) || start > end || p.periodEnd > dateKey(now) ||
      new Date(start).toISOString().slice(0,10) !== p.periodStart ||
      new Date(end).toISOString().slice(0,10) !== p.periodEnd) return false;
  const frequency = definition(p)?.frequency;
  if (frequency === "daily" || frequency === "per_event") return start === end;
  const months = frequency === "annual" ? 12 : frequency === "quarterly" ? 3 : 1;
  const d = new Date(start);
  return d.getUTCDate() === 1 && d.getUTCMonth() % months === 0 &&
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 0) === end;
}

// Additional display checks only. Approval and licences are enforced by the reader view.
export function validObservation(p: PublicIndicator, now: number) {
  const s = definition(p);
  if (!s || p.providerId !== s.source || s.unit !== p.unit ||
      (s.magnitude ?? "units") !== p.magnitude || !isDecimalString(p.value) ||
      !Number.isFinite(Number(p.value)) || !validPeriod(p, now) ||
      !p.sourceTitle?.trim() || !(Date.parse(p.retrievedAt) <= now)) return false;
  if (p.publishedAt ? !(Date.parse(p.publishedAt) <= now) :
      !["world_bank", "fred", "eia"].includes(s.source) || !p.reviewedAt || !(Date.parse(p.reviewedAt) <= now)) return false;
  if (s.unit === "NGN_per_USD" && Number(p.value) <= 0) return false;
  try {
    const u = new URL(p.sourceUri);
    return u.protocol === "https:" && !u.username && !u.password && !u.port &&
      !!hosts[s.source]?.some(h => u.hostname === h || u.hostname.endsWith("." + h));
  } catch { return false; }
}

export function periodLabel(p: PublicIndicator) {
  const d = new Date(p.periodEnd);
  switch (definition(p)?.frequency) {
    case "annual": return p.periodEnd.slice(0, 4) + (p.unit === "NGN_per_USD" ? " annual average" : " annual");
    case "quarterly": return "Q" + (1 + Math.floor(d.getUTCMonth()/3)) + " " + d.getUTCFullYear();
    case "monthly": return d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
    default: return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }
}

/** The publication date in Lagos, or null where only a placeholder date was recorded at import. */
export function publishedDate(p: PublicIndicator): string | null {
  const placeholder = ["wb-nga-gdp-usd", "eia-us-crude-production"].includes(p.seriesId) &&
    p.publishedAt?.startsWith("2026-12-15") && !p.correctionReason;
  const published = Date.parse(p.publishedAt ?? "");
  return placeholder || !Number.isFinite(published) ? null : dateKey(published);
}

/** Reader-facing name. The catalogue name must match the database; this one must not read like a live rate. */
export function seriesTitle(s: { id: string; name: string }) {
  return s.id === "wb-nga-fx-rate" ? "USD/NGN · annual average" : s.name;
}

export function displayFigure(p: PublicIndicator) {
  const s = definition(p);
  if (!s || !isDecimalString(p.value)) return "Pending verification";
  const n = formatDecimal(p.value);
  const negative = p.value.startsWith("-");
  const size = p.value.replace(/^[+-]/, "");
  const scaled = (places: number, dp = 2) => (negative ? "−" : "") + formatDecimal(shiftDecimal(size, places), dp);
  const dollars = (places: number, suffix = "") =>
    (negative ? "−$" : "$") + formatDecimal(shiftDecimal(size, places)) + suffix;
  switch (s.unit) {
    case "percent": return n + "%";
    case "percent_per_annum": return n + "% p.a.";
    case "NGN_per_USD": return "₦" + n + " / US$";
    case "count": return scaled(6) + "m";
    case "USD": return s.id === "wb-nga-percapita" ? dollars(0) : dollars(s.magnitude === "billions" ? 0 : 9, "bn");
    case "barrels_per_day": return scaled(s.magnitude === "millions" ? 0 : s.magnitude === "thousands" ? 3 : 6, 3) + "m bbl/day";
    default: return n + " " + unitLabel(s.unit, s.magnitude);
  }
}

/** Move the decimal point left on the string itself, so no digit is lost to a float. */
function shiftDecimal(value: string, places: number) {
  if (!places) return value;
  const [whole, fraction = ""] = value.split(".");
  const digits = whole.padStart(places + 1, "0");
  return digits.slice(0, -places) + "." + digits.slice(-places) + fraction;
}

export type FreshnessStatus = "Current" | "Update due" | "Delayed" | "Historical" | "Pending verification" | "Under review" | "Temporarily unavailable";

export const FRESHNESS_MEANING: Record<FreshnessStatus, string> = {
  "Current": "Verified and within SFI’s expected release window.",
  "Update due": "A newer publication is expected. This is the last verified figure.",
  "Delayed": "The expected publication or its review is overdue. This is the last verified figure.",
  "Historical": "A past observation shown for research, not a current reading.",
  "Pending verification": "No verified, displayable figure is available.",
  "Under review": "A discrepancy or possible correction is being checked.",
  "Temporarily unavailable": "The figure could not be read just now. This says nothing about whether it is verified.",
};

/**
 * SFI's own monitoring windows, not publisher deadlines. Daily series count
 * working days with no observation. Monthly and quarterly series count days after
 * the next period closes. MPR counts days since the last recorded decision.
 */
const WINDOWS: Record<string, { due: number; late: number }> = {
  "usdngn-official": { due: 1, late: 3 },
  "fx-reserves-gross": { due: 5, late: 10 },
  "mpr": { due: 100, late: 130 },
  "cpi-headline-yoy": { due: 20, late: 30 },
  "cpi-food-yoy": { due: 20, late: 30 },
  "gdp-real-growth-yoy": { due: 60, late: 100 },
  "crude-oil-production": { due: 30, late: 50 },
};

/** Fixed-date Nigerian holidays (MM-DD). Moveable and specially declared ones are not known in advance. */
const HOLIDAYS = new Set(["01-01", "05-01", "06-12", "10-01", "12-25", "12-26"]);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const isWorkingDay = (t: number) => ![0, 6].includes(new Date(t).getUTCDay()) && !HOLIDAYS.has(iso(t).slice(5));

/** Completed working days after the observation and before today. Today's release may still be to come. */
export function missingWorkingDays(observed: string, today: string) {
  let missed = 0;
  // 60 days is far past every daily threshold; no need to walk years of history.
  const start = Math.max(Date.parse(observed), Date.parse(today) - 60 * day);
  for (let t = start + day; t < Date.parse(today); t += day) if (isWorkingDay(t)) missed++;
  return missed;
}

/** First dates on which SFI treats the next release as due, then overdue. */
export function releaseWindow(p: Pick<PublicIndicator, "seriesId" | "periodEnd">): { due: string; late: string } | null {
  const window = WINDOWS[p.seriesId];
  const frequency = INDICATORS.find(s => s.id === p.seriesId)?.frequency;
  const end = Date.parse(p.periodEnd);
  if (!window || !frequency || !Number.isFinite(end)) return null;
  if (frequency === "daily") {
    const after = (count: number) => {
      let t = end;
      while (count > 0) { t += day; if (isWorkingDay(t)) count--; }
      return iso(t + day);
    };
    return { due: after(window.due), late: after(window.late) };
  }
  if (frequency === "per_event") return { due: iso(end + window.due * day), late: iso(end + window.late * day) };
  const next = new Date(end + day);
  const nextEnd = Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + (frequency === "quarterly" ? 3 : 1), 0);
  return { due: iso(nextEnd + window.due * day), late: iso(nextEnd + window.late * day) };
}

/** What to say about a series, including when there is no figure to show. */
export function figureStatus(p: PublicIndicator | undefined, now: number,
  { failed = false, held = false }: { failed?: boolean; held?: boolean } = {}): FreshnessStatus {
  if (failed) return "Temporarily unavailable";
  if (held) return "Under review";
  return p ? freshness(p, now) : "Pending verification";
}

export function freshness(p: PublicIndicator, now: number): FreshnessStatus {
  if (!validObservation(p, now)) return "Under review";
  const window = releaseWindow(p);
  if (!window) return "Historical";
  const today = dateKey(now);
  return today >= window.late ? "Delayed" : today >= window.due ? "Update due" : "Current";
}
