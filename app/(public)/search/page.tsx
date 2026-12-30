import Link from "next/link";
import { listPublicCompanies, readerDirectory } from "@/lib/data/public";
import { readerMatches } from "@/lib/search/reader";

export const metadata = { title: "Search | Samuel Financial Intelligence", robots: { index: false } };

type Props = { searchParams: Promise<{ q?: string | string[] }> };

export default async function ReaderSearch({ searchParams }: Props) {
  const { q } = await searchParams;
  const query = (typeof q === "string" ? q : q?.[0] ?? "").trim().slice(0, 100);
  const valid = /[a-z0-9]/i.test(query);
  const unavailable: string[] = [];
  async function load<T>(label: string, fetchRows: () => Promise<T[]>) {
    try { return await fetchRows(); }
    catch { unavailable.push(label); return []; }
  }
  const [companies, publications, sectors] = valid ? await Promise.all([
    load("companies", listPublicCompanies),
    load("company publications", readerDirectory.publications),
    load("sectors", readerDirectory.sectors),
  ]) : [[], [], []] as const;
  const names = new Map(companies.map(c => [c.id, c.name]));
  const matches = readerMatches(query, {
    companies: [...companies], sectors: [...sectors],
    publications: publications.map(a => ({
      ...a, companyName: names.get(a.company_id) ?? null,
    })),
  });
  return <section className="section-page reader-results">
    <header className="section-hero">
      <p className="section-eyebrow">Search Samuel</p>
      <h1>{valid ? `Results for “${query}”` : "What are you looking for?"}</h1>
      <p>Find companies, economic indicators, sectors and the latest 100 company research articles and announcements.</p>
    </header>
    <div className="section-card section-wide">
      {!!unavailable.length && <p role="status">Partial results. Could not check {unavailable.sort().join(", ")}.</p>}
      {matches.length ? <ul className="section-list">{matches.map(({ title, href, category }, i) =>
        <li key={href + i}><span><small>{category}</small><strong>
          {href.startsWith("/") ? <Link href={href}>{title}</Link> : <a href={href} rel="noreferrer">{title} ↗</a>}
        </strong></span></li>)}</ul> :
        <p>{valid ? "No matches in the available results. Try a shorter name or another topic." : "Enter a company name or topic in the search box above."}</p>}
      <p>Try <Link href="/search?q=inflation">inflation</Link>, <Link href="/search?q=Zenith">Zenith</Link> or <Link href="/search?q=oil">oil</Link>.</p>
    </div>
  </section>;
}
