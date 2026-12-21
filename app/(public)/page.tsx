import { NewsStrip } from "@/components/public/news-strip";
import { newsFeed } from "@/lib/data/news-feed";
import Link from "next/link";
import { listPublicAnnouncements, listPublicCompanies, listPublicEditorial, listPublicIndicatorHistory, listPublicIndicators } from "@/lib/data/public";
import { INDICATORS, unitLabel, NIGERIA_ENERGY, NIGERIA_WDI } from "@/lib/catalog/indicators";
import { SeriesHistory } from "@/components/public/series-history";
import chartStyles from "@/components/public/series-history.module.css";

import { MacroSnapshot } from "@/components/public/macro-snapshot";

export const metadata = {
  title: "Samuel Financial Intelligence",
  description: "Source-led Nigerian company intelligence, market disclosures and economic data.",
};

function formatDate(value: string | null) {
  if (!value) return "Date not recorded";
  return new Date(value).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
}

/**
 * Charts on the homepage: approved, display-cleared international series. Each
 * card carries its own source credit, as the Economy page does. NGX prices stay
 * off until a signed licence exists.
 */
const FX = NIGERIA_WDI.find((series) => series.id === "wb-nga-fx-rate")!;
const INFLATION = NIGERIA_WDI.find((series) => series.id === "wb-nga-inflation")!;
const OIL = NIGERIA_ENERGY.find((series) => series.id === "eia-nga-production")!;
const HOME_CHARTS = [
  { key: "wb-nga-gdp-usd", annual: true, series: undefined },
  { key: FX.id, annual: true, series: FX },
  { key: INFLATION.id, annual: true, series: INFLATION },
  { key: OIL.id, annual: false, series: OIL },
] as const;

export default async function HomePage() {
  const [companyResult, announcementResult, editorialResult, indicatorResult, ...chartResults] = await Promise.allSettled([
    listPublicCompanies(), listPublicAnnouncements(24), listPublicEditorial(24), listPublicIndicators(30),
    ...HOME_CHARTS.map((chart) => listPublicIndicatorHistory(chart.key, 24)),
  ]);
  const charts = HOME_CHARTS.map((chart, index) => {
    const result = chartResults[index];
    return { ...chart, points: result?.status === "fulfilled" ? result.value : [] };
  });
  const companies = companyResult.status === "fulfilled" ? companyResult.value : null;
  const announcements = announcementResult.status === "fulfilled" ? announcementResult.value.filter((item) => item.status === "published") : null;
  const research = editorialResult.status === "fulfilled" ? editorialResult.value.filter((item) => item.status === "published") : null;
  const indicators = indicatorResult.status === "fulfilled" ? indicatorResult.value : null;

  const stories = newsFeed(announcements ?? [], research ?? []);
  const lead = stories[0];
  return <div className="home-page">
    <NewsStrip stories={stories.slice(0, 12)} />
    {charts.some(chart => chart.points.length > 0) && <section className="market-strip" aria-label="Latest reported figures">
      {charts.map(chart => {
        const point = chart.points.at(-1);
        if (!point) return null;
        const series = INDICATORS.find(item => item.id === chart.key);
        if (!series) return null;
        return <Link key={chart.key} className="market-strip-item" href="/economy">
          <span className="market-strip-label">{series.name}</span>
          <strong>{point.value.replace(/^-?\d+/, digits => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ","))} {unitLabel(series.unit, series.magnitude)}</strong>
          <small>{point.periodEnd} · {series.source === "eia" ? "EIA" : "World Bank"}</small>
        </Link>;
      })}
    </section>}
    <div className="home-edition-line"><span>NIGERIA · MARKET INTELLIGENCE</span></div>
    <div className="dashboard">
      <div className="dashboard-column">
        <article className="coverage">
          {lead ? <>
            <p className="home-kicker">{lead.label} · {formatDate(lead.date)}</p>
            <h1>{lead.title}</h1>
            {lead.summary && <p>{lead.summary}</p>}
            <a className="dashboard-action" href={lead.href} rel="noreferrer">{lead.external ? "Read original disclosure ↗" : "Read the story →"}</a>
          </> : <>
            <p className="home-kicker">NIGERIA · DATA &amp; ANALYSIS</p>
            <h1>Nigeria in figures</h1>
            <p>Compare inflation, output and exchange rates over time. Follow each figure to its source.</p>
            <Link className="dashboard-action" href="/economy">Explore the data →</Link>
          </>}
        </article>

        <section className="dashboard-panel home-charts" aria-label="Nigeria in charts">
          <div className="panel-title"><h2>Nigeria in charts</h2><Link href="/economy">All indicators →</Link></div>
          <div className={chartStyles.grid}>
            {charts.map((chart) => <SeriesHistory key={chart.key} annual={chart.annual} series={chart.series} points={chart.points} />)}
          </div>
        </section>

        <section className="dashboard-panel">
          <div className="panel-title"><h2>NGX All-Share Index</h2><Link href="/markets">Market overview →</Link></div>
          <div className="index-empty">
            <strong>Price feed not connected</strong>
            <span>Index history will appear when NGX display rights are approved.</span>
          </div>
        </section>

        <section className="dashboard-panel">
          <div className="panel-title"><h2>Companies in focus</h2><Link href="/companies">All companies →</Link></div>
          {companies === null ? <div className="home-empty">Company information is temporarily unavailable.</div> : companies.length ? (
            <table>
              <thead><tr><th>Company</th><th>Sector</th></tr></thead>
              <tbody>{companies.slice(0, 6).map((company) => (
                <tr key={company.id}>
                  <td><Link href={`/companies/${company.slug}`}>{company.name}</Link></td>
                  <td>{company.sector ?? "Sector not recorded"}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <div className="home-empty">No approved company profiles yet.</div>}
        </section>

        <section className="dashboard-panel">
          <div className="panel-title"><h2>Latest research &amp; analysis</h2><Link href="/research">View all →</Link></div>
          {research === null ? <div className="home-empty">Research is temporarily unavailable.</div> : research.length ? <div className="research-grid">{research.slice(0, 3).map((item) => <article className="research-item" key={item.id}><span>{item.kind.replaceAll("_", " ")}</span><h3><Link href={`/research/${item.slug}`}>{item.title}</Link></h3>{item.standfirst && <p>{item.standfirst}</p>}<small>{formatDate(item.publishedAt)}</small></article>)}</div> : <div className="home-empty"><strong>No published research yet.</strong><span>New analysis will be listed here when reviewed and published.</span></div>}
        </section>
      </div>

      <aside className="dashboard-column">
        <section className="brief-panel dashboard-panel">
          <p className="home-kicker">SAMUEL BRIEF</p>
          <h2>Intelligence in your inbox.</h2>
          <p>Follow Nigerian companies, market disclosures and economic releases with SAMUEL Brief.</p>
          <Link className="dashboard-action" href="/brief">Explore SAMUEL Brief →</Link>
          <small>Newsletter delivery is not connected yet.</small>
        </section>

        {indicators === null ? (
          <section className="dashboard-panel">
            <div className="panel-title"><h2>Economic snapshot</h2><Link href="/economy">Economy →</Link></div>
            <p className="home-empty">Approved observations are temporarily unavailable.</p>
          </section>
        ) : <MacroSnapshot indicators={indicators} />}

        <section className="dashboard-panel">
          <div className="panel-title"><h2>Latest announcements</h2><Link href="/news">View all →</Link></div>
          {announcements === null ? <div className="home-empty">Announcements are temporarily unavailable.</div> : announcements.length ? <ul className="home-story-list">{announcements.slice(0, 5).map((item) => <li key={item.id}><div className="story-date">{formatDate(item.announcedAt)}</div><div className="story-copy"><a href={item.sourceUri} target="_blank" rel="noopener noreferrer">{item.headline}</a><span>{item.companyName ?? "Market-wide disclosure"}</span></div><span className="story-arrow" aria-hidden="true">↗</span></li>)}</ul> : <div className="home-empty"><strong>No published announcements yet.</strong><span>Only reviewed disclosures with a source link are shown.</span></div>}
        </section>
        <nav className="dashboard-panel quick-links" aria-label="More from Samuel">
          <h2>More from SAMUEL</h2>
          <Link href="/intelligence-centre">Dangote Refinery coverage</Link><Link href="/economy/inflation">Inflation</Link><Link href="/ipo">Public offers</Link><Link href="/calendar">Economic calendar</Link><Link href="/corrections">Corrections register</Link><Link href="/signup">Create a free account <span aria-hidden="true">→</span></Link>
        </nav>
      </aside>
    </div>
  </div>;
}
