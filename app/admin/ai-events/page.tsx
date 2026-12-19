import type { Metadata } from "next";
import { Notice, PageHeader, Panel, PanelGrid } from "@/components/terminal/ui";
import { requireStaffRole } from "@/lib/auth/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { recordAiEvent, recordAiExposure, reviewAiEvent, reviewAiExposure } from "./actions";
import { AdminShell } from "@/components/admin/admin-shell";

export const metadata: Metadata = { title: "AI event-impact desk" };

interface EventRow { id: string; title: string; summary: string; event_type: string; region: string | null; occurred_at: string | null; }
interface ExposureRow { id: string; explanation: string; exposure_basis: string; source_page: number | null; event_id: string; company_id: string; events: { title: string }[] | null; companies: { name: string }[] | null; }
interface CompanyRow { id: string; name: string; }
interface SourceRow { id: string; document_id: string; retrieved_at: string; documents: { title: string; source_uri: string | null; review_status: string } | null; datasets: { is_active: boolean; data_licences: { status: string; allows_display: boolean; valid_from: string | null; valid_to: string | null } | null } | null; }

export default async function AiEventDeskPage() {
  await requireStaffRole(["analyst", "editor"]);
  const db = await createClient();
  const adminDb = createAdminClient();
  const [{ data: pendingEvents, error: eventError }, { data: pendingExposures, error: exposureError }, { data: approvedEvents }, { data: companies }] = await Promise.all([
    db.from("events").select("id,title,summary,event_type,region,occurred_at").eq("review_status", "pending").order("created_at", { ascending: true }),
    db.from("company_event_exposures").select("id,explanation,exposure_basis,source_page,event_id,company_id,events(title),companies(name)").eq("review_status", "pending").order("created_at", { ascending: true }),
    db.from("events").select("id,title").eq("review_status", "approved").order("created_at", { ascending: false }).limit(100),
    db.from("companies").select("id,name").eq("review_status", "approved").order("name").limit(500),
  ]);
  if (eventError || exposureError) throw new Error("Could not load the AI event desk.");
  if (!adminDb) throw new Error("Server data access is required to select source records.");
  const { data: sourceRows, error: sourceError } = await adminDb.from("source_records")
    .select("id,document_id,retrieved_at,documents!inner(title,source_uri,review_status),datasets!inner(is_active,data_licences!inner(status,allows_display,valid_from,valid_to))")
    .not("document_id", "is", null).eq("documents.review_status", "approved").eq("datasets.is_active", true)
    .eq("datasets.data_licences.status", "active").eq("datasets.data_licences.allows_display", true).limit(500);
  if (sourceError) throw new Error("Could not load display-licensed source records.");
  const today = new Date().toISOString().slice(0, 10);
  const sources = ((sourceRows ?? []) as unknown as SourceRow[]).filter((row) =>
    row.documents?.review_status === "approved" && row.datasets?.is_active && row.datasets.data_licences?.status === "active"
    && row.datasets.data_licences.allows_display
    && (!row.datasets.data_licences.valid_from || row.datasets.data_licences.valid_from <= today)
    && (!row.datasets.data_licences.valid_to || row.datasets.data_licences.valid_to >= today),
  );
  const events = (approvedEvents ?? []) as Array<{ id: string; title: string }>;
  const companyRows = (companies ?? []) as CompanyRow[];

  return <AdminShell title="Event-impact desk">
    <PageHeader code="ADMIN / AI" title="Event-impact desk" description="Record events and evidence-backed exposure tags. Each row begins pending and requires human review before readers can see it." />
    <PanelGrid>
      <Panel title="Record event" span={6}>
        {sources.length === 0 ? <Notice tone="caution">No approved, display-licensed document sources are available.</Notice> : <form action={recordAiEvent} className="admin-form">
          <label>Event title<input name="title" required maxLength={240} /></label>
          <label>Type<select name="eventType"><option value="policy">Policy</option><option value="project">Project</option><option value="macro">Macro</option><option value="regulatory">Regulatory</option><option value="other">Other</option></select></label>
          <label>Summary<textarea name="summary" required maxLength={3000} rows={3} /></label>
          <label>Region, if stated<input name="region" maxLength={120} /></label>
          <label>Event date, if stated<input name="occurredAt" type="date" /></label>
          <label>Evidence source<select name="sourceRecordId" required>{sources.map((source) => <option key={source.id} value={source.id}>{source.documents?.title ?? source.document_id} · retrieved {new Date(source.retrieved_at).toLocaleDateString()}</option>)}</select></label>
          <button className="btn btn-primary" type="submit">Save as pending</button>
        </form>}
      </Panel>
      <Panel title="Tag company exposure" span={6}>
        {!events.length || !companyRows.length || !sources.length ? <Notice tone="info">An approved event, approved company and display-licensed source are needed before an exposure can be recorded.</Notice> : <form action={recordAiExposure} className="admin-form">
          <label>Approved event<select name="eventId" required>{events.map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}</select></label>
          <label>Company<select name="companyId" required>{companyRows.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select></label>
          <label>Exposure basis<select name="basis"><option value="direct">Direct</option><option value="sector">Sector</option><option value="region">Region</option></select></label>
          <label>Sourced explanation<textarea name="explanation" required maxLength={2000} rows={3} /></label>
          <label>Evidence source<select name="sourceRecordId" required>{sources.map((source) => <option key={source.id} value={source.id}>{source.documents?.title ?? source.document_id}</option>)}</select></label>
          <label>Source page, if applicable<input name="sourcePage" inputMode="numeric" pattern="[0-9]*" /></label>
          <button className="btn btn-primary" type="submit">Save as pending</button>
        </form>}
      </Panel>
      <Panel title="Pending event review" span={12}>
        {!(pendingEvents as EventRow[] | null)?.length ? <Notice tone="info">No events are waiting for review.</Notice> : <div className="ai-draft-list">{(pendingEvents as EventRow[]).map((event) => <article className="ai-draft" key={event.id}>
          <h3>{event.title}</h3><p>{event.summary}</p><p className="muted">{event.event_type}{event.region ? ` · ${event.region}` : ""}{event.occurred_at ? ` · ${event.occurred_at}` : ""}</p>
          <div className="admin-actions"><form action={reviewAiEvent}><input type="hidden" name="eventId" value={event.id} /><button className="btn btn-primary" name="decision" value="approved">Approve event</button></form><form action={reviewAiEvent}><input type="hidden" name="eventId" value={event.id} /><button className="btn" name="decision" value="rejected">Reject</button></form></div>
        </article>)}</div>}
      </Panel>
      <Panel title="Pending exposure review" span={12}>
        {!(pendingExposures as ExposureRow[] | null)?.length ? <Notice tone="info">No company exposures are waiting for review.</Notice> : <div className="ai-draft-list">{(pendingExposures as ExposureRow[]).map((exposure) => <article className="ai-draft" key={exposure.id}>
          <h3>{exposure.companies?.[0]?.name ?? "Company"} · {exposure.events?.[0]?.title ?? "Event"}</h3><p>{exposure.explanation}</p><p className="muted">Basis: {exposure.exposure_basis}{exposure.source_page ? ` · page ${exposure.source_page}` : ""}</p>
          <div className="admin-actions"><form action={reviewAiExposure}><input type="hidden" name="exposureId" value={exposure.id} /><button className="btn btn-primary" name="decision" value="approved">Approve exposure</button></form><form action={reviewAiExposure}><input type="hidden" name="exposureId" value={exposure.id} /><button className="btn" name="decision" value="rejected">Reject</button></form></div>
        </article>)}</div>}
      </Panel>
    </PanelGrid>
  </AdminShell>;
}
