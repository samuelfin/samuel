import { connection } from "next/server";
import { SnapshotRefresh } from "@/components/public/snapshot-refresh";
import { MacroSnapshot } from "@/components/public/macro-snapshot";
import Link from "next/link";
import { listPublicAnnouncements, dashboardIndicators } from "@/lib/data/public";
import { MarketIndicatorStrip } from "@/components/public/market-indicator-strip";

export const metadata = { title: "Markets | SAMUEL", description: "Source-led market intelligence and disclosures." };

export default async function MarketsPage() {
  await connection();
  const [indicatorResult, [announcementResult]] = await Promise.all([dashboardIndicators(), Promise.allSettled([listPublicAnnouncements(8)])]);
  const announcements = announcementResult.status === "fulfilled" ? announcementResult.value.filter((item) => item.status === "published") : null;
  const { indicators, checked, failed, review, unavailable } = indicatorResult;
  return <div className="section-page">
    <MarketIndicatorStrip indicators={indicators} checked={checked} failed={failed} />
    <SnapshotRefresh checked={checked} failed={failed} />
    <header className="section-hero"><p className="section-eyebrow">SAMUEL MARKETS</p><h1>Market intelligence, with the evidence attached.</h1><p>Company disclosures and approved economic observations, presented with their sources. NGX prices are not displayed until data rights are approved.</p></header>
    <div className="section-grid">
      <section className="section-card section-card-dark"><p className="section-eyebrow">NGX MARKET DATA</p><h2>NGX ASI, market cap and Brent crude</h2><p>Pending verification. NGX prices require a licence. Brent crude awaits display rights.</p><Link href="/methodology">How data rights work <span aria-hidden="true">↗</span></Link></section>
      <section className="section-card"><MacroSnapshot indicators={indicators} checked={checked} review={review} unavailable={unavailable} /></section>
    </div>
    <section className="section-card section-wide"><div className="section-title-row"><div><p className="section-eyebrow">ISSUER DISCLOSURES</p><h2>Latest company announcements</h2></div><Link href="/news">All announcements <span aria-hidden="true">→</span></Link></div>
      {announcements === null ? <p className="section-empty">Disclosures are temporarily unavailable.</p> : announcements.length ? <ul className="section-list">{announcements.map((item) => <li key={item.id}><span><strong>{item.headline}</strong><small>{item.companyName ?? "Market-wide disclosure"} · {new Date(item.announcedAt).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos" })}</small></span><a href={item.sourceUri} target="_blank" rel="noreferrer">Source ↗</a></li>)}</ul> : <p className="section-empty">No published disclosures yet.</p>}
    </section>
  </div>;
}
