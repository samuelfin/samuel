import { connection } from "next/server";
import { SnapshotRefresh } from "@/components/public/snapshot-refresh";
import { displayFigure, figureStatus, headlines as currentIds, periodLabel, publishedDate, seriesTitle } from "@/lib/indicator-display";
import Link from "next/link";
import { FEDFUNDS, HEADLINE_INDICATOR_IDS, INDICATORS, LICENCE_GATED, NIGERIA_ENERGY, NIGERIA_WDI } from "@/lib/catalog/indicators";
import { checkedHistories, type PublicIndicator } from "@/lib/data/public";
import { FreshnessBadge, FreshnessKey } from "@/components/public/freshness-badge";
import { PROVIDERS } from "@/lib/providers/registry";
import { EconomicLineChart } from "@/components/public/economic-line-chart";
import { SeriesHistory } from "@/components/public/series-history";
import styles from "@/components/public/series-history.module.css";

export const metadata = { title: "Economy | SAMUEL", description: "Nigerian economic indicators and US oil production with reported figures and sources." };
const featured = ["wb-nga-gdp-usd", "eia-us-crude-production"];
const current = currentIds.map(id => INDICATORS.find(series => series.id === id)!);
const past = INDICATORS.filter(series => !currentIds.includes(series.id));
const histories = INDICATORS.map(series => series.id);

function FigureTable({ series, bySeries, checked, held, failed }: {
  series: typeof INDICATORS; bySeries: Map<string, PublicIndicator | undefined>; checked: number; held: Set<string>; failed: Set<string>;
}) {
  return <div className="reader-scroll" tabIndex={0} role="region" aria-label="Economic figures">
    <table><thead><tr><th>Indicator</th><th>Latest</th><th>Period</th><th>Status</th><th>Published</th><th>Source</th></tr></thead>
      <tbody>{series.map(entry => {
        const item = bySeries.get(entry.id);
        return <tr key={entry.id}>
          <th scope="row"><Link href={"/economy/" + entry.id}>{seriesTitle(entry)}</Link><small>{entry.frequency.replaceAll("_", " ")}</small></th>
          <td>{item ? displayFigure(item) : "—"}</td>
          <td>{item ? periodLabel(item) : "—"}</td>
          <td><FreshnessBadge status={figureStatus(item, checked, { held: held.has(entry.id), failed: failed.has(entry.id) })} /></td>
          <td>{item ? publishedDate(item) ?? "Pending verification" : "—"}</td>
          <td>{item ? <><a href={item.sourceUri} target="_blank" rel="noreferrer">{item.sourceTitle} ↗</a>
            <small>{PROVIDERS[entry.source].name} · Retrieved {item.retrievedAt.slice(0,10)}{item.sourcePage && " · p. " + item.sourcePage}</small>
            {item.correctionReason && <small>Correction · {item.correctionReason}</small>}</> : PROVIDERS[entry.source].name}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

export default async function EconomyPage() {
  await connection();
  const { results, held, checked } = await checkedHistories(histories, 24);
  const history = new Map(histories.map((id, i) => {
    const result = results[i];
    return [id, result.status === "fulfilled" ? result.value : []] as const;
  }));
  const failed = new Set(histories.filter((_, i) => results[i].status === "rejected"));
  // While the newest figure is held, an older one must not stand in as the latest.
  const bySeries = new Map(histories.map(id => [id, held.has(id) ? undefined : history.get(id)?.at(-1)]));
  const headlines = HEADLINE_INDICATOR_IDS.filter(id => (history.get(id)?.length ?? 0) >= 2);
  return <div className="section-page">
    <header className="section-hero">
      <p className="section-eyebrow">SAMUEL ECONOMY</p>
      <h1>Nigeria’s economy and oil markets</h1>
      <p>Select a point to see its value or expand the table for the original reported figures.</p>
      <Link className="section-cta" href="/economy/inflation">Explore inflation intelligence <span aria-hidden="true">→</span></Link>
    </header>
    <SnapshotRefresh checked={checked} failed={results.some(r => r.status === "rejected")} />
    {(results.some(r => r.status === "rejected")) &&
      <p className="section-empty">Some observations are temporarily unavailable. Try again later.</p>}
    <section className="section-card section-wide">
      <p className="section-eyebrow">REPORTED DATA</p><h2>Current indicators</h2>
      <FigureTable series={current} bySeries={bySeries} checked={checked} held={held} failed={failed} />
      <FreshnessKey />
      <p>Update due and delayed follow SFI’s monitoring windows, not deadlines set by the publisher. {LICENCE_GATED.map(g => g.name).join(", ")} are pending verification until display rights are in place.</p>
    </section>
    <section className="section-card section-wide">
      <p className="section-eyebrow">RESEARCH</p><h2>Historical indicators</h2>
      <p>Annual averages and past readings. These are not current market rates.</p>
      <FigureTable series={past} bySeries={bySeries} checked={checked} held={held} failed={failed} />
    </section>
    <section className={styles.grid} aria-label="Historical indicators">
      {featured.map(id => <SeriesHistory key={id} annual={id === "wb-nga-gdp-usd"} points={history.get(id) ?? []} />)}
    </section>
    <section aria-label="US interest rates">
      <p className="section-eyebrow">US INTEREST RATES · FRED</p>
      <p>This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</p>
      <SeriesHistory series={FEDFUNDS} annual={false} points={history.get(FEDFUNDS.id) ?? []} />
    </section>
    <section aria-label="Nigeria oil and petroleum">
      <p className="section-eyebrow">US EIA · NIGERIA</p>
      <h2>Oil production, consumption and reserves</h2>
      <div className={styles.grid}>
        {NIGERIA_ENERGY.map(series => <SeriesHistory key={series.id} series={series}
          annual={series.frequency === "annual"} points={history.get(series.id) ?? []} />)}
      </div>
      <article className={styles.card}>
        <h2>Proved crude oil reserves</h2>
        <p className="economy-pending">Pending verification</p>
        <p>EIA’s Nigeria brief cites OPEC for proved oil reserves. The international API has no Nigerian crude reserves series available for this chart.</p>
        <a href="https://www.eia.gov/international/analysis/country/NGA" target="_blank" rel="noreferrer">Read the EIA Nigeria brief ↗</a>
        <p>For Nigeria’s separate measure of oil and condensate reserves, see the{" "}
          <a href="https://www.nuprc.gov.ng/media/news/5fa3f1a3c8223aa7c4dc4a39" target="_blank" rel="noreferrer">
            NUPRC statement for 1 January 2026 ↗</a>.</p>
      </article>
    </section>
    <section aria-label="World Bank Nigeria indicators">
      <p className="section-eyebrow">WORLD BANK · NIGERIA</p>
      <h2>Historical annual indicators</h2>
      <div className={styles.grid}>{NIGERIA_WDI.map(series =>
        <SeriesHistory key={series.id} annual series={series} points={history.get(series.id) ?? []} />
      )}</div>
    </section>
    {headlines.length > 0 && <section className="macro-performance">
      <h2>Approved data history</h2>
      <div className="macro-performance-grid">{headlines.map(id =>
        <article className="performance-card" key={id}>
          <EconomicLineChart points={history.get(id) ?? []} title={INDICATORS.find(d => d.id === id)?.name ?? id} />
        </article>)}</div>
    </section>}
    <div className="economy-grid">{INDICATORS.filter(d => d.source !== "fred" && d.source !== "eia" && d.source !== "world_bank").map(definition => {
      const item = bySeries.get(definition.id);
      return <article className="economy-card" id={definition.id} key={definition.id}>
        <div className="economy-card-top"><span>{definition.category}</span><span>{definition.frequency.replaceAll("_", " ")}</span></div>
        <h2><Link href={"/economy/" + definition.id}>{definition.name}</Link></h2><p className="economy-definition">{definition.definition}</p>
        {item ? <>
          <p className="economy-value">{displayFigure(item)}<small><FreshnessBadge status={figureStatus(item, checked)} /></small></p>
          <div className="economy-source">
            <span>{periodLabel(item)}</span>
            <a href={item.sourceUri} target="_blank" rel="noreferrer">{item.sourceTitle} ↗</a>
          </div>
        </> : <p className="economy-pending">{figureStatus(undefined, checked, { held: held.has(definition.id), failed: failed.has(definition.id) })}</p>}
        {definition.caveat && <p className="economy-caveat">Note: {definition.caveat}</p>}
      </article>;
    })}</div>
  </div>;
}
