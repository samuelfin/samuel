import type {
  ChannelInput,
  MilestoneInput,
  OfferDocumentInput,
  PublicOfferInput,
  RiskInput,
} from "./types";

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const OFFER_TYPES = new Set(["ipo", "rights_issue", "offer_for_sale", "supplementary"]);
const SECURITY_TYPES = new Set(["ordinary_shares", "preference_shares", "bonds"]);
const MILESTONE_TYPES = new Set([
  "opening", "closing", "extension", "allotment", "listing",
  "book_build_open", "book_build_close", "refund",
]);
const DOCUMENT_ROLES = new Set([
  "prospectus", "abridged_particulars", "exchange_notice",
  "regulator_approval", "allotment_letter", "pricing_supplement", "other",
]);
const CHANNEL_TYPES = new Set(["stockbroker", "receiving_bank", "e_ipo_portal", "registrar"]);
const PRECISIONS = new Set(["day", "month", "year"]);
const POST_LISTING = new Set(["listed", "withdrawn", "lapsed", "oversubscribed_and_listed", "undersubscribed"]);

type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] };

// ---------------------------------------------------------------------------
// Public offer
// ---------------------------------------------------------------------------

export function validatePublicOfferInput(input: unknown): Result<PublicOfferInput> {
  const errors: string[] = [];
  if (input == null || typeof input !== "object") return { ok: false, errors: ["Input must be an object"] };
  const o = input as Record<string, unknown>;

  const companyId = str(o, "companyId");
  if (!companyId || !UUID.test(companyId)) errors.push("companyId must be a UUID");

  const offerType = str(o, "offerType");
  if (!offerType || !OFFER_TYPES.has(offerType)) errors.push(`offerType must be one of ${[...OFFER_TYPES].join(", ")}`);

  const securityType = str(o, "securityType");
  if (!securityType || !SECURITY_TYPES.has(securityType)) errors.push(`securityType must be one of ${[...SECURITY_TYPES].join(", ")}`);

  const offerName = str(o, "offerName");
  if (!offerName || offerName.length < 2 || offerName.length > 500) errors.push("offerName must be 2–500 characters");
  if (offerName && CONTROL.test(offerName)) errors.push("offerName must not contain control characters");

  const priceLow = num(o, "priceLow");
  const priceHigh = num(o, "priceHigh");
  const priceFixed = num(o, "priceFixed");
  const priceCurrency = str(o, "priceCurrency");

  if (priceLow != null && priceLow <= 0) errors.push("priceLow must be positive");
  if (priceHigh != null && priceHigh <= 0) errors.push("priceHigh must be positive");
  if (priceFixed != null && priceFixed <= 0) errors.push("priceFixed must be positive");
  if ((priceLow != null) !== (priceHigh != null)) errors.push("A price range needs both priceLow and priceHigh");
  if (priceFixed != null && priceLow != null) errors.push("Give either a fixed price or a range, not both");
  if ((priceLow != null || priceHigh != null || priceFixed != null) && !priceCurrency)
    errors.push("A price figure needs a priceCurrency");
  if (priceCurrency && !/^[A-Z]{3}$/.test(priceCurrency)) errors.push("priceCurrency must be a 3-letter ISO code");

  const unitsOffered = num(o, "unitsOffered");
  const minApplicationUnits = num(o, "minApplicationUnits");
  const minApplicationValue = num(o, "minApplicationValue");
  if (unitsOffered != null && unitsOffered <= 0) errors.push("unitsOffered must be positive");
  if (minApplicationUnits != null && minApplicationUnits <= 0) errors.push("minApplicationUnits must be positive");
  if (minApplicationValue != null && minApplicationValue <= 0) errors.push("minApplicationValue must be positive");

  const expectedProceedsLow = num(o, "expectedProceedsLow");
  const expectedProceedsHigh = num(o, "expectedProceedsHigh");
  const proceedsCurrency = str(o, "proceedsCurrency");
  if ((expectedProceedsLow != null || expectedProceedsHigh != null) && !proceedsCurrency)
    errors.push("Expected proceeds need a proceedsCurrency");
  if (proceedsCurrency && !/^[A-Z]{3}$/.test(proceedsCurrency)) errors.push("proceedsCurrency must be a 3-letter ISO code");

  const postListingStatus = str(o, "postListingStatus");
  if (postListingStatus && !POST_LISTING.has(postListingStatus))
    errors.push(`postListingStatus must be one of ${[...POST_LISTING].join(", ")}`);

  const documentId = str(o, "documentId");
  if (!documentId || !UUID.test(documentId)) errors.push("documentId must be a UUID");

  const sourcePage = num(o, "sourcePage");
  if (sourcePage == null || sourcePage < 1) errors.push("sourcePage must be 1 or more");

  const note = str(o, "note");
  if (note && CONTROL.test(note)) errors.push("note must not contain control characters");
  if (note && (note.length < 2 || note.length > 500)) errors.push("note must be 2–500 characters");

  const supersedesId = str(o, "supersedesId");
  if (supersedesId && !UUID.test(supersedesId)) errors.push("supersedesId must be a UUID");

  const changedFields = arr(o, "changedFields");
  const correctionReason = str(o, "correctionReason");
  if (correctionReason && CONTROL.test(correctionReason)) errors.push("correctionReason must not contain control characters");

  if (supersedesId) {
    if (!changedFields || changedFields.length === 0) errors.push("A correction must declare at least one changed field");
    if (!correctionReason) errors.push("A correction must give a reason");
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      companyId: companyId!,
      offerType: offerType as PublicOfferInput["offerType"],
      securityType: securityType as PublicOfferInput["securityType"],
      offerName: offerName!,
      priceLow: priceLow ?? null,
      priceHigh: priceHigh ?? null,
      priceFixed: priceFixed ?? null,
      priceCurrency: priceCurrency ?? null,
      unitsOffered: unitsOffered ?? null,
      minApplicationUnits: minApplicationUnits ?? null,
      minApplicationValue: minApplicationValue ?? null,
      expectedProceedsLow: expectedProceedsLow ?? null,
      expectedProceedsHigh: expectedProceedsHigh ?? null,
      proceedsCurrency: proceedsCurrency ?? null,
      postListingStatus: (postListingStatus as PublicOfferInput["postListingStatus"]) ?? null,
      documentId: documentId!,
      sourcePage: sourcePage!,
      note: note ?? null,
      supersedesId: supersedesId ?? null,
      changedFields: changedFields ?? null,
      correctionReason: correctionReason ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// Milestone
// ---------------------------------------------------------------------------

export function validateMilestoneInput(input: unknown): Result<MilestoneInput> {
  const errors: string[] = [];
  if (input == null || typeof input !== "object") return { ok: false, errors: ["Input must be an object"] };
  const o = input as Record<string, unknown>;

  const offerId = str(o, "offerId");
  if (!offerId || !UUID.test(offerId)) errors.push("offerId must be a UUID");

  const milestoneType = str(o, "milestoneType");
  if (!milestoneType || !MILESTONE_TYPES.has(milestoneType))
    errors.push(`milestoneType must be one of ${[...MILESTONE_TYPES].join(", ")}`);

  const onDate = str(o, "onDate");
  if (!onDate) errors.push("onDate is required");

  const datePrecision = str(o, "datePrecision");
  if (!datePrecision || !PRECISIONS.has(datePrecision)) errors.push("datePrecision must be day, month or year");

  const documentId = str(o, "documentId");
  if (!documentId || !UUID.test(documentId)) errors.push("documentId must be a UUID");

  const sourcePage = num(o, "sourcePage");
  if (sourcePage == null || sourcePage < 1) errors.push("sourcePage must be 1 or more");

  const note = str(o, "note");
  if (note && CONTROL.test(note)) errors.push("note must not contain control characters");

  const supersedesId = str(o, "supersedesId");
  if (supersedesId && !UUID.test(supersedesId)) errors.push("supersedesId must be a UUID");
  const changedFields = arr(o, "changedFields");
  const correctionReason = str(o, "correctionReason");
  if (supersedesId) {
    if (!changedFields || changedFields.length === 0) errors.push("A correction must declare at least one changed field");
    if (!correctionReason) errors.push("A correction must give a reason");
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      offerId: offerId!,
      milestoneType: milestoneType as MilestoneInput["milestoneType"],
      onDate: onDate!,
      datePrecision: datePrecision as MilestoneInput["datePrecision"],
      documentId: documentId!,
      sourcePage: sourcePage!,
      note: note ?? null,
      supersedesId: supersedesId ?? null,
      changedFields: changedFields ?? null,
      correctionReason: correctionReason ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// Offer document
// ---------------------------------------------------------------------------

export function validateOfferDocumentInput(input: unknown): Result<OfferDocumentInput> {
  const errors: string[] = [];
  if (input == null || typeof input !== "object") return { ok: false, errors: ["Input must be an object"] };
  const o = input as Record<string, unknown>;

  const offerId = str(o, "offerId");
  if (!offerId || !UUID.test(offerId)) errors.push("offerId must be a UUID");

  const documentId = str(o, "documentId");
  if (!documentId || !UUID.test(documentId)) errors.push("documentId must be a UUID");

  const role = str(o, "role");
  if (!role || !DOCUMENT_ROLES.has(role)) errors.push(`role must be one of ${[...DOCUMENT_ROLES].join(", ")}`);

  const note = str(o, "note");
  if (note && CONTROL.test(note)) errors.push("note must not contain control characters");

  const supersedesId = str(o, "supersedesId");
  if (supersedesId && !UUID.test(supersedesId)) errors.push("supersedesId must be a UUID");
  const changedFields = arr(o, "changedFields");
  const correctionReason = str(o, "correctionReason");
  if (supersedesId) {
    if (!changedFields || changedFields.length === 0) errors.push("A correction must declare at least one changed field");
    if (!correctionReason) errors.push("A correction must give a reason");
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      offerId: offerId!,
      documentId: documentId!,
      role: role as OfferDocumentInput["role"],
      note: note ?? null,
      supersedesId: supersedesId ?? null,
      changedFields: changedFields ?? null,
      correctionReason: correctionReason ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// Risk
// ---------------------------------------------------------------------------

export function validateRiskInput(input: unknown): Result<RiskInput> {
  const errors: string[] = [];
  if (input == null || typeof input !== "object") return { ok: false, errors: ["Input must be an object"] };
  const o = input as Record<string, unknown>;

  const offerId = str(o, "offerId");
  if (!offerId || !UUID.test(offerId)) errors.push("offerId must be a UUID");

  const riskCategory = str(o, "riskCategory");
  if (!riskCategory || riskCategory.length < 2 || riskCategory.length > 200)
    errors.push("riskCategory must be 2–200 characters");
  if (riskCategory && CONTROL.test(riskCategory)) errors.push("riskCategory must not contain control characters");

  const riskSummary = str(o, "riskSummary");
  if (!riskSummary || riskSummary.length < 2 || riskSummary.length > 2000)
    errors.push("riskSummary must be 2–2000 characters");
  if (riskSummary && CONTROL.test(riskSummary)) errors.push("riskSummary must not contain control characters");

  const documentId = str(o, "documentId");
  if (!documentId || !UUID.test(documentId)) errors.push("documentId must be a UUID");

  const sourcePage = num(o, "sourcePage");
  if (sourcePage == null || sourcePage < 1) errors.push("sourcePage must be 1 or more");

  const note = str(o, "note");
  if (note && CONTROL.test(note)) errors.push("note must not contain control characters");

  const supersedesId = str(o, "supersedesId");
  if (supersedesId && !UUID.test(supersedesId)) errors.push("supersedesId must be a UUID");
  const changedFields = arr(o, "changedFields");
  const correctionReason = str(o, "correctionReason");
  if (supersedesId) {
    if (!changedFields || changedFields.length === 0) errors.push("A correction must declare at least one changed field");
    if (!correctionReason) errors.push("A correction must give a reason");
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      offerId: offerId!,
      riskCategory: riskCategory!,
      riskSummary: riskSummary!,
      documentId: documentId!,
      sourcePage: sourcePage!,
      note: note ?? null,
      supersedesId: supersedesId ?? null,
      changedFields: changedFields ?? null,
      correctionReason: correctionReason ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// Channel
// ---------------------------------------------------------------------------

export function validateChannelInput(input: unknown): Result<ChannelInput> {
  const errors: string[] = [];
  if (input == null || typeof input !== "object") return { ok: false, errors: ["Input must be an object"] };
  const o = input as Record<string, unknown>;

  const offerId = str(o, "offerId");
  if (!offerId || !UUID.test(offerId)) errors.push("offerId must be a UUID");

  const channelName = str(o, "channelName");
  if (!channelName || channelName.length < 2 || channelName.length > 300)
    errors.push("channelName must be 2–300 characters");
  if (channelName && CONTROL.test(channelName)) errors.push("channelName must not contain control characters");

  const channelType = str(o, "channelType");
  if (!channelType || !CHANNEL_TYPES.has(channelType))
    errors.push(`channelType must be one of ${[...CHANNEL_TYPES].join(", ")}`);

  const link = str(o, "link");
  if (link && !link.startsWith("https://")) errors.push("link must start with https://");
  if (link && CONTROL.test(link)) errors.push("link must not contain control characters");
  if (link && (link.length < 9 || link.length > 2000)) errors.push("link must be 9–2000 characters");

  const evidenceDocumentId = str(o, "evidenceDocumentId");
  if (!evidenceDocumentId || !UUID.test(evidenceDocumentId)) errors.push("evidenceDocumentId must be a UUID");

  const evidencePage = num(o, "evidencePage");
  if (evidencePage == null || evidencePage < 1) errors.push("evidencePage must be 1 or more");

  const note = str(o, "note");
  if (note && CONTROL.test(note)) errors.push("note must not contain control characters");

  const supersedesId = str(o, "supersedesId");
  if (supersedesId && !UUID.test(supersedesId)) errors.push("supersedesId must be a UUID");
  const changedFields = arr(o, "changedFields");
  const correctionReason = str(o, "correctionReason");
  if (supersedesId) {
    if (!changedFields || changedFields.length === 0) errors.push("A correction must declare at least one changed field");
    if (!correctionReason) errors.push("A correction must give a reason");
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      offerId: offerId!,
      channelName: channelName!,
      channelType: channelType as ChannelInput["channelType"],
      link: link ?? null,
      evidenceDocumentId: evidenceDocumentId!,
      evidencePage: evidencePage!,
      note: note ?? null,
      supersedesId: supersedesId ?? null,
      changedFields: changedFields ?? null,
      correctionReason: correctionReason ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function str(o: Record<string, unknown>, key: string): string | null {
  const v = o[key];
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function num(o: Record<string, unknown>, key: string): number | null {
  const v = o[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function arr(o: Record<string, unknown>, key: string): string[] | null {
  const v = o[key];
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : null;
}
