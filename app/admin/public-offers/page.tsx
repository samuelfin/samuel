import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/auth/actions";
import { requireStaffRole } from "@/lib/auth/staff";
import { groupOfferChains } from "@/lib/public-offers/corrections";
import { listPublicOffersForDesk, listCompaniesForOfferDesk, listDocumentsForOfferDesk } from "@/lib/data/public-offers-desk";
import { OfferEntryForm, OfferPendingQueue, OfferCorrectionsView } from "@/components/admin/public-offers-desk";

export const metadata: Metadata = { title: "Public offers" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PublicOffersDeskPage({
  searchParams,
}: {
  searchParams: Promise<{ correct?: string }>;
}) {
  const staff = await requireStaffRole(["financial_analyst"]);
  const params = await searchParams;

  const [versions, companies, documents] = await Promise.all([
    listPublicOffersForDesk(),
    listCompaniesForOfferDesk(),
    listDocumentsForOfferDesk(),
  ]);
  const chains = groupOfferChains(versions);

  const correctingId = params.correct && UUID.test(params.correct) ? params.correct : null;
  const correcting = correctingId
    ? (versions.find((v) => v.id === correctingId && v.reviewStatus === "approved") ?? null)
    : null;

  const waiting = versions.filter((v) => v.reviewStatus === "pending").length;

  return (
    <main className="admin-shell">
      <aside className="admin-sidebar">
        <Link className="brand" href="/">
          <span className="brand-mark">
            S<span>·</span>
          </span>
          <span className="brand-copy">
            <strong>SAMUEL</strong>
            <small>FINANCIAL INTELLIGENCE</small>
          </span>
        </Link>
        <div className="admin-context">
          SFI PLATFORM <span>DESK</span>
        </div>
        <div className="admin-nav-label">RESEARCH DESK</div>
        <Link className="admin-nav" href="/admin/companies">
          <i>▢</i> Companies
        </Link>
        <Link className="admin-nav" href="/admin/people">
          <i>☰</i> Leadership
        </Link>
        <Link className="admin-nav" href="/admin/financials">
          <i>₦</i> Figures
        </Link>
        <Link className="admin-nav" href="/admin/corporate-actions">
          <i>÷</i> Corporate actions
        </Link>
        <Link className="admin-nav active" href="/admin/public-offers">
          <i>◎</i> Public offers
        </Link>
        <Link className="admin-nav" href="/admin/documents">
          <i>▤</i> Document review
        </Link>
        <Link className="admin-nav" href="/admin/announcements">
          <i>◈</i> Announcements
        </Link>
        <Link className="admin-nav" href="/admin/editorial">
          <i>✎</i> Research
        </Link>
        {staff.isPlatformAdmin ? (
          <Link className="admin-nav" href="/admin">
            <i>▦</i> Administration
          </Link>
        ) : null}
        <Link className="admin-nav" href="/companies">
          <i>▣</i> Company directory
        </Link>
        <div className="admin-sidebar-foot">
          <span className="secure-indicator" /> STAFF SESSION ACTIVE
          <br />
          <small>Roles are verified server-side on every action.</small>
        </div>
      </aside>

      <section className="admin-main">
        <header className="admin-topbar">
          <div>
            <span>Samuel Terminal</span>
            <b>/</b>
            <strong>Public offers</strong>
          </div>
          <div className="admin-user">
            <span className="admin-avatar">{staff.name.slice(0, 1).toUpperCase()}</span>
            <span>{staff.name}</span>
            <form action={signOut}>
              <button>Sign out</button>
            </form>
          </div>
        </header>

        <div className="admin-content">
          <div className="admin-title-row">
            <div>
              <div className="admin-eyebrow">IPO CENTRE · SFI</div>
              <h1>
                Public offers<span>.</span>
              </h1>
              <p>
                IPOs, rights issues, offers for sale and supplementary share sales. Each offer cites
                its prospectus and page, is corrected by a new version that says what it changed, and
                is never edited in place.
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
                  <h2>{correcting ? "A correction" : "A public offer"}</h2>
                </div>
                {correcting ? (
                  <Link className="correct-link" href="/admin/public-offers">
                    Enter something else
                  </Link>
                ) : null}
              </div>
              <OfferEntryForm
                companies={companies}
                documents={documents}
                correcting={correcting}
                viewerId={staff.userId}
              />
            </section>

            {waiting > 0 ? (
              <section className="admin-panel">
                <div className="admin-panel-heading">
                  <div>
                    <span>REVIEW</span>
                    <h2>
                      {waiting} {waiting === 1 ? "offer" : "offers"} waiting
                    </h2>
                  </div>
                </div>
                <OfferPendingQueue
                  versions={versions.filter((v) => v.reviewStatus === "pending")}
                  companies={companies}
                  viewerId={staff.userId}
                />
              </section>
            ) : null}

            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div>
                  <span>HISTORY</span>
                  <h2>All offers ({chains.length})</h2>
                </div>
              </div>
              <OfferCorrectionsView chains={chains} companies={companies} viewerId={staff.userId} />
            </section>
          </div>
        </div>
      </section>
    </main>
  );
}
