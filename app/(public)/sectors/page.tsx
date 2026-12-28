import Link from "next/link";
import { listPublicSectors } from "@/lib/data/sectors";
import { SECTORS_PUBLIC_NAME } from "@/lib/brand";

export const metadata = { title: `Sectors | ${SECTORS_PUBLIC_NAME}`, description: "Browse Nigerian market sectors with approved documents and economic series." };

export default async function SectorsPage() {
  const sectors = await listPublicSectors();
  return (
    <div className="section-page">
      <header className="section-hero">
        <p className="section-eyebrow">{SECTORS_PUBLIC_NAME.toUpperCase()} · SECTOR OVERVIEW</p>
        <h1>Sector intelligence across the Nigerian market.</h1>
        <p>Each sector shows only approved documents and verified economic series.</p>
      </header>
      <section className="section-card section-wide">
        <div className="section-title-row">
          <div>
            <p className="section-eyebrow">ALL SECTORS</p>
            <h2>Sectors</h2>
          </div>
        </div>
        {sectors.length === 0 ? (
          <p className="section-empty">No sector data yet.</p>
        ) : (
          <ul className="card-grid">
            {sectors.map((s) => (
              <li key={s.id} className="card-grid-item">
                <Link href={`/sectors/${s.id}`}>
                  <h3>{s.name}</h3>
                  <p>
                    {s.documentCount} document{s.documentCount !== 1 ? "s" : ""}
                    {" · "}
                    {s.seriesCount} series
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
