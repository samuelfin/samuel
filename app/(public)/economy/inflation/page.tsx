import { SnapshotRefresh } from "@/components/public/snapshot-refresh";
import { FRESHNESS_MEANING, displayFigure, periodLabel, figureStatus } from "@/lib/indicator-display";
import { FreshnessBadge } from "@/components/public/freshness-badge";
import { connection } from "next/server";
import { checkedHistories } from "@/lib/data/public";
import { EconomicLineChart } from "@/components/public/economic-line-chart";

export const metadata = { title: "Inflation | SAMUEL Economy", description: "Approved NBS inflation observations with source-linked periods." };

export default async function InflationPage() {
  await connection();
  const { results: [historyResult, latestResult], held, checked } = await checkedHistories(["cpi-headline-yoy", "cpi-food-yoy"], 36);
  const history = historyResult.status === "fulfilled" ? historyResult.value : [];
  const latest = latestResult.status === "fulfilled" ? latestResult.value : [];
  // While the newest figure is held, an older one must not stand in as the latest.
  const headline = held.has("cpi-headline-yoy") ? undefined : history.at(-1);
  const food = held.has("cpi-food-yoy") ? undefined : latest.at(-1);
  return <div className="section-page"><header className="section-hero"><p className="section-eyebrow">SAMUEL ECONOMY · PRICES</p><h1>Inflation, by reported period.</h1><p>Headline and food CPI observations are shown only after source and display-rights review. The NBS CPI rebasing makes cross-period comparisons sensitive to the published linking method.</p></header><SnapshotRefresh checked={checked} failed={historyResult.status === "rejected" || latestResult.status === "rejected"} /><div className="inflation-highlights">{[{ label: "Headline inflation", item: headline, status: figureStatus(headline, checked, { held: held.has("cpi-headline-yoy"), failed: historyResult.status === "rejected" }) },
    { label: "Food inflation", item: food, status: figureStatus(food, checked, { held: held.has("cpi-food-yoy"), failed: latestResult.status === "rejected" }) }].map(({ label, item, status }) => <article className="inflation-stat" key={label}><span>{label}</span><strong>{item ? displayFigure(item) : status}</strong><small>{item ? <>{periodLabel(item)} · {item.sourceTitle} · <FreshnessBadge status={status} /></> : status === "Pending verification" ? "No display-approved NBS observation" : FRESHNESS_MEANING[status]}</small>{item && <a href={item.sourceUri} target="_blank" rel="noreferrer">Open source ↗</a>}</article>)}</div><section className="section-card section-wide"><div className="section-title-row"><div><p className="section-eyebrow">MACRO PERFORMANCE</p><h2>Headline CPI trend</h2></div><span className="data-status">Approved values only</span></div>{historyResult.status === "rejected" ? <p className="section-empty">Inflation history is temporarily unavailable.</p> : <EconomicLineChart points={history} title="Headline inflation, year-on-year" />}</section><section className="inflation-method"><strong>How to read this series</strong><p>These are reported year-on-year CPI changes, not SFI estimates. Every observation links to its source and reporting period. The 2025 CPI rebasing can affect comparisons across the rebasing; consult the published linking method.</p></section></div>;
}
