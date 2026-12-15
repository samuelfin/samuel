import { listPublicCalendarEvents } from "@/lib/data/economic-calendar";
import { CALENDAR_EVENT_LABELS, type CalendarEventType } from "@/lib/economic-calendar/validation";

export const metadata = { title: "Economic calendar | Samuel Financial Intelligence", description: "Source-linked Nigerian economic events and release dates." };

function formatWat(value: string) {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "full", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(value));
}

export default async function EconomicCalendarPage() {
  const events = await listPublicCalendarEvents().catch(() => null);
  return <section className="pub-card pub-calendar-page">
    <p className="pub-eyebrow">MACRO EVENTS · MANUALLY MAINTAINED</p>
    <h1>Economic calendar</h1>
    <p>Scheduled events and release dates are shown with their sources. Dates may change; check the linked publisher for the latest notice.</p>
    {events === null ? <p>Economic calendar is temporarily unavailable.</p> : events.length === 0 ? <p>No approved calendar events yet.</p> : <div className="pub-calendar-list">{events.map((event) => <article key={event.id} className="pub-calendar-event">
      <div><small>{CALENDAR_EVENT_LABELS[event.eventType as CalendarEventType] ?? "Economic event"}</small><h2>{event.title}</h2><p>{formatWat(event.scheduledAt)} WAT{event.eventStatus === "cancelled" ? " · Cancelled" : ""}</p>
        {event.notes ? <p>{event.notes}</p> : null}{event.correctionReason ? <p>Updated: {event.correctionReason}</p> : null}</div>
      <p><a href={event.sourceUri} rel="noopener noreferrer">{event.sourceTitle}{event.sourcePage ? `, page ${event.sourcePage}` : ""}</a><br /><small>Source checked {formatWat(event.sourceCheckedAt)} · version {event.version}{event.reviewSelfApproved ? " · self-approved" : ""}</small></p>
    </article>)}</div>}
    <p className="panel-note">This calendar records published schedules; it does not forecast dates or report economic results.</p>
  </section>;
}
