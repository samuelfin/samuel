import Link from "next/link";
import { listPublicAnnouncements, listPublicEditorial } from "@/lib/data/public";
import { newsFeed } from "@/lib/data/news-feed";
import { NewsStrip } from "@/components/public/news-strip";

export const metadata = { title: "News | Samuel Financial Intelligence" };

export default async function PublicNewsPage() {
  const [announcements, articles] = await Promise.all([
    listPublicAnnouncements().catch(() => null), listPublicEditorial().catch(() => null),
  ]);
  const stories = newsFeed(announcements ?? [], articles ?? []);
  return <section className="section-page">
    <header className="section-hero"><p className="section-eyebrow">SFI NEWS</p>
      <h1>News &amp; analysis</h1><p>Company disclosures and reporting from Samuel Financial Intelligence.</p>
    </header>
    <NewsStrip stories={stories.slice(0, 12)} />
    {(!announcements || !articles) && <p>Some stories are temporarily unavailable.</p>}
    <div className="section-card section-wide">
      {stories.map(story => <article className="news-entry" key={story.title}>
        <p className="section-eyebrow">{story.label} · {story.date && new Date(story.date).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos" })}</p>
        <h2><a href={story.href} rel="noreferrer">{story.title}{story.external && " ↗"}</a></h2>
        {story.summary && <p>{story.summary}</p>}
      </article>)}
      {!stories.length && announcements && articles && <p>No published stories yet. <Link href="/sectors">Explore sector documents</Link> or <Link href="/economy">view economic history</Link>.</p>}
      {announcements?.map(item => (item.status === "withdrawn" || item.correctionReason) &&
        <p key={item.id}>{item.headline} — {item.status === "withdrawn" ? "Withdrawn · " + item.withdrawalReason : "Correction · " + item.correctionReason}</p>)}
      <a href="/corrections">Corrections and withdrawals →</a>
    </div>
  </section>;
}
