import { describe, expect, it } from "vitest";
import {
  groupOfferChains,
  describeOfferVersion,
  offerReviewSummary,
  personLabel,
  isSelfReviewed,
  offerFieldLabel,
  OFFER_TYPE_LABELS,
  STATUS_LABELS,
  CORRECTABLE_OFFER_FIELDS,
} from "./corrections";
import type { DeskOfferVersion } from "./types";

const ME = "00000000-0000-0000-0000-000000000001";
const OTHER = "00000000-0000-0000-0000-000000000002";

function version(over: Partial<DeskOfferVersion> = {}): DeskOfferVersion {
  return {
    id: "v1",
    rootOfferId: "root1",
    version: 1,
    supersedesId: null,
    companyId: "co1",
    offerType: "ipo",
    securityType: "ordinary_shares",
    offerName: "Acme IPO",
    priceLow: null,
    priceHigh: null,
    priceFixed: 10,
    priceCurrency: "NGN",
    unitsOffered: 1000000,
    minApplicationUnits: null,
    minApplicationValue: null,
    expectedProceedsLow: null,
    expectedProceedsHigh: null,
    proceedsCurrency: null,
    postListingStatus: null,
    note: null,
    documentId: "d1",
    sourcePage: 1,
    sourceRecordId: null,
    changedFields: null,
    correctionReason: null,
    reviewStatus: "pending",
    reviewReason: null,
    recordedBy: ME,
    reviewedBy: null,
    reviewSelfApproved: false,
    withdrawalReason: null,
    createdAt: "2026-01-01T00:00:00Z",
    ...over,
  };
}

describe("groupOfferChains", () => {
  it("groups versions by root and sorts by latest createdAt descending", () => {
    const v1 = version({ id: "a", rootOfferId: "r1", version: 1, createdAt: "2026-01-01T00:00:00Z" });
    const v2 = version({ id: "b", rootOfferId: "r1", version: 2, supersedesId: "a", createdAt: "2026-01-02T00:00:00Z" });
    const v3 = version({ id: "c", rootOfferId: "r2", version: 1, createdAt: "2026-01-03T00:00:00Z" });

    const chains = groupOfferChains([v1, v3, v2]);
    expect(chains).toHaveLength(2);
    expect(chains[0].rootOfferId).toBe("r2");
    expect(chains[1].rootOfferId).toBe("r1");
    expect(chains[1].versions).toHaveLength(2);
    expect(chains[1].latest.id).toBe("b");
  });

  it("finds published version", () => {
    const v1 = version({ id: "a", reviewStatus: "approved", reviewedBy: OTHER });
    const chains = groupOfferChains([v1]);
    expect(chains[0].published?.id).toBe("a");
  });

  it("returns null published when only pending", () => {
    const v1 = version({ reviewStatus: "pending" });
    const chains = groupOfferChains([v1]);
    expect(chains[0].published).toBeNull();
  });
});

describe("describeOfferVersion", () => {
  it("describes the first version", () => {
    expect(describeOfferVersion(version(), null)).toBe("The first reading of its source.");
  });

  it("describes changed fields", () => {
    const prev = version({ priceFixed: 10 });
    const corr = version({
      version: 2,
      supersedesId: "v1",
      changedFields: ["price_fixed"],
      correctionReason: "Updated from supplement",
    });
    const desc = describeOfferVersion(corr, prev);
    expect(desc).toContain("Changed the fixed price.");
    expect(desc).toContain("Updated from supplement");
  });

  it("describes added fields", () => {
    const prev = version({ unitsOffered: null });
    const corr = version({
      version: 2,
      supersedesId: "v1",
      changedFields: ["units_offered"],
      unitsOffered: 500000,
    });
    const desc = describeOfferVersion(corr, prev);
    expect(desc).toContain("Added the units offered.");
  });
});

describe("personLabel", () => {
  it("returns 'you' for the viewer", () => {
    expect(personLabel(ME, ME)).toBe("you");
  });
  it("returns truncated id for another person", () => {
    expect(personLabel(OTHER, ME)).toBe("staff member 00000000");
  });
  it("returns fallback for null", () => {
    expect(personLabel(null, ME)).toBe("an account since removed");
  });
});

describe("offerReviewSummary", () => {
  it("pending", () => {
    expect(offerReviewSummary(version(), ME)).toContain("Waiting for review");
  });
  it("approved", () => {
    const v = version({ reviewStatus: "approved", reviewedBy: OTHER });
    expect(offerReviewSummary(v, ME)).toContain("approved");
  });
  it("rejected with reason", () => {
    const v = version({ reviewStatus: "rejected", reviewedBy: OTHER, reviewReason: "Stale prospectus" });
    expect(offerReviewSummary(v, ME)).toContain("Stale prospectus");
  });
  it("withdrawn", () => {
    const v = version({ reviewStatus: "withdrawn", reviewedBy: OTHER, withdrawalReason: "Offer cancelled" });
    expect(offerReviewSummary(v, ME)).toContain("Offer cancelled");
  });
});

describe("isSelfReviewed", () => {
  it("false for pending", () => {
    expect(isSelfReviewed(version())).toBe(false);
  });
  it("true when same person recorded and reviewed", () => {
    const v = version({ reviewStatus: "approved", reviewedBy: ME, recordedBy: ME });
    expect(isSelfReviewed(v)).toBe(true);
  });
  it("true when reviewSelfApproved flag set", () => {
    const v = version({ reviewStatus: "approved", reviewedBy: OTHER, reviewSelfApproved: true });
    expect(isSelfReviewed(v)).toBe(true);
  });
  it("false when different people", () => {
    const v = version({ reviewStatus: "approved", reviewedBy: OTHER, recordedBy: ME });
    expect(isSelfReviewed(v)).toBe(false);
  });
});

describe("CORRECTABLE_OFFER_FIELDS", () => {
  it("excludes offer_type and security_type (immutable in the declared-diff trigger)", () => {
    expect(CORRECTABLE_OFFER_FIELDS).not.toContain("offer_type");
    expect(CORRECTABLE_OFFER_FIELDS).not.toContain("security_type");
  });

  it("includes expected-proceeds and post-listing-status fields added to the form", () => {
    expect(CORRECTABLE_OFFER_FIELDS).toContain("expected_proceeds_low");
    expect(CORRECTABLE_OFFER_FIELDS).toContain("expected_proceeds_high");
    expect(CORRECTABLE_OFFER_FIELDS).toContain("proceeds_currency");
    expect(CORRECTABLE_OFFER_FIELDS).toContain("post_listing_status");
  });
});

describe("labels", () => {
  it("OFFER_TYPE_LABELS covers all types", () => {
    expect(Object.keys(OFFER_TYPE_LABELS)).toHaveLength(4);
    expect(OFFER_TYPE_LABELS.ipo).toBe("IPO");
  });
  it("STATUS_LABELS covers all statuses", () => {
    expect(Object.keys(STATUS_LABELS)).toHaveLength(5);
  });
  it("offerFieldLabel falls back to snake_case replacement", () => {
    expect(offerFieldLabel("some_unknown_field")).toBe("some unknown field");
  });
});
