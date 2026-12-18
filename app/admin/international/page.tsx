import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaffRole } from "@/lib/auth/staff";
import { createAdminClient } from "@/lib/supabase/admin";

import { reviewDraft } from "./review-draft";

const path = "/admin/international";

const revisionDate = "2026-12-03";
const deskFields = "id,series_id,name,reported,unit,magnitude,period_start,period_end,retrieved_at,source_uri,value_reviewed_at,value_reason,can_review_value";

async function confirmEiaDates(form: FormData) {
  "use server";
  const staff = await requireStaffRole(["analyst", "editor"]);
  const admin = createAdminClient();
  const ids = form.getAll("candidate").map(String);
  if (!admin || form.get("decision") !== "confirm-eia" || !ids.length || ids.length > 16 ||
      new Set(ids).size !== ids.length || ids.some(id => !/^[a-f0-9-]{36}$/i.test(id))) redirect(path + "?result=invalid");
  const { data } = await admin.from("international_review_desk").select(deskFields).in("id", ids);
  if (!data || data.length !== ids.length) redirect(path + "?result=correction-failed");
  const verified = data.map(row => ({ row, reason: reviewDraft(row) }));
  if (verified.some(({row, reason}) => !row.value_reviewed_at || !row.series_id.startsWith("eia-nga-") || !reason))
    redirect(path + "?result=invalid");
  // Each review is independently audited. A retry only shows outstanding records.
  const results = await Promise.allSettled(verified.map(({row,reason}) => admin.rpc("review_international", {
    p_actor: staff.userId, p_id: row.id, p_decision: "approve", p_release: revisionDate, p_reason: reason,
  })));
  revalidatePath(path);
  revalidatePath("/economy");
  revalidatePath("/terminal/economy");
  redirect(path + (results.every(r => r.status === "fulfilled" && !r.value.error) ? "?result=corrected" : "?result=correction-failed"));
}

async function approveCorrections(form: FormData) {
  "use server";
  const staff = await requireStaffRole(["analyst", "editor"]);
  const admin = createAdminClient();
  const ids = form.getAll("correction").map(String);
  if (!admin || form.get("decision") !== "approve-corrections" || !ids.length || ids.length > 24)
    redirect(path + "?result=invalid");
  const { data, error } = await admin.rpc("approve_international_corrections", {
    p_actor: staff.userId, p_series: String(form.get("series")), p_ids: ids,
  });
  if (error || data !== ids.length) redirect(path + "?result=correction-failed");
  revalidatePath(path);
  revalidatePath("/economy");
  revalidatePath("/terminal/economy");
  redirect(path + "?result=corrected");
}

async function review(form: FormData) {
  "use server";
  const staff = await requireStaffRole(["analyst", "editor"]);
  const admin = createAdminClient();
  const decision = form.get("decision");
  const reason = String(form.get("reason") ?? "").trim();
  const release = String(form.get("release") ?? "");
  const valueOnly = decision === "value-only";
  if (!admin || !reason || reason.length > 500 || !["approve", "reject", "value-only"].includes(String(decision))
      || (valueOnly && release)
      || (decision === "approve" && !release)) redirect(path + "?result=invalid");

  const { error } = valueOnly ? await admin.rpc("approve_international_value", {
    p_actor: staff.userId, p_id: form.get("candidate"), p_reason: reason,
  }) : await admin.rpc("review_international", {
    p_actor: staff.userId, p_id: form.get("candidate"), p_decision: decision,
    p_reason: reason, p_release: decision === "approve" ? release : null,
  });
  if (error) redirect(path + "?result=failed");
  revalidatePath(path);
  revalidatePath("/economy");
  redirect(path + (valueOnly ? "?result=value" : "?result=done"));
}

export default async function InternationalDesk({ searchParams }: {
  searchParams: Promise<{ result?: string }>;
}) {
  await requireStaffRole(["analyst", "editor"]);
  const admin = createAdminClient();
  const { result } = await searchParams;
  const fixes = await admin?.from("international_correction_queue")
    .select("id,series_id,period_start,original_date,original_note,release_date,note,evidence")
    .order("period_start");
  const queue = await admin?.from("international_review_desk")
    .select(deskFields)
    .order("value_reviewed_at", { ascending: true, nullsFirst: true })
    .order("series_id").order("period_start", { ascending: false }).limit(100);
  const confirmed = queue?.data?.filter(row => row.value_reviewed_at && row.series_id.startsWith("eia-nga-") && reviewDraft(row)) ?? [];
  return <main className="admin-main">
    <div className="admin-content">
      <Link href="/admin/economic-calendar">← Economic calendar</Link>
      <h1>International data review</h1>
      <p>Check the value, period and units against the provider’s data. Record your evidence in the review reason.</p>
      {result && <p role="status">{result === "corrected" ? "Corrections saved. The new versions are now available on the Economy page." :
        result === "correction-failed" ? "Could not confirm the corrections. Refresh and check the remaining count before retrying." :
        result === "value" ? "Value approved for display. The publication date is still pending." :
        result === "done" ? "Review recorded." :
        "Review failed. Check the date, reason, licence and whether a newer record arrived."}</p>}
      {!fixes?.data && <p role="alert">Correction queue unavailable.</p>}
      {fixes?.data && <section className="admin-panel" aria-label="Correction status">
        <h2>{fixes.data.length} corrections awaiting approval</h2>
        {fixes.data.length > 0 && <p>The checkboxes select records only. Review each group and click its approval button to publish the corrections.</p>}
        <Link href="/economy">View Economy →</Link>
      </section>}
      {confirmed.length > 0 && <form className="admin-panel" action={confirmEiaDates}>
        <h2>EIA · Nigeria · {confirmed.length} confirmed revision dates</h2>
        <p>EIA International confirmed by email on 18 December 2026 UTC that each selected value was last revised on 3 December 2026. The values and reporting periods stay unchanged.</p>
        {confirmed.map(row => <p key={row.id}><label>
          <input type="checkbox" name="candidate" value={row.id} defaultChecked /> {row.name} · {row.period_end} · {row.reported} thousand barrels/day
        </label></p>)}
        <button name="decision" value="confirm-eia">Confirm selected EIA dates · {revisionDate}</button>
      </form>}
      {["wb-nga-gdp-usd","eia-us-crude-production","eia-nga-consumption"].map(series => {
        const rows = fixes?.data?.filter(row => row.series_id === series);
        if (!rows?.length) return null;
        const oil = series.startsWith("eia-");
        return <form className="admin-panel" key={series} action={approveCorrections}>
          <input type="hidden" name="series" value={series} />
          <h2>{series === "eia-nga-consumption" ? "EIA · Nigeria petroleum consumption" : oil ? "EIA · US crude production" : "World Bank · Nigeria GDP"} — {rows.length} corrections</h2>
          <p>Only the source date and review note change. Original approvals remain on record.
            {series === "eia-nga-consumption" ? " The EIA email confirms the observation revision date." : oil ? " Dates identify the verified EIA series edition. Earlier revisions may have different dates." :
            " Dates identify announced WDI updates matching the archived values."}</p>
          {rows.map(row => <div className="review-row" key={row.id}>
            <div className="review-row-main">
              <label><input type="checkbox" name="correction" value={row.id} defaultChecked /> <strong>
                {row.period_start.slice(0,series === "eia-us-crude-production" ? 7 : 4)} · {row.original_date.slice(0,10)} → {row.release_date}
              </strong></label>
              <p style={{overflowWrap:"anywhere"}}>{row.note}</p>
              <details><summary>Previous note</summary><p>{row.original_note}</p></details>
            </div>
            <a href={row.evidence} target="_blank" rel="noreferrer">Check release ↗</a>
          </div>)}
          <div className="review-row-actions">
            <button type="submit" name="decision" value="approve-corrections"
              style={{background:"#123954",color:"#fff",padding:"12px 18px",fontWeight:700,cursor:"pointer"}}>
              Approve selected {oil ? "EIA" : "World Bank"} corrections
            </button>
          </div>
        </form>;
      })}
      <section className="admin-panel">
        <h2>Open reviews {queue?.data && "· " + queue.data.length}</h2>
        <p>Check the figure and review reason. If only the publication date is missing, leave it blank and click Approve value for the period shown. The public chart and table will show the period end and flag the publication date as pending. For a dated approval or rejection, replace the draft with your reason. Leave unverified values in the queue.</p>
        {queue?.data && <p>Values approved and awaiting dates · {queue.data.filter(r => r.value_reviewed_at).length}</p>}
        {!queue?.data ? <p>Review queue unavailable.</p> : !queue.data.length ? <p>No pending observations.</p> :
          queue.data.map(row => <article className="review-row" key={row.id}>
            <div className="review-row-main">
              <strong>{row.name} · {row.period_start} – {row.period_end}</strong>
              <p>{row.reported} {row.magnitude !== "units" && row.magnitude} {row.unit.replaceAll("_", " ")}</p>
              <a href={row.source_uri} target="_blank" rel="noreferrer">Check original release ↗</a>
              <p className="review-row-meta">{row.series_id} · Retrieved {row.retrieved_at}</p>
              {row.value_reviewed_at && <p><strong>Publication date pending verification</strong><br />
                Value approved on {row.value_reviewed_at.slice(0,10)} UTC · {row.value_reason}</p>}
            </div>
            <form action={review} className="review-row-actions">
              <input type="hidden" name="candidate" value={row.id} />
              <label>Source publication date <input required type="date" name="release" defaultValue={confirmed.includes(row) ? revisionDate : undefined} min={row.period_end} max={row.retrieved_at.slice(0,10)} /></label>
              <label>Review reason <input required key={row.value_reviewed_at ?? "new"} name="reason" defaultValue={reviewDraft(row)} maxLength={500} /></label>
              <button name="decision" value="approve">{row.value_reviewed_at ? "Confirm publication date" : "Approve with source date"}</button>
              {row.can_review_value && <button name="decision" value="value-only" formNoValidate>Approve value · Period ending {row.period_end}</button>}
              <button name="decision" value="reject" formNoValidate>{row.value_reviewed_at ? "Withdraw value" : "Reject"}</button>
            </form>
          </article>)}
      </section>
    </div>
  </main>;
}
