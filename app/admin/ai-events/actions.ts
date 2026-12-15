"use server";

import { revalidatePath } from "next/cache";
import { requireStaffRole } from "@/lib/auth/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

function uuid(value: FormDataEntryValue | null): string {
  if (typeof value !== "string" || !/^[0-9a-f-]{36}$/i.test(value)) throw new Error("Choose a valid source or record.");
  return value;
}

async function sourceDocumentId(sourceRecordId: string): Promise<string> {
  const adminDb = createAdminClient();
  if (!adminDb) throw new Error("Server data access is not configured.");
  const { data, error } = await adminDb.from("source_records").select("document_id").eq("id", sourceRecordId).single();
  if (error || !data?.document_id) throw new Error("Choose a source record linked to a document.");
  return data.document_id;
}

export async function recordAiEvent(formData: FormData): Promise<void> {
  const actor = await requireStaffRole(["analyst", "editor"]);
  const title = String(formData.get("title") ?? "").trim();
  const summary = String(formData.get("summary") ?? "").trim();
  const eventType = formData.get("eventType");
  const regionValue = String(formData.get("region") ?? "").trim();
  const dateValue = String(formData.get("occurredAt") ?? "").trim();
  const sourceRecordId = uuid(formData.get("sourceRecordId"));
  if (title.length < 1 || title.length > 240 || summary.length < 1 || summary.length > 3000) throw new Error("Enter an event title and summary within the stated limits.");
  if (eventType !== "policy" && eventType !== "project" && eventType !== "macro" && eventType !== "regulatory" && eventType !== "other") throw new Error("Choose a valid event type.");
  if (regionValue.length > 120 || (dateValue && !/^\d{4}-\d{2}-\d{2}$/.test(dateValue))) throw new Error("Check the region and event date.");
  const documentId = await sourceDocumentId(sourceRecordId);
  const db = await createClient();
  const { error } = await db.from("events").insert({
    title, summary, event_type: eventType, region: regionValue || null,
    occurred_at: dateValue || null, source_record_id: sourceRecordId, document_id: documentId,
    created_by: actor.userId, review_status: "pending",
  });
  if (error) throw new Error("Could not record the event. Check that its cited source is approved and displayable.");
  revalidatePath("/admin/ai-events");
}

export async function recordAiExposure(formData: FormData): Promise<void> {
  const actor = await requireStaffRole(["analyst", "editor"]);
  const eventId = uuid(formData.get("eventId"));
  const companyId = uuid(formData.get("companyId"));
  const sourceRecordId = uuid(formData.get("sourceRecordId"));
  const explanation = String(formData.get("explanation") ?? "").trim();
  const basis = formData.get("basis");
  const pageText = String(formData.get("sourcePage") ?? "").trim();
  const page = pageText ? Number(pageText) : null;
  if (explanation.length < 1 || explanation.length > 2000) throw new Error("Enter a concise, sourced exposure explanation.");
  if (basis !== "direct" && basis !== "sector" && basis !== "region") throw new Error("Choose a valid exposure basis.");
  if (page !== null && (!Number.isInteger(page) || page < 1)) throw new Error("Enter a valid source page.");
  const documentId = await sourceDocumentId(sourceRecordId);
  const db = await createClient();
  const { error } = await db.from("company_event_exposures").insert({
    event_id: eventId, company_id: companyId, source_record_id: sourceRecordId, document_id: documentId,
    exposure_basis: basis, explanation, source_page: page, created_by: actor.userId, review_status: "pending",
  });
  if (error) throw new Error("Could not record the exposure. It needs an approved event, company and displayable source.");
  revalidatePath("/admin/ai-events");
}

export async function reviewAiEvent(formData: FormData): Promise<void> {
  await requireStaffRole(["editor"]);
  await review(formData, "review_ai_event", "eventId");
}

export async function reviewAiExposure(formData: FormData): Promise<void> {
  await requireStaffRole(["analyst", "editor"]);
  await review(formData, "review_ai_event_exposure", "exposureId");
}

async function review(formData: FormData, procedure: "review_ai_event" | "review_ai_event_exposure", idField: string): Promise<void> {
  const targetId = uuid(formData.get(idField));
  const decision = formData.get("decision");
  if (decision !== "approved" && decision !== "rejected") throw new Error("Choose approve or reject.");
  const db = await createClient();
  const { error } = await db.rpc(procedure, { target_id: targetId, decision });
  if (error) throw new Error("Could not save the review decision.");
  revalidatePath("/admin/ai-events");
  revalidatePath("/terminal/ai/events");
}
