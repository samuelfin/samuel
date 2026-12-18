import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/auth/actions";
import { requireStaffRole } from "@/lib/auth/staff";
import { VAULT_NAME } from "@/lib/brand";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requestStoryline } from "./actions";

export const metadata: Metadata = { title: "Vault · Storylines" };

const OUTCOME_TEXT: Record<string, string> = {
  answered: "Storyline drafted. It is waiting for an editor in AI briefing review.",
  abstained: "Not enough approved, AI-licensed evidence for that sector. Nothing was estimated.",
  provider_unavailable: "Eligible evidence was found, but the AI provider is not configured. No sector data was sent to an external model.",
};

const ERROR_TEXT: Record<string, string> = {
  switched_off: "Sector storylines are switched off (sector_storylines.enabled).",
  invalid_sector: "Choose a valid sector.",
  failed: "The storyline request could not be completed. Nothing was saved as approved.",
};

interface DraftRow {
  id: string;
  title: string;
  status: string;
  sector_id: string | null;
  created_at: string;
}

async function storylinesEnabled(): Promise<boolean> {
  const admin = createAdminClient();
  if (!admin) return false;
  const { data } = await admin.from("platform_settings").select("value").eq("key", "sector_storylines.enabled").maybeSingle();
  return data?.value === true;
}

export default async function VaultStorylinesPage({
  searchParams,
}: {
  searchParams: Promise<{ outcome?: string; error?: string }>;
}) {
  const staff = await requireStaffRole(["analyst", "editor"]);
  const params = await searchParams;
  const db = await createClient();

  const [{ data: sectors, error: sectorError }, { data: drafts, error: draftError }, enabled] = await Promise.all([
    db.from("sectors").select("id,name").order("name"),
    db.from("ai_briefing_drafts").select("id,title,status,sector_id,created_at")
      .not("sector_id", "is", null).order("created_at", { ascending: false }).limit(50),
    storylinesEnabled(),
  ]);
  if (sectorError) throw new Error("Could not load sectors.");
  if (draftError) throw new Error("Could not load storyline drafts.");
  const sectorName = new Map((sectors ?? []).map((s) => [s.id as string, s.name as string]));
  const notice = params.error ? ERROR_TEXT[params.error] : params.outcome ? OUTCOME_TEXT[params.outcome] : undefined;
  const rows = (drafts ?? []) as DraftRow[];

  return (
    <main className="admin-shell">
      <aside className="admin-sidebar">
        <Link className="brand" href="/"><span className="brand-mark">S<span>·</span></span><span className="brand-copy"><strong>SAMUEL</strong><small>FINANCIAL INTELLIGENCE</small></span></Link>
        <div className="admin-context">SFI PLATFORM <span>DESK</span></div>
        <div className="admin-nav-label">{VAULT_NAME.toUpperCase()}</div>
        <Link className="admin-nav" href="/admin/vault"><i>◈</i> {VAULT_NAME}</Link>
        <Link className="admin-nav" href="/admin/vault/sector-review"><i>▤</i> Sector tag review</Link>
        <Link className="admin-nav active" href="/admin/vault/storylines"><i>✎</i> Storylines</Link>
        <div className="admin-nav-label">RESEARCH DESK</div>
        <Link className="admin-nav" href="/admin/ai-briefings"><i>▤</i> AI briefing review</Link>
        {staff.isPlatformAdmin ? <Link className="admin-nav" href="/admin"><i>▦</i> Administration</Link> : null}
        <Link className="admin-nav" href="/"><i>◈</i> Terminal</Link>
        <div className="admin-sidebar-foot"><span className="secure-indicator" /> STAFF SESSION ACTIVE<br /><small>Roles are verified server-side on every action.</small></div>
      </aside>

      <section className="admin-main">
        <header className="admin-topbar">
          <div><span>Samuel Terminal</span><b>/</b><span>{VAULT_NAME}</span><b>/</b><strong>Storylines</strong></div>
          <div className="admin-user">
            <span className="admin-avatar">{staff.name.slice(0, 1).toUpperCase()}</span>
            <span>{staff.name}</span>
            <form action={signOut}><button>Sign out</button></form>
          </div>
        </header>

        <div className="admin-content">
          <div className="admin-title-row">
            <div>
              <div className="admin-eyebrow">{VAULT_NAME.toUpperCase()} · AI-GENERATED DRAFTS</div>
              <h1>Storylines<span>.</span></h1>
              <p>
                Request an AI-generated sector storyline drafted only from approved, AI-licensed data.
                Every draft cites its evidence and stays private until an editor approves it in AI briefing review.
                Storylines never give buy, sell or hold views.
              </p>
            </div>
            <span className="admin-role-pill">{enabled ? "SWITCH ON" : "SWITCH OFF"}</span>
          </div>

          {notice ? <p className="notice" role="status">{notice}</p> : null}
          {!enabled ? (
            <p className="notice tone-caution" role="note">
              Sector storylines are switched off. Turning on <code>sector_storylines.enabled</code> waits on counsel and the
              economist approving the prompt wording, and on an approved AI provider (<code>SFI_AI_ENABLED</code>).
            </p>
          ) : null}

          <div className="admin-panels">
            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div><span>REQUEST</span><h2>Draft a storyline</h2></div>
                <span className="admin-count">{(sectors ?? []).length} SECTORS</span>
              </div>
              <div className="review-list">
                {(sectors ?? []).map((s) => (
                  <article key={s.id} className="review-row">
                    <div className="review-row-main"><strong>{s.name}</strong></div>
                    <div className="review-row-actions">
                      <form action={requestStoryline}>
                        <input type="hidden" name="sectorId" value={s.id} />
                        <button className="btn" disabled={!enabled}>Request draft</button>
                      </form>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div><span>HISTORY</span><h2>Sector drafts</h2></div>
                <span className="admin-count">{rows.length} SHOWN</span>
              </div>
              {rows.length === 0 ? (
                <div className="provider-empty">
                  <span className="provider-orbit">◌</span>
                  <strong>No data yet</strong>
                  <p>No sector storyline drafts have been created.</p>
                </div>
              ) : (
                <div className="review-list">
                  {rows.map((d) => (
                    <article key={d.id} className="review-row">
                      <div className="review-row-main">
                        <strong>{d.title}</strong>
                        <p className="review-row-meta">
                          {d.sector_id ? sectorName.get(d.sector_id) ?? d.sector_id : ""}
                          {" · "}AI-generated · {d.status.replace("_", " ")}
                          {" · "}{new Date(d.created_at).toLocaleString()}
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
