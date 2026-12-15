import Link from "next/link";
import { listPublicAnnouncements, listPublicIndicators } from "@/lib/data/public";
import { MarketIndicatorStrip } from "@/components/public/market-indicator-strip";

export const metadata = { title: "Markets | SAMUEL", description: "Source-led market intelligence and disclosures." };

export default async function MarketsPage() {
  const [announcementResult, indicatorResult] = await Promise.allSettled([listPublicAnnouncements(8), listPublicIndicators(8)]);
  const announcements = announcementResult.status === "fulfilled" ? announcementResult.value.filter((item) => item.status === "published") : null;
  const indicators = indicatorResult.status === "fulfilled" ? indicatorResult.value : null;
  return <div className="section-page">
    <MarketIndicatorStrip indicators={indicators ?? []} />
    <header className="section-hero"><p className="section-eyebrow">SAMUEL MARKETS</p><h1>Market intelligence, with the evidence attached.</h1><p>Company disclosures and approved economic observations, presented with their sources. NGX prices are not displayed until data rights are approved.</p></header>
    <div className="section-grid">
      <section className="section-card section-card-dark"><p className="section-eyebrow">NGX MARKET DATA</p><h2>Price feed unavailable</h2><p>SAMUEL has no active licence to display NGX prices. This page will not show illustrative or unlicensed quotes.</p><Link href="/methodology">How data rights work <span aria-hidden="true">↗</span></Link></section>
      <section className="section-card"><div className="section-title-row"><div><p className="section-eyebrow">SOURCE-LINKED</p><h2>Economic observations</h2></div><Link href="/economy">Open economy <span aria-hidden="true">→</span></Link></div>
        {indicators === null ? <p className="section-empty">Approved observations are temporarily unavailable.</p> : indicators.length ? <ul className="section-list">{indicators.slice(0, 5).map((item) => <li key={item.id}><span><strong>{item.name}</strong><small>{item.periodStart === item.periodEnd ? item.periodEnd : `${item.periodStart} – ${item.periodEnd}`} · {item.sourceTitle}</small></span><a href={item.sourceUri} target="_blank" rel="noreferrer">View source ↗</a></li>)}</ul> : <p className="section-empty">No approved observations yet. Values will appear with their period and source after review.</p>}
      </section>
    </div>
    <section className="section-card section-wide"><div className="section-title-row"><div><p className="section-eyebrow">ISSUER DISCLOSURES</p><h2>Latest company announcements</h2></div><Link href="/news">All announcements <span aria-hidden="true">→</span></Link></div>
      {announcements === null ? <p className="section-empty">Disclosures are temporarily unavailable.</p> : announcements.length ? <ul className="section-list">{announcements.map((item) => <li key={item.id}><span><strong>{item.headline}</strong><small>{item.companyName ?? "Market-wide disclosure"} · {new Date(item.announcedAt).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos" })}</small></span><a href={item.sourceUri} target="_blank" rel="noreferrer">Source ↗</a></li>)}</ul> : <p className="section-empty">No published disclosures yet.</p>}
    </section>
  </div>;
}
