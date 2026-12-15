import Link from "next/link";
import { listPublicEditorial } from "@/lib/data/public";

export const metadata = { title: "Research | Samuel Financial Intelligence" };

export default async function PublicResearchPage() {
  const items = await listPublicEditorial();
  return <section className="pub-card"><p className="pub-hero-eyebrow">RESEARCH & ANALYSIS</p><h1>Research</h1>{items.length ? <ul>{items.map((item) => <li key={item.id}><h2><Link href={`/research/${item.slug}`}>{item.title}</Link></h2>{item.standfirst && <p>{item.standfirst}</p>}{item.aiAssisted && <small>AI-assisted, reviewed by an editor</small>}</li>)}</ul> : <p>No published research yet.</p>}</section>;
}
