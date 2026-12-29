import { publicationLink } from "@/lib/search/reader";
import Link from "next/link";
import { notFound } from "next/navigation";
import { companyPublications, getPublicCompany, publicStatements, type PublicStatement } from "@/lib/data/public";

function number(value: string) {
  const [whole, decimal] = value.split(".");
  const fraction = decimal?.replace(/0+$/, "");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ? "." + fraction : "");
}

function Filing({ item, open }: { item: PublicStatement; open: boolean }) {
  return <details className="filing" open={open}>
    <summary>{item.period} · {item.end} · {item.kind.replaceAll("_", " ")} · {item.group ? "Group" : "Company only"}</summary>
    <p>{item.start} – {item.end} · {item.audited ? "Audited" : "Unaudited"} · {item.currency}
      {item.restatement && " · " + item.restatement.replaceAll("_", " ")}</p>
    {item.correction && <p>Correction — {item.correction}</p>}
    <div className="reader-scroll" tabIndex={0} role="region" aria-label="Reported figures">
      <table><thead><tr><th>Line item</th><th>As reported</th><th>Standardised</th><th>Page</th></tr></thead>
        <tbody>{item.lines.map(line => {
          const unit = line.type === "currency" ? item.currency :
            (["currency_per_unit", "per_share"].includes(line.type) ? item.currency + " " : "") + line.unit;
          return <tr key={line.label}><th scope="row">{line.label}{line.restated && " · Restated"}</th>
            <td>{number(line.reported)} {line.magnitude !== "units" && line.magnitude} {unit}</td>
            <td>{number(line.standard)} {unit}</td><td>{line.page}</td></tr>;
        })}</tbody>
      </table>
    </div>
    <p><a href={item.url} rel="noreferrer" target="_blank">{item.title} ↗</a> · {item.licence.replaceAll("_", " ")} · Retrieved {item.retrieved.slice(0,10)} · Reviewed {item.verified.slice(0,10)}</p>
    {item.verifier === "ai_agent" ? <p>Figures checked by an AI agent.</p> :
      (item.assisted || item.lines.some(line => line.assisted)) && <p>AI-assisted data entry</p>}
  </details>;
}

export default async function PublicCompanyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const company = await getPublicCompany(slug);
  if (!company) notFound();
  const [statements,stories] = await Promise.all([
    publicStatements(company.id).catch(() => null),
    companyPublications(company.id).catch(() => null),
  ]);
  return <article className="section-page">
    <header className="section-hero">
      <Link className="section-eyebrow" href="/companies">← ALL COMPANIES</Link>
      <h1>{company.name}</h1><p>{company.sector ?? "Sector not recorded"} · {company.listingStatus}</p>
    </header>
    <section className="section-card section-wide">
      <p className="section-eyebrow">PUBLICATIONS</p><h2>Research and announcements</h2>
      {stories === null ? <div role="status">
        <p>We could not load this company’s publications. Financial statements are checked separately below.</p>
        <a href={`/companies/${company.slug}`}>Try again</a> · <Link href="/news">Browse all news</Link>
      </div> :
        stories.length ? stories.map(item => {
          const href = publicationLink(item);
          return <article key={item.kind+item.id} className="news-entry">
          <p>{item.kind} · {item.published_at?.slice(0,10)} {item.ai_assisted && "· AI-assisted"}</p>
          <h3>{href ? <a href={href} rel="noreferrer">{item.title}</a> : item.title}</h3>
          {item.status === "withdrawn" ? <p>Withdrawn · {item.withdrawal_reason}</p> :
            item.correction_reason && <p>Correction · {item.correction_reason}</p>}
        </article>;
        }) : <p>No published research or announcements yet. <Link href="/research">Browse Samuel research</Link></p>}
    </section>
    <section className="section-card section-wide">
      <p className="section-eyebrow">REPORTED DATA</p><h2>Financial statements</h2>
      {statements === null ? <p>Financial statements are temporarily unavailable.</p> :
        statements.length ? statements.map((item, index) => <Filing key={item.id} item={item} open={index === 0} />) :
        <p>Pending verification</p>}
    </section>
  </article>;
}
