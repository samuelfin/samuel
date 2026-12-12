import type { ActionDate, ActionType, DateName, DividendKind } from "./types";

export type DeskReviewStatus = "pending" | "approved" | "rejected" | "superseded" | "withdrawn";

export interface DeskActionVersion {
  id: string;
  rootActionId: string;
  version: number;
  supersedesId: string | null;
  instrumentId: string;
  actionType: ActionType;
  dividendKind: DividendKind | null;
  periodType: string | null;
  periodEnd: string | null;
  currency: string | null;
  grossPerShare: number | null;
  whtRate: number | null;
  netPerShareReported: number | null;
  subscriptionPrice: number | null;
  ratioNew: number | null;
  ratioPerExisting: number | null;
  dates: Partial<Record<DateName, ActionDate>>;
  documentId: string | null;
  sourcePage: number | null;
  announcementId: string | null;
  note: string | null;
  changedFields: string[] | null;
  correctionReason: string | null;
  reviewStatus: DeskReviewStatus;
  reviewReason: string | null;
  recordedBy: string | null;
  reviewedBy: string | null;
  reviewSelfApproved: boolean;
  withdrawalReason: string | null;
  createdAt: string;
}

export interface ActionChain {
  rootActionId: string;
  /** In version order. */
  versions: readonly DeskActionVersion[];
  latest: DeskActionVersion;
  /** The version a reader is shown — approved, or withdrawn with its reason — if any. */
  published: DeskActionVersion | null;
}

export const DATE_NAMES: readonly DateName[] = [
  "declared",
  "qualification",
  "closure",
  "agm",
  "payment",
  "rights_open",
  "rights_close",
];

export const DATE_LABELS: Readonly<Record<DateName, string>> = {
  declared: "Declared",
  qualification: "Qualification date",
  closure: "Register closes",
  agm: "AGM",
  payment: "Payment date",
  rights_open: "Rights open",
  rights_close: "Rights close",
};

export const ACTION_TYPE_LABELS: Readonly<Record<ActionType, string>> = {
  cash_dividend: "Cash dividend",
  bonus_issue: "Bonus issue",
  rights_issue: "Rights issue",
  share_split: "Share split",
  share_consolidation: "Share consolidation",
};

export const DIVIDEND_KIND_LABELS: Readonly<Record<DividendKind, string>> = {
  interim: "Interim",
  final: "Final",
  special: "Special",
};

export const STATUS_LABELS: Readonly<Record<DeskReviewStatus, string>> = {
  pending: "waiting for review",
  approved: "approved",
  rejected: "rejected",
  superseded: "superseded",
  withdrawn: "withdrawn",
};

export const FIELD_LABELS: Readonly<Record<string, string>> = {
  currency: "currency",
  gross_per_share: "gross per share",
  wht_rate: "withholding tax rate",
  net_per_share_reported: "net per share as reported",
  subscription_price: "subscription price",
  ratio_new: "new shares in the ratio",
  ratio_per_existing: "shares held in the ratio",
  declared_on: "declaration date",
  declared_precision: "precision of the declaration date",
  qualification_on: "qualification date",
  qualification_precision: "precision of the qualification date",
  closure_on: "register closure date",
  closure_precision: "precision of the register closure date",
  agm_on: "AGM date",
  agm_precision: "precision of the AGM date",
  payment_on: "payment date",
  payment_precision: "precision of the payment date",
  rights_open_on: "rights opening date",
  rights_open_precision: "precision of the rights opening date",
  rights_close_on: "rights closing date",
  rights_close_precision: "precision of the rights closing date",
  note: "note",
};

export const CORRECTABLE_FIELDS: readonly string[] = Object.keys(FIELD_LABELS);

const DIVIDEND_ONLY = new Set(["gross_per_share", "wht_rate", "net_per_share_reported"]);
const RATIO_ONLY = new Set(["ratio_new", "ratio_per_existing"]);
const RIGHTS_ONLY = new Set([
  "subscription_price",
  "rights_open_on",
  "rights_open_precision",
  "rights_close_on",
  "rights_close_precision",
]);

export function correctableFor(type: ActionType): string[] {
  return CORRECTABLE_FIELDS.filter((f) => {
    if (DIVIDEND_ONLY.has(f)) return type === "cash_dividend";
    if (RATIO_ONLY.has(f)) return type !== "cash_dividend";
    if (RIGHTS_ONLY.has(f)) return type === "rights_issue";
    if (f === "currency") return type === "cash_dividend" || type === "rights_issue";
    return true;
  });
}

export function fieldLabel(column: string): string {
  return FIELD_LABELS[column] ?? column.replace(/_/g, " ");
}

export function groupChains(rows: readonly DeskActionVersion[]): ActionChain[] {
  const byRoot = new Map<string, DeskActionVersion[]>();
  for (const row of rows) {
    const list = byRoot.get(row.rootActionId);
    if (list) list.push(row);
    else byRoot.set(row.rootActionId, [row]);
  }

  const chains = [...byRoot.entries()].map(([rootActionId, list]) => {
    const versions = [...list].sort((a, b) => a.version - b.version);
    return {
      rootActionId,
      versions,
      latest: versions[versions.length - 1],
      published: versions.find((v) => v.reviewStatus === "approved" || v.reviewStatus === "withdrawn") ?? null,
    };
  });

  return chains.sort((a, b) => b.latest.createdAt.localeCompare(a.latest.createdAt));
}

function valueOf(v: DeskActionVersion, column: string): unknown {
  const date = /^(.*)_(on|precision)$/.exec(column);
  if (date && (DATE_NAMES as readonly string[]).includes(date[1])) {
    const d = v.dates[date[1] as DateName];
    if (!d) return null;
    return date[2] === "on" ? d.on : d.precision;
  }
  const key = column.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()) as keyof DeskActionVersion;
  return v[key] ?? null;
}

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function describeVersion(v: DeskActionVersion, previous: DeskActionVersion | null): string {
  if (!v.supersedesId) return "The first reading of its source.";

  const declared = v.changedFields ?? [];
  const shown = declared.filter((f) => {
    const m = /^(.*)_precision$/.exec(f);
    return !(m && declared.includes(`${m[1]}_on`));
  });

  const added: string[] = [];
  const changed: string[] = [];
  for (const f of shown) {
    (previous && valueOf(previous, f) == null ? added : changed).push(fieldLabel(f));
  }

  const parts: string[] = [];
  if (added.length) parts.push(`Added the ${joinList(added)}.`);
  if (changed.length) parts.push(`Changed the ${joinList(changed)}.`);
  if (!parts.length) parts.push("Declared no changed fields.");
  if (v.correctionReason) parts.push(`Why: ${v.correctionReason}`);
  return parts.join(" ");
}

export function personLabel(userId: string | null, viewerId: string): string {
  if (!userId) return "an account since removed";
  if (userId === viewerId) return "you";
  return `staff member ${userId.slice(0, 8)}`;
}

export function reviewSummary(v: DeskActionVersion, viewerId: string): string {
  const recorder = personLabel(v.recordedBy, viewerId);
  const reviewer = personLabel(v.reviewedBy, viewerId);
  switch (v.reviewStatus) {
    case "pending":
      return `Recorded by ${recorder}. Waiting for review.`;
    case "rejected":
      return `Recorded by ${recorder}; rejected by ${reviewer}${v.reviewReason ? `: ${v.reviewReason}` : "."}`;
    case "superseded":
      return `Recorded by ${recorder}; approved by ${reviewer}. Superseded by a later version.`;
    case "withdrawn":
      return `Recorded by ${recorder}; approved by ${reviewer}. Withdrawn: ${v.withdrawalReason ?? "no reason recorded"}`;
    default:
      return `Recorded by ${recorder}; approved by ${reviewer}.`;
  }
}

export function isSelfReviewed(v: DeskActionVersion): boolean {
  if (v.reviewStatus === "pending") return false;
  return v.reviewSelfApproved || (v.recordedBy !== null && v.recordedBy === v.reviewedBy);
}

export function citedSource(
  v: DeskActionVersion,
  documents: ReadonlyMap<string, string>,
  announcements: ReadonlyMap<string, string>,
): string {
  if (v.documentId) {
    const title = documents.get(v.documentId) ?? "A document not currently citable";
    return v.sourcePage ? `${title}, page ${v.sourcePage}` : title;
  }
  if (v.announcementId) {
    return `Announcement: ${announcements.get(v.announcementId) ?? "no longer published"}`;
  }
  return "No source on record";
}

export interface ActionIdentity {
  instrumentId: string;
  actionType: string;
  dividendKind: string | null;
  periodType: string | null;
  periodEnd: string | null;
}

export function sameEvent(a: ActionIdentity, b: ActionIdentity): boolean {
  return (
    a.instrumentId === b.instrumentId &&
    a.actionType === b.actionType &&
    (a.dividendKind ?? null) === (b.dividendKind ?? null) &&
    (a.periodType ?? null) === (b.periodType ?? null) &&
    (a.periodEnd ?? null) === (b.periodEnd ?? null)
  );
}
