import type { DeskOfferVersion, OfferChain, OfferType, ReviewStatus } from "./types";

export const OFFER_TYPE_LABELS: Readonly<Record<OfferType, string>> = {
  ipo: "IPO",
  rights_issue: "Rights issue",
  offer_for_sale: "Offer for sale",
  supplementary: "Supplementary offer",
};

export const STATUS_LABELS: Readonly<Record<ReviewStatus, string>> = {
  pending: "waiting for review",
  approved: "approved",
  rejected: "rejected",
  superseded: "superseded",
  withdrawn: "withdrawn",
};

export const OFFER_FIELD_LABELS: Readonly<Record<string, string>> = {
  offer_name: "offer name",
  offer_type: "offer type",
  security_type: "security type",
  price_low: "price range low",
  price_high: "price range high",
  price_fixed: "fixed price",
  price_currency: "price currency",
  units_offered: "units offered",
  min_application_units: "minimum application units",
  min_application_value: "minimum application value",
  expected_proceeds_low: "expected proceeds low",
  expected_proceeds_high: "expected proceeds high",
  proceeds_currency: "proceeds currency",
  post_listing_status: "post-listing status",
  note: "note",
};

export const CORRECTABLE_OFFER_FIELDS: readonly string[] = Object.keys(OFFER_FIELD_LABELS);

export function offerFieldLabel(column: string): string {
  return OFFER_FIELD_LABELS[column] ?? column.replace(/_/g, " ");
}

export function groupOfferChains(rows: readonly DeskOfferVersion[]): OfferChain[] {
  const byRoot = new Map<string, DeskOfferVersion[]>();
  for (const row of rows) {
    const list = byRoot.get(row.rootOfferId);
    if (list) list.push(row);
    else byRoot.set(row.rootOfferId, [row]);
  }

  const chains = [...byRoot.entries()].map(([rootOfferId, list]) => {
    const versions = [...list].sort((a, b) => a.version - b.version);
    return {
      rootOfferId,
      versions,
      latest: versions[versions.length - 1],
      published: versions.find((v) => v.reviewStatus === "approved" || v.reviewStatus === "withdrawn") ?? null,
    };
  });

  return chains.sort((a, b) => b.latest.createdAt.localeCompare(a.latest.createdAt));
}

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function describeOfferVersion(v: DeskOfferVersion, previous: DeskOfferVersion | null): string {
  if (!v.supersedesId) return "The first reading of its source.";

  const declared = v.changedFields ?? [];
  const shown = declared.map((f) => offerFieldLabel(f));

  const added: string[] = [];
  const changed: string[] = [];
  for (let i = 0; i < declared.length; i++) {
    const key = declared[i];
    const camel = key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()) as keyof DeskOfferVersion;
    (previous && previous[camel] == null ? added : changed).push(shown[i]);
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

export function offerReviewSummary(v: DeskOfferVersion, viewerId: string): string {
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

export function isSelfReviewed(v: DeskOfferVersion): boolean {
  if (v.reviewStatus === "pending") return false;
  return v.reviewSelfApproved || (v.recordedBy !== null && v.recordedBy === v.reviewedBy);
}
