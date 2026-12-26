import Link from "next/link";
import type { PublicIndicator } from "@/lib/data/public";
import { INDICATORS } from "@/lib/catalog/indicators";
import { headlines, displayFigure, freshness, periodLabel } from "@/lib/indicator-display";
import { FreshnessBadge } from "./freshness-badge";
import styles from "./indicator-tape.module.css";

export function MarketIndicatorStrip({ indicators, checked, failed = false }: { indicators: PublicIndicator[]; checked: number; failed?: boolean }) {
  const cells = headlines.flatMap(id => {
    const series = INDICATORS.find(s => s.id === id)!;
    const p = indicators.find(item => item.seriesId === id);
    if (!p) return [];
    const status = freshness(p, checked);
    if (status === "Under review") return [];
    return <span key={id} className={styles.cell}>
      <b>{series.name}</b>
      <strong>{displayFigure(p)}</strong>
      <small>{periodLabel(p)} · {series.source.toUpperCase()}</small>
      <small><FreshnessBadge status={status} /></small>
    </span>;
  });
  if (!cells.length) return <div className={styles.bar}>
    <div className={styles.empty}><b>Nigerian economic releases</b>
      <span>{failed ? "Temporarily unavailable" : "Pending verification"}</span>
      <Link href="/economy">Historical indicators →</Link>
    </div>
  </div>;
  return <section className={styles.bar} aria-label="Nigerian economic releases">
    <div className={styles.window} tabIndex={0} aria-label="Economic indicators">
      <div className={styles.track}>
        <div className={styles.group}>{cells}</div>
        <div className={styles.group} aria-hidden="true">{cells}</div>
      </div>
    </div>
  </section>;
}
