import { listPublicAnnouncements } from "@/lib/data/public";

export const metadata = { title: "News | Samuel Financial Intelligence" };

export default async function PublicNewsPage() {
  const items = await listPublicAnnouncements();
  return <section className="pub-card"><p className="pub-hero-eyebrow">SFI NEWS</p><h1>Announcements</h1>{items.length ? <ul>{items.map((item) => <li key={item.id}><h2><a href={item.sourceUri} rel="noopener noreferrer">{item.headline}</a></h2><p>{item.companyName ?? "Market-wide"} · {new Date(item.announcedAt).toLocaleDateString("en-NG")}</p>{item.summary && <p>{item.summary}</p>}{item.status === "withdrawn" && <p>Withdrawn: {item.withdrawalReason}</p>}{item.correctionReason && <p>Correction: {item.correctionReason}</p>}</li>)}</ul> : <p>No published announcements yet.</p>}</section>;
}
