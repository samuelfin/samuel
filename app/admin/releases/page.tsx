import { AdminShell } from "@/components/admin/admin-shell";
import { requireStaffRole } from "@/lib/auth/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { INDICATORS, unitLabel } from "@/lib/catalog/indicators";
import { headlines } from "@/lib/indicator-display";
import { candidateWarnings } from "@/lib/data-quality";
import { reviewRelease } from "./actions";
import Link from "next/link";
import styles from "./desk.module.css";

const datasets = ["cbn.publications","nbs.publications","nuprc.publications","issuer_ir.documents","ngx.documents","opec.publications","eia.publications"];
const series = INDICATORS.filter(s => headlines.includes(s.id));
const terms = (s:typeof series[number]) => s.name + " · " + unitLabel(s.unit,s.magnitude);
const signals:Record<string,RegExp> = {
  cbn:/NFEM|monetary policy rate|\bMPR\b|external reserves/i,
  nbs:/headline inflation|food inflation|real GDP/i,
  nuprc:/crude oil/i,
};

export default async function Releases({searchParams}:{searchParams:Promise<{result?:string;source?:string}>}) {
  const staff = await requireStaffRole([]);
  const db = createAdminClient();
  if (!db || !staff.isPlatformAdmin) throw new Error("Administration unavailable");
  const {result,source} = await searchParams;
  const [registry, switches, jobs, sources, pending, decisions] = await Promise.all([
    db.from("datasets").select("id,provider_id,is_active,data_licences(status,allows_display,allows_collection,valid_from,valid_to)").in("id",datasets),
    db.from("platform_settings").select("key,value").like("key","collector.%"),
    db.from("ingestion_jobs").select("dataset_id,status,started_at,records_duplicate,records_accepted").in("dataset_id",datasets).order("started_at",{ascending:false}).limit(30),
    db.from("domestic_originals").select("id,document_id,source_uri,retrieved_at,title,provider_id").order("retrieved_at",{ascending:false}).limit(100),
    db.from("domestic_candidates").select("*,domestic_decisions!left(candidate_id),source_records(source_uri,retrieved_at)").is("domestic_decisions","null").order("created_at").limit(100),
    db.from("domestic_decisions").select("candidate_id,decision,reason,self_reviewed,created_at,domestic_candidates(series_id,period_end)").order("created_at",{ascending:false}).limit(12)
  ]);
  const selected = sources.data?.find(r => r.id===source);
  const provider = selected?.provider_id;
  const extraction = selected && await db.from("document_extractions").select("output").eq("document_id", selected.document_id)
    .eq("status","succeeded").order("created_at",{ascending:false}).limit(1).maybeSingle();
  const output = extraction?.data?.output;
  const pages: {page:number;text:string}[] = output?.pages ?? output?.rows?.map((r:string[],i:number)=>({page:i+1,text:r.join(" ")})) ?? [];
  const waiting = [...new Set((pending.data ?? []).map(c=>c.series_id as string))];
  // One query per series: a daily series must not crowd out a quarterly one.
  const history = await Promise.all(waiting.map(id => db.from("economic_observations")
    .select("series_id,period_start,period_end,value::text").eq("series_id",id).eq("review_status","approved")
    .order("period_end",{ascending:false}).limit(400)));
  const approved = history.flatMap(r => r.data ?? []) as {series_id:string;period_start:string;period_end:string;value:string}[];
  const today = new Date().toISOString().slice(0,10);
  return <AdminShell title="Source register"><div className={styles.desk}>
    <h1>Domestic releases</h1>
    <p>Collection requires the worker permission and an active collection licence. Display requires separate clearance.</p>
    {result==="blocked" && <p role="alert">No decision saved. Check permissions, dates, duplicate periods, source approval and the second reviewer setting.</p>}
    {result==="saved" && <p role="status">Review record saved.</p>}
    {[registry,switches,jobs,sources,pending,decisions,extraction,...history].some(r=>r?.error) && <p role="alert">Some records are unavailable. Check the database migration and access before continuing.</p>}
    <section><h2>Source permissions</h2>
      <table><thead><tr><th>Dataset</th><th>Collector switch</th><th>Linked licence</th><th>Display</th><th>Last run in recent history</th></tr></thead>
      <tbody>{registry.data?.map(row=>{
        const l=Array.isArray(row.data_licences)?row.data_licences[0]:row.data_licences;
        const active=l?.status==="active" && (!l.valid_from || l.valid_from<=today) && (!l.valid_to || l.valid_to>=today);
        const job=jobs.data?.find(j=>j.dataset_id===row.id);
        return <tr key={row.id}><td>{row.id}</td><td>{switches.data?.some(s=>s.key==="collector."+row.provider_id+".rights_approved" && s.value===true)?"On":"Off"}</td>
          <td>{active && l?.allows_collection?"Collection permitted":"Check rights"} · {l?.valid_to ?? "No expiry recorded"}</td>
          <td>{active && row.is_active && l?.allows_display?"Enabled":"Off"}</td>
          <td>{job ? job.status+" · "+job.started_at?.slice(0,16)+" UTC":"No recent run"}</td></tr>;
      })}</tbody></table>
      <details><summary>Last 30 collection runs</summary>{jobs.data?.map((j,i)=><p key={i}>{j.dataset_id} · {j.started_at} · {j.status} · {j.records_accepted} accepted · {j.records_duplicate} duplicates</p>)}</details>
    </section>
    <section><h2>Approved originals</h2><p>Choose a release to prepare a figure. <Link href="/admin/documents">Review incoming documents →</Link></p>
      {!sources.error && !sources.data?.length && <p>No approved collector releases yet.</p>}
      {sources.data?.map(r=><p key={r.id}><Link href={"/admin/releases?source="+r.id}>{r.title}</Link> · retrieved {r.retrieved_at.slice(0,10)}</p>)}
      {selected && <article><a href={selected.source_uri} target="_blank" rel="noreferrer">Check original release ↗</a>
        <details open><summary>Possible evidence · verify against original</summary>
          {pages.flatMap(p=>p.text.split("\n").filter(line=>signals[provider]?.test(line)).map(line=>({line,page:p.page}))).slice(0,24)
            .map((hit,i)=><p key={i}>Page or row {hit.page} · {hit.line.slice(0,450)}</p>)}
          {output?.truncated && <strong>Partial extraction. Check remaining pages.</strong>}
        </details>
        <form action={reviewRelease} key={selected.id}><input type="hidden" name="source" value={selected.id}/>
          <label>Series and scale<select name="series" required>{series.filter(s=>s.source===provider).map(s=><option key={s.id} value={s.id}>{terms(s)}</option>)}</select></label>
          <label>Reported value<input name="reported" required inputMode="decimal" /></label>
          <label>Page or CSV row<input name="page" type="number" min="1" required/></label>
          <label>Period start<input name="start" type="date" required/></label>
          <label>Period end<input name="end" type="date" required/></label>
          <label>Published in WAT<input name="released" type="datetime-local" required/></label>
          <button name="decision" value="propose">Submit for verification</button>
        </form></article>}
    </section>
    <section><h2>Awaiting verification</h2>{!pending.error && !pending.data?.length && <p>No figures waiting.</p>}
      {pending.data?.map(c=>{
        const s=series.find(row=>row.id===c.series_id);
        const warnings = candidateWarnings({series:c.series_id,start:c.period_start,end:c.period_end,reported:c.reported},
          approved.filter(p=>p.series_id===c.series_id).map(p=>({start:p.period_start,end:p.period_end,value:p.value})));
        return s && <article key={c.id}><h3>{terms(s)} · {c.reported}</h3><p>{s.definition} {s.caveat}</p>
          <p>{c.period_start} – {c.period_end} · published {c.released} · retrieved {c.source_records?.retrieved_at}</p>
          <a href={c.source_records?.source_uri} target="_blank" rel="noreferrer">Original · page or row {c.page_number} ↗</a>
          {warnings.map(w=><p role="alert" key={w}><strong>Investigate before approving.</strong> {w}</p>)}
          {staff.userId===c.submitted_by && <strong> · Self-review will be recorded</strong>}
          <form action={reviewRelease}><input type="hidden" name="id" value={c.id}/>
            <label>Evidence checked or correction reason<input name="reason" minLength={3} maxLength={1000} required/></label>
            <button name="decision" value="reject">Reject</button><button name="decision" value="approve">Verify and publish</button>
          </form></article>;
      })}
    </section>
    <section><h2>Recent decisions</h2>{decisions.data?.map(d=><p key={d.candidate_id}>{d.created_at.slice(0,10)} · {(Array.isArray(d.domestic_candidates)?d.domestic_candidates[0]:d.domestic_candidates)?.series_id} · {d.decision} {d.self_reviewed && "· Self-review"} · {d.reason}</p>)}</section>
  </div></AdminShell>;
}
