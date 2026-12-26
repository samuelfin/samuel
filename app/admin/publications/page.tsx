import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AdminShell } from "@/components/admin/admin-shell";
import { Panel, PageHeader, Notice } from "@/components/terminal/ui";
import { requireStaffRole } from "@/lib/auth/staff";
import { readAll } from "@/lib/data/read-all";
import { createAdminClient } from "@/lib/supabase/admin";

type Statement = { company_id:string; name:string; id:string|null; period_end:string|null; period_type:string; statement_type:string; reason:string };
type Draft = { id:string; revision:string; title:string; blocker:string|null };
const years = ["2021","2022","2023","2024","2025"];

export default async function Publications({searchParams}:{searchParams:Promise<{result?:string}>}) {
  await requireStaffRole(["analyst","editor"]);
  const db = createAdminClient();
  if (!db) throw new Error("Publication access unavailable");
  const [reports, drafts, articles, news, documents] = await Promise.all([
    readAll<Statement>((from,to)=>db.from("statement_release_queue").select("*",{count:"exact"})
      .order("name").order("company_id").order("period_end",{ascending:false}).order("id").range(from,to)),
    readAll<Draft>((from,to)=>db.from("draft_release_queue").select("*",{count:"exact"}).order("updated_at").order("id").range(from,to)),
    db.from("editorial_items").select("id",{count:"exact",head:true}).eq("status","published"),
    db.from("announcements").select("id",{count:"exact",head:true}).eq("status","published"),
    db.from("documents").select("id",{count:"exact",head:true}).eq("review_status","pending"),
  ]);
  if ([reports,drafts,articles,news,documents].some(r=>r.error))
    throw new Error("Could not read the publication inventory. Check database migrations.");
  const rows = reports.data;
  const groups = new Map<string,Statement[]>();
  for (const row of rows) {
    if (!groups.has(row.company_id)) groups.set(row.company_id,[]);
    groups.get(row.company_id)!.push(row);
  }
  const queue = drafts.data;
  const ready = queue.filter(d=>!d.blocker).slice(0,50);
  const snapshot = Object.fromEntries(ready.map(d=>[d.id,d.revision]));
  async function release(form:FormData) {
    "use server";
    const actor = await requireStaffRole(["analyst","editor"]);
    const admin = createAdminClient();
    if (!admin || form.get("confirm")!=="reviewed" || !Object.keys(snapshot).length)
      throw new Error("Confirm your review first.");
    const {error} = await admin.rpc("release_reviewed_drafts",{actor:actor.userId,revisions:snapshot});
    if (!error) for (const path of ["/","/news","/research","/admin/editorial","/admin/publications"]) revalidatePath(path);
    redirect("/admin/publications?result="+(error?"check":"sent"));
  }
  const {result}=await searchParams;
  return <AdminShell title="Publication centre">
    <PageHeader code="ADMIN / PUBLICATIONS" title="Publication centre" description="Review editorial drafts and check which financial statements visitors can read."/>
    <Panel title="Publication register">
      <p><Link href="/admin/editorial">{articles.count} published articles and programmes</Link> · <Link href="/admin/announcements">{news.count} published announcements</Link> · <Link href="/admin/documents">{documents.count} documents pending review</Link></p>
      <p><Link href="/admin/newsroom">Intelligence radar</Link> · <Link href="/admin/ai-briefings">Review AI briefings</Link></p>
    </Panel>
    <Panel title={queue.length+" editorial drafts"}>
      {result==="check" && <Notice tone="caution">Release could not be confirmed. Check the register and review again.</Notice>}
      {result==="sent" && <Notice>Batch submitted. See the editorial register for publication history.</Notice>}
      {!queue.length && <p>No drafts yet. <Link href="/admin/editorial">Write an article</Link></p>}
      {queue.map(d=><p key={d.id}><Link href={"/admin/editorial?edit="+d.id}>{d.title}</Link> · {d.blocker ?? (ready.includes(d)?"In this batch":"Next batch")}</p>)}
      {ready.length>0 && <form action={release} className="admin-form">
        <label><input type="checkbox" required name="confirm" value="reviewed"/> I reviewed the full text and sources of all {ready.length} items marked “In this batch” and approve their public release.</label>
        <button className="btn btn-primary">Publish all eligible drafts in this batch ({ready.length})</button>
      </form>}
    </Panel>
    <Panel title={rows.filter(r=>r.reason==="Public").length+" of "+rows.filter(r=>r.id).length+" financial statements public"}>
      <p>Approved statements appear automatically when display conditions are met. <Link href="/admin/financials">Open financial entry</Link></p>
      {[...groups].map(([id,items])=>{
        const gaps=years.filter(y=>!items.some(i=>i.period_type==="FY" && i.period_end?.startsWith(y)));
        return <details key={id}><summary>{items[0].name} · {items.filter(i=>i.reason==="Public").length} public · {gaps.length?"Missing FY records "+gaps.join(", "):"FY2021–25 on file"}</summary>
          {items.map(i=><p key={i.id??id}>{i.period_end} {i.statement_type?.replaceAll("_"," ")} · {i.reason}</p>)}
        </details>;
      })}
    </Panel>
  </AdminShell>;
}
