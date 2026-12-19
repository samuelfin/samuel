"use client";

import { useEffect, useState } from "react";
import type { PublicIndicator } from "@/lib/data/public";

function valueLabel(item: PublicIndicator | undefined) {
  if (!item) return "Awaiting approved data";
  const magnitude = item.magnitude !== "units" ? ` ${item.magnitude}` : "";
  return `${item.value}${magnitude} ${item.unit}`;
}

export function MarketIndicatorStrip({ indicators: initialIndicators }: { indicators: PublicIndicator[] }) {
  const [indicators, setIndicators] = useState(initialIndicators);
  const [updated, setUpdated] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch("/api/public/snapshot", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const payload = await response.json() as { indicators?: PublicIndicator[] };
        if (payload.indicators) {
          setIndicators(payload.indicators);
          setUpdated(new Date().toISOString());
        }
      } catch {
        // Keep the last source-verified snapshot visible during transient failures.
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 120_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);
  const fx = indicators.find((item) => item.seriesId === "usdngn-official");
  const items = [
    { name: "NGX ASI", value: "Pending verification", note: "NGX licence required" },
    { name: "Market cap", value: "Pending verification", note: "NGX licence required" },
    { name: "USD / NGN", value: fx ? valueLabel(fx) : "Pending verification", note: fx ? `${fx.periodEnd} · ${fx.sourceTitle}` : "Awaiting approved observation" },
    { name: "Brent crude", value: "Pending verification", note: "Awaiting display rights" },
  ];
  return <><section className="market-strip" aria-label="Market data snapshot; swipe horizontally to view every indicator">{items.map((item) => <article className="market-strip-item" key={item.name}><span className="market-strip-label">{item.name}</span><strong className={item.value === "Pending verification" ? "is-pending" : undefined}>{item.value}</strong><small>{item.note}</small></article>)}</section><p className="market-strip-updated" aria-live="polite">{updated ? `Snapshot checked ${new Date(updated).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })} · only approved, displayable observations are shown.` : "Only approved, displayable observations are shown."}</p></>;
}
