import Link from "next/link";
import type { PublicIndicator } from "@/lib/data/public";
import { unitLabel } from "@/lib/catalog/indicators";
import type { Magnitude, Unit } from "@/lib/market-data/types";

const SNAPSHOTS = [
  { id: "cpi-headline-yoy", label: "Headline inflation", href: "/economy/inflation" },
  { id: "cpi-food-yoy", label: "Food inflation", href: "/economy/inflation" },
  { id: "gdp-real-growth-yoy", label: "GDP growth", href: "/economy" },
  { id: "mpr", label: "Monetary policy rate", href: "/economy" },
  { id: "usdngn-official", label: "Official USD / NGN", href: "/economy" },
  { id: "fx-reserves-gross", label: "Gross external reserves", href: "/economy" },
];

export function MacroSnapshot({ indicators }: { indicators: PublicIndicator[] }) {
  const bySeries = new Map(indicators.map((item) => [item.seriesId, item]));
  return <section className="dashboard-panel macro-snapshot" aria-labelledby="macro-snapshot-title"><header className="panel-title"><h2 id="macro-snapshot-title">Economic snapshot</h2><Link href="/economy">Economy →</Link></header><div className="macro-grid">{SNAPSHOTS.map((metric) => { const item = bySeries.get(metric.id); const unit = item ? unitLabel(item.unit as Unit, item.magnitude as Magnitude) : ""; return <Link className="macro-tile" href={metric.href} key={metric.id}><span>{metric.label}</span><strong className={item ? undefined : "is-pending"}>{item ? `${item.value} ${unit}` : "Pending verification"}</strong>{item && <small>{item.periodEnd} · {item.sourceTitle}</small>}</Link>; })}</div></section>;
}
