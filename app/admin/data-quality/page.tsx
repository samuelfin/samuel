import Link from "next/link";
import { AdminShell } from "@/components/admin/admin-shell";
import { FreshnessBadge, FreshnessKey } from "@/components/public/freshness-badge";
import { requireStaffRole } from "@/lib/auth/staff";
import { INDICATORS } from "@/lib/catalog/indicators";
import { dashboardIndicators } from "@/lib/data/public";
import { licenceState, qualityAlerts } from "@/lib/data-quality";
import { formatAsOf } from "@/lib/format";
import { displayFigure, figureStatus, headlines, periodLabel, releaseWindow } from "@/lib/indicator-display";
import { PROVIDERS } from "@/lib/providers/registry";
import { createAdminClient } from "@/lib/supabase/admin";
import styles from "../releases/desk.module.css";

export const metadata = { title: "Data quality" };

const yes = (allowed: boolean) => allowed ? "Yes" : "No";
const DAYS = 30;

export default async function DataQuality() {
  const staff = await requireStaffRole([]);
  const db = createAdminClient();
  if (!db || !staff.isPlatformAdmin) throw new Error("Administrator access required");
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const since = new Date(now.getTime() - DAYS * 86400000).toISOString();
  const snapshot = await dashboardIndicators();
  const shown = snapshot.indicators.map(p => p.id);
  const count = { count: "exact", head: true } as const;
  const [providers, datasets, jobs, licences, checks, calendar, corrections, audit, reviews, documents, observations, domestic, international] = await Promise.all([
    db.from("data_providers").select("id,name").order("name"),
    db.from("datasets").select("id,provider_id,is_active"),
    db.from("ingestion_jobs").select("dataset_id,status,error_message,created_at,finished_at,records_quarantined").gte("created_at", since).order("created_at", { ascending: false }).limit(1000),
    db.from("data_licences").select("id,provider_id,product,status,valid_from,valid_to,raw_retention_days,allows_collection,allows_display,allows_export,allows_redistribution,allows_ai_processing").order("valid_to"),
    db.from("data_quality_checks").select("id,check_name,outcome,created_at,source_records(dataset_id,source_uri)").neq("outcome", "pass").gte("created_at", since).order("created_at", { ascending: false }).limit(50),
    db.from("economic_calendar_events").select("id,title,scheduled_at,source_uri").eq("review_status", "approved").eq("event_status", "scheduled").gte("scheduled_at", now.toISOString()).order("scheduled_at").limit(12),
    db.from("economic_observations").select("id,series_id,period_end,value::text,version,correction_reason,reviewed_at,review_status,prior:supersedes_id(value::text)").gt("version", 1).order("created_at", { ascending: false }).limit(20),
    db.from("audit_logs").select("id,actor_user_id,action,created_at").order("created_at", { ascending: false }).limit(20),
    shown.length ? db.from("economic_observations").select("id,reviewed_at,reviewed_by").in("id", shown) : Promise.resolve({ data: [], error: null }),
    db.from("documents").select("id", count).eq("review_status", "pending"),
    db.from("economic_observations").select("id", count).eq("review_status", "pending"),
    db.from("domestic_candidates").select("id,domestic_decisions!left(candidate_id)", count).is("domestic_decisions", null),
    db.from("international_queue").select("id", count),
  ]);
  const person = (id: string | null) => id ? "Staff " + id.slice(0, 8) : "System";

  const sources: Record<string, { error: unknown }> = {
    providers, datasets, "collection runs": jobs, licences, "quality checks": checks, calendar, corrections,
    "audit log": audit, "verification records": reviews, "document queue": documents, "observation queue": observations,
    "domestic queue": domestic, "international queue": international,
  };
  const unavailable = Object.entries(sources).filter(([, r]) => r.error).map(([name]) => name);

  const providerOf = new Map(datasets.data?.map(d => [d.id as string, d.provider_id as string]));
  const latestRun = new Map<string, NonNullable<typeof jobs.data>[number]>();
  for (const job of jobs.data ?? []) if (!latestRun.has(job.dataset_id)) latestRun.set(job.dataset_id, job);
  const runsFor = (provider: string) => (jobs.data ?? []).filter(j => providerOf.get(j.dataset_id) === provider);
  const succeeded = (provider: string) => runsFor(provider).find(j => j.status === "succeeded");

  const licenceRows = (licences.data ?? []).map(l => ({ ...l, state: licenceState(l, today) }));
  const indicators = headlines.map(id => {
    const series = INDICATORS.find(s => s.id === id)!;
    const item = snapshot.indicators.find(p => p.seriesId === id);
    const status = figureStatus(item, snapshot.checked, { failed: snapshot.unavailable.includes(id), held: snapshot.review.includes(id) });
    return { series, item, status, name: series.name, window: item && releaseWindow(item),
      review: reviews.data?.find(r => String(r.id) === String(item?.id)),
      licences: licenceRows.filter(l => l.provider_id === series.source) };
  });
  const queue = [
    { label: "Domestic figures", href: "/admin/releases", count: domestic.count },
    { label: "International figures", href: "/admin/international", count: international.count },
    { label: "Other economic observations", href: "/admin/international", count: observations.count },
    { label: "Documents", href: "/admin/documents", count: documents.count },
  ];
  const alerts = qualityAlerts({
    // A failed read is reported above; it must not be mistaken for missing data.
    indicators: indicators.filter(i => i.status !== "Temporarily unavailable"),
    jobs: [...latestRun].map(([dataset, job]) => ({ dataset, status: job.status })),
    licences: licenceRows.map(l => ({ name: l.product, state: l.state })),
    pending: queue.reduce((sum, q) => sum + (q.count ?? 0), 0),
    failedChecks: checks.data?.length ?? 0,
  });

  return <AdminShell title="Data quality"><div className={styles.desk}>
    <h1>Data quality and monitoring</h1>
    <p>Read-only. Checked {formatAsOf(now.toISOString())}. Collection, approval and licence changes stay in their own desks.</p>
    {(unavailable.length > 0 || snapshot.failed) && <p role="alert">Could not read: {[...unavailable, ...(snapshot.failed ? ["some indicators"] : [])].join(", ")}. Treat those sections as unknown, not as healthy.</p>}

    <section><h2>Alerts · {alerts.length}</h2>
      {!alerts.length && <p>{unavailable.length || snapshot.failed ? "No alerts in the sections that could be read." : "No alerts."}</p>}
      <ul>{alerts.map(a => <li key={a.level + a.text}><strong>{a.level === "high" ? "Act now" : a.level === "medium" ? "Check" : "Missing"}</strong> · <a href={a.href}>{a.text}</a></li>)}</ul>
    </section>

    <section id="indicators"><h2>Data health</h2>
      <table><thead><tr><th>Indicator</th><th>Status</th><th>Latest observation</th><th>Last collection</th><th>Last verification</th><th>Next release expected</th><th>Licence</th><th>Evidence</th></tr></thead>
        <tbody>{indicators.map(({ series, item, status, window, review, licences: rights }) => <tr key={series.id}>
          <td><Link href={"/economy/" + series.id}>{series.name}</Link><br />{PROVIDERS[series.source].shortName} · {series.frequency.replaceAll("_", " ")}<br /><small>{series.definition}</small></td>
          <td><FreshnessBadge status={status} /></td>
          <td>{item ? <>{displayFigure(item)}<br />{periodLabel(item)}</> : "None"}</td>
          <td>{succeeded(series.source)?.finished_at ? formatAsOf(succeeded(series.source)!.finished_at) : "None in " + DAYS + " days"}</td>
          <td>{review?.reviewed_at ? <>{formatAsOf(review.reviewed_at)}<br />{person(review.reviewed_by)}</> : "None"}</td>
          <td>{window ? <>{window.due}<br /><small>overdue from {window.late}</small></> : "Unknown until a figure is verified"}</td>
          <td>{rights.length ? [...new Set(rights.map(l => l.state))].join(", ") : "None recorded"}</td>
          <td>{item ? <a href={item.sourceUri} target="_blank" rel="noreferrer">Original ↗</a> : "None"}</td>
        </tr>)}</tbody></table>
      <p>Release dates are SFI’s monitoring windows, not publisher deadlines. Moveable holidays are not known in advance, so a rate may read “update due” after one.</p>
      <FreshnessKey />
    </section>

    <section id="providers"><h2>Provider health · last {DAYS} days</h2>
      <table><thead><tr><th>Provider</th><th>Active datasets</th><th>Succeeded</th><th>Failed or partial</th><th>Last run</th><th>Last problem</th></tr></thead>
        <tbody>{providers.data?.map(p => {
          const runs = runsFor(p.id);
          const problems = runs.filter(j => j.status === "failed" || j.status === "partially_succeeded");
          return <tr key={p.id}><td>{p.name}</td>
            <td>{datasets.data?.filter(d => d.provider_id === p.id && d.is_active).length ?? "Unknown"}</td>
            <td>{runs.filter(j => j.status === "succeeded").length}</td><td>{problems.length}</td>
            <td>{runs[0] ? formatAsOf(runs[0].created_at) + " · " + runs[0].status.replaceAll("_", " ") : "No runs"}</td>
            <td>{problems[0] ? (problems[0].error_message ?? problems[0].records_quarantined + " records quarantined").slice(0, 200) : "None"}</td></tr>;
        })}</tbody></table>
    </section>

    <section id="queue"><h2>Verification queue</h2>
      <table><thead><tr><th>Queue</th><th>Waiting</th></tr></thead>
        <tbody>{queue.map(q => <tr key={q.label}><td><Link href={q.href}>{q.label}</Link></td><td>{q.count ?? "Unknown"}</td></tr>)}</tbody></table>
    </section>

    <section id="discrepancies"><h2>Discrepancies · last {DAYS} days</h2>
      <p>Unusual values in a proposed figure are explained beside it in <Link href="/admin/releases">Domestic releases</Link>. A large move is investigated, never discarded automatically.</p>
      {!checks.error && !checks.data?.length && <p>No automated check has warned or failed.</p>}
      {checks.data?.map(c => {
        const source = Array.isArray(c.source_records) ? c.source_records[0] : c.source_records;
        return <p key={c.id}>{formatAsOf(c.created_at)} · {c.outcome} · {c.check_name.replaceAll("_", " ")}{source && " · " + source.dataset_id}
          {source?.source_uri?.startsWith("https://") && <> · <a href={source.source_uri} target="_blank" rel="noreferrer">Source ↗</a></>}</p>;
      })}
    </section>

    <section><h2>Release calendar</h2>
      {!calendar.error && !calendar.data?.length && <p>No approved upcoming releases. <Link href="/admin/economic-calendar">Add one from an official calendar →</Link></p>}
      {calendar.data?.map(e => <p key={e.id}>{formatAsOf(e.scheduled_at)} · <a href={e.source_uri} target="_blank" rel="noreferrer">{e.title} ↗</a></p>)}
    </section>

    <section id="licences"><h2>Licence management</h2>
      <p>Each permission is separate. One never implies another.</p>
      {!licences.error && !licences.data?.length && <p>No licences recorded.</p>}
      {licenceRows.length > 0 && <table><thead><tr><th>Provider and product</th><th>State</th><th>Expires</th><th>Collection</th><th>Storage</th><th>Display</th><th>Export</th><th>API redistribution</th><th>AI processing</th></tr></thead>
        <tbody>{licenceRows.map(l => <tr key={l.id}><td>{l.provider_id} · {l.product}</td><td>{l.state}</td><td>{l.valid_to ?? "Not recorded"}</td>
          <td>{yes(l.allows_collection)}</td><td>{l.raw_retention_days === null ? "No limit recorded" : l.raw_retention_days + " days"}</td><td>{yes(l.allows_display)}</td>
          <td>{yes(l.allows_export)}</td><td>{yes(l.allows_redistribution)}</td><td>{yes(l.allows_ai_processing)}</td></tr>)}</tbody></table>}
    </section>

    <section><h2>Correction history</h2>
      {!corrections.error && !corrections.data?.length && <p>No economic figure has been revised.</p>}
      {(corrections.data ?? []).map(c => {
        const prior = (Array.isArray(c.prior) ? c.prior[0] : c.prior) as { value: string } | null;
        return <p key={c.id}>{INDICATORS.find(s => s.id === c.series_id)?.name ?? c.series_id} · {c.period_end} · version {c.version} ({c.review_status}) · {prior?.value ?? "unknown"} → {c.value} · {c.correction_reason}</p>;
      })}
    </section>

    <section><h2>Audit trail</h2>
      {!audit.error && !audit.data?.length && <p>No recorded actions.</p>}
      {audit.data?.map(a => <p key={a.id}>{formatAsOf(a.created_at)} · {a.action} · {person(a.actor_user_id)}</p>)}
    </section>
  </div></AdminShell>;
}
