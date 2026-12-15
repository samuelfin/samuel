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
  return <section className="macro-snapshot" aria-labelledby="macro-snapshot-title"><header className="section-title-row"><div><p className="section-eyebrow">SOURCE-LINKED OBSERVATIONS</p><h2 id="macro-snapshot-title">Economic snapshot</h2></div><Link href="/economy">Explore economic intelligence <span aria-hidden="true">→</span></Link></header><div className="macro-grid">{SNAPSHOTS.map((metric) => { const item = bySeries.get(metric.id); const unit = item ? unitLabel(item.unit as Unit, item.magnitude as Magnitude) : ""; return <Link className="macro-tile" href={metric.href} key={metric.id}><span>{metric.label}</span><strong>{item ? `${item.value} ${unit}` : "Awaiting approved observation"}</strong><small>{item ? `${item.periodEnd} · ${item.sourceTitle}` : "Source review required"}</small></Link>; })}</div></section>;
}
