import type { Metadata } from "next";
import { Notice, PageHeader, Panel } from "@/components/terminal/ui";
import { requireStaffRole } from "@/lib/auth/staff";
import { createClient } from "@/lib/supabase/server";
import { reviewAiBriefing } from "./actions";
import { AdminShell } from "@/components/admin/admin-shell";

export const metadata: Metadata = { title: "AI briefing review" };

interface BriefingDraft {
  id: string;
  run_id: string;
  title: string;
  body: string;
  status: string;
  sector_id: string | null;
  created_at: string;
}

interface BriefingCitation {
  run_id: string;
  source_title: string;
  page: number | null;
  period_start: string | null;
  period_end: string | null;
  source_uri: string | null;
}

export default async function AiBriefingReviewPage() {
  await requireStaffRole(["editor", "publisher"]);
  const db = await createClient();
  const { data, error } = await db.from("ai_briefing_drafts")
    .select("id,run_id,title,body,status,sector_id,created_at")
    .eq("status", "pending_review").order("created_at", { ascending: true }).limit(100);
  if (error) throw new Error("Could not load AI briefing drafts.");
  const drafts = (data ?? []) as BriefingDraft[];
  const { data: citations, error: citationError } = drafts.length
    ? await db.from("ai_citations").select("run_id,source_title,page,period_start,period_end,source_uri").in("run_id", drafts.map((draft) => draft.run_id))
    : { data: [], error: null };
  if (citationError) throw new Error("Could not load briefing citations.");
  const citationsByRun = new Map<string, BriefingCitation[]>();
  for (const citation of (citations ?? []) as BriefingCitation[]) {
    citationsByRun.set(citation.run_id, [...(citationsByRun.get(citation.run_id) ?? []), citation]);
  }

  return <AdminShell title="AI briefing review">
    <PageHeader code="AI / REVIEW" title="AI briefing review" description="AI-generated text remains a private draft until an editor or publisher records a decision." />
    <Panel title="Pending human review">
      {drafts.length === 0 ? <Notice tone="info">No AI briefing drafts are waiting for review.</Notice> : <div className="ai-draft-list">
        {drafts.map((draft) => <article className="ai-draft" key={draft.id}>
          <h3>{draft.title}</h3><p className="muted">Drafted {new Date(draft.created_at).toLocaleString()} · AI-generated{draft.sector_id ? ` · Sector storyline: ${draft.sector_id.replace(/_/g, " ")}` : ""}</p>
          <div className="ai-draft-body">{draft.body}</div>
          <h4>Supporting evidence</h4>
          <ul>{(citationsByRun.get(draft.run_id) ?? []).map((citation, index) => <li key={`${draft.run_id}-${index}`}>
            {citation.source_uri?.startsWith("https://") ? <a href={citation.source_uri} target="_blank" rel="noreferrer">{citation.source_title}</a> : citation.source_title}
            {citation.page ? ` · page ${citation.page}` : ""}{citation.period_end ? ` · through ${citation.period_end}` : ""}
          </li>)}</ul>
          <div className="admin-actions">
            <form action={reviewAiBriefing}><input type="hidden" name="draftId" value={draft.id} /><button className="btn btn-primary" name="decision" value="approved">Approve for editorial use</button></form>
            <form action={reviewAiBriefing}><input type="hidden" name="draftId" value={draft.id} /><button className="btn" name="decision" value="rejected">Reject</button></form>
          </div>
        </article>)}
      </div>}
    </Panel>
  </AdminShell>;
}
