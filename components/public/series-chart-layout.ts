/**
 * Pure layout helpers for the public series chart, kept apart from React so the
 * spacing rules can be tested.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sep 2026" from an ISO date. Written out by hand: en-GB formatting gives "Sept". */
export function monthLabel(isoDate: string): string {
  return `${MONTHS[Number(isoDate.slice(5, 7)) - 1]} ${isoDate.slice(0, 4)}`;
}

/** Axis text is 13px; a sans-serif character averages a little under 0.6em. */
export function estimateLabelWidth(label: string, fontSize = 13): number {
  return Math.ceil(label.length * fontSize * 0.6);
}

/**
 * Chooses which x-axis labels to draw so none overlap. The first label is anchored
 * at its left edge, the last at its right edge and the rest are centred, matching
 * the chart. The latest period is always labelled; the first is kept when it fits.
 */
export function pickAxisLabels(xs: number[], labels: string[], gap = 14): number[] {
  const n = xs.length;
  if (n === 0) return [];
  const last = n - 1;
  const box = (i: number) => {
    const w = estimateLabelWidth(labels[i]);
    const left = i === 0 ? xs[i] : i === last ? xs[i] - w : xs[i] - w / 2;
    return { left, right: left + w };
  };
  if (n === 1) return [0];
  const end = box(last);
  // Try every period, then every 2nd, 3rd…: the first even step with no overlaps wins,
  // so the axis reads at a regular rhythm. A label too close to the latest is dropped.
  for (let step = 1; step < n; step++) {
    const kept: number[] = [];
    let edge = -Infinity, fits = true;
    for (let i = 0; i < last; i += step) {
      const b = box(i);
      if (b.right + gap > end.left) break;
      if (b.left < edge + gap) { fits = false; break; }
      kept.push(i);
      edge = b.right;
    }
    if (fits) return [...kept, last];
  }
  return [last];
}
