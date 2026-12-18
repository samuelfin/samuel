import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/auth/actions";
import { requireStaffRole } from "@/lib/auth/staff";
import { VAULT_NAME } from "@/lib/brand";
import { listSectorSummaries, listClassificationRules } from "@/lib/data/vault";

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
      <aside className="admin-sidebar">
        <Link className="brand" href="/"><span className="brand-mark">S<span>·</span></span><span className="brand-copy"><strong>SAMUEL</strong><small>FINANCIAL INTELLIGENCE</small></span></Link>
        <div className="admin-context">SFI PLATFORM <span>DESK</span></div>
        <div className="admin-nav-label">{VAULT_NAME.toUpperCase()}</div>
        <Link className="admin-nav active" href="/admin/vault"><i>◈</i> {VAULT_NAME}</Link>
        <Link className="admin-nav" href="/admin/vault/sector-review"><i>▤</i> Sector tag review</Link>
        <Link className="admin-nav" href="/admin/vault/storylines"><i>✎</i> Storylines</Link>
        <div className="admin-nav-label">RESEARCH DESK</div>
        <Link className="admin-nav" href="/admin/documents"><i>▤</i> Document review</Link>
        <Link className="admin-nav" href="/admin/announcements"><i>◈</i> Announcements</Link>
        {staff.isPlatformAdmin ? <Link className="admin-nav" href="/admin"><i>▦</i> Administration</Link> : null}
        <Link className="admin-nav" href="/"><i>◈</i> Terminal</Link>
        <div className="admin-sidebar-foot"><span className="secure-indicator" /> STAFF SESSION ACTIVE<br /><small>Roles are verified server-side on every action.</small></div>
      </aside>

      <section className="admin-main">
        <header className="admin-topbar">
          <div><span>Samuel Terminal</span><b>/</b><strong>{VAULT_NAME}</strong></div>
          <div className="admin-user">
            <span className="admin-avatar">{staff.name.slice(0, 1).toUpperCase()}</span>
            <span>{staff.name}</span>
            <form action={signOut}><button>Sign out</button></form>
          </div>
        </header>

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
                          {s.id.replace(/_/g, " ")}
                          {" · "}
                          {s.approvedTagCount} approved tag{s.approvedTagCount !== 1 ? "s" : ""}
                          {s.pendingTagCount > 0 ? ` · ${s.pendingTagCount} pending` : ""}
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
                <span className="admin-count">{rules.length} RULES</span>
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
