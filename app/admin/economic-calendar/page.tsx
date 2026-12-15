import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/auth/actions";
import { CalendarEntryForm, EventTypeLabel, ReviewCalendarEvent } from "@/components/admin/economic-calendar-desk";
import { requireStaffRole } from "@/lib/auth/staff";
import { listCalendarAudit, listCalendarDeskEvents, type DeskCalendarEvent } from "@/lib/data/economic-calendar";

export const metadata: Metadata = { title: "Economic calendar" };
function formatWat(iso: string | null) {
  return iso ? new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(iso)) : "—";
}

export default async function EconomicCalendarDesk({ searchParams }: { searchParams: Promise<{ correct?: string }> }) {
  const staff = await requireStaffRole(["analyst", "editor"]);
  const [{ correct }, events, audit] = await Promise.all([searchParams, listCalendarDeskEvents(), listCalendarAudit()]);
  const pending = events.filter((event) => event.reviewStatus === "pending");
  const target = correct ? events.find((event) => event.id === correct && event.reviewStatus === "approved") : undefined;
  const approved = events.filter((event) => event.reviewStatus === "approved" || event.reviewStatus === "superseded" || event.reviewStatus === "rejected");
  const row = (event: DeskCalendarEvent) => <article className="review-row" key={event.id}>
    <div className="review-row-main"><strong>{event.title}</strong><p><EventTypeLabel value={event.eventType} /> · {formatWat(event.scheduledAt)} · {event.eventStatus}</p>
      <p className="review-row-meta"><a href={event.sourceUri} rel="noopener noreferrer">{event.sourceTitle}{event.sourcePage ? `, page ${event.sourcePage}` : ""}</a> · source checked {formatWat(event.sourceCheckedAt)} · v{event.version}</p>
      {event.notes ? <p className="review-row-meta">{event.notes}</p> : null}
      {event.correctionReason ? <p className="review-row-meta">Correction: {event.correctionReason}</p> : null}
    </div><div className="review-row-actions"><span className="role-scope">{event.reviewStatus.toUpperCase()}</span>
      {event.reviewSelfApproved ? <span className="self-approved-flag">SELF-APPROVED</span> : null}
      {event.reviewStatus === "approved" ? <Link href={`/admin/economic-calendar?correct=${event.id}`}>Correct</Link> : null}
    </div>
    {event.reviewStatus === "pending" ? <ReviewCalendarEvent event={event} /> : null}
  </article>;
  return <main className="admin-shell">
    <aside className="admin-sidebar"><Link className="brand" href="/"><span className="brand-mark">S<span>•</span></span><span className="brand-copy"><strong>SAMUEL</strong><small>FINANCIAL INTELLIGENCE</small></span></Link>
      <div className="admin-context">SFI PLATFORM <span>DESK</span></div><div className="admin-nav-label">RESEARCH DESK</div>
      <Link className="admin-nav" href="/admin/announcements">Announcements</Link><Link className="admin-nav active" href="/admin/economic-calendar">Economic calendar</Link>
      <Link className="admin-nav" href="/admin/international">International data</Link>
      {staff.isPlatformAdmin ? <Link className="admin-nav" href="/admin">Administration</Link> : null}<Link className="admin-nav" href="/calendar">Public calendar</Link>
      <div className="admin-sidebar-foot"><span className="secure-indicator" /> STAFF SESSION ACTIVE<br /><small>Roles are checked on every action.</small></div>
    </aside>
    <section className="admin-main"><header className="admin-topbar"><div><span>Samuel Terminal</span><b>/</b><strong>Economic calendar</strong></div><div className="admin-user"><span className="admin-avatar">{staff.name.slice(0, 1).toUpperCase()}</span><span>{staff.name}</span><form action={signOut}><button>Sign out</button></form></div></header>
      <div className="admin-content"><div className="admin-title-row"><div><div className="admin-eyebrow">MANUAL ENTRY · PHASE 5</div><h1>Economic calendar<span>.</span></h1><p>Record MPC meetings, NBS releases and auctions from a published source. Nothing appears publicly before approval.</p></div><span className="admin-role-pill">{staff.roles.join(" · ").toUpperCase() || "PLATFORM ADMIN"}</span></div>
        <div className="admin-panels"><section className="admin-panel"><div className="admin-panel-heading"><div><span>{target ? "CORRECTION" : "ENTRY"}</span><h2>{target ? `New version: ${target.title}` : "Record an event"}</h2></div><span className="admin-count">PENDING REVIEW</span></div><CalendarEntryForm correcting={target} /></section>
          <section className="admin-panel"><div className="admin-panel-heading"><div><span>REVIEW QUEUE</span><h2>Pending entries</h2></div><span className="admin-count">{pending.length}</span></div>{pending.length ? <div className="review-list">{pending.map(row)}</div> : <p className="panel-note">No entries are waiting for review.</p>}</section></div>
        <section className="admin-panel audit-panel"><div className="admin-panel-heading"><div><span>RECORD</span><h2>Reviewed history</h2></div><span className="admin-count">{approved.length}</span></div>{approved.length ? <div className="review-list">{approved.map(row)}</div> : <p className="panel-note">No calendar entries have been reviewed yet.</p>}<p className="panel-note">Published entries are immutable. Record a correction as a new version; prior versions remain in the audit history.</p></section>
        <section className="admin-panel audit-panel"><div className="admin-panel-heading"><div><span>APPEND-ONLY</span><h2>Review audit</h2></div><span className="admin-count">{audit.length}</span></div>{audit.length ? <div className="review-list">{audit.map((entry) => <article className="review-row" key={entry.id}><div className="review-row-main"><strong>{events.find((event) => event.id === entry.eventRowId)?.title ?? "Calendar entry"}</strong><p>{entry.action} · {formatWat(entry.createdAt)} · actor {entry.actorUser ?? "account removed"}</p>{entry.reason ? <p className="review-row-meta">Reason: {entry.reason}</p> : null}</div></article>)}</div> : <p className="panel-note">No review actions have been recorded.</p>}</section>
        <footer className="admin-footer"><span>Samuel Terminal <b>·</b> Research desk</span><span>Role-gated access <i /></span></footer>
      </div>
    </section>
  </main>;
}
