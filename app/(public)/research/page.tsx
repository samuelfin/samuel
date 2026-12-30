import Link from "next/link";
import { listPublicEditorial } from "@/lib/data/public";

export const metadata = { title: "SAMUEL Intelligence Brief (SIB) | Samuel Financial Intelligence" };

export default async function PublicResearchPage() {
  const items = await listPublicEditorial().catch(() => null);
  return <section className="section-page">
    <header className="section-hero">
      <p className="section-eyebrow">Research</p>
      <h1>SAMUEL Intelligence Brief</h1>
      <p>Choose a 60-second summary, a five-minute analysis or the full research where available.</p>
    </header>
    <section className="section-card section-wide">
      {items?.length ? <ul className="section-list">{items.map(item =>
        <li key={item.id}><span>
          <strong><Link href={`/research/${item.slug}`}>{item.title}</Link></strong>
          {item.standfirst && item.status === "published" && <p>{item.standfirst}</p>}
          <small>{item.publishedAt?.slice(0,10)}
            {item.status === "withdrawn" && ` · Withdrawn — ${item.withdrawalReason ?? "See the withdrawal notice"}`}
            {item.aiAssisted && " · AI-assisted"}
          </small>
        </span></li>)}</ul> : <>
        {items === null ? <form action="/research"><p role="status">Research is temporarily unavailable.</p><button className="section-cta" type="submit">Try again</button></form>
          : <p>No published research yet.</p>}
        <h2>Explore the underlying data</h2>
        <p><Link href="/economy">Economic history and sources</Link> · <Link href="/sectors">Sector documents</Link> · <Link href="/screeners">Find a company</Link></p>
      </>}
    </section>
  </section>;
}
