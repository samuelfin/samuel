import "server-only";
import { cache, type ReactNode } from "react";
import Link from "next/link";
import { notFound, permanentRedirect, redirect, unstable_rethrow } from "next/navigation";
import { PageHeader } from "@/components/terminal/ui";
import { addWatchlistItem } from "@/app/terminal/watchlists/actions";
import { listWatchlists } from "@/lib/data/watchlists";
import { FormerlyLine } from "@/components/terminal/formerly-line";
import {
  currentSlugForFormerSlug,
  currentSlugForFormerSymbol,
  getCompanyBySlug,
  LISTING_STATUS_LABELS,
  listRenamesForCompany,
  normalizeSlug,
  normalizeSymbol,
  slugForSymbol,
  type CompanyProfile,
} from "@/lib/data/companies";

/**
 * What every tab of a company page shares.
 *
 * The five tabs are five routes rather than one page with state, so each has its
 * own address a reader can send to somebody, and each loads only what it shows.
 * There is deliberately no nested layout: a layout does not re-run on client
 * navigation, and this codebase already makes every page re-verify its session
 * for that reason. A shared frame rendered by each page keeps that property and
 * costs one memoised lookup.
 */

export const COMPANY_TABS = [
  { segment: "", label: "Overview" },
  { segment: "financials", label: "Financials" },
  { segment: "ratios", label: "Ratios" },
  { segment: "dividends", label: "Dividends" },
  { segment: "annual-reports", label: "Annual Reports" },
  { segment: "ipo", label: "IPO" },
] as const;

export type CompanyTab = (typeof COMPANY_TABS)[number]["segment"];

function href(slug: string, tab: CompanyTab): string {
  return tab ? `/terminal/companies/${slug}/${tab}` : `/terminal/companies/${slug}`;
}

/**
 * One address, three ways in.
 *
 * The slug is the company's own address. A slug it used to carry redirects
 * permanently, because the page really has moved. A ticker redirects
 * temporarily, because a ticker can be reassigned to another company and no
 * browser or proxy should cache that mapping for good. Either way the reader
 * lands on the tab they asked for.
 *
 * Memoised for the request, so the frame and the panels share one lookup. React
 * cache is per-request: nothing is held between readers.
 */
const resolve = cache(
  async (
    raw: string,
  ): Promise<{ company: CompanyProfile } | { moved: string; permanent: boolean } | { missing: true }> => {
    const slug = normalizeSlug(raw);

    if (slug) {
      const company = await getCompanyBySlug(slug);
      if (company) return { company };

      const current = await currentSlugForFormerSlug(slug);
      if (current) return { moved: current, permanent: true };
    }

    // A ticker typed into the address bar, which is what an analyst will do.
    const symbol = normalizeSymbol(raw);
    if (symbol) {
      // Whoever holds the symbol now, first. A ticker is reassigned often
      // enough that handing a reader last year's owner would be worse than
      // finding nothing.
      const bySymbol = await slugForSymbol(symbol);
      if (bySymbol) return { moved: bySymbol, permanent: false };

      // Only then the company that used to carry it. Temporary for the same
      // reason the live lookup is: the mapping can change under a cached
      // redirect.
      const byFormerSymbol = await currentSlugForFormerSymbol(symbol);
      if (byFormerSymbol) return { moved: byFormerSymbol, permanent: false };
    }

    return { missing: true };
  },
);

/**
 * The company this tab is about, or the redirect that gets the reader there.
 * Called from the page body, never inside a try: redirect() signals by throwing.
 */
export async function companyForTab(raw: string, tab: CompanyTab): Promise<CompanyProfile> {
  const resolved = await resolve(raw);
  if ("missing" in resolved) notFound();
  if ("moved" in resolved) {
    if (resolved.permanent) permanentRedirect(href(resolved.moved, tab));
    redirect(href(resolved.moved, tab));
  }
  return resolved.company;
}

/** A title for the tab, falling back to something honest if the lookup fails. */
export async function companyTabMetadata(raw: string, label: string) {
  const slug = normalizeSlug(raw);
  if (!slug) return { title: "Company" };
  try {
    const company = await getCompanyBySlug(slug);
    return { title: company ? `${company.name} — ${label}` : "Company" };
  } catch (error) {
    unstable_rethrow(error);
    // A title is not worth failing a page over.
    return { title: "Company" };
  }
}

/**
 * A panel's data, or the reason it could not be loaded. Discriminated on `ok`
 * rather than on the error being absent, because an error string could in
 * principle be empty and TypeScript would then narrow neither case.
 */
export type Loaded<T> = { ok: true; data: T } | { ok: false; error: string };

export function panel<T>(promise: Promise<T>, whatFailed: string): Promise<Loaded<T>> {
  return promise.then<Loaded<T>, Loaded<T>>(
    (data) => ({ ok: true, data }),
    (error: unknown) => {
      // Next signals redirect(), notFound() and prerender bailouts by throwing.
      // Reporting one of those as a panel failure would strand a reader on a
      // half-rendered page instead of sending them to the login screen.
      unstable_rethrow(error);
      return { ok: false, error: error instanceof Error ? error.message : whatFailed };
    },
  );
}

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(
    new Date(iso),
  );
}

/**
 * The company's former names, memoised per request so the frame and any panel
 * that wants them share one query. Approved renames only; a pending one is a
 * proposal, and a reader sees nothing of it.
 */
const renamesFor = cache(listRenamesForCompany);

/** The header and the tab bar, identical on every tab. */
export async function CompanyFrame({
  company,
  tab,
  children,
}: {
  company: CompanyProfile;
  tab: CompanyTab;
  children: ReactNode;
}) {
  const [renames, watchlists] = await Promise.all([renamesFor(company.id), listWatchlists()]);

  return (
    <>
      <PageHeader
        code={company.symbol ?? "CO"}
        title={company.name}
        description={
          [company.sector, company.industry, company.listingBoard].filter(Boolean).join(" · ") ||
          "Sector not yet recorded."
        }
      />
      {watchlists.length > 0 ? <form action={addWatchlistItem} className="workspace-form company-watch-form"><input type="hidden" name="companyId" value={company.id} /><label>Add this company to<select name="watchlistId" defaultValue={watchlists[0].id}>{watchlists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}</select></label><button type="submit">Watch</button></form> : <p className="panel-note"><Link href="/terminal/watchlists">Create a watchlist</Link> to follow this company.</p>}

      {/* Under the title rather than beside it: a reader who knows the old name
          needs to see it in the same glance as the new one. */}
      {renames.length > 0 && (
        <div className="company-formerly">
          {renames.map((rename) => (
            <FormerlyLine key={rename.id} rename={rename} />
          ))}
        </div>
      )}

      <nav className="company-tabs" aria-label="Company sections">
        {COMPANY_TABS.map((entry) => {
          const current = entry.segment === tab;
          return (
            <Link
              key={entry.segment || "overview"}
              href={href(company.slug, entry.segment)}
              aria-current={current ? "page" : undefined}
              className={current ? "is-current" : undefined}
            >
              {entry.label}
            </Link>
          );
        })}
      </nav>

      {children}
    </>
  );
}

export { LISTING_STATUS_LABELS };
