import type { Metadata } from "next";
import { signOut } from "@/app/auth/actions";
import { requireStaffRole } from "@/lib/auth/staff";
import { VAULT_NAME } from "@/lib/brand";
import { listPendingSectorTags, listPendingSeriesTags, listRecentlyReviewedTags, type SectorTagQueueItem } from "@/lib/data/vault";
import { reviewSectorTag } from "./actions";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = { title: "Sector tag review" };

function formatWat(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Lagos",
  }).format(new Date(iso));
}

function confidenceLabel(c: number | null): string {
  if (c === null) return "—";
  return `${Math.round(c * 100)}%`;
}

function TagRow({ item, decidable }: { item: SectorTagQueueItem; decidable: boolean }) {
  return (
    <article className="review-row">
      <div className="review-row-main">
        <strong>{item.sectorName}</strong>
        {item.subSectorName ? <span> / {item.subSectorName}</span> : null}
        <p>
          <span className="role-scope">{item.kind === "series" ? "SERIES" : "DOCUMENT"}</span> {item.subjectTitle}
        </p>
        <p className="review-row-meta">
          Basis: {item.tagBasis}
          {item.taggedBySystem ? ` · classified by ${item.taggedBySystem.replace(/_/g, " ")}` : " · manual"}
          {" · confidence "}
          {confidenceLabel(item.confidence)}
          {" · "}
          {formatWat(item.createdAt)}
        </p>
      </div>
      <div className="review-row-actions">
        {item.selfReviewed ? (
          <span className="self-approved-flag" title="Reviewed by the same person who tagged it">
            SELF-REVIEWED
          </span>
        ) : null}
        {decidable ? (
          <form action={reviewSectorTag} className="review-decision-form">
            <input type="hidden" name="tagId" value={item.id} />
            <input type="hidden" name="kind" value={item.kind} />
            <button type="submit" name="decision" value="approved" className="btn-approve">Approve</button>
            <button type="submit" name="decision" value="rejected" className="btn-reject">Reject</button>
          </form>
        ) : (
          <>
            <span className="role-scope">{item.reviewStatus.toUpperCase()}</span>
            {item.withdrawalReason ? <span className="review-row-meta">Reason: {item.withdrawalReason}</span> : null}
            {item.reviewStatus === "approved" ? (
              <form action={reviewSectorTag} className="review-decision-form">
                <input type="hidden" name="tagId" value={item.id} />
                <input type="hidden" name="kind" value={item.kind} />
                <label>Withdrawal reason <input name="reason" required maxLength={500} /></label>
                <button type="submit" name="decision" value="withdrawn" className="btn-reject">Withdraw</button>
              </form>
            ) : null}
          </>
        )}
      </div>
    </article>
  );
}

export default async function SectorTagReviewPage() {
  const staff = await requireStaffRole(["analyst", "editor"]);
  const [pending, pendingSeries, recent] = await Promise.all([
    listPendingSectorTags(),
    listPendingSeriesTags(),
    listRecentlyReviewedTags(),
  ]);

  return (
    <main className="admin-shell">
      <AdminSidebar />

      <section className="admin-main">
        <header className="admin-topbar">
          <div><span>Samuel Terminal</span><b>/</b><span>{VAULT_NAME}</span><b>/</b><strong>Sector tag review</strong></div>
          <div className="admin-user">
            <span className="admin-avatar">{staff.name.slice(0, 1).toUpperCase()}</span>
            <span>{staff.name}</span>
            <form action={signOut}><button>Sign out</button></form>
          </div>
        <ThemeToggle /></header>

        <div className="admin-content">
          <div className="admin-title-row">
            <div>
              <div className="admin-eyebrow">{VAULT_NAME.toUpperCase()} · SECTOR CLASSIFICATION</div>
              <h1>Sector tag review<span>.</span></h1>
              <p>
                Review sector classifications assigned to documents and economic series. Tags come from rule-based classification
                or staff tagging. Nothing is published without a decision recorded here.
              </p>
            </div>
            <span className="admin-role-pill">
              {staff.roles.length ? staff.roles.join(" · ").toUpperCase() : "PLATFORM ADMIN"}
            </span>
          </div>

          <div className="admin-panels">
            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div><span>QUEUE</span><h2>Documents awaiting review</h2></div>
                <span className="admin-count">{pending.length} PENDING</span>
              </div>
              {pending.length === 0 ? (
                <div className="provider-empty">
                  <span className="provider-orbit">◌</span>
                  <strong>Nothing is waiting</strong>
                  <p>Document sector tags appear here, oldest first, until a reviewer approves or rejects them.</p>
                </div>
              ) : (
                <div className="review-list">
                  {pending.map((item) => <TagRow key={item.id} item={item} decidable />)}
                </div>
              )}
            </section>

            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div><span>QUEUE</span><h2>Economic series awaiting review</h2></div>
                <span className="admin-count">{pendingSeries.length} PENDING</span>
              </div>
              {pendingSeries.length === 0 ? (
                <div className="provider-empty">
                  <span className="provider-orbit">◌</span>
                  <strong>Nothing is waiting</strong>
                  <p>Series sector tags appear here until a reviewer approves or rejects them.</p>
                </div>
              ) : (
                <div className="review-list">
                  {pendingSeries.map((item) => <TagRow key={item.id} item={item} decidable />)}
                </div>
              )}
            </section>
          </div>

          <section className="admin-panel audit-panel">
            <div className="admin-panel-heading">
              <div><span>RECORD</span><h2>Recently decided</h2></div>
              <span className="admin-count">{recent.length}</span>
            </div>
            {recent.length === 0 ? (
              <p className="panel-note">No decisions have been recorded yet.</p>
            ) : (
              <div className="review-list">
                {recent.map((item) => <TagRow key={item.id} item={item} decidable={false} />)}
              </div>
            )}
            <p className="panel-note">
              Every decision is append-only and names its reviewer. A withdrawal records a reason.
              A tag cleared by its own creator is marked <strong>SELF-REVIEWED</strong> — turn on{" "}
              <code>review.require_two_person</code> to refuse those outright once a second reviewer is in place.
            </p>
          </section>

          <footer className="admin-footer">
            <span>Samuel Terminal <b>·</b> {VAULT_NAME}</span>
            <span>Role-gated access <i /></span>
          </footer>
        </div>
      </section>
    </main>
  );
}
