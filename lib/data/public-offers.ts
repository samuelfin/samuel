import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import type {
  CompanyPublicOffers,
  PublishedOffer,
  PublishedMilestone,
  PublishedOfferDocument,
  PublishedRisk,
  PublishedChannel,
} from "@/lib/public-offers/types";

function fail(what: string, error: { message?: string } | null): never {
  throw new Error(`Could not load ${what}: ${error?.message ?? "unknown error"}`);
}

export async function publicOffersForCompany(companyId: string): Promise<CompanyPublicOffers> {
  await requireUser();
  const supabase = await createClient();

  const { data: offerRows, error: offerErr } = await supabase
    .from("reader_public_offers")
    .select("*")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false });
  if (offerErr) fail("public offers", offerErr);

  if (offerRows.length === 0) {
    return { offers: [], milestones: [], documents: [], risks: [], channels: [] };
  }

  const offerIds = offerRows.map((r: { id: string }) => r.id);

  const [milestoneResult, docResult, riskResult, channelResult] = await Promise.all([
    supabase.from("reader_public_offer_milestones").select("*").in("offer_id", offerIds).order("on_date"),
    supabase.from("reader_public_offer_documents").select("*").in("offer_id", offerIds).order("created_at"),
    supabase.from("reader_public_offer_risks").select("*").in("offer_id", offerIds).order("created_at"),
    supabase.from("reader_public_offer_channels").select("*").in("offer_id", offerIds).order("channel_name"),
  ]);

  if (milestoneResult.error) fail("milestones", milestoneResult.error);
  if (docResult.error) fail("offer documents", docResult.error);
  if (riskResult.error) fail("risks", riskResult.error);
  if (channelResult.error) fail("channels", channelResult.error);

  const offers: PublishedOffer[] = offerRows.map(mapOffer);
  const milestones: PublishedMilestone[] = milestoneResult.data.map(mapMilestone);
  const documents: PublishedOfferDocument[] = docResult.data.map(mapOfferDocument);
  const risks: PublishedRisk[] = riskResult.data.map(mapRisk);
  const channels: PublishedChannel[] = channelResult.data.map(mapChannel);

  return { offers, milestones, documents, risks, channels };
}

export async function allPublishedOffers(): Promise<PublishedOffer[]> {
  await requireUser();
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("reader_public_offers")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) fail("public offers", error);

  return data.map(mapOffer);
}

function mapOffer(r: Record<string, unknown>): PublishedOffer {
  return {
    id: r.id as string,
    rootOfferId: r.root_offer_id as string,
    version: r.version as number,
    companyId: r.company_id as string,
    offerType: r.offer_type as PublishedOffer["offerType"],
    securityType: r.security_type as PublishedOffer["securityType"],
    offerName: r.offer_name as string,
    priceLow: (r.price_low as number) ?? null,
    priceHigh: (r.price_high as number) ?? null,
    priceFixed: (r.price_fixed as number) ?? null,
    priceCurrency: (r.price_currency as string) ?? null,
    unitsOffered: (r.units_offered as number) ?? null,
    minApplicationUnits: (r.min_application_units as number) ?? null,
    minApplicationValue: (r.min_application_value as number) ?? null,
    expectedProceedsLow: (r.expected_proceeds_low as number) ?? null,
    expectedProceedsHigh: (r.expected_proceeds_high as number) ?? null,
    proceedsCurrency: (r.proceeds_currency as string) ?? null,
    postListingStatus: (r.post_listing_status as PublishedOffer["postListingStatus"]) ?? null,
    note: (r.note as string) ?? null,
    documentId: r.document_id as string,
    sourcePage: r.source_page as number,
    sourceRecordId: (r.source_record_id as string) ?? null,
    reviewStatus: r.review_status as PublishedOffer["reviewStatus"],
    withdrawalReason: (r.withdrawal_reason as string) ?? null,
    withdrawnAt: (r.withdrawn_at as string) ?? null,
    recordedBy: r.recorded_by as string,
    reviewedBy: r.reviewed_by as string,
    reviewSelfApproved: r.review_self_approved as boolean,
    createdAt: r.created_at as string,
  };
}

function mapMilestone(r: Record<string, unknown>): PublishedMilestone {
  return {
    id: r.id as string,
    offerId: r.offer_id as string,
    milestoneType: r.milestone_type as PublishedMilestone["milestoneType"],
    onDate: r.on_date as string,
    datePrecision: r.date_precision as PublishedMilestone["datePrecision"],
    note: (r.note as string) ?? null,
    documentId: r.document_id as string,
    sourcePage: r.source_page as number,
    sourceRecordId: (r.source_record_id as string) ?? null,
    rootMilestoneId: r.root_milestone_id as string,
    version: r.version as number,
    reviewStatus: r.review_status as PublishedMilestone["reviewStatus"],
    withdrawalReason: (r.withdrawal_reason as string) ?? null,
    withdrawnAt: (r.withdrawn_at as string) ?? null,
    recordedBy: r.recorded_by as string,
    reviewedBy: r.reviewed_by as string,
    reviewSelfApproved: r.review_self_approved as boolean,
    createdAt: r.created_at as string,
  };
}

function mapOfferDocument(r: Record<string, unknown>): PublishedOfferDocument {
  return {
    id: r.id as string,
    offerId: r.offer_id as string,
    documentId: r.document_id as string,
    role: r.role as PublishedOfferDocument["role"],
    note: (r.note as string) ?? null,
    sourceRecordId: (r.source_record_id as string) ?? null,
    rootOfferDocId: r.root_offer_doc_id as string,
    version: r.version as number,
    reviewStatus: r.review_status as PublishedOfferDocument["reviewStatus"],
    withdrawalReason: (r.withdrawal_reason as string) ?? null,
    withdrawnAt: (r.withdrawn_at as string) ?? null,
    recordedBy: r.recorded_by as string,
    reviewedBy: r.reviewed_by as string,
    reviewSelfApproved: r.review_self_approved as boolean,
    createdAt: r.created_at as string,
  };
}

function mapRisk(r: Record<string, unknown>): PublishedRisk {
  return {
    id: r.id as string,
    offerId: r.offer_id as string,
    riskCategory: r.risk_category as string,
    riskSummary: r.risk_summary as string,
    documentId: r.document_id as string,
    sourcePage: r.source_page as number,
    sourceRecordId: (r.source_record_id as string) ?? null,
    note: (r.note as string) ?? null,
    rootRiskId: r.root_risk_id as string,
    version: r.version as number,
    reviewStatus: r.review_status as PublishedRisk["reviewStatus"],
    withdrawalReason: (r.withdrawal_reason as string) ?? null,
    withdrawnAt: (r.withdrawn_at as string) ?? null,
    recordedBy: r.recorded_by as string,
    reviewedBy: r.reviewed_by as string,
    reviewSelfApproved: r.review_self_approved as boolean,
    createdAt: r.created_at as string,
  };
}

function mapChannel(r: Record<string, unknown>): PublishedChannel {
  return {
    id: r.id as string,
    offerId: r.offer_id as string,
    channelName: r.channel_name as string,
    channelType: r.channel_type as PublishedChannel["channelType"],
    link: (r.link as string) ?? null,
    evidenceDocumentId: r.evidence_document_id as string,
    evidencePage: r.evidence_page as number,
    note: (r.note as string) ?? null,
    sourceRecordId: (r.source_record_id as string) ?? null,
    rootChannelId: r.root_channel_id as string,
    version: r.version as number,
    reviewStatus: r.review_status as PublishedChannel["reviewStatus"],
    recordedBy: r.recorded_by as string,
    reviewedBy: r.reviewed_by as string,
    reviewSelfApproved: r.review_self_approved as boolean,
    createdAt: r.created_at as string,
  };
}
