import Link from "next/link";
import type { PublicIndicator } from "@/lib/data/public";
import { INDICATORS, LICENCE_GATED } from "@/lib/catalog/indicators";
import { PROVIDERS } from "@/lib/providers/registry";
import { headlines, displayFigure, figureStatus, periodLabel } from "@/lib/indicator-display";
import { FreshnessBadge } from "./freshness-badge";
import styles from "./freshness-badge.module.css";

export function MacroSnapshot({ indicators, checked, review = [], unavailable = [] }: {
  indicators: PublicIndicator[]; checked: number; review?: string[]; unavailable?: string[];
}) {
  return <section className="dashboard-panel macro-snapshot" aria-labelledby="macro-snapshot-title">
    <header className="panel-title"><h2 id="macro-snapshot-title">Current market indicators</h2>
      <Link href="/economy">Economy →</Link>
    </header>
    <div className="macro-grid">{headlines.map(id => {
      const series = INDICATORS.find(s => s.id === id)!;
      const item = indicators.find(p => p.seriesId === id);
      const status = figureStatus(item, checked, { failed: unavailable.includes(id), held: review.includes(id) });
      return <div className="macro-tile" key={id}>
        <Link href={"/economy/" + id}>{series.name}</Link>
        {!item || status === "Under review" ? <strong className="is-pending">{status}</strong> : <>
          <strong>{displayFigure(item)}</strong>
          <div className={styles.meta}>
            <span>{periodLabel(item)}</span>
            <FreshnessBadge status={status} />
            <span>Verified · {PROVIDERS[series.source].name}</span>
            <a href={item.sourceUri} target="_blank" rel="noreferrer">View original source ↗</a>
          </div>
        </>}
      </div>;
    })}
    {LICENCE_GATED.map(({ name, reason }) => <div className="macro-tile" key={name}>
      <span>{name}</span><strong className="is-pending">Pending verification</strong>
      <div className={styles.meta}>{reason}</div>
    </div>)}
    </div>
  </section>;
}
