import { createClient } from "@/lib/supabase/server";
import { listPublicCompanies } from "@/lib/data/public";

export const metadata = { title: "IPO Centre | Samuel Financial Intelligence" };

export default async function PublicIpoPage() {
  const db = await createClient();
  const { data, error } = await db.from("reader_public_offers").select("id,offer_name,offer_type,company_id,created_at").order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load public offers: ${error.message}`);
  const offers = data;
  const companies = await listPublicCompanies(); const names = new Map(companies.map((company) => [company.id, company.name]));
  return <section className="pub-card"><p className="pub-hero-eyebrow">PUBLIC OFFERS</p><h1>IPO Centre</h1>{offers.length ? <ul>{offers.map((offer) => <li key={offer.id}><h2>{offer.offer_name}</h2><p>{names.get(offer.company_id) ?? "Issuer"} · {offer.offer_type}</p></li>)}</ul> : <p>No published offers are available yet.</p>}</section>;
}
