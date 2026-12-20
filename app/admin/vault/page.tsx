import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/auth/actions";
import { requireStaffRole } from "@/lib/auth/staff";
import { VAULT_NAME } from "@/lib/brand";
import { listSectorSummaries, listClassificationRules } from "@/lib/data/vault";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { runSectorBackfill } from "./sector-review/actions";

export const metadata: Metadata = { title: "Samuel Vault" };

export default async function VaultLandingPage() {
  const staff = await requireStaffRole(["analyst", "editor"]);
  const [sectors, rules] = await Promise.all([
    listSectorSummaries(),
    listClassificationRules(),
  ]);

  const totalPending = sectors.reduce((sum, s) => sum + s.pendingTagCount, 0);
  const totalApproved = sectors.reduce((sum, s) => sum + s.approvedTagCount, 0);

  return (
    <main className="admin-shell">
      <AdminSidebar />

      <section className="admin-main">
        <header className="admin-topbar">
          <div><span>Samuel Terminal</span><b>/</b><strong>{VAULT_NAME}</strong></div>
          <div className="admin-user">
            <span className="admin-avatar">{staff.name.slice(0, 1).toUpperCase()}</span>
            <span>{staff.name}</span>
            <form action={signOut}><button>Sign out</button></form>
          </div>
        <ThemeToggle /></header>

        <div className="admin-content">
          <div className="admin-title-row">
            <div>
              <div className="admin-eyebrow">{VAULT_NAME.toUpperCase()} · SECTOR DATA BANK</div>
              <h1>{VAULT_NAME}<span>.</span></h1>
              <p>
                Sector-level economic indicators, document classifications and research resources.
                Every tag and figure goes through staff review before it reaches readers.
              </p>
            </div>
            <span className="admin-role-pill">
              {staff.roles.length ? staff.roles.join(" · ").toUpperCase() : "PLATFORM ADMIN"}
            </span>
          </div>

          <div className="admin-panels">
            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div><span>OVERVIEW</span><h2>Sector coverage</h2></div>
                <span className="admin-count">{totalPending} PENDING · {totalApproved} APPROVED</span>
              </div>
              {sectors.length === 0 ? (
                <div className="provider-empty">
                  <span className="provider-orbit">◌</span>
                  <strong>No sectors loaded</strong>
                  <p>Run the data foundation migration to seed the 12 NGX sectors.</p>
                </div>
              ) : (
                <div className="review-list">
                  {sectors.map((s) => (
                    <article key={s.id} className="review-row">
                      <div className="review-row-main">
                        <strong>{s.name}</strong>
                        <p className="review-row-meta">
                          {s.approvedDocumentCount} document{s.approvedDocumentCount !== 1 ? "s" : ""}
                          {" · "}
                          {s.approvedSeriesCount} series approved
                          {s.pendingTagCount > 0 ? ` · ${s.pendingTagCount} pending` : ""}
                          {" · "}
                          <Link href={`/sectors/${s.id}`}>public page</Link>
                        </p>
                      </div>
                      <div className="review-row-actions">
                        {s.pendingTagCount > 0 ? (
                          <Link href="/admin/vault/sector-review" className="btn-approve">
                            Review {s.pendingTagCount}
                          </Link>
                        ) : (
                          <span className="role-scope">NO PENDING</span>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div><span>AUTOMATION</span><h2>Classification rules</h2></div>
                <span className="admin-count">{rules.length + 1} RULES</span>
              </div>
              <form action={runSectorBackfill} className="review-decision-form">
                <button type="submit" className="btn-approve">Run auto-tagger on all records</button>
                <span className="review-row-meta">
                  Proposes pending tags for every document and series. Rejected sectors are never re-proposed.
                </span>
              </form>
              <div className="review-list">
                <article className="review-row">
                  <div className="review-row-main">
                    <strong>filing company&apos;s sector</strong>
                    <p className="review-row-meta">issuer rule · documents · built in</p>
                  </div>
                </article>
              </div>
              {rules.length === 0 ? (
                <div className="provider-empty">
                  <span className="provider-orbit">◌</span>
                  <strong>No rules configured</strong>
                  <p>Classification rules map data sources and keywords to sectors automatically.</p>
                </div>
              ) : (
                <div className="review-list">
                  {rules.map((r) => (
                    <article key={r.id} className="review-row">
                      <div className="review-row-main">
                        <strong>{r.match_pattern}</strong>
                        <p className="review-row-meta">
                          {r.rule_type} rule · {r.sector_id.replace(/_/g, " ")}
                          {" · "}
                          {r.applies_to === "both" ? "documents and series" : r.applies_to}
                          {" · priority "}
                          {r.priority}
                          {!r.is_active ? " · INACTIVE" : ""}
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>

          <footer className="admin-footer">
            <span>Samuel Terminal <b>·</b> {VAULT_NAME}</span>
            <span>Role-gated access <i /></span>
          </footer>
        </div>
      </section>
    </main>
  );
}
