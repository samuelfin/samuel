import { notFound } from "next/navigation";
import { getPublicEditorial, listPublicEditorialCitations } from "@/lib/data/public";

export default async function PublicArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const item = await getPublicEditorial(slug);
  if (!item) notFound();
  const citations = await listPublicEditorialCitations(item.id);
  return <article className="pub-card"><p className="pub-hero-eyebrow">{item.kind.toUpperCase()}{item.aiAssisted ? " · AI-ASSISTED" : ""}{item.status === "withdrawn" ? " · WITHDRAWN" : ""}</p><h1>{item.title}</h1>{item.standfirst && <p>{item.standfirst}</p>}{item.status === "withdrawn" && <p>Withdrawal: {item.withdrawalReason}</p>}{item.correctionReason && <p>Correction: {item.correctionReason}</p>}<div>{item.bodyText?.split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>{citations.length > 0 && <section><h2>Sources and cited claims</h2><ul>{citations.map((citation) => <li key={citation.id}>{citation.claim} — <a href={citation.sourceUri} rel="noopener noreferrer">{citation.sourceTitle}</a>{citation.sourcePage ? `, page ${citation.sourcePage}` : ""}</li>)}</ul></section>}</article>;
}
