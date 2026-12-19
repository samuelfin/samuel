import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublicSector, listPublicStorylines } from "@/lib/data/sectors";
import { storylineParagraphs } from "@/lib/ai/storyline";
import { VAULT_NAME } from "@/lib/brand";

export default async function SectorDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sector = await getPublicSector(slug);
  if (!sector) notFound();
  const storylines = await listPublicStorylines(sector.id);
  return (
    <article className="section-page">
      <header className="section-hero">
        <p className="section-eyebrow">{VAULT_NAME.toUpperCase()} · SECTOR</p>
        <h1>{sector.name}</h1>
        <p>
          {sector.documents.length} approved document{sector.documents.length !== 1 ? "s" : ""}
          {" · "}
          {sector.series.length} economic series
        </p>
      </header>

      <section className="section-card section-wide">
        <h2>Documents</h2>
        {sector.documents.length === 0 ? (
          <p className="section-empty">No approved documents for this sector yet.</p>
        ) : (
          <ul>
            {sector.documents.map((d) => (
              <li key={d.id}>
                <strong>{d.title}</strong>
                <span className="text-muted"> — recorded {d.recordedAt.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section-card section-wide">
        <h2>Economic Series</h2>
        {sector.series.length === 0 ? (
          <p className="section-empty">No approved economic series for this sector yet.</p>
        ) : (
          <ul>
            {sector.series.map((s) => (
              <li key={s.id}>
                <strong>{s.name}</strong>
                <span className="text-muted"> — {s.unit}, {s.frequency} ({s.providerName})</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {storylines.length > 0 ? (
        <section className="section-card section-wide" aria-labelledby="storylines-heading">
          <h2 id="storylines-heading">Storylines</h2>
          <p className="text-muted">
            AI-generated text drafted only from approved, licensed data and approved by an SFI editor.
            It explains reported figures; it is not investment advice.
          </p>
          {storylines.map((story) => (
            <article key={story.id}>
              <h3>{story.title}</h3>
              <p className="section-eyebrow">AI-GENERATED · APPROVED {story.approvedAt.slice(0, 10)}</p>
              {storylineParagraphs(story.body).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
              <h4>Sources</h4>
              <ol>
                {story.citations.map((c, index) => (
                  <li key={index}>
                    {c.sourceUri ? <a href={c.sourceUri} target="_blank" rel="noreferrer">{c.title}</a> : c.title}
                    {c.page ? ` · page ${c.page}` : ""}
                    {c.periodStart && c.periodEnd ? ` · ${c.periodStart} to ${c.periodEnd}` : ""}
                    {` · retrieved ${c.retrievedAt.slice(0, 10)}`}
                  </li>
                ))}
              </ol>
            </article>
          ))}
        </section>
      ) : null}

      <p><Link href="/sectors">← Back to all sectors</Link></p>
    </article>
  );
}
