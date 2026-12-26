import { INDICATORS } from "@/lib/catalog/indicators";
import type { FreshnessStatus } from "@/lib/indicator-display";

/**
 * Checks that help a reviewer. They flag and explain; they never change, reject
 * or publish a figure, because a large move can be real.
 */

export interface Candidate { series: string; start: string; end: string; reported: string }
export interface Prior { start: string; end: string; value: string }

/** Largest ordinary move in the exchange rate between readings before it is worth a second look. */
const FX_MOVE = 0.1;

export function candidateWarnings(candidate: Candidate, approved: readonly Prior[]): string[] {
  const unit = INDICATORS.find(s => s.id === candidate.series)?.unit;
  const value = Number(candidate.reported);
  const same = approved.find(p => p.start === candidate.start && p.end === candidate.end);
  if (same) return Number(same.value) === value
    ? ["This period is already published with the same value."]
    : ["This revises a published figure of " + same.value + ". Approval keeps the original and adds a new version."];
  const previous = approved.filter(p => p.end < candidate.start).sort((a, b) => b.end.localeCompare(a.end))[0];
  if (!previous) return [];
  const before = Number(previous.value);
  if (!before || !Number.isFinite(value)) return [];
  const context = " Previous figure: " + previous.value + " for the period ending " + previous.end + ".";
  const percent = unit === "percent" || unit === "percent_per_annum";
  if (percent) {
    // 0.151 against 15.4 is a rate typed as a fraction; 0.6 against 3.1 is just slow growth.
    return value !== 0 && Math.abs(value) < 1 && Math.abs(value * 100 / before - 1) < 0.5
      ? ["Possible decimal entered instead of a percentage." + context] : [];
  }
  const ratio = Math.abs(value / before);
  if (ratio >= 50 || ratio <= 0.02) return ["Possible scale error, such as millions read as billions." + context];
  if (unit === "NGN_per_USD" && Math.abs(value / before - 1) > FX_MOVE)
    return ["The rate moved " + (Math.abs(value / before - 1) * 100).toFixed(1) + "%. Check the original and the period." + context];
  return [];
}

export type LicenceState = "Active" | "Expiring" | "Expired" | "Not started" | "Terminated" | "Draft";

export function licenceState(l: { status: string; valid_from: string | null; valid_to: string | null }, today: string): LicenceState {
  if (l.status === "terminated") return "Terminated";
  if (l.status === "expired" || (l.valid_to && l.valid_to < today)) return "Expired";
  if (l.status !== "active") return "Draft";
  if (l.valid_from && l.valid_from > today) return "Not started";
  const soon = new Date(Date.parse(today) + 60 * 86400000).toISOString().slice(0, 10);
  return l.valid_to && l.valid_to <= soon ? "Expiring" : "Active";
}

export interface QualityAlert { level: "high" | "medium" | "low"; text: string; href: string }

export function qualityAlerts(input: {
  indicators: { name: string; status: FreshnessStatus }[];
  /** Most recent run for each dataset. */
  jobs: { dataset: string; status: string }[];
  licences: { name: string; state: LicenceState }[];
  pending: number;
  failedChecks: number;
}): QualityAlert[] {
  const alerts: QualityAlert[] = [];
  for (const i of input.indicators) {
    if (i.status === "Delayed" || i.status === "Under review")
      alerts.push({ level: "high", text: i.name + ": " + i.status.toLowerCase(), href: "#indicators" });
    else if (i.status === "Update due") alerts.push({ level: "medium", text: i.name + ": update due", href: "#indicators" });
    else if (i.status === "Pending verification") alerts.push({ level: "low", text: i.name + ": no verified figure", href: "#indicators" });
  }
  for (const j of input.jobs) if (j.status === "failed" || j.status === "partially_succeeded")
    alerts.push({ level: "high", text: j.dataset + ": last collection " + j.status.replaceAll("_", " "), href: "#providers" });
  for (const l of input.licences) if (l.state === "Expired" || l.state === "Expiring")
    alerts.push({ level: l.state === "Expired" ? "high" : "medium", text: l.name + " licence: " + l.state.toLowerCase(), href: "#licences" });
  if (input.failedChecks) alerts.push({ level: "medium", text: input.failedChecks + " automated checks need investigation", href: "#discrepancies" });
  if (input.pending) alerts.push({ level: "medium", text: input.pending + " records awaiting verification", href: "#queue" });
  const order = { high: 0, medium: 1, low: 2 };
  return alerts.sort((a, b) => order[a.level] - order[b.level]);
}
