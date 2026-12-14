export type OfferType = "ipo" | "rights_issue" | "offer_for_sale" | "supplementary";

export type SecurityType = "ordinary_shares" | "preference_shares" | "bonds";

export type MilestoneType =
  | "opening"
  | "closing"
  | "extension"
  | "allotment"
  | "listing"
  | "book_build_open"
  | "book_build_close"
  | "refund";

export type DocumentRole =
  | "prospectus"
  | "abridged_particulars"
  | "exchange_notice"
  | "regulator_approval"
  | "allotment_letter"
  | "pricing_supplement"
  | "other";

export type ChannelType = "stockbroker" | "receiving_bank" | "e_ipo_portal" | "registrar";

export type DatePrecision = "day" | "month" | "year";

export type PostListingStatus =
  | "listed"
  | "withdrawn"
  | "lapsed"
  | "oversubscribed_and_listed"
  | "undersubscribed";

export type ReviewStatus = "pending" | "approved" | "rejected" | "superseded" | "withdrawn";

// --- Input types (for server actions / validation) ---

export interface PublicOfferInput {
  companyId: string;
  offerType: OfferType;
  securityType: SecurityType;
  offerName: string;
  priceLow: number | null;
  priceHigh: number | null;
  priceFixed: number | null;
  priceCurrency: string | null;
  unitsOffered: number | null;
  minApplicationUnits: number | null;
  minApplicationValue: number | null;
  expectedProceedsLow: number | null;
  expectedProceedsHigh: number | null;
  proceedsCurrency: string | null;
  postListingStatus: PostListingStatus | null;
  documentId: string;
  sourcePage: number;
  note: string | null;
  supersedesId: string | null;
  changedFields: string[] | null;
  correctionReason: string | null;
}

export interface MilestoneInput {
  offerId: string;
  milestoneType: MilestoneType;
  onDate: string;
  datePrecision: DatePrecision;
  documentId: string;
  sourcePage: number;
  note: string | null;
  supersedesId: string | null;
  changedFields: string[] | null;
  correctionReason: string | null;
}

export interface OfferDocumentInput {
  offerId: string;
  documentId: string;
  role: DocumentRole;
  note: string | null;
  supersedesId: string | null;
  changedFields: string[] | null;
  correctionReason: string | null;
}

export interface RiskInput {
  offerId: string;
  riskCategory: string;
  riskSummary: string;
  documentId: string;
  sourcePage: number;
  note: string | null;
  supersedesId: string | null;
  changedFields: string[] | null;
  correctionReason: string | null;
}

export interface ChannelInput {
  offerId: string;
  channelName: string;
  channelType: ChannelType;
  link: string | null;
  evidenceDocumentId: string;
  evidencePage: number;
  note: string | null;
  supersedesId: string | null;
  changedFields: string[] | null;
  correctionReason: string | null;
}

// --- Published / reader types ---

export interface PublishedOffer {
  id: string;
  rootOfferId: string;
  version: number;
  companyId: string;
  offerType: OfferType;
  securityType: SecurityType;
  offerName: string;
  priceLow: number | null;
  priceHigh: number | null;
  priceFixed: number | null;
  priceCurrency: string | null;
  unitsOffered: number | null;
  minApplicationUnits: number | null;
  minApplicationValue: number | null;
  expectedProceedsLow: number | null;
  expectedProceedsHigh: number | null;
  proceedsCurrency: string | null;
  postListingStatus: PostListingStatus | null;
  note: string | null;
  documentId: string;
  sourcePage: number;
  sourceRecordId: string | null;
  reviewStatus: "approved" | "withdrawn";
  withdrawalReason: string | null;
  withdrawnAt: string | null;
  recordedBy: string;
  reviewedBy: string;
  reviewSelfApproved: boolean;
  createdAt: string;
}

export interface PublishedMilestone {
  id: string;
  offerId: string;
  milestoneType: MilestoneType;
  onDate: string;
  datePrecision: DatePrecision;
  note: string | null;
  documentId: string;
  sourcePage: number;
  sourceRecordId: string | null;
  rootMilestoneId: string;
  version: number;
  reviewStatus: "approved" | "withdrawn";
  withdrawalReason: string | null;
  withdrawnAt: string | null;
  recordedBy: string;
  reviewedBy: string;
  reviewSelfApproved: boolean;
  createdAt: string;
}

export interface PublishedOfferDocument {
  id: string;
  offerId: string;
  documentId: string;
  role: DocumentRole;
  note: string | null;
  sourceRecordId: string | null;
  rootOfferDocId: string;
  version: number;
  reviewStatus: "approved" | "withdrawn";
  withdrawalReason: string | null;
  withdrawnAt: string | null;
  recordedBy: string;
  reviewedBy: string;
  reviewSelfApproved: boolean;
  createdAt: string;
}

export interface PublishedRisk {
  id: string;
  offerId: string;
  riskCategory: string;
  riskSummary: string;
  documentId: string;
  sourcePage: number;
  sourceRecordId: string | null;
  note: string | null;
  rootRiskId: string;
  version: number;
  reviewStatus: "approved" | "withdrawn";
  withdrawalReason: string | null;
  withdrawnAt: string | null;
  recordedBy: string;
  reviewedBy: string;
  reviewSelfApproved: boolean;
  createdAt: string;
}

export interface PublishedChannel {
  id: string;
  offerId: string;
  channelName: string;
  channelType: ChannelType;
  link: string | null;
  evidenceDocumentId: string;
  evidencePage: number;
  note: string | null;
  sourceRecordId: string | null;
  rootChannelId: string;
  version: number;
  reviewStatus: "approved";
  recordedBy: string;
  reviewedBy: string;
  reviewSelfApproved: boolean;
  createdAt: string;
}

// --- Desk types (for the admin entry desk) ---

export interface DeskOfferVersion {
  id: string;
  rootOfferId: string;
  version: number;
  supersedesId: string | null;
  companyId: string;
  offerType: OfferType;
  securityType: SecurityType;
  offerName: string;
  priceLow: number | null;
  priceHigh: number | null;
  priceFixed: number | null;
  priceCurrency: string | null;
  unitsOffered: number | null;
  minApplicationUnits: number | null;
  minApplicationValue: number | null;
  expectedProceedsLow: number | null;
  expectedProceedsHigh: number | null;
  proceedsCurrency: string | null;
  postListingStatus: PostListingStatus | null;
  note: string | null;
  documentId: string;
  sourcePage: number;
  sourceRecordId: string | null;
  changedFields: string[] | null;
  correctionReason: string | null;
  reviewStatus: ReviewStatus;
  reviewReason: string | null;
  recordedBy: string | null;
  reviewedBy: string | null;
  reviewSelfApproved: boolean;
  withdrawalReason: string | null;
  createdAt: string;
}

export interface OfferChain {
  rootOfferId: string;
  versions: readonly DeskOfferVersion[];
  latest: DeskOfferVersion;
  published: DeskOfferVersion | null;
}

export interface CompanyPublicOffers {
  offers: readonly PublishedOffer[];
  milestones: readonly PublishedMilestone[];
  documents: readonly PublishedOfferDocument[];
  risks: readonly PublishedRisk[];
  channels: readonly PublishedChannel[];
}
