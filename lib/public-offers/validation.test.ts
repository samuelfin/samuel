import { describe, expect, it } from "vitest";
import {
  validatePublicOfferInput,
  validateMilestoneInput,
  validateOfferDocumentInput,
  validateRiskInput,
  validateChannelInput,
} from "./validation";

const UUID = "00000000-0000-0000-0000-000000000001";
const UUID2 = "00000000-0000-0000-0000-000000000002";

function offerBase(over: Record<string, unknown> = {}) {
  return {
    companyId: UUID,
    offerType: "ipo",
    securityType: "ordinary_shares",
    offerName: "Acme Corp IPO 2026",
    priceFixed: 10,
    priceCurrency: "NGN",
    documentId: UUID,
    sourcePage: 1,
    ...over,
  };
}

function milestoneBase(over: Record<string, unknown> = {}) {
  return {
    offerId: UUID,
    milestoneType: "opening",
    onDate: "2026-03-01",
    datePrecision: "day",
    documentId: UUID,
    sourcePage: 1,
    ...over,
  };
}

function docBase(over: Record<string, unknown> = {}) {
  return {
    offerId: UUID,
    documentId: UUID,
    role: "prospectus",
    ...over,
  };
}

function riskBase(over: Record<string, unknown> = {}) {
  return {
    offerId: UUID,
    riskCategory: "Market risk",
    riskSummary: "The share price may decline after listing.",
    documentId: UUID,
    sourcePage: 5,
    ...over,
  };
}

function channelBase(over: Record<string, unknown> = {}) {
  return {
    offerId: UUID,
    channelName: "ABC Stockbrokers",
    channelType: "stockbroker",
    evidenceDocumentId: UUID,
    evidencePage: 3,
    ...over,
  };
}

// ---------------------------------------------------------------------------
// Public offer
// ---------------------------------------------------------------------------

describe("validatePublicOfferInput", () => {
  it("accepts a valid IPO with fixed price", () => {
    const result = validatePublicOfferInput(offerBase());
    expect(result.ok).toBe(true);
  });

  it("accepts a valid offer with price range", () => {
    const result = validatePublicOfferInput(
      offerBase({ priceFixed: undefined, priceLow: 8, priceHigh: 12 }),
    );
    expect(result.ok).toBe(true);
  });

  it("rejects null input", () => {
    const result = validatePublicOfferInput(null);
    expect(result.ok).toBe(false);
  });

  it("rejects missing companyId", () => {
    const result = validatePublicOfferInput(offerBase({ companyId: "" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /companyId/i.test(e))).toBe(true);
  });

  it("rejects invalid offerType", () => {
    const result = validatePublicOfferInput(offerBase({ offerType: "tender" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /offerType/i.test(e))).toBe(true);
  });

  it("rejects control characters in offerName", () => {
    const result = validatePublicOfferInput(offerBase({ offerName: "Has\x00null" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /offerName.*control/i.test(e))).toBe(true);
  });

  it("rejects a price range with only one end", () => {
    const result = validatePublicOfferInput(
      offerBase({ priceFixed: undefined, priceLow: 8, priceCurrency: "NGN" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /range.*both/i.test(e))).toBe(true);
  });

  it("rejects fixed + range simultaneously", () => {
    const result = validatePublicOfferInput(
      offerBase({ priceLow: 8, priceHigh: 12 }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /fixed.*range|range.*fixed/i.test(e))).toBe(true);
  });

  it("rejects a price without currency", () => {
    const result = validatePublicOfferInput(
      offerBase({ priceCurrency: undefined }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /priceCurrency/i.test(e))).toBe(true);
  });

  it("rejects negative unitsOffered", () => {
    const result = validatePublicOfferInput(offerBase({ unitsOffered: -1 }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /unitsOffered/i.test(e))).toBe(true);
  });

  it("rejects sourcePage < 1", () => {
    const result = validatePublicOfferInput(offerBase({ sourcePage: 0 }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /sourcePage/i.test(e))).toBe(true);
  });

  it("rejects a correction without changed fields or reason", () => {
    const noFields = validatePublicOfferInput(
      offerBase({ supersedesId: UUID, correctionReason: "Price updated" }),
    );
    expect(noFields.ok).toBe(false);

    const noReason = validatePublicOfferInput(
      offerBase({ supersedesId: UUID, changedFields: ["price_fixed"] }),
    );
    expect(noReason.ok).toBe(false);
  });

  it("accepts a valid correction", () => {
    const result = validatePublicOfferInput(
      offerBase({
        supersedesId: UUID2,
        changedFields: ["price_fixed"],
        correctionReason: "Corrected from prospectus supplement",
      }),
    );
    expect(result.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Milestone
// ---------------------------------------------------------------------------

describe("validateMilestoneInput", () => {
  it("accepts a valid milestone", () => {
    const result = validateMilestoneInput(milestoneBase());
    expect(result.ok).toBe(true);
  });

  it("rejects invalid milestoneType", () => {
    const result = validateMilestoneInput(milestoneBase({ milestoneType: "ipo" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /milestoneType/i.test(e))).toBe(true);
  });

  it("rejects missing onDate", () => {
    const result = validateMilestoneInput(milestoneBase({ onDate: "" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /onDate/i.test(e))).toBe(true);
  });

  it("rejects invalid datePrecision", () => {
    const result = validateMilestoneInput(milestoneBase({ datePrecision: "week" }));
    expect(result.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Offer document
// ---------------------------------------------------------------------------

describe("validateOfferDocumentInput", () => {
  it("accepts a valid document", () => {
    const result = validateOfferDocumentInput(docBase());
    expect(result.ok).toBe(true);
  });

  it("rejects invalid role", () => {
    const result = validateOfferDocumentInput(docBase({ role: "memo" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /role/i.test(e))).toBe(true);
  });

  it("rejects control chars in note", () => {
    const result = validateOfferDocumentInput(docBase({ note: "bad\x01char" }));
    expect(result.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Risk
// ---------------------------------------------------------------------------

describe("validateRiskInput", () => {
  it("accepts a valid risk", () => {
    const result = validateRiskInput(riskBase());
    expect(result.ok).toBe(true);
  });

  it("rejects riskCategory too short", () => {
    const result = validateRiskInput(riskBase({ riskCategory: "X" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /riskCategory/i.test(e))).toBe(true);
  });

  it("rejects riskSummary too short", () => {
    const result = validateRiskInput(riskBase({ riskSummary: "Y" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /riskSummary/i.test(e))).toBe(true);
  });

  it("rejects control characters in riskCategory", () => {
    const result = validateRiskInput(riskBase({ riskCategory: "Bad\x00Cat" }));
    expect(result.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Channel
// ---------------------------------------------------------------------------

describe("validateChannelInput", () => {
  it("accepts a valid channel without link", () => {
    const result = validateChannelInput(channelBase());
    expect(result.ok).toBe(true);
  });

  it("accepts a valid channel with https link", () => {
    const result = validateChannelInput(
      channelBase({ link: "https://broker.example.com/apply" }),
    );
    expect(result.ok).toBe(true);
  });

  it("rejects http link", () => {
    const result = validateChannelInput(
      channelBase({ link: "http://broker.example.com/apply" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /https/i.test(e))).toBe(true);
  });

  it("rejects invalid channelType", () => {
    const result = validateChannelInput(channelBase({ channelType: "app" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /channelType/i.test(e))).toBe(true);
  });

  it("rejects channelName too short", () => {
    const result = validateChannelInput(channelBase({ channelName: "A" }));
    expect(result.ok).toBe(false);
  });

  it("rejects missing evidenceDocumentId", () => {
    const result = validateChannelInput(channelBase({ evidenceDocumentId: "" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => /evidenceDocumentId/i.test(e))).toBe(true);
  });

  it("rejects evidencePage < 1", () => {
    const result = validateChannelInput(channelBase({ evidencePage: 0 }));
    expect(result.ok).toBe(false);
  });
});
