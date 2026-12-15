import { listPublicAnnouncements, listPublicEditorial } from "@/lib/data/public";

export const metadata = { title: "Corrections | Samuel Financial Intelligence" };

export default async function CorrectionsPage() {
  const [announcements, editorial] = await Promise.all([listPublicAnnouncements(), listPublicEditorial()]);
  const rows = [
    ...announcements.filter((item) => item.status === "withdrawn" || item.correctionReason).map((item) => ({ id: item.id, title: item.headline, when: item.announcedAt, reason: item.withdrawalReason ?? item.correctionReason ?? "Withdrawn" })),
    ...editorial.filter((item) => item.status === "withdrawn" || item.correctionReason).map((item) => ({ id: item.id, title: item.title, when: item.publishedAt ?? "", reason: item.withdrawalReason ?? item.correctionReason ?? "Withdrawn" })),
  ];
  return <section className="pub-card"><p className="pub-hero-eyebrow">PUBLIC RECORD</p><h1>Corrections &amp; withdrawals</h1><p>Corrections are retained with their reason so readers can understand what changed.</p>{rows.length ? <ul>{rows.map((row) => <li key={row.id}><h2>{row.title}</h2><p>{row.when ? new Date(row.when).toLocaleDateString("en-NG") : "Date not recorded"}</p><p>{row.reason}</p></li>)}</ul> : <p>No published corrections or withdrawals yet.</p>}</section>;
}
