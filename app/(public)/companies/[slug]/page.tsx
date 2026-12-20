import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublicCompany } from "@/lib/data/public";

export default async function PublicCompanyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const company = await getPublicCompany(slug);
  if (!company) notFound();
  return <article className="pub-card"><p className="pub-hero-eyebrow">COMPANY PROFILE</p><h1>{company.name}</h1><p>{company.sector ?? "Sector not recorded"} · {company.listingStatus}</p><h2>Financial statements</h2><p>Audited figures, each with the filing and page it came from, are in the Samuel Terminal. A free account is enough.</p><p><Link className="pub-card-cta" href={`/terminal/companies/${company.slug}/financials`}>View financial statements →</Link></p><h2>Profile information</h2><p>No additional approved profile information is available yet.</p><p>Market prices and valuation measures are not displayed until the required market data licence is in place.</p></article>;
}
