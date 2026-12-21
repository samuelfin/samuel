import Link from "next/link";
import { FEDFUNDS, HEADLINE_INDICATOR_IDS, INDICATORS, NIGERIA_ENERGY, NIGERIA_WDI, unitLabel } from "@/lib/catalog/indicators";
import { listPublicIndicatorHistory } from "@/lib/data/public";
import { EconomicLineChart } from "@/components/public/economic-line-chart";
import { SeriesHistory } from "@/components/public/series-history";
import styles from "@/components/public/series-history.module.css";

export const metadata = { title: "Economy | SAMUEL", description: "Nigerian economic indicators and US oil production with reported figures and sources." };
const featured = ["wb-nga-gdp-usd", "eia-us-crude-production"];
const histories = INDICATORS.map(series => series.id);

export default async function EconomyPage() {
  const results = await Promise.allSettled(histories.map(id => listPublicIndicatorHistory(id, 24)));

  const history = new Map(histories.map((id, i) => {
    const result = results[i];
    return [id, result.status === "fulfilled" ? result.value : []] as const;
  }));
  const bySeries = new Map(histories.map(id => [id, history.get(id)?.at(-1)]));
  const headlines = HEADLINE_INDICATOR_IDS.filter(id => (history.get(id)?.length ?? 0) >= 2);
  return <div className="section-page">
    <header className="section-hero">
      <p className="section-eyebrow">SAMUEL ECONOMY</p>
      <h1>Nigeria’s economy and oil markets</h1>
      <p>Select a point to see its value or expand the table for the original reported figures.</p>
      <Link className="section-cta" href="/economy/inflation">Explore inflation intelligence <span aria-hidden="true">→</span></Link>
    </header>
    {(results.some(r => r.status === "rejected")) &&
      <p className="section-empty">Some observations are temporarily unavailable. Try again later.</p>}
    <section className="section-card section-wide">
      <p className="section-eyebrow">REPORTED DATA</p><h2>Latest economic indicators</h2>
      {results.some(result => result.status === "fulfilled" && result.value.length) ?
        <div className="reader-scroll" tabIndex={0} role="region" aria-label="Latest economic figures">
          <table><thead><tr><th>Indicator</th><th>Latest</th><th>Period</th><th>Published</th><th>Source</th></tr></thead>
            <tbody>{INDICATORS.map(series => {
              const item = bySeries.get(series.id);
              if (!item) return null;
              return <tr key={series.id}>
                <th scope="row">{series.name}<small>{series.frequency.replaceAll("_", " ")}</small></th>
                <td>{item.value.replace(/^-?\d+/, digits => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ","))} {unitLabel(series.unit, series.magnitude)}</td>
                <td>{item.periodStart !== item.periodEnd && item.periodStart + " – "}{item.periodEnd}</td>
                <td>{featured.includes(series.id) && item.publishedAt?.startsWith("2026-12-15") && !item.correctionReason
                  ? "Pending verification" : item.publishedAt?.slice(0,10) ?? "Pending verification"}</td>
                <td><a href={item.sourceUri} target="_blank" rel="noreferrer">{item.sourceTitle} ↗</a>
                  <small>Retrieved {item.retrievedAt.slice(0,10)}{item.sourcePage && " · p. " + item.sourcePage}</small>
                  {item.correctionReason && <small>Correction · {item.correctionReason}</small>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div> : <p>Pending verification</p>}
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
      <h2>Annual indicators</h2>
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
      return <article className="economy-card" key={definition.id}>
        <div className="economy-card-top"><span>{definition.category}</span><span>{definition.frequency.replaceAll("_", " ")}</span></div>
        <h2>{definition.name}</h2><p className="economy-definition">{definition.definition}</p>
        {item ? <>
          <p className="economy-value">{item.value}<small> {unitLabel(definition.unit, definition.magnitude)}</small></p>
          <div className="economy-source">
            <span>{item.periodStart === item.periodEnd ? item.periodEnd : item.periodStart + " – " + item.periodEnd}</span>
            <a href={item.sourceUri} target="_blank" rel="noreferrer">{item.sourceTitle} ↗</a>
          </div>
        </> : <p className="economy-pending">Pending verification</p>}
        {definition.caveat && <p className="economy-caveat">Note: {definition.caveat}</p>}
      </article>;
    })}</div>
  </div>;
}
