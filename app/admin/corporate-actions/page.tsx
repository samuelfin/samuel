import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/auth/actions";
import { ActionEntryForm, CorrectionsView, PendingQueue } from "@/components/admin/corporate-actions-desk";
import { requireStaffRole } from "@/lib/auth/staff";
import { groupChains } from "@/lib/corporate-actions/corrections";
import {
  listCorporateActionSources,
  listCorporateActionsForDesk,
  listInstrumentsForDesk,
} from "@/lib/data/corporate-actions-desk";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = { title: "Corporate actions" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CorporateActionsDeskPage({
  searchParams,
}: {
  searchParams: Promise<{ correct?: string }>;
}) {
  const staff = await requireStaffRole(["financial_analyst"]);
  const params = await searchParams;

  const [versions, instruments, sources] = await Promise.all([
    listCorporateActionsForDesk(),
    listInstrumentsForDesk(),
    listCorporateActionSources(),
  ]);
  const chains = groupChains(versions);

  const correctingId = params.correct && UUID.test(params.correct) ? params.correct : null;
  const correcting = correctingId
    ? (versions.find((v) => v.id === correctingId && v.reviewStatus === "approved") ?? null)
    : null;

  const waiting = versions.filter((v) => v.reviewStatus === "pending").length;
  const unverified = instruments.filter((i) => !i.verified).length;

  return (
    <main className="admin-shell">
      <AdminSidebar />

      <section className="admin-main">
        <header className="admin-topbar">
          <div>
            <span>Samuel Terminal</span>
            <b>/</b>
            <strong>Corporate actions</strong>
          </div>
          <div className="admin-user">
            <span className="admin-avatar">{staff.name.slice(0, 1).toUpperCase()}</span>
            <span>{staff.name}</span>
            <form action={signOut}>
              <button>Sign out</button>
            </form>
          </div>
        <ThemeToggle /></header>

        <div className="admin-content">
          <div className="admin-title-row">
            <div>
              <div className="admin-eyebrow">DIVIDENDS · SFI</div>
              <h1>
                Corporate actions<span>.</span>
              </h1>
              <p>
                Dividends, bonus and rights issues, splits and consolidations, as the notice states them. Each one
                cites its source and page, keeps every date at the precision it was given, and is corrected by a new
                version that says what it changed — never edited in place.
              </p>
            </div>
            <span className="admin-role-pill">
              {staff.roles.length ? staff.roles.join(" · ").toUpperCase() : "PLATFORM ADMIN"}
            </span>
          </div>

          <div className="admin-panels">
            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div>
                  <span>{correcting ? "CORRECT" : "ENTER"}</span>
                  <h2>{correcting ? "A correction" : "An action"}</h2>
                </div>
                {correcting ? (
                  <Link className="correct-link" href="/admin/corporate-actions">
                    Enter something else
                  </Link>
                ) : null}
              </div>
              {unverified > 0 ? (
                <p className="form-note">
                  {unverified} of {instruments.length} instruments are not yet verified against the NGX directory.
                  An approved action on one of them is not shown to readers until the instrument is verified through
                  the company desk.
                </p>
              ) : null}
              <ActionEntryForm
                key={correcting?.id ?? "new"}
                instruments={instruments}
                filings={sources.filings}
                announcements={sources.announcements}
                correcting={correcting}
              />
            </section>

            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div>
                  <span>CHECK</span>
                  <h2>Waiting for review</h2>
                </div>
                <span className="admin-count">{waiting} WAITING</span>
              </div>
              <p className="form-note">
                A second pair of eyes against the notice. While the team is this small, an action reviewed by
                whoever entered it is recorded as self-approved rather than refused — a switch, not a code change.
              </p>
              <PendingQueue
                chains={chains}
                instruments={instruments}
                filings={sources.filings}
                announcements={sources.announcements}
                viewerId={staff.userId}
              />
            </section>

            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div>
                  <span>CORRECTIONS</span>
                  <h2>Every action, with its versions</h2>
                </div>
                <span className="admin-count">{chains.length} ACTIONS</span>
              </div>
              <CorrectionsView
                chains={chains}
                instruments={instruments}
                filings={sources.filings}
                announcements={sources.announcements}
                viewerId={staff.userId}
              />
            </section>
          </div>
        </div>
      </section>
    </main>
  );
}
