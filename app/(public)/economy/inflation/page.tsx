import { listPublicIndicatorHistory, listPublicIndicators } from "@/lib/data/public";
import { EconomicLineChart } from "@/components/public/economic-line-chart";

export const metadata = { title: "Inflation | SAMUEL Economy", description: "Approved NBS inflation observations with source-linked periods." };

export default async function InflationPage() {
  const [historyResult, latestResult] = await Promise.allSettled([listPublicIndicatorHistory("cpi-headline-yoy", 36), listPublicIndicators(30)]);
  const history = historyResult.status === "fulfilled" ? historyResult.value : [];
  const latest = latestResult.status === "fulfilled" ? latestResult.value : [];
  const headline = latest.find((item) => item.seriesId === "cpi-headline-yoy");
  const food = latest.find((item) => item.seriesId === "cpi-food-yoy");
  return <div className="section-page"><header className="section-hero"><p className="section-eyebrow">SAMUEL ECONOMY · PRICES</p><h1>Inflation, by reported period.</h1><p>Headline and food CPI observations are shown only after source and display-rights review. The NBS CPI rebasing makes cross-period comparisons sensitive to the published linking method.</p></header><div className="inflation-highlights">{[{ label: "Headline inflation", item: headline }, { label: "Food inflation", item: food }].map(({ label, item }) => <article className="inflation-stat" key={label}><span>{label}</span><strong>{item ? `${item.value} ${item.unit === "percent" ? "%" : item.unit}` : "Awaiting approved observation"}</strong><small>{item ? `${item.periodEnd} · ${item.sourceTitle}` : "No display-approved NBS observation"}</small>{item && <a href={item.sourceUri} target="_blank" rel="noreferrer">Open source ↗</a>}</article>)}</div><section className="section-card section-wide"><div className="section-title-row"><div><p className="section-eyebrow">MACRO PERFORMANCE</p><h2>Headline CPI trend</h2></div><span className="data-status">Approved values only</span></div>{historyResult.status === "rejected" ? <p className="section-empty">Inflation history is temporarily unavailable.</p> : <EconomicLineChart points={history} title="Headline inflation, year-on-year" />}</section><section className="inflation-method"><strong>How to read this series</strong><p>These are reported year-on-year CPI changes, not SFI estimates. Every observation links to its source and reporting period. The 2025 CPI rebasing can affect comparisons across the rebasing; consult the published linking method.</p></section></div>;
}
