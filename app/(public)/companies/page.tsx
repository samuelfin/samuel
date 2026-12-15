import Link from "next/link";
import { listPublicCompanies } from "@/lib/data/public";
import { CompanyScreener } from "@/components/public/company-screener";

export const metadata = { title: "Companies | Samuel Financial Intelligence", description: "Browse SFI's approved Nigerian company profiles." };

export default async function CompaniesPage() {
  const result = await Promise.allSettled([listPublicCompanies()]);
  const companies = result[0];
  return <div className="section-page"><header className="section-hero"><p className="section-eyebrow">SAMUEL MARKETS · ISSUER DIRECTORY</p><h1>Company intelligence, all in one directory.</h1><p>Explore approved company profiles. Financial figures and market prices appear only when their source and display rights are approved.</p></header><section className="section-card section-wide"><div className="section-title-row"><div><p className="section-eyebrow">COVERAGE UNIVERSE</p><h2>Companies</h2></div><Link href="/screeners">Open company screener →</Link></div>{companies.status === "fulfilled" ? <CompanyScreener companies={companies.value} /> : <p className="section-empty">Company profiles are temporarily unavailable.</p>}</section></div>;
}
