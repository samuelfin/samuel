import { INDICATORS } from "@/lib/catalog/indicators";
import type { PublicCompany } from "@/lib/data/public";

type Data = {
  companies: Pick<PublicCompany, "name" | "slug" | "sector">[];
  publications: {
    title: string; kind: string; href: string | null; companyName: string | null;
    status: string; ai_assisted: boolean;
  }[];
  sectors: { name: string; id: string }[];
};

const localId = /^[a-z0-9_-]+$/i;
const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function announcementLink(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* Invalid source links cannot be shown. */ }
  return null;
}

export function readerMatches(query: string, data: Data) {
  const terms = normalise(query.slice(0,100)).split(" ").filter(Boolean);
  const matches: { title: string; href: string; category: string }[] = [];
  function add(title: string, href: string, category: string, keywords = "") {
    const text = normalise([title, keywords, category].join(" "));
    if (terms.length && terms.every(word => text.includes(word))) matches.push({ title, href, category });
  }
  for (const c of data.companies) {
    if (localId.test(c.slug)) add(c.name, "/companies/" + c.slug, "Company", c.sector ?? "");
  }
  add("Dangote Refinery Intelligence Centre", "/intelligence-centre", "Special coverage");
  add("Inflation in Nigeria", "/economy/inflation", "Economic overview", "CPI");
  for (const i of INDICATORS) {
    add(i.name, "/economy/" + i.id, "Indicator", [i.id, i.category, i.source, i.definition].join(" "));
  }
  for (const s of data.sectors) {
    if (localId.test(s.id)) add(s.name, "/sectors/" + s.id, "Sector");
  }
  for (const item of data.publications) {
    const href = publicationLink(item);
    if (!href) continue;
    const category = item.kind === "announcement" ? "Announcement · external source"
      : item.ai_assisted ? "Research · AI-assisted" : "Research";
    add(item.title, href, category, item.companyName ?? "");
  }
  // A direct title match is more useful than a passing mention in a definition.
  const titleMatch = (title: string) => terms.every(word => normalise(title).includes(word));
  return matches.sort((a, b) => Number(titleMatch(b.title)) - Number(titleMatch(a.title)));
}

export function publicationLink(item: { status: string; kind: string; href: string | null }) {
  if (item.status !== "published" || !item.href) return null;
  if (item.kind === "announcement") return announcementLink(item.href);
  return /^\/research\/[a-z0-9_-]+$/i.test(item.href) ? item.href : null;
}
