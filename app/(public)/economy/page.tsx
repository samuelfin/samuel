import Link from "next/link";
import { HEADLINE_INDICATOR_IDS, INDICATORS, NIGERIA_WDI, unitLabel } from "@/lib/catalog/indicators";
import { listPublicIndicatorHistory, listPublicIndicators } from "@/lib/data/public";
import { EconomicLineChart } from "@/components/public/economic-line-chart";
import { SeriesHistory } from "@/components/public/series-history";
import styles from "@/components/public/series-history.module.css";

export const metadata = { title: "Economy | SAMUEL", description: "Nigerian economic indicators and US oil production with reported figures and sources." };
const featured = ["wb-nga-gdp-usd", "eia-us-crude-production"];
const histories = [...featured, ...HEADLINE_INDICATOR_IDS, ...NIGERIA_WDI.map(d => d.id)];

export default async function EconomyPage() {
  const [latest, ...results] = await Promise.allSettled([
    listPublicIndicators(30, { includeInternational: true }),
    ...histories.map(id => listPublicIndicatorHistory(id, 24)),
  ]);
  const bySeries = new Map((latest.status === "fulfilled" ? latest.value : []).map(item => [item.seriesId, item]));
  const history = new Map(histories.map((id, i) => {
    const result = results[i];
    return [id, result.status === "fulfilled" ? result.value : []] as const;
  }));
  const headlines = HEADLINE_INDICATOR_IDS.filter(id => (history.get(id)?.length ?? 0) >= 2);
  return <div className="section-page">
    <header className="section-hero">
      <p className="section-eyebrow">SAMUEL ECONOMY</p>
      <h1>Nigeria’s economy and US oil production</h1>
      <p>Select a point to see its value or expand the table for the original reported figures.</p>
      <Link className="section-cta" href="/economy/inflation">Explore inflation intelligence <span aria-hidden="true">→</span></Link>
    </header>
    {(latest.status === "rejected" || results.some(r => r.status === "rejected")) &&
      <p className="section-empty">Some observations are temporarily unavailable. Try again later.</p>}
    <section className={styles.grid} aria-label="Historical indicators">
      {featured.map(id => <SeriesHistory key={id} annual={id === "wb-nga-gdp-usd"} points={history.get(id) ?? []} />)}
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
    <div className="economy-grid">{INDICATORS.filter(d => !featured.includes(d.id) && d.source !== "world_bank").map(definition => {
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
