import { describe, expect, it } from "vitest";
import {
  citedSource,
  describeVersion,
  groupChains,
  isSelfReviewed,
  reviewSummary,
  sameEvent,
  type DeskActionVersion,
} from "./corrections";

const ALICE = "aaaaaaaa-0000-4000-8000-000000000001";
const BOLA = "bbbbbbbb-0000-4000-8000-000000000002";
const ROOT = "11111111-1111-4111-8111-111111111111";
const V2 = "22222222-2222-4222-8222-222222222222";
const V3 = "33333333-3333-4333-8333-333333333333";
const OTHER = "44444444-4444-4444-8444-444444444444";
const INSTRUMENT = "55555555-5555-4555-8555-555555555555";
const DOC = "dddddddd-0000-4000-8000-000000000003";

function version(overrides: Partial<DeskActionVersion>): DeskActionVersion {
  return {
    id: ROOT,
    rootActionId: ROOT,
    version: 1,
    supersedesId: null,
    instrumentId: INSTRUMENT,
    actionType: "cash_dividend",
    dividendKind: "final",
    periodType: "FY",
    periodEnd: "2025-12-31",
    currency: "NGN",
    grossPerShare: 1.5,
    whtRate: null,
    netPerShareReported: null,
    subscriptionPrice: null,
    ratioNew: null,
    ratioPerExisting: null,
    dates: {},
    documentId: DOC,
    sourcePage: 4,
    announcementId: null,
    note: null,
    changedFields: null,
    correctionReason: null,
    reviewStatus: "approved",
    reviewReason: null,
    recordedBy: ALICE,
    reviewedBy: BOLA,
    reviewSelfApproved: false,
    withdrawalReason: null,
    createdAt: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

const v1 = version({ reviewStatus: "superseded" });
const v2 = version({
  id: V2,
  version: 2,
  supersedesId: ROOT,
  grossPerShare: 1.6,
  changedFields: ["gross_per_share"],
  correctionReason: "The issuer corrected the amount.",
  createdAt: "2026-12-02T10:00:00Z",
});
const v3 = version({
  id: V3,
  version: 3,
  supersedesId: V2,
  grossPerShare: 1.6,
  dates: { payment: { on: "2026-05-20", precision: "day" } },
  changedFields: ["payment_on", "payment_precision"],
  correctionReason: "The payment date was announced.",
  reviewStatus: "pending",
  reviewedBy: null,
  createdAt: "2026-12-03T10:00:00Z",
});
const other = version({ id: OTHER, rootActionId: OTHER, createdAt: "2026-11-01T10:00:00Z" });

describe("the corrections view", () => {
  it("groups versions under one root in the corrections view, in version order", () => {
    const chains = groupChains([v3, other, v1, v2]);
    expect(chains.map((c) => c.rootActionId)).toEqual([ROOT, OTHER]);
    expect(chains[0].versions.map((v) => v.version)).toEqual([1, 2, 3]);
    expect(chains[0].latest.version).toBe(3);
    expect(chains[0].published?.version).toBe(2);
  });

  it("says what each version added or changed, and who recorded and approved it", () => {
    expect(describeVersion(v1, null)).toBe("The first reading of its source.");
    expect(describeVersion(v2, v1)).toBe("Changed the gross per share. Why: The issuer corrected the amount.");
    expect(describeVersion(v3, v2)).toBe("Added the payment date. Why: The payment date was announced.");

    expect(reviewSummary(v2, ALICE)).toBe("Recorded by you; approved by staff member bbbbbbbb.");
    expect(reviewSummary(v3, BOLA)).toBe("Recorded by staff member aaaaaaaa. Waiting for review.");
    expect(reviewSummary(version({ recordedBy: null, reviewStatus: "pending", reviewedBy: null }), ALICE)).toBe(
      "Recorded by an account since removed. Waiting for review.",
    );
    expect(citedSource(v2, new Map([[DOC, "FY2025 annual report"]]), new Map())).toBe("FY2025 annual report, page 4");
  });

  it("marks a version whose recorder and reviewer are the same person", () => {
    expect(isSelfReviewed(version({ reviewedBy: ALICE }))).toBe(true);
    expect(isSelfReviewed(version({ reviewSelfApproved: true }))).toBe(true);
    expect(isSelfReviewed(version({}))).toBe(false);
    expect(isSelfReviewed(v3)).toBe(false);
  });

  it("treats the same instrument, type, kind and period as possibly the same event", () => {
    expect(sameEvent(v1, v2)).toBe(true);
    expect(sameEvent(v1, version({ dividendKind: "interim" }))).toBe(false);
    expect(
      sameEvent(
        version({ actionType: "share_split", dividendKind: null, periodType: null, periodEnd: null }),
        version({ actionType: "share_split", dividendKind: null, periodType: null, periodEnd: null }),
      ),
    ).toBe(true);
  });
});
