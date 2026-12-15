"use client";

import { useActionState } from "react";
import { emptyCalendarActionState, recordCalendarEvent, reviewCalendarEvent, type CalendarActionState } from "@/app/admin/economic-calendar/actions";
import { CALENDAR_EVENT_LABELS, CALENDAR_EVENT_TYPES, type CalendarEventType } from "@/lib/economic-calendar/validation";
import type { DeskCalendarEvent } from "@/lib/data/economic-calendar";

function Message({ state }: { state: CalendarActionState }) {
  if (state.error) return <p className="auth-message" role="alert">{state.error}</p>;
  if (state.notice) return <p className="auth-message" role="status">{state.notice}</p>;
  return null;
}

function localDate(iso: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

export function CalendarEntryForm({ correcting }: { correcting?: DeskCalendarEvent }) {
  const [state, action, pending] = useActionState(recordCalendarEvent, emptyCalendarActionState);
  return <form className="auth-form" action={action}>
    <Message state={state} />
    {correcting ? <>
      <input type="hidden" name="eventId" value={correcting.eventId} />
      <input type="hidden" name="supersedesId" value={correcting.id} />
      <label>Change reason<input name="correctionReason" required maxLength={1000} /></label>
    </> : null}
    <label>Event type<select name="eventType" required defaultValue={correcting?.eventType ?? "mpc"}>{CALENDAR_EVENT_TYPES.map((type) => <option key={type} value={type}>{CALENDAR_EVENT_LABELS[type]}</option>)}</select></label>
    <label>Title<input name="title" required maxLength={240} defaultValue={correcting?.title ?? ""} /></label>
    <label>Scheduled date and time (WAT)<input name="scheduledAt" type="datetime-local" required defaultValue={correcting ? localDate(correcting.scheduledAt) : ""} /></label>
    <label>Status<select name="eventStatus" defaultValue="scheduled"><option value="scheduled">Scheduled</option><option value="cancelled">Cancelled</option></select></label>
    <label>Source title<input name="sourceTitle" required maxLength={240} defaultValue={correcting?.sourceTitle ?? ""} /></label>
    <label>Source URL<input name="sourceUri" type="url" required defaultValue={correcting?.sourceUri ?? ""} /></label>
    <label>Source page <small>Optional</small><input name="sourcePage" type="number" min="1" max="99999" defaultValue={correcting?.sourcePage ?? ""} /></label>
    <label>Source checked at (WAT)<input name="sourceCheckedAt" type="datetime-local" required defaultValue={correcting ? localDate(correcting.sourceCheckedAt) : ""} /></label>
    <label>Notes <small>Optional, factual context only</small><textarea name="notes" maxLength={2000} rows={3} defaultValue={correcting?.notes ?? ""} /></label>
    <button className="auth-submit" disabled={pending}>{pending ? "Saving…" : correcting ? "Record new version" : "Record pending event"}<span>→</span></button>
    <p className="panel-note">Every entry needs a source and a check time. New entries are pending until a staff member reviews them.</p>
  </form>;
}

export function ReviewCalendarEvent({ event }: { event: DeskCalendarEvent }) {
  const [state, action, pending] = useActionState(reviewCalendarEvent, emptyCalendarActionState);
  return <form action={action} className="review-row-actions">
    <input type="hidden" name="eventRowId" value={event.id} />
    <label className="sr-only" htmlFor={`calendar-reason-${event.id}`}>Reason if rejected</label>
    <input id={`calendar-reason-${event.id}`} name="reason" placeholder="Reason if rejecting" />
    <button name="decision" value="approved" disabled={pending}>Approve</button>
    <button name="decision" value="rejected" disabled={pending}>Reject</button>
    <Message state={state} />
  </form>;
}

export function EventTypeLabel({ value }: { value: string }) {
  return CALENDAR_EVENT_LABELS[value as CalendarEventType] ?? value;
}
