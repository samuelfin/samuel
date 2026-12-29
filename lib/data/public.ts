import { headlines, validObservation } from "@/lib/indicator-display";
import "server-only";
import { createClient as supabase } from "@supabase/supabase-js";

// Always read as a visitor, even when a staff member opens the public site.
function createClient() {
  return supabase(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export interface PublicCompany { id: string; name: string; slug: string; sector: string | null; listingStatus: string; }
export interface PublicAnnouncement { id: string; headline: string; summary: string | null; sourceUri: string; announcedAt: string; companyName: string | null; status: string; correctionReason: string | null; withdrawalReason: string | null; }
export interface PublicEditorial { id: string; slug: string; title: string; standfirst: string | null; bodyText: string | null; kind: string; status: string; correctionReason: string | null; withdrawalReason: string | null; publishedAt: string | null; aiAssisted: boolean; }
export interface PublicCitation { id: string; claim: string; sourcePage: number | null; sourceTitle: string; sourceUri: string; }
export interface PublicIndicator { id: string; seriesId: string; name: string; providerId: string; value: string; unit: string; magnitude: string; periodStart: string; periodEnd: string; publishedAt: string | null; reviewedAt?: string; retrievedAt: string; sourcePage: number | null; sourceTitle: string; sourceUri: string; correctionReason: string | null; }

function fail(label: string, error: { message: string; code?: string } | null): never {
  console.error("Public data unavailable", label, error?.code || "connection failure");
  throw new Error(`Could not load public ${label}: ${error?.message ?? "unknown error"}`); }

export async function listPublicCompanies(): Promise<PublicCompany[]> {
  const db = createClient();
  const { data, error } = await db.from("companies").select("id,name,slug,sector_id,listing_status").order("name");
  if (error) fail("companies", error);
  const sectorIds = [...new Set(data.map((row) => row.sector_id).filter((id): id is string => Boolean(id)))];
  const sectors = sectorIds.length ? await db.from("sectors").select("id,name").in("id", sectorIds) : { data: [], error: null };
  if (sectors.error) fail("company sectors", sectors.error);
  const names = new Map((sectors.data ?? []).map((sector) => [sector.id, sector.name]));
  return data.map((r) => ({ id: r.id, name: r.name, slug: r.slug, sector: r.sector_id ? names.get(r.sector_id) ?? null : null, listingStatus: r.listing_status }));
}

export async function getPublicCompany(slug: string): Promise<PublicCompany | null> {
  const db = createClient();
  const { data, error } = await db.from("companies").select("id,name,slug,sector_id,listing_status").eq("slug", slug).maybeSingle();
  if (error) fail("company", error);
  if (!data) return null;
  let sector: string | null = null;
  if (data.sector_id) {
    const { data: row, error: sectorError } = await db.from("sectors").select("name").eq("id", data.sector_id).maybeSingle();
    if (sectorError) fail("company sector", sectorError);
    sector = row?.name ?? null;
  }
  return { id: data.id, name: data.name, slug: data.slug, sector, listingStatus: data.listing_status };
}

export async function listPublicAnnouncements(limit = 50): Promise<PublicAnnouncement[]> {
  const db = createClient();
  const { data, error } = await db.from("announcements").select("id,company_id,headline,summary,source_uri,announced_at,status,correction_reason,withdrawal_reason").in("status", ["published", "withdrawn"]).order("announced_at", { ascending: false }).limit(limit);
  if (error) fail("announcements", error);
  const companies = await listPublicCompanies(); const companyNames = new Map(companies.map((company) => [company.id, company.name]));
  return data.map((r) => ({ id: r.id, headline: r.headline, summary: r.summary, sourceUri: r.source_uri, announcedAt: r.announced_at, companyName: r.company_id ? companyNames.get(r.company_id) ?? null : null, status: r.status, correctionReason: r.correction_reason, withdrawalReason: r.withdrawal_reason }));
}

export async function listPublicEditorial(limit = 50): Promise<PublicEditorial[]> {
  const db = createClient();
  const { data, error } = await db.from("editorial_items").select("id,slug,title,standfirst,body_text,kind,status,correction_reason,withdrawal_reason,published_at,ai_assisted").in("status", ["published", "withdrawn"]).order("published_at", { ascending: false }).limit(limit);
  if (error) fail("research", error);
  return data.map((r) => ({ id: r.id, slug: r.slug, title: r.title, standfirst: r.standfirst, bodyText: r.body_text, kind: r.kind, status: r.status, correctionReason: r.correction_reason, withdrawalReason: r.withdrawal_reason, publishedAt: r.published_at, aiAssisted: r.ai_assisted }));
}

export async function getPublicEditorial(slug: string): Promise<PublicEditorial | null> {
  const db = createClient();
  const { data, error } = await db.from("editorial_items").select("id,slug,title,standfirst,body_text,kind,status,correction_reason,withdrawal_reason,published_at,ai_assisted").eq("slug", slug).in("status", ["published", "withdrawn"]).maybeSingle();
  if (error) fail("article", error);
  return data ? { id: data.id, slug: data.slug, title: data.title, standfirst: data.standfirst, bodyText: data.body_text, kind: data.kind, status: data.status, correctionReason: data.correction_reason, withdrawalReason: data.withdrawal_reason, publishedAt: data.published_at, aiAssisted: data.ai_assisted } : null;
}

export async function listPublicEditorialCitations(itemId: string): Promise<PublicCitation[]> {
  const db = createClient();
  const { data: citations, error } = await db.from("editorial_citations").select("id,claim,document_id,announcement_id,source_page").eq("item_id", itemId);
  if (error) fail("research citations", error);
  const documentIds = citations.flatMap((row) => row.document_id ? [row.document_id] : []);
  const announcementIds = citations.flatMap((row) => row.announcement_id ? [row.announcement_id] : []);
  const [documents, announcements] = await Promise.all([
    documentIds.length ? db.from("documents").select("id,title,source_uri").in("id", documentIds) : Promise.resolve({ data: [], error: null }),
    announcementIds.length ? db.from("announcements").select("id,headline,source_uri").in("id", announcementIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (documents.error) fail("citation documents", documents.error);
  if (announcements.error) fail("citation announcements", announcements.error);
  const docById = new Map((documents.data ?? []).map((row) => [row.id, { title: row.title, uri: row.source_uri }]));
  const announcementById = new Map((announcements.data ?? []).map((row) => [row.id, { title: row.headline, uri: row.source_uri }]));
  return citations.flatMap((row) => {
    const source = row.document_id ? docById.get(row.document_id) : row.announcement_id ? announcementById.get(row.announcement_id) : undefined;
    return source?.uri ? [{ id: row.id, claim: row.claim, sourcePage: row.source_page, sourceTitle: source.title, sourceUri: source.uri }] : [];
  });
}

/** Latest approved observation per series, already filtered by display rights. */
export async function listPublicIndicators(limit = 12, { includeInternational = false } = {}): Promise<PublicIndicator[]> {
  const db = createClient();
  const { data, error } = await db.from("reader_economic_observations").select("id,series_id,provider_id,series_name,unit,magnitude,period_start,period_end,value,published_at,retrieved_at,source_page,source_uri,source_title,version,correction_reason").order("period_end", { ascending: false }).order("version", { ascending: false, nullsFirst: false }).limit(500);
  if (error) fail("economic indicators", error);
  const seen = new Set<string>();
  const latest: PublicIndicator[] = [];
  for (const row of data) {
    // Only the Economy page renders the required international source credits.
    if (!includeInternational && (row.provider_id === "world_bank" || row.provider_id === "eia" || row.provider_id === "fred")) continue;
    if (seen.has(row.series_id)) continue;
    seen.add(row.series_id);
    latest.push({ id: row.id, seriesId: row.series_id, name: row.series_name, providerId: row.provider_id, value: row.value, unit: row.unit, magnitude: row.magnitude, periodStart: row.period_start, periodEnd: row.period_end, publishedAt: row.published_at, retrievedAt: row.retrieved_at, sourcePage: row.source_page, sourceTitle: row.source_title, sourceUri: row.source_uri, correctionReason: row.correction_reason });
    if (latest.length >= limit) break;
  }
  const now = Date.now();
  return latest.filter(p => validObservation(p, now));
}

/** Approved, displayable history for one series, oldest first for charting. */
export async function listPublicIndicatorHistory(seriesId: string, limit = 60): Promise<PublicIndicator[]> {
  const rows = await approvedHistory(seriesId, limit);
  const now = Date.now();
  return rows.filter(p => validObservation(p, now));
}

/** Before the display checks, so a caller can tell "none approved" from "held for review". */
async function approvedHistory(seriesId: string, limit: number): Promise<PublicIndicator[]> {
  const db = createClient();
  const { data, error } = await db.from("reader_economic_observations")
    .select("id,series_id,provider_id,series_name,unit,magnitude,period_start,period_end,value,published_at,retrieved_at,source_page,source_uri,source_title,version,correction_reason")
    .eq("series_id", seriesId)
    .order("period_end", { ascending: false })
    .order("version", { ascending: false, nullsFirst: false })
    .limit(limit * 3);
  if (error) fail("economic indicator history", error);
  const periods = new Map<string, (typeof data)[number] & { reviewed_at?: string }>();
  for (const row of data) if (!periods.has(row.period_end)) periods.set(row.period_end, row);
  if (["fred-us-fedfunds", "wb-nga-inflation", "eia-nga-production", "eia-nga-consumption"].includes(seriesId)) {
    const pending = await db.rpc("undated_international_history", { p_series: seriesId }).limit(limit);
    if (pending.error && pending.error.code !== "PGRST202") fail("international value reviews", pending.error);
    for (const row of pending.data ?? []) {
      if (!periods.has(row.period_end)) periods.set(row.period_end, {
        ...row, source_title: row.series_name, published_at: null, correction_reason: null,
      });
    }
  }
  return [...periods.values()].sort((a, b) => a.period_end.localeCompare(b.period_end)).slice(-limit).map((row) => ({
    id: row.id, seriesId: row.series_id, name: row.series_name, providerId: row.provider_id,
    value: row.value, unit: row.unit, magnitude: row.magnitude, periodStart: row.period_start,
    periodEnd: row.period_end, publishedAt: row.published_at, reviewedAt: row.reviewed_at,
    retrievedAt: row.retrieved_at, sourcePage: row.source_page, sourceTitle: row.source_title,
    sourceUri: row.source_uri, correctionReason: row.correction_reason,
  }));
}

export interface PublicStatement {
  id: string; kind: string; period: string; start: string; end: string; currency: string;
  audited: boolean; group: boolean; verified: string; restatement: string | null;
  correction: string | null; title: string; url: string; retrieved: string; licence: string;
  assisted: boolean; verifier: string | null;
  lines: { label: string; unit: string; type: string; reported: string; standard: string;
    magnitude: string | null; page: number; restated: boolean; assisted: boolean }[];
}

export async function publicStatements(companyId: string): Promise<PublicStatement[]> {
  const { data, error } = await createClient().rpc("public_company_statements", { p_company: companyId });
  if (error) fail("financial statements", error);
  return data ?? [];
}

export async function companyPublications(companyId:string) {
  const {data,error}=await createClient().from("company_publications")
    .select("id,title,kind,status,published_at,href,ai_assisted,correction_reason,withdrawal_reason")
    .eq("company_id",companyId).order("published_at",{ascending:false}).limit(50);
  if(error) fail("company publications",error);
  return data;
}

/** Independent lookups prevent a high-frequency series crowding out monthly releases. */
export async function dashboardIndicators() {
  const results = await Promise.allSettled(headlines.map(id => approvedHistory(id, 1)));
  const checked = Date.now();
  const latest = results.flatMap(r => r.status === "fulfilled" ? r.value : []);
  return {
    checked,
    indicators: latest.filter(p => validObservation(p, checked)),
    // Approved, but a display check failed. Shown as "Under review", never as a figure.
    review: latest.filter(p => !validObservation(p, checked)).map(p => p.seriesId),
    // Could not be read, so nothing is known about whether a figure is verified.
    unavailable: headlines.filter((_, i) => results[i].status === "rejected"),
    failed: results.some(r => r.status === "rejected"),
  };
}

/** `held` names series whose newest approved figure failed a display check: an older one is not the latest. */
export async function checkedHistories(ids: string[], limit: number) {
  const loaded = await Promise.allSettled(ids.map(id => approvedHistory(id, limit)));
  const checked = Date.now();
  const held = new Set<string>();
  const results = loaded.map((r, i): PromiseSettledResult<PublicIndicator[]> => {
    if (r.status === "rejected") return r;
    const newest = r.value.at(-1);
    if (newest && !validObservation(newest, checked)) held.add(ids[i]);
    return { status: "fulfilled", value: r.value.filter(p => validObservation(p, checked)) };
  });
  return { results, held, checked };
}

// Use visitor permissions even when staff search. No bodies or private documents enter search.
export const readerDirectory = {
  async publications() {
    const { data, error } = await createClient().from("company_publications")
      .select("company_id,title,kind,status,href,ai_assisted")
      .eq("status", "published").order("published_at", { ascending: false }).limit(100);
    if (error) fail("company publication titles", error);
    return data;
  },
  async sectors() {
    const { data, error } = await createClient().from("sectors").select("id,name").order("name");
    if (error) fail("sector names", error);
    return data;
  },
};
