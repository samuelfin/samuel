import { listPublicCompanies } from "@/lib/data/public";
import { CompanyScreener } from "@/components/public/company-screener";

export const metadata = { title: "Screeners | SAMUEL", description: "Filter approved company profiles by name and sector." };

export default async function ScreenersPage() {
  const result = await Promise.allSettled([listPublicCompanies()]);
  const companies = result[0];
  return <div className="section-page"><header className="section-hero"><p className="section-eyebrow">SAMUEL INTELLIGENCE</p><h1>Explore the approved company universe.</h1><p>Filter company profiles by name and recorded sector. Price, return and valuation filters will appear only when their underlying data is approved and licensed.</p></header><section className="section-card section-wide"><div className="section-title-row"><div><p className="section-eyebrow">COMPANY SCREENER</p><h2>Company directory</h2></div><span className="data-status">Approved profiles only</span></div>{companies.status === "fulfilled" ? <CompanyScreener companies={companies.value} /> : <p className="section-empty">Company profiles are temporarily unavailable.</p>}</section></div>;
}
