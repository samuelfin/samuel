import Link from "next/link";
import { INDICATORS, NIGERIA_WDI, unitLabel } from "@/lib/catalog/indicators";
import type { PublicIndicator } from "@/lib/data/public";
import { formatDecimal, isDecimalString } from "@/lib/format";
import { PROVIDERS } from "@/lib/providers/registry";
import { Panel } from "./ui";

export const OVERVIEW_SERIES = [
  "wb-nga-gdp-usd", "wb-nga-growth", "wb-nga-inflation",
  "wb-nga-fx-rate", "eia-nga-production", "fred-us-fedfunds",
] as const;

const month = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

function displayValue(item: PublicIndicator) {
  switch (item.seriesId) {
    case "wb-nga-gdp-usd": return <>US$ {formatDecimal(String(Number(item.value) / 1e9))}<small>bn</small></>;
    case "wb-nga-fx-rate": return <>₦{formatDecimal(item.value)}<small> / US$</small></>;
    case "eia-nga-production": return <>{formatDecimal(String(Number(item.value) / 1000), 3)}<small>m bbl/day</small></>;
    default: return <>{formatDecimal(item.value)}%</>;
  }
}

export function EconomicSnapshot({ items, failed }: { items: PublicIndicator[]; failed: boolean }) {
  const cards = OVERVIEW_SERIES.flatMap(id => {
    const item = items.find(row => row.seriesId === id);
    const series = INDICATORS.find(entry => entry.id === id);
    if (!series || !item || !isDecimalString(item.value) || item.providerId !== series.source ||
        item.unit !== series.unit || item.magnitude !== (series.magnitude ?? "units") ||
        !/^https?:\/\//i.test(item.sourceUri)) return [];
    const period = series.frequency === "annual" ? item.periodEnd.slice(0, 4) : month.format(new Date(item.periodEnd));
    const credit = NIGERIA_WDI.find(entry => entry.id === id)?.credit;
    const datePending = !item.publishedAt || (id === "wb-nga-gdp-usd" &&
      item.publishedAt.startsWith("2026-12-15") && !item.correctionReason);
    return [<article key={id} className="metric">
      <h3 className="metric-label">{id === "wb-nga-fx-rate" ? "USD/NGN · annual average" : series.name}</h3>
      <strong className="metric-value">{displayValue(item)}</strong>
      <div className="metric-foot">
        <time dateTime={item.periodEnd}>{period}</time>
        <a href={item.sourceUri} target="_blank" rel="noreferrer">{PROVIDERS[series.source].shortName} ↗</a>
      </div>
      {datePending && <small>Publication date pending verification</small>}
      <details>
        <summary>Reported figure</summary>
        <p>{item.value} {unitLabel(series.unit, series.magnitude)}</p>
        <p>{series.definition}</p>
        <p>{item.periodStart} – {item.periodEnd}</p>
        <p>{item.sourceTitle}{item.sourcePage ? " · p. " + item.sourcePage : ""}</p>
        {credit && <p>{credit}</p>}
        {!datePending && <p>Published {item.publishedAt?.slice(0, 10)}</p>}
        {item.reviewedAt && <p>Reviewed {item.reviewedAt.slice(0, 10)}</p>}
        <p>Retrieved {item.retrievedAt.slice(0, 10)}</p>
        {item.correctionReason && <p>Correction · {item.correctionReason}</p>}
      </details>
    </article>];
  });
  return <Panel title="Historical economic indicators" meta={<Link href="/economy">All charts →</Link>}>
    <div className="overview-economy">{cards}</div>
    {failed && <p className="panel-note">Some economic figures are temporarily unavailable.</p>}
    {!cards.length && !failed && <p className="panel-note">Pending verification</p>}
    {cards.length > 0 && <div className="panel-note">
      {items.some(row => row.providerId === "world_bank") && <>World Bank · World Development Indicators · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. </>}
      {items.some(row => row.providerId === "fred") && <>Board of Governors of the Federal Reserve System (US) via FRED. This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</>}
    </div>}
  </Panel>;
}
