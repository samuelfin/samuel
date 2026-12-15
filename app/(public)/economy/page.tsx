import { INDICATORS } from "@/lib/catalog/indicators";
import { HEADLINE_INDICATOR_IDS } from "@/lib/catalog/indicators";
import { listPublicIndicatorHistory, listPublicIndicators, type PublicIndicator } from "@/lib/data/public";
import Link from "next/link";
import { EconomicLineChart } from "@/components/public/economic-line-chart";

export const metadata = { title: "Economy | SAMUEL", description: "Approved Nigerian macroeconomic observations with source and period." };

export default async function EconomyPage() {
  const result = await Promise.allSettled([listPublicIndicators(30), ...HEADLINE_INDICATOR_IDS.map((id) => listPublicIndicatorHistory(id, 24))]);
  const observations = result[0].status === "fulfilled" ? result[0].value : null;
  const bySeries = new Map((observations ?? []).map((item) => [item.seriesId, item]));
  const historyBySeries = new Map<string, PublicIndicator[]>();
  HEADLINE_INDICATOR_IDS.forEach((id, index) => { const series = result[index + 1]; historyBySeries.set(id, series.status === "fulfilled" ? series.value : []); });
  return <div className="section-page">
    <header className="section-hero"><p className="section-eyebrow">SAMUEL ECONOMY</p><h1>Nigeria’s economy, grounded in official releases.</h1><p>Track inflation, growth, monetary policy and external indicators. Every published observation includes its period and source; a missing value means it has not passed review for public display.</p><Link className="section-cta" href="/economy/inflation">Explore inflation intelligence <span aria-hidden="true">→</span></Link></header>
    {observations === null && <p className="section-empty">Approved observations are temporarily unavailable. Try again later.</p>}
    <section className="macro-performance"><div className="section-title-row"><div><p className="section-eyebrow">MACRO PERFORMANCE</p><h2>Approved data history</h2></div><span className="data-status">Source-verified series only</span></div><div className="macro-performance-grid">{HEADLINE_INDICATOR_IDS.map((id) => { const definition = INDICATORS.find((item) => item.id === id); return <article className="performance-card" key={id}><EconomicLineChart points={historyBySeries.get(id) ?? []} title={definition?.name ?? id} /></article>; })}</div></section>
    <div className="economy-grid">{INDICATORS.map((definition) => { const item = bySeries.get(definition.id); return <article className="economy-card" key={definition.id}><div className="economy-card-top"><span>{definition.category}</span><span>{definition.frequency.replaceAll("_", " ")}</span></div><h2>{definition.name}</h2><p className="economy-definition">{definition.definition}</p>{item ? <><p className="economy-value">{item.value}<small>{item.magnitude !== "units" ? ` ${item.magnitude}` : ""} {item.unit}</small></p><div className="economy-source"><span>{item.periodStart === item.periodEnd ? item.periodEnd : `${item.periodStart} – ${item.periodEnd}`}</span><a href={item.sourceUri} target="_blank" rel="noreferrer">{item.sourceTitle} ↗</a></div></> : <p className="economy-pending">Awaiting approved observation</p>}{definition.caveat && <p className="economy-caveat">Note: {definition.caveat}</p>}</article>; })}</div>
  </div>;
}
