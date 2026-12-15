"use client";

import { useState } from "react";
import Link from "next/link";
import type { PublicCompany } from "@/lib/data/public";

export function CompanyScreener({ companies }: { companies: PublicCompany[] }) {
  const [query, setQuery] = useState("");
  const [sector, setSector] = useState("all");
  const sectors = [...new Set(companies.flatMap((company) => company.sector ? [company.sector] : []))].sort();
  const visible = companies.filter((company) => company.name.toLowerCase().includes(query.toLowerCase()) && (sector === "all" || company.sector === sector));
  return <>
    <div className="screener-controls"><label>Search companies<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Company name" /></label><label>Sector<select value={sector} onChange={(event) => setSector(event.target.value)}><option value="all">All sectors</option>{sectors.map((name) => <option key={name}>{name}</option>)}</select></label><span>{visible.length} {visible.length === 1 ? "company" : "companies"}</span></div>
    {visible.length ? <div className="screener-results">{visible.map((company) => <Link className="screener-company" href={`/companies/${company.slug}`} key={company.id}><span className="screener-initial" aria-hidden="true">{company.name.slice(0, 1)}</span><span><strong>{company.name}</strong><small>{company.sector ?? "Sector not recorded"} · {company.listingStatus.replaceAll("_", " ")}</small></span><span aria-hidden="true">→</span></Link>)}</div> : <p className="section-empty">{companies.length ? "No companies match these filters." : "No approved company profiles yet."}</p>}
  </>;
}
