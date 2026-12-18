"use client";

import { useState } from "react";
import type { PublicIndicator } from "@/lib/data/public";
import type { FEDFUNDS, NIGERIA_ENERGY, NIGERIA_WDI } from "@/lib/catalog/indicators";
import styles from "./series-history.module.css";

const month = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const price = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3, minimumFractionDigits: 2 });
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function SeriesHistory({ points, annual, series }: {
  points: PublicIndicator[]; annual: boolean; series?: (typeof NIGERIA_WDI | typeof NIGERIA_ENERGY)[number] | typeof FEDFUNDS;
}) {
  const [selected, select] = useState<string | null>(null);
  const title = series?.name ?? (annual ? "Nigeria GDP" : "US crude oil production");
  const population = series?.unit === "count";
  const percent = series?.unit === "percent";
  const fred = series?.source === "fred";
  const energy = series ? series.source === "eia" : !annual;
  const divisor = energy ? 1000 : population ? 1e6 : series ? 1 : 1e9;
  const rows = points.map(p => {
    const year = Number(p.periodStart.slice(0, 4));
    const slot = annual ? year : year * 12 + Number(p.periodStart.slice(5, 7));
    const value = Number(p.value) / divisor;
    return { ...p, slot, amount: value, label: annual ? String(year) : month.format(new Date(p.periodStart)) };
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
  const x = (slot: number) => 62 + 454 * (slot - rows[0].slot) / width;
  const y = (v: number) => 166 - 148 * (v - bottom) / (count * step);
  const colour = annual ? "#096e68" : "#28569a";
  const unit = energy ? "million barrels/day" : population ? "million people" : series ? "" : "billion";
  const axis = energy ? "Million barrels per day" : population ? "Millions of people" :
    percent ? "Percent" : series ? "Current US$ per person" : "Current US$ · billions";
  const format = (v: number) => percent ? price.format(v) + "%" :
    population || energy ? price.format(v) : "$" + v.toLocaleString("en-US",{ minimumFractionDigits:2, maximumFractionDigits:2 });
  return <article className={styles.card}>
    <div className={styles.top}><span>{fred ? "FRED" : energy ? "US EIA" : "World Bank"} · Reported</span><span>{annual ? "Annual" : "Monthly"}</span></div>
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
    <svg className={styles.plot} viewBox="0 0 536 206" role="group" aria-label={title + " history. Select a point to inspect its value."}
      onMouseLeave={() => select(null)}>
      {Array.from({length:count+1},(_,i) => {
        const tick = bottom + step * i;
        return <g key={i}><text x="51" y={y(tick)+4} textAnchor="end">{Number(tick.toFixed(3))}</text>
          <line x1="62" x2="516" y1={y(tick)} y2={y(tick)} stroke="#dce4ea" strokeDasharray={i ? "3 4" : undefined}/></g>;
      })}
      {rows.map((p,i) => {
        const prev = rows[i-1];
        const active = current === p;
        const choose = () => select(p.periodEnd);
        return <g key={p.periodEnd}>
          {prev && prev.slot+1 === p.slot && <line x1={x(prev.slot)} y1={y(prev.amount)} x2={x(p.slot)} y2={y(p.amount)} stroke={colour} strokeWidth="3" />}
          {active && <line x1={x(p.slot)} x2={x(p.slot)} y1={y(p.amount)} y2="166" stroke={colour} strokeDasharray="4 3"/>}
          <circle cx={x(p.slot)} cy={y(p.amount)} r={active ? 7 : 4} stroke="white" strokeWidth="1.5" fill={colour}/>
          {(i===0 || i===rows.length-1 || (i%Math.ceil(rows.length/4)===0 && latest.slot-p.slot>=width/6)) &&
            <text x={x(p.slot)} y="193" textAnchor={i===0?"start":i===rows.length-1?"end":"middle"}>{p.label}</text>}
          <rect x={x(p.slot)-Math.min(18,227/width)} width={Math.min(36,454/width)} y="4" height="170"
            fill="transparent" tabIndex={0} role="button" aria-label={p.label+" "+format(p.amount)+" "+unit}
            onMouseEnter={choose} onFocus={choose} onClick={choose} onBlur={() => select(null)}
            onKeyDown={e => { if (e.key==="Enter" || e.key===" ") { e.preventDefault(); choose(); } if (e.key==="Escape") select(null); }}/>
        </g>;
      })}
    </svg>}
    <details className={styles.data}>
      <summary>Reported figures · {rows.length} periods</summary>
      <table><thead><tr><th>Period</th><th>{population ? "People" : percent ? "%" : energy ? "Thousand bbl/day" : "Current US$"}</th><th>{fred ? "Source date" : energy ? "EIA edition" : "WDI release"}</th></tr></thead>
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
