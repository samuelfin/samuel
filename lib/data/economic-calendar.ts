import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export interface PublicCalendarEvent {
  id: string;
  eventId: string;
  version: number;
  eventType: string;
  title: string;
  scheduledAt: string;
  eventStatus: "scheduled" | "cancelled";
  sourceTitle: string;
  sourceUri: string;
  sourcePage: number | null;
  sourceCheckedAt: string;
  notes: string | null;
  correctionReason: string | null;
  reviewSelfApproved: boolean;
}

export async function listPublicCalendarEvents(): Promise<PublicCalendarEvent[]> {
  const db = await createClient();
  const { data, error } = await db.from("reader_economic_calendar")
    .select("id,event_id,version,event_type,title,scheduled_at,event_status,source_title,source_uri,source_page,source_checked_at,notes,correction_reason,review_self_approved")
    .order("scheduled_at", { ascending: true }).limit(200);
  if (error) throw new Error(`Could not load public economic calendar: ${error.message}`);
  return data.map((row) => ({
    id: row.id, eventId: row.event_id, version: row.version, eventType: row.event_type,
    title: row.title, scheduledAt: row.scheduled_at, eventStatus: row.event_status,
    sourceTitle: row.source_title, sourceUri: row.source_uri, sourcePage: row.source_page,
    sourceCheckedAt: row.source_checked_at, notes: row.notes, correctionReason: row.correction_reason,
    reviewSelfApproved: row.review_self_approved,
  }));
}

export interface DeskCalendarEvent extends PublicCalendarEvent {
  reviewStatus: string;
  recordedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewSelfApproved: boolean;
}

export async function listCalendarDeskEvents(): Promise<DeskCalendarEvent[]> {
  const db = createAdminClient();
  if (!db) throw new Error("Server credentials are not configured for the calendar desk.");
  const { data, error } = await db.from("economic_calendar_events")
    .select("id,event_id,version,event_type,title,scheduled_at,event_status,source_title,source_uri,source_page,source_checked_at,notes,correction_reason,review_status,recorded_by,reviewed_by,reviewed_at,review_self_approved")
    .order("created_at", { ascending: false }).limit(300);
  if (error) throw new Error(`Could not load economic calendar desk: ${error.message}`);
  return data.map((row) => ({
    id: row.id, eventId: row.event_id, version: row.version, eventType: row.event_type,
    title: row.title, scheduledAt: row.scheduled_at, eventStatus: row.event_status,
    sourceTitle: row.source_title, sourceUri: row.source_uri, sourcePage: row.source_page,
    sourceCheckedAt: row.source_checked_at, notes: row.notes, correctionReason: row.correction_reason,
    reviewStatus: row.review_status, recordedBy: row.recorded_by, reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at, reviewSelfApproved: row.review_self_approved,
  }));
}

export interface CalendarAuditEntry {
  id: number;
  eventRowId: string;
  actorUser: string | null;
  action: string;
  reason: string | null;
  createdAt: string;
}

export async function listCalendarAudit(): Promise<CalendarAuditEntry[]> {
  const db = createAdminClient();
  if (!db) throw new Error("Server credentials are not configured for the calendar audit.");
  const { data, error } = await db.from("economic_calendar_audit")
    .select("id,event_row_id,actor_user,action,reason,created_at")
    .order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error(`Could not load economic calendar audit: ${error.message}`);
  return data.map((row) => ({ id: row.id, eventRowId: row.event_row_id, actorUser: row.actor_user, action: row.action, reason: row.reason, createdAt: row.created_at }));
}
