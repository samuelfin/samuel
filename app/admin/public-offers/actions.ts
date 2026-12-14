"use server";

import { revalidatePath } from "next/cache";
import { requireStaffRole } from "@/lib/auth/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { validatePublicOfferInput } from "@/lib/public-offers/validation";

export interface PublicOfferActionState {
  error?: string;
  notice?: string;
  offerId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AMOUNT = /^\d+(\.\d+)?$/;
const WHOLE = /^[1-9]\d{0,17}$/;
const PAGE = /^[1-9]\d{0,4}$/;

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

type DbError = { code?: string; message?: string; details?: string };

function explain(error: DbError, fallback: string): string {
  const message = error.message ?? "";
  if (error.code === "42501") {
    if (/someone other than/i.test(message)) return message.endsWith(".") ? message : `${message}.`;
    if (/immutable|append-only/i.test(message)) {
      return "A public offer is never edited in place. Record a correction against the published version instead.";
    }
    return "You may not record, review or withdraw public offers.";
  }
  if (error.code === "23514" || error.code === "23505" || error.code === "23503") return message || fallback;
  return fallback;
}

export async function recordOffer(
  _prev: PublicOfferActionState,
  form: FormData,
): Promise<PublicOfferActionState> {
  const staff = await requireStaffRole(["financial_analyst"]);

  const documentId = field(form, "documentId");
  const sourcePage = field(form, "sourcePage");
  const errors: string[] = [];

  if (!documentId || !UUID.test(documentId)) errors.push("Choose a source document.");
  if (!sourcePage) errors.push("Give the page of the document.");
  else if (!PAGE.test(sourcePage)) errors.push("The page must be a whole number, 1 or more.");

  const priceLowRaw = field(form, "priceLow").replace(/,/g, "");
  const priceHighRaw = field(form, "priceHigh").replace(/,/g, "");
  const priceFixedRaw = field(form, "priceFixed").replace(/,/g, "");

  if (priceLowRaw && !AMOUNT.test(priceLowRaw)) errors.push("Price low must be a number.");
  if (priceHighRaw && !AMOUNT.test(priceHighRaw)) errors.push("Price high must be a number.");
  if (priceFixedRaw && !AMOUNT.test(priceFixedRaw)) errors.push("Fixed price must be a number.");

  const unitsRaw = field(form, "unitsOffered").replace(/,/g, "");
  const minUnitsRaw = field(form, "minApplicationUnits").replace(/,/g, "");
  const minValueRaw = field(form, "minApplicationValue").replace(/,/g, "");
  if (unitsRaw && !WHOLE.test(unitsRaw)) errors.push("Units offered must be a whole number.");
  if (minUnitsRaw && !WHOLE.test(minUnitsRaw)) errors.push("Minimum units must be a whole number.");
  if (minValueRaw && !AMOUNT.test(minValueRaw)) errors.push("Minimum value must be a number.");

  const proceedsLowRaw = field(form, "expectedProceedsLow").replace(/,/g, "");
  const proceedsHighRaw = field(form, "expectedProceedsHigh").replace(/,/g, "");
  if (proceedsLowRaw && !AMOUNT.test(proceedsLowRaw)) errors.push("Expected proceeds low must be a number.");
  if (proceedsHighRaw && !AMOUNT.test(proceedsHighRaw)) errors.push("Expected proceeds high must be a number.");

  if (errors.length) return { error: errors.join(" ") };

  const supersedesId = field(form, "supersedesId");
  const changedFields = form.getAll("changedFields").filter((v): v is string => typeof v === "string");

  const exact: Record<string, string | null> = {
    priceLow: priceLowRaw || null,
    priceHigh: priceHighRaw || null,
    priceFixed: priceFixedRaw || null,
    unitsOffered: unitsRaw || null,
    minApplicationUnits: minUnitsRaw || null,
    minApplicationValue: minValueRaw || null,
    expectedProceedsLow: proceedsLowRaw || null,
    expectedProceedsHigh: proceedsHighRaw || null,
  };

  const input = {
    companyId: field(form, "companyId"),
    offerType: field(form, "offerType"),
    securityType: field(form, "securityType"),
    offerName: field(form, "offerName"),
    priceLow: priceLowRaw ? Number(priceLowRaw) : undefined,
    priceHigh: priceHighRaw ? Number(priceHighRaw) : undefined,
    priceFixed: priceFixedRaw ? Number(priceFixedRaw) : undefined,
    priceCurrency: field(form, "priceCurrency").toUpperCase() || undefined,
    unitsOffered: unitsRaw ? Number(unitsRaw) : undefined,
    minApplicationUnits: minUnitsRaw ? Number(minUnitsRaw) : undefined,
    minApplicationValue: minValueRaw ? Number(minValueRaw) : undefined,
    expectedProceedsLow: proceedsLowRaw ? Number(proceedsLowRaw) : undefined,
    expectedProceedsHigh: proceedsHighRaw ? Number(proceedsHighRaw) : undefined,
    proceedsCurrency: field(form, "proceedsCurrency").toUpperCase() || undefined,
    postListingStatus: field(form, "postListingStatus") || undefined,
    documentId,
    sourcePage: Number(sourcePage),
    note: field(form, "note") || undefined,
    supersedesId: supersedesId || undefined,
    changedFields: supersedesId ? changedFields : undefined,
    correctionReason: supersedesId ? field(form, "correctionReason") : undefined,
  };

  const validation = validatePublicOfferInput(input);
  if (!validation.ok) return { error: `${validation.errors.join("; ")}.` };
  const value = validation.value;

  const admin = createAdminClient();
  if (!admin) return { error: "Server credentials are not configured." };

  const { data: savedId, error: rpcError } = await admin.rpc("record_public_offer", {
    actor_user: staff.userId,
    p_company_id: value.companyId,
    p_offer_type: value.offerType,
    p_security_type: value.securityType,
    p_offer_name: value.offerName,
    p_price_low: exact.priceLow,
    p_price_high: exact.priceHigh,
    p_price_fixed: exact.priceFixed,
    p_price_currency: value.priceCurrency,
    p_units_offered: exact.unitsOffered,
    p_min_application_units: exact.minApplicationUnits,
    p_min_application_value: exact.minApplicationValue,
    p_expected_proceeds_low: exact.expectedProceedsLow,
    p_expected_proceeds_high: exact.expectedProceedsHigh,
    p_proceeds_currency: value.proceedsCurrency,
    p_post_listing_status: value.postListingStatus,
    p_document_id: value.documentId,
    p_source_page: value.sourcePage,
    p_note: value.note,
    p_supersedes_id: value.supersedesId,
    p_changed_fields: value.supersedesId ? value.changedFields : null,
    p_correction_reason: value.supersedesId ? value.correctionReason : null,
  });
  if (rpcError) return { error: explain(rpcError, "The offer could not be saved.") };

  revalidatePath("/admin/public-offers");
  return {
    notice: "Recorded, and waiting for review. Nothing is published until someone approves it.",
    offerId: typeof savedId === "string" ? savedId : undefined,
  };
}

export async function reviewOffer(
  _prev: PublicOfferActionState,
  form: FormData,
): Promise<PublicOfferActionState> {
  const staff = await requireStaffRole(["financial_analyst"]);

  const offerId = field(form, "offerId");
  const decision = field(form, "decision");
  const reason = field(form, "reason");
  if (!UUID.test(offerId)) return { error: "Choose a public offer to review." };
  if (decision !== "approved" && decision !== "rejected") return { error: "Approve or reject it." };
  if (decision === "rejected" && !reason) return { error: "Say why it is being rejected." };

  const admin = createAdminClient();
  if (!admin) return { error: "Server credentials are not configured." };

  const { error } = await admin.rpc("review_public_offer", {
    target_id: offerId,
    actor_user: staff.userId,
    p_decision: decision,
    p_reason: reason || null,
  });
  if (error) return { error: explain(error, "The review could not be saved.") };

  revalidatePath("/admin/public-offers");
  revalidatePath("/companies/[slug]", "page");
  revalidatePath("/ipo");
  return {
    notice:
      decision === "approved"
        ? "Approved. It shows on the IPO tab once its published predicate is met."
        : "Rejected, with your reason kept beside it.",
  };
}

export async function withdrawOffer(
  _prev: PublicOfferActionState,
  form: FormData,
): Promise<PublicOfferActionState> {
  const staff = await requireStaffRole(["financial_analyst"]);

  const offerId = field(form, "offerId");
  const reason = field(form, "reason");
  if (!UUID.test(offerId)) return { error: "Choose a public offer to withdraw." };
  if (reason.length < 2) return { error: "Say why it is being withdrawn. The reason stays visible beside it." };
  if (reason.length > 500) return { error: "Keep the reason to 500 characters." };

  const admin = createAdminClient();
  if (!admin) return { error: "Server credentials are not configured." };

  const { error } = await admin.rpc("withdraw_public_offer", {
    target_id: offerId,
    actor_user: staff.userId,
    p_reason: reason,
  });
  if (error) return { error: explain(error, "The withdrawal could not be saved.") };

  revalidatePath("/admin/public-offers");
  revalidatePath("/companies/[slug]", "page");
  revalidatePath("/ipo");
  return { notice: "Withdrawn. Readers still see it, marked withdrawn, with your reason." };
}
