import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublicSector } from "@/lib/data/sectors";
import { VAULT_NAME } from "@/lib/brand";

export default async function SectorDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sector = await getPublicSector(slug);
  if (!sector) notFound();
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
                <span className="text-muted"> — uploaded {d.uploadedAt.slice(0, 10)}</span>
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

      <p><Link href="/sectors">← Back to all sectors</Link></p>
    </article>
  );
}
