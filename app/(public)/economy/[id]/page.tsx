import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { EconomicLineChart } from "@/components/public/economic-line-chart";
import { FreshnessBadge, FreshnessKey } from "@/components/public/freshness-badge";
import styles from "@/components/public/freshness-badge.module.css";
import { SeriesHistory } from "@/components/public/series-history";
import { SnapshotRefresh } from "@/components/public/snapshot-refresh";
import { FEDFUNDS, INDICATORS, NIGERIA_ENERGY, NIGERIA_WDI, unitLabel } from "@/lib/catalog/indicators";
import { checkedHistories } from "@/lib/data/public";
import { displayFigure, figureStatus, periodLabel, publishedDate, releaseWindow, seriesTitle } from "@/lib/indicator-display";
import { PROVIDERS } from "@/lib/providers/registry";

type Props = { params: Promise<{ id: string }> };
const find = (id: string) => INDICATORS.find(series => series.id === id);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const series = find((await params).id);
  return series ? { title: seriesTitle(series) + " | SAMUEL Economy", description: series.definition } : {};
}

export default async function IndicatorPage({ params }: Props) {
  await connection();
  const series = find((await params).id);
  if (!series) notFound();
  const { results: [result], held, checked } = await checkedHistories([series.id], 60);
  const failed = result.status === "rejected";
  const points = result.status === "fulfilled" ? result.value : [];
  // While the newest figure is held, an older one must not stand in as the latest.
  const latest = held.has(series.id) ? undefined : points.at(-1);
  const window = latest && releaseWindow(latest);
  const provider = PROVIDERS[series.source];
  const international = ["world_bank", "eia", "fred"].includes(series.source);
  const charted = [FEDFUNDS, ...NIGERIA_ENERGY, ...NIGERIA_WDI].find(entry => entry.id === series.id);
  return <div className="section-page"><div className={styles.stack}>
    <header className="section-hero">
      <p className="section-eyebrow"><Link href="/economy">SAMUEL ECONOMY</Link> · {series.category.toUpperCase()}</p>
      <h1>{seriesTitle(series)}</h1><p>{series.definition}</p>
    </header>
    <SnapshotRefresh checked={checked} failed={failed} />
    <section className="section-card" aria-label="Latest figure">
      {failed ? <p className="section-empty">This indicator is temporarily unavailable. Try again later.</p> : <>
        <FreshnessBadge status={figureStatus(latest, checked, { held: held.has(series.id) })} />
        {latest && <div className={styles.figure}>{displayFigure(latest)}</div>}
        <dl className={styles.facts}>
          {latest && <>
            <dt>Period</dt><dd>{periodLabel(latest)} ({latest.periodStart === latest.periodEnd ? latest.periodEnd : latest.periodStart + " to " + latest.periodEnd})</dd>
            <dt>Reported figure</dt><dd>{latest.value} {unitLabel(series.unit, series.magnitude)}</dd>
            <dt>Published</dt><dd>{publishedDate(latest) ?? "Pending verification"}</dd>
            <dt>Retrieved</dt><dd>{latest.retrievedAt.slice(0, 10)}</dd>
            {window && <><dt>Next release looked for by</dt><dd>{window.due}. SFI’s monitoring date, not a publisher deadline.</dd></>}
            {latest.correctionReason && <><dt>Correction</dt><dd>{latest.correctionReason}</dd></>}
          </>}
          <dt>Source</dt><dd>{latest ? <><a href={latest.sourceUri} target="_blank" rel="noreferrer">{latest.sourceTitle} ↗</a>
            {latest.sourcePage && ", page or row " + latest.sourcePage} · {provider.name}</> : provider.name}</dd>
          <dt>Frequency</dt><dd>{series.frequency.replaceAll("_", " ")}</dd>
          {series.caveat && <><dt>Note</dt><dd>{series.caveat}</dd></>}
        </dl>
      </>}
    </section>
    {points.length > 0 && (international ?
      <SeriesHistory annual={series.frequency === "annual"} series={charted} points={points} /> :
      <section className="section-card">
        <h2>History</h2>
        <EconomicLineChart points={points} title={series.name} />
        <div className="reader-scroll" tabIndex={0} role="region" aria-label="Reported figures by period">
          <table><thead><tr><th>Period</th><th>Figure</th><th>Reported</th><th>Published</th><th>Source</th></tr></thead>
            <tbody>{[...points].reverse().map(p => <tr key={p.id}>
              <th scope="row">{periodLabel(p)}</th><td>{displayFigure(p)}</td><td>{p.value}</td>
              <td>{publishedDate(p) ?? "Pending verification"}</td>
              <td><a href={p.sourceUri} target="_blank" rel="noreferrer">{p.sourceTitle} ↗</a>
                {p.correctionReason && <small>Correction · {p.correctionReason}</small>}</td>
            </tr>)}</tbody></table>
        </div>
      </section>)}
    {series.source === "fred" && <p>This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</p>}
    <FreshnessKey />
  </div></div>;
}
