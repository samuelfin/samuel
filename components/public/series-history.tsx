"use client";

import { useEffect, useRef, useState } from "react";
import type { PublicIndicator } from "@/lib/data/public";
import type { FEDFUNDS, NIGERIA_ENERGY, NIGERIA_WDI } from "@/lib/catalog/indicators";
import { monthLabel, pickAxisLabels } from "./series-chart-layout";
import styles from "./series-history.module.css";

/** Chart geometry in CSS pixels; the SVG is drawn at its real width so text never scales. */
const CHART_H = 230, LEFT = 56, RIGHT = 18, TOP = 12, BASE = CHART_H - 40, LABEL_Y = CHART_H - 14;

/** The chart's rendered width, measured after mount; 536 until then (and on the server). */
function useChartWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(536);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const price = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function SeriesHistory({ points, annual, series }: {
  points: PublicIndicator[]; annual: boolean; series?: (typeof NIGERIA_WDI | typeof NIGERIA_ENERGY)[number] | typeof FEDFUNDS;
}) {
  const [selected, select] = useState<string | null>(null);
  const [chartRef, chartWidth] = useChartWidth();
  const title = series?.id === "wb-nga-fx-rate" ? "USD/NGN · annual average" : series?.name ?? (annual ? "Nigeria GDP" : "US crude oil production");
  const population = series?.unit === "count";
  const percent = series?.unit === "percent";
  const fred = series?.source === "fred";
  const energy = series ? series.source === "eia" : !annual;
  // Dollar aggregates (GDP, reserves, remittances, FDI) chart in billions; per-person stays in dollars.
  const billions = !series || (series.unit === "USD" && series.id !== "wb-nga-percapita");
  const fx = series?.unit === "NGN_per_USD";
  const divisor = energy ? 1000 : population ? 1e6 : billions ? 1e9 : 1;
  const rows = points.map(p => {
    const year = Number(p.periodStart.slice(0, 4));
    const slot = annual ? year : year * 12 + Number(p.periodStart.slice(5, 7));
    const value = Number(p.value) / divisor;
    return { ...p, slot, amount: value, label: annual ? String(year) : monthLabel(p.periodStart) };
  });
  const latest = rows.at(-1);
  if (!latest) return <article className={styles.card}><h2>{title}</h2>
    {series && <p>{series.definition}</p>}<p className="economy-pending">Pending verification</p></article>;
  const current = rows.find(p => p.periodEnd === selected) ?? latest;
  const low = Math.min(...rows.map(r => r.amount));
  const high = Math.max(...rows.map(r => r.amount));
  const scale = Math.pow(10, Math.floor(Math.log10((high - low || 1) / 4)));
  const step = Math.ceil((high - low || 1) / 4 / scale) * scale;
  const bottom = Math.floor(low / step) * step;
  const count = Math.max(1, Math.ceil((high - bottom) / step));
  const width = latest.slot - rows[0].slot || 1;
  const plotW = chartWidth - LEFT - RIGHT;
  const x = (slot: number) => LEFT + plotW * (slot - rows[0].slot) / width;
  const y = (v: number) => BASE - (BASE - TOP) * (v - bottom) / (count * step);
  const labelled = new Set(pickAxisLabels(rows.map(r => x(r.slot)), rows.map(r => r.label)));
  const hit = Math.min(36, plotW / width);
  const colour = annual ? "var(--pub-series-annual)" : "var(--pub-series-monthly)";
  const unit = energy ? "million barrels/day" : population ? "million people" : billions ? "billion" : fx ? "naira per US$" : "";
  const axis = energy ? "Million barrels per day" : population ? "Millions of people" :
    percent ? "Percent" : fx ? "Naira per US dollar" : billions ? "Current US$ · billions" : "Current US$ per person";
  const format = (v: number) => percent ? price.format(v) + "%" : fx ? "₦" + price.format(v) :
    energy ? v.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : population ? price.format(v) : (v < 0 ? "−$" : "$") + Math.abs(v).toLocaleString("en-US",{ minimumFractionDigits:2, maximumFractionDigits:2 });
  return <article className={styles.card}>
    <div className={styles.top}><span>{fred ? "FRED" : energy ? "US EIA" : "World Bank"} · Historical</span><span>{annual ? "Annual" : "Monthly"}</span></div>
    <h2>{title}</h2>
    <div className={styles.number} aria-live="polite">
      <strong>{format(current.amount)}</strong> {unit}
      <span>{current.label}</span>
    </div>
    {!current.publishedAt && <p className="economy-pending" role="status">
      Period ending {current.periodEnd} · Publication date pending verification
      {current.reviewedAt && <> · Value reviewed {date.format(new Date(current.reviewedAt))}</>}
    </p>}
    <div className={styles.axis}>{axis}</div>
    {rows.length < 2 ? <p>More approved periods are needed for a chart.</p> :
    <div ref={chartRef} className={styles.plotWrap}>
    <svg className={styles.plot} width={chartWidth} height={CHART_H} viewBox={`0 0 ${chartWidth} ${CHART_H}`} role="group" aria-label={title + " history. Select a point to inspect its value."}
      onMouseLeave={() => select(null)}>
      {Array.from({length:count+1},(_,i) => {
        const tick = bottom + step * i;
        return <g key={i}><text x={LEFT - 10} y={y(tick)+4} textAnchor="end">{Number(tick.toFixed(3))}</text>
          <line x1={LEFT} x2={chartWidth - RIGHT} y1={y(tick)} y2={y(tick)} stroke="var(--pub-line)" strokeDasharray={i ? "3 4" : undefined}/></g>;
      })}
      {rows.map((p,i) => {
        const prev = rows[i-1];
        const active = current === p;
        const choose = () => select(p.periodEnd);
        return <g key={p.periodEnd}>
          {prev && prev.slot+1 === p.slot && <line x1={x(prev.slot)} y1={y(prev.amount)} x2={x(p.slot)} y2={y(p.amount)} stroke={colour} strokeWidth="3" />}
          {active && <line x1={x(p.slot)} x2={x(p.slot)} y1={y(p.amount)} y2={BASE} stroke={colour} strokeDasharray="4 3"/>}
          <circle cx={x(p.slot)} cy={y(p.amount)} r={active ? 6 : 3.5} stroke="var(--pub-card)" strokeWidth="1.5" fill={colour}/>
          {labelled.has(i) &&
            <text x={x(p.slot)} y={LABEL_Y} textAnchor={i===0?"start":i===rows.length-1?"end":"middle"}>{p.label}</text>}
          <rect x={x(p.slot)-hit/2} width={hit} y={TOP - 8} height={BASE - TOP + 16}
            fill="transparent" tabIndex={0} role="button" aria-label={p.label+" "+format(p.amount)+" "+unit}
            onMouseEnter={choose} onFocus={choose} onClick={choose} onBlur={() => select(null)}
            onKeyDown={e => { if (e.key==="Enter" || e.key===" ") { e.preventDefault(); choose(); } if (e.key==="Escape") select(null); }}/>
        </g>;
      })}
    </svg></div>}
    <details className={styles.data}>
      <summary>Reported figures · {rows.length} periods</summary>
      <table><thead><tr><th>Period</th><th>{population ? "People" : percent ? "%" : energy ? "Thousand bbl/day" : fx ? "Naira per US$" : "Current US$"}</th><th>{fred ? "Source date" : energy ? "EIA edition" : "WDI release"}</th></tr></thead>
        <tbody>{[...rows].reverse().map(p => <tr key={p.periodEnd}><td>{p.publishedAt ? p.label : <>Period ending {p.periodEnd}</>}</td>
          <td>{p.value.replace(/^\d+/, digits => digits.replace(/\B(?=(\d{3})+(?!\d))/g,","))}</td>
          <td>{!p.publishedAt || (!series && p.publishedAt.slice(0,10) === "2026-12-15" && !p.correctionReason)
            ? "Publication date pending verification" : date.format(new Date(p.publishedAt))}</td>
        </tr>)}</tbody></table>
    </details>
    <footer className={styles.credit}>
      <a href={current.sourceUri} target="_blank" rel="noreferrer">{fred ? "Board of Governors of the Federal Reserve System (US) · FEDFUNDS via FRED" : energy ? "U.S. Energy Information Administration (EIA)" : "World Bank · World Development Indicators"} ↗</a>
      {fred ? <p>{series.definition} Retrieved {date.format(new Date(current.retrievedAt))} from the Federal Reserve Bank of St. Louis.</p> : energy ? <p>{series?.definition ?? "US field production of crude oil. Monthly average daily rate."}</p> :
        <p>{series?.source === "world_bank" ? series.credit : "National statistical offices, central banks, OECD and World Bank"}. <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. {series?.definition ?? "Current prices reflect exchange rate changes."}</p>}
    </footer>
  </article>;
}
