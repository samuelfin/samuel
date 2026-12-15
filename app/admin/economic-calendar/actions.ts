"use server";

import { revalidatePath } from "next/cache";
import { requireStaffRole } from "@/lib/auth/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { validateCalendarEvent } from "@/lib/economic-calendar/validation";

export interface CalendarActionState { error?: string; notice?: string; }
const EMPTY: CalendarActionState = {};
function field(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function recordCalendarEvent(_prev: CalendarActionState, form: FormData): Promise<CalendarActionState> {
  const staff = await requireStaffRole(["analyst", "editor"]);
  const validation = validateCalendarEvent({
    eventType: field(form, "eventType"), title: field(form, "title"), scheduledAt: field(form, "scheduledAt"),
    sourceTitle: field(form, "sourceTitle"), sourceUri: field(form, "sourceUri"), sourcePage: field(form, "sourcePage"),
    sourceCheckedAt: field(form, "sourceCheckedAt"), notes: field(form, "notes"), correctionReason: field(form, "correctionReason"),
  });
  if (!validation.ok) return { error: validation.error };
  const admin = createAdminClient();
  if (!admin) return { error: "Server credentials are not configured." };
  const supersedesId = field(form, "supersedesId") || null;
  const eventId = field(form, "eventId") || null;
  const eventStatus = field(form, "eventStatus") || "scheduled";
  if (eventStatus !== "scheduled" && eventStatus !== "cancelled") return { error: "Choose a valid event status." };
  const { error } = await admin.rpc("record_economic_calendar_event", {
    actor_user: staff.userId, p_event_type: field(form, "eventType"), p_title: field(form, "title"),
    p_scheduled_at: validation.scheduledAtIso, p_source_title: field(form, "sourceTitle"),
    p_source_uri: field(form, "sourceUri"), p_source_page: validation.sourcePage,
    p_source_checked_at: validation.sourceCheckedAtIso, p_notes: field(form, "notes") || null,
    p_event_id: eventId, p_supersedes_id: supersedesId, p_event_status: eventStatus,
    p_correction_reason: field(form, "correctionReason") || null,
  });
  if (error) {
    if (error.code === "42501") return { error: "You may not record economic calendar events." };
    if (["23514", "23505", "23503"].includes(error.code ?? "")) return { error: error.message };
    return { error: "The calendar entry could not be saved." };
  }
  revalidatePath("/admin/economic-calendar");
  revalidatePath("/calendar");
  revalidatePath("/");
  return { notice: "Saved as pending. It will not appear publicly until reviewed." };
}

export async function reviewCalendarEvent(_prev: CalendarActionState, form: FormData): Promise<CalendarActionState> {
  const staff = await requireStaffRole(["analyst", "editor"]);
  const eventId = field(form, "eventRowId");
  const decision = field(form, "decision");
  const reason = field(form, "reason");
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return { error: "Choose a pending calendar entry." };
  if (decision !== "approved" && decision !== "rejected") return { error: "Choose approve or reject." };
  if (decision === "rejected" && !reason) return { error: "Give a reason for rejecting this entry." };
  if (reason.length > 1000) return { error: "Keep the review reason under 1,000 characters." };
  const admin = createAdminClient();
  if (!admin) return { error: "Server credentials are not configured." };
  const { error } = await admin.rpc("review_economic_calendar_event", {
    actor_user: staff.userId, target_event: eventId, decision, reason: reason || null,
  });
  if (error) {
    if (error.code === "42501") return { error: "You may not review economic calendar events." };
    if (["23514", "23503"].includes(error.code ?? "")) return { error: error.message };
    return { error: "The calendar review could not be saved." };
  }
  revalidatePath("/admin/economic-calendar");
  revalidatePath("/calendar");
  revalidatePath("/");
  return { notice: decision === "approved" ? "Approved and visible on the public calendar." : "Rejected. The entry remains in the audit trail." };
}

export const emptyCalendarActionState = EMPTY;
