import { MODULES } from "@/lib/catalog/modules";
import { INDICATORS } from "@/lib/catalog/indicators";
import { NGX_INDICES, NGX_SECTORS } from "@/lib/catalog/markets";
import { INSTRUMENT_CLASSES } from "@/lib/catalog/fixed-income";

/**
 * Global search over the terminal's reference catalogue, and over the companies
 * on the register. News, documents and reports join this index once their
 * datasets are connected; until then the search UI says so rather than silently
 * returning nothing.
 *
 * Companies are passed in rather than read here, because this module is
 * importable by a client component and the register is behind row-level
 * security. The shell loads the approved companies once per page load and hands
 * them over; there is a comment at that call site about what to do when the
 * universe outgrows a page-load payload.
 */

export type SearchCategory = "Company" | "Function" | "Index" | "Indicator" | "Fixed income" | "Sector";

/**
 * A company as search needs it: what it is called now, what it trades as now,
 * and the names and tickers it used to carry — approved renames only, and
 * resolved by the caller.
 */
export interface CompanySearchEntry {
  slug: string;
  name: string;
  symbol: string | null;
  formerNames: readonly string[];
  formerSymbols: readonly string[];
}

export interface SearchEntry {
  id: string;
  category: SearchCategory;
  label: string;
  detail: string;
  href: string;
  code?: string;
  keywords: string[];
}

export interface SearchGroup {
  category: SearchCategory;
  results: SearchEntry[];
}

/** The searchable form of one company, including what it used to be called. */
export function companySearchEntry(company: CompanySearchEntry): SearchEntry {
  const formerly = company.formerNames.length > 0 ? ` · formerly ${company.formerNames[0]}` : "";
  return {
    id: `co:${company.slug}`,
    category: "Company",
    label: company.name,
    detail: `${company.symbol ?? "Not listed"}${formerly}`,
    href: `/companies/${company.slug}`,
    // The code is the live ticker only. A former ticker is a keyword, which
    // scores below an exact code match — so a symbol somebody holds today always
    // beats the company that used to hold it.
    code: company.symbol ?? undefined,
    keywords: ["company", ...company.formerNames, ...company.formerSymbols],
  };
}

export function buildSearchIndex(companies: readonly CompanySearchEntry[] = []): SearchEntry[] {
  return [
    ...companies.map(companySearchEntry),
    ...MODULES.map((m): SearchEntry => ({ id: `fn:${m.code}`, category: "Function", label: m.label, detail: m.description, href: m.href, code: m.code, keywords: m.keywords })),
    ...NGX_INDICES.map((i): SearchEntry => ({ id: `idx:${i.id}`, category: "Index", label: i.name, detail: `${i.family} index · NGX`, href: "/markets", keywords: ["ngx", "index"] })),
    ...INDICATORS.map((i): SearchEntry => ({ id: `ind:${i.id}`, category: "Indicator", label: i.name, detail: `${i.category} · ${i.source.toUpperCase()}`, href: `/economy#${i.id}`, keywords: [i.category, i.source] })),
    ...INSTRUMENT_CLASSES.map((c): SearchEntry => ({ id: `fi:${c.id}`, category: "Fixed income", label: c.name, detail: c.issuer, href: `/fixed-income#${c.id}`, keywords: ["bond", "yield", "fixed income"] })),
    ...NGX_SECTORS.map((s): SearchEntry => ({ id: `sec:${s}`, category: "Sector", label: s, detail: "NGX sector", href: "/equities", keywords: ["sector"] })),
  ];
}

export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function score(entry: SearchEntry, rawQuery: string): number {
  const q = normalize(rawQuery);
  if (!q) return 0;
  if (entry.code && entry.code.toLowerCase() === q.replace(/\s/g, "")) return 100;
  const label = normalize(entry.label);
  if (label === q) return 90;
  if (label.startsWith(q)) return 70;
  if (label.split(" ").some((w) => w.startsWith(q))) return 55;
  if (label.includes(q)) return 40;
  if (entry.keywords.map(normalize).some((k) => k === q || k.startsWith(q))) return 30;
  if (normalize(entry.detail).includes(q)) return 15;
  return 0;
}

/** Ranked results grouped by category; groups are ordered by their best match. */
export function search(entries: SearchEntry[], query: string, perCategory = 5): SearchGroup[] {
  if (!normalize(query)) return [];
  const ranked = entries
    .map((entry) => ({ entry, score: score(entry, query) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.label.localeCompare(b.entry.label));
  const groups = new Map<SearchCategory, SearchEntry[]>();
  for (const { entry } of ranked) {
    const list = groups.get(entry.category) ?? [];
    if (list.length < perCategory) list.push(entry);
    groups.set(entry.category, list);
  }
  return Array.from(groups, ([category, results]) => ({ category, results }));
}

/** Heuristic: an upper-case token shaped like an NGX ticker (e.g. "MTNN", "GTCO"). */
export function looksLikeSymbol(query: string): boolean {
  const q = query.trim();
  return /^[A-Z][A-Z0-9.]{1,14}$/.test(q);
}
