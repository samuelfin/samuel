import Link from "next/link";
import { listPublicAnnouncements, listPublicCompanies, listPublicEditorial, listPublicIndicators } from "@/lib/data/public";
import { MarketIndicatorStrip } from "@/components/public/market-indicator-strip";
import { MacroSnapshot } from "@/components/public/macro-snapshot";

export const metadata = {
  title: "Samuel Financial Intelligence",
  description: "Source-led Nigerian company intelligence, market disclosures and economic data.",
};

function formatDate(value: string | null) {
  if (!value) return "Date not recorded";
  return new Date(value).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
}

export default async function HomePage() {
  const [companyResult, announcementResult, editorialResult, indicatorResult] = await Promise.allSettled([
    listPublicCompanies(), listPublicAnnouncements(6), listPublicEditorial(4), listPublicIndicators(30),
  ]);
  const companies = companyResult.status === "fulfilled" ? companyResult.value : null;
  const announcements = announcementResult.status === "fulfilled" ? announcementResult.value.filter((item) => item.status === "published") : null;
  const research = editorialResult.status === "fulfilled" ? editorialResult.value.filter((item) => item.status === "published") : null;
  const indicators = indicatorResult.status === "fulfilled" ? indicatorResult.value : null;

  return <div className="home-page">
    <MarketIndicatorStrip indicators={indicators ?? []} />
    <div className="home-edition-line"><span>NIGERIA · MARKET INTELLIGENCE</span><span>INDEPENDENT · SOURCE-LED</span></div>
    <div className="home-front-grid">
    <div className="home-front-lead">
    <section className="home-feature-grid" aria-label="Special coverage">
      <article className="feature-centre-card"><p className="home-kicker">SPECIAL COVERAGE · NIGERIAN CAPITAL MARKETS</p><h2>Dangote Refinery<br />Intelligence Centre</h2><p>Explore the business, financial disclosures, refining economics and implications for Nigeria’s capital market.</p><Link href="/intelligence-centre">Explore the intelligence centre <span aria-hidden="true">→</span></Link></article>
    </section>
    <section className="home-hero" aria-labelledby="home-title">
      <div className="home-hero-copy">
        <p className="home-kicker"><span /> INDEPENDENT NIGERIAN MARKET INTELLIGENCE</p>
        <h1 id="home-title">See the business behind the market.</h1>
        <p className="home-deck">Company fundamentals, market disclosures and economic context — with the source beside every fact.</p>
        <div className="home-actions"><Link className="home-button home-button-gold" href="/markets">Explore markets <span aria-hidden="true">→</span></Link><Link className="home-text-link" href="/intelligence-centre">Explore the intelligence centre ↗</Link></div>
      </div>
      <aside className="market-status" aria-label="Market data availability">
        <div className="market-status-top"><span className="market-dot" /><span>MARKET DATA STATUS</span><span className="market-status-date">NGX</span></div>
        <p className="market-status-title">Price feed not connected</p>
        <p className="market-status-copy">NGX prices will appear here when display rights are approved. No sample or delayed prices are shown.</p>
        <Link href="/markets">Market overview <span aria-hidden="true">↗</span></Link>
      </aside>
    </section>
    </div>
    <aside className="brief-signup-card"><p className="home-kicker">SAMUEL BRIEF</p><h2>Intelligence in your inbox.</h2><p>Free, independent, Nigeria-focused coverage. Newsletter delivery is not connected yet.</p><Link href="/brief">Explore SAMUEL Brief <span aria-hidden="true">→</span></Link></aside>
    </div>

    {indicators === null ? <div className="home-empty home-data-error">Approved macro observations are temporarily unavailable.</div> : <MacroSnapshot indicators={indicators} />}

    <div className="home-content-grid">
      <section className="home-list-section" aria-labelledby="announcements-heading">
        <div className="home-section-heading"><div><p className="home-kicker">COMPANY DISCLOSURES</p><h2 id="announcements-heading">Latest announcements</h2></div><Link href="/news">All announcements <span aria-hidden="true">→</span></Link></div>
        {announcements === null ? <div className="home-empty">Announcements are temporarily unavailable.</div> : announcements.length ? <ul className="home-story-list">{announcements.slice(0, 5).map((item) => <li key={item.id}><div className="story-date">{formatDate(item.announcedAt)}</div><div className="story-copy"><a href={item.sourceUri} target="_blank" rel="noopener noreferrer">{item.headline}</a><span>{item.companyName ?? "Market-wide disclosure"}</span></div><span className="story-arrow" aria-hidden="true">↗</span></li>)}</ul> : <div className="home-empty"><strong>No published announcements yet.</strong><span>Only reviewed disclosures with a source link are shown.</span></div>}
      </section>

      <section className="home-list-section home-company-section" aria-labelledby="companies-heading">
        <div className="home-section-heading"><div><p className="home-kicker">ISSUER DIRECTORY</p><h2 id="companies-heading">Company intelligence</h2></div><Link href="/companies">Browse all <span aria-hidden="true">→</span></Link></div>
        {companies === null ? <div className="home-empty">Company information is temporarily unavailable.</div> : companies.length ? <ul className="home-company-list">{companies.slice(0, 6).map((company) => <li key={company.id}><Link href={`/companies/${company.slug}`}><span className="company-initial" aria-hidden="true">{company.name.slice(0, 1)}</span><span className="company-list-copy"><strong>{company.name}</strong><small>{company.sector ?? "Sector not recorded"}</small></span><span className="story-arrow" aria-hidden="true">→</span></Link></li>)}</ul> : <div className="home-empty"><strong>No approved company profiles yet.</strong><span>Profiles will appear after source review.</span></div>}
      </section>
    </div>

    <section className="home-research-band" aria-labelledby="research-heading">
      <div className="home-section-heading"><div><p className="home-kicker">PERSPECTIVE, CLEARLY LABELLED</p><h2 id="research-heading">Research &amp; analysis</h2></div><Link href="/research">Research library <span aria-hidden="true">→</span></Link></div>
      {research === null ? <div className="home-empty">Research is temporarily unavailable.</div> : research.length ? <div className="research-grid">{research.slice(0, 3).map((item) => <article className="research-item" key={item.id}><span>{item.kind.replaceAll("_", " ")}</span><h3><Link href={`/research/${item.slug}`}>{item.title}</Link></h3>{item.standfirst && <p>{item.standfirst}</p>}<small>{formatDate(item.publishedAt)}</small></article>)}</div> : <div className="home-empty"><strong>No published research yet.</strong><span>New analysis will be listed here when reviewed and published.</span></div>}
    </section>

    <section className="home-bottom-rail"><div><p className="home-kicker">OPEN ACCESS · SOURCE FIRST</p><h2>Research the market with evidence you can check.</h2></div><div className="home-bottom-links"><Link href="/economy/inflation">Inflation</Link><Link href="/ipo">Public offers</Link><Link href="/calendar">Economic calendar</Link><Link href="/corrections">Corrections register</Link><Link href="/signup" className="home-button home-button-outline">Create a free account <span aria-hidden="true">→</span></Link></div></section>
  </div>;
}
