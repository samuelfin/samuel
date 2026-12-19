import { describe, expect, it } from "vitest";
import { estimateLabelWidth, monthLabel, pickAxisLabels } from "./series-chart-layout";

/** Left and right edge of each kept label, using the same anchoring as the chart. */
function boxes(xs: number[], labels: string[], kept: number[]) {
  return kept.map(i => {
    const w = estimateLabelWidth(labels[i]);
    const left = i === 0 ? xs[i] : i === xs.length - 1 ? xs[i] - w : xs[i] - w / 2;
    return [left, left + w] as const;
  });
}

const twelveMonths = ["Dec 2025", "Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026", "May 2026",
  "Jun 2026", "Jul 2026", "Aug 2026", "Sep 2026", "Oct 2026", "Nov 2026"];

describe("pickAxisLabels", () => {
  for (const width of [320, 536, 900, 1700]) {
    it(`never lets two date labels overlap at ${width}px`, () => {
      const xs = twelveMonths.map((_, i) => 56 + (width - 74) * i / 11);
      const kept = pickAxisLabels(xs, twelveMonths);
      const b = boxes(xs, twelveMonths, kept);
      for (let i = 1; i < b.length; i++) expect(b[i][0]).toBeGreaterThanOrEqual(b[i - 1][1]);
      expect(kept[0]).toBe(0);
      expect(kept.at(-1)).toBe(11);
    });
  }

  it("shows more dates when there is room", () => {
    const xsWide = twelveMonths.map((_, i) => 56 + 1600 * i / 11);
    const xsNarrow = twelveMonths.map((_, i) => 56 + 260 * i / 11);
    expect(pickAxisLabels(xsWide, twelveMonths).length).toBeGreaterThan(pickAxisLabels(xsNarrow, twelveMonths).length);
  });

  it("keeps only the latest label when even two would collide", () => {
    expect(pickAxisLabels([0, 10], ["Dec 2025", "Jan 2026"])).toEqual([1]);
  });
});

describe("monthLabel", () => {
  it("writes September as Sep, not Sept", () => {
    expect(monthLabel("2026-09-01")).toBe("Sep 2026");
    expect(monthLabel("2025-12-01")).toBe("Dec 2025");
  });
});
