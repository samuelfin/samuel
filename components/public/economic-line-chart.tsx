import type { PublicIndicator } from "@/lib/data/public";

export function EconomicLineChart({ points, title }: { points: PublicIndicator[]; title: string }) {
  const numeric = points.flatMap((point) => {
    const value = Number(point.value);
    return Number.isFinite(value) ? [{ point, value }] : [];
  });
  if (numeric.length < 2) return <div className="chart-empty"><strong>History chart is waiting for approved releases.</strong><span>Once two or more source-verified periods are approved, the trend will appear here.</span></div>;
  const values = numeric.map(({ value }) => value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coordinates = numeric.map(({ value }, index) => `${(index / (numeric.length - 1)) * 700},${210 - ((value - min) / span) * 170}`);
  const source = numeric[numeric.length - 1].point;
  return <figure className="economic-chart"><figcaption>{title} · {numeric.length} approved periods <span>Latest source: <a href={source.sourceUri} target="_blank" rel="noreferrer">{source.sourceTitle} ↗</a></span></figcaption><svg viewBox="0 0 700 240" role="img" aria-label={`${title} trend chart built from ${numeric.length} approved observations`}><line x1="0" y1="210" x2="700" y2="210"/><polyline points={coordinates.join(" ")} fill="none"/><circle cx={coordinates.at(-1)?.split(",")[0]} cy={coordinates.at(-1)?.split(",")[1]} r="5"/><text x="0" y="235">{numeric[0].point.periodEnd}</text><text x="700" y="235" textAnchor="end">{numeric.at(-1)?.point.periodEnd}</text></svg><p>Each plotted point is an approved observation. No missing periods are estimated.</p></figure>;
}
