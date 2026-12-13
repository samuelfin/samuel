import "server-only";
import { requireStaffRole } from "@/lib/auth/staff";
import { createClient } from "@/lib/supabase/server";
import type { DeskOfferVersion, ReviewStatus, OfferType, SecurityType, PostListingStatus } from "@/lib/public-offers/types";

function reportFailure(what: string, error: { message?: string } | null): never {
  throw new Error(`Could not load ${what}: ${error?.message ?? "unknown error"}`);
}

export interface DeskCompany {
  id: string;
  name: string;
}

export async function listCompaniesForOfferDesk(): Promise<DeskCompany[]> {
  await requireStaffRole(["financial_analyst"]);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("companies")
    .select("id, name")
    .order("name");
  if (error || !data) reportFailure("companies", error);
  return data as DeskCompany[];
}

export interface DeskDocument {
  id: string;
  title: string;
  status: string;
}

export async function listDocumentsForOfferDesk(): Promise<DeskDocument[]> {
  await requireStaffRole(["financial_analyst"]);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .select("id, title, status")
    .in("status", ["approved", "pending"])
    .order("title");
  if (error || !data) reportFailure("documents", error);
  return data as DeskDocument[];
}

const OFFER_COLUMNS = [
  "id, root_offer_id, version, supersedes_id, company_id, offer_type, security_type",
  "offer_name, price_low, price_high, price_fixed, price_currency",
  "units_offered, min_application_units, min_application_value",
  "expected_proceeds_low, expected_proceeds_high, proceeds_currency",
  "post_listing_status, note, document_id, source_page, source_record_id",
  "changed_fields, correction_reason",
  "review_status, review_reason, recorded_by, reviewed_by, review_self_approved",
  "withdrawal_reason, created_at",
].join(", ");

export async function listPublicOffersForDesk(): Promise<DeskOfferVersion[]> {
  await requireStaffRole(["financial_analyst"]);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("public_offers")
    .select(OFFER_COLUMNS)
    .order("created_at", { ascending: false });
  if (error || !data) reportFailure("public offers", error);

  return (data as unknown as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    rootOfferId: r.root_offer_id as string,
    version: r.version as number,
    supersedesId: (r.supersedes_id as string) ?? null,
    companyId: r.company_id as string,
    offerType: r.offer_type as OfferType,
    securityType: r.security_type as SecurityType,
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
    postListingStatus: (r.post_listing_status as PostListingStatus) ?? null,
    note: (r.note as string) ?? null,
    documentId: r.document_id as string,
    sourcePage: r.source_page as number,
    sourceRecordId: (r.source_record_id as string) ?? null,
    changedFields: (r.changed_fields as string[]) ?? null,
    correctionReason: (r.correction_reason as string) ?? null,
    reviewStatus: r.review_status as ReviewStatus,
    reviewReason: (r.review_reason as string) ?? null,
    recordedBy: (r.recorded_by as string) ?? null,
    reviewedBy: (r.reviewed_by as string) ?? null,
    reviewSelfApproved: r.review_self_approved as boolean,
    withdrawalReason: (r.withdrawal_reason as string) ?? null,
    createdAt: r.created_at as string,
  }));
}
