import "server-only";
import { createClient } from "@/lib/supabase/server";
import { safeCitationUrl } from "@/lib/ai/policy";
import { PROVIDERS } from "@/lib/providers/registry";

export interface PublicSector {
  id: string;
  name: string;
  documentCount: number;
  seriesCount: number;
}

export interface SectorDetail {
  id: string;
  name: string;
  documents: SectorDocument[];
  series: SectorSeries[];
}

export interface SectorDocument {
  id: string;
  title: string;
  sourceUri: string;
}

export interface SectorSeries {
  id: string;
  name: string;
  unit: string;
  frequency: string;
  providerName: string;
}

export interface StorylineCitation {
  title: string;
  sourceUri: string | null;
  page: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  retrievedAt: string;
}

export interface PublicStoryline {
  id: string;
  title: string;
  body: string;
  approvedAt: string;
  citations: StorylineCitation[];
}

function fail(label: string, error: { message: string } | null): never {
  throw new Error(`Could not load ${label}: ${error?.message ?? "unknown error"}`);
}

export async function listPublicSectors(): Promise<PublicSector[]> {
  const db = await createClient();
  const { data: sectors, error } = await db.from("sectors").select("id,name").order("name");
  if (error) fail("sectors", error);

  const { data: docTags, error: dtErr } = await db
    .from("document_sector_tags")
    .select("sector_id, document_id, documents(review_status,licence_class)")
    .eq("review_status", "approved");
  if (dtErr) fail("sector document tags", dtErr);

  const { data: serTags, error: stErr } = await db
    .from("series_sector_tags")
    .select("sector_id, series_id")
    .eq("review_status", "approved");
  if (stErr) fail("sector series tags", stErr);

  // Count distinct documents: one document may carry a sector tag and a
  // sub-sector tag for the same sector.
  const docSets = new Map<string, Set<string>>();
  for (const tag of docTags ?? []) {
    const doc = tag.documents as unknown as { review_status: string; licence_class: string } | null;
    if (!doc || doc.review_status !== "approved" || doc.licence_class === "unverified") continue;
    const set = docSets.get(tag.sector_id) ?? new Set<string>();
    set.add(tag.document_id);
    docSets.set(tag.sector_id, set);
  }

  // Distinct series, for the same reason: a sector tag and a sub-sector tag may share a series.
  const serSets = new Map<string, Set<string>>();
  for (const tag of serTags ?? []) {
    const set = serSets.get(tag.sector_id) ?? new Set<string>();
    set.add(tag.series_id);
    serSets.set(tag.sector_id, set);
  }

  return sectors.map((s) => ({
    id: s.id,
    name: s.name,
    documentCount: docSets.get(s.id)?.size ?? 0,
    seriesCount: serSets.get(s.id)?.size ?? 0,
  }));
}

export async function getPublicSector(sectorId: string): Promise<SectorDetail | null> {
  const db = await createClient();
  const { data: sector, error: sErr } = await db
    .from("sectors")
    .select("id,name")
    .eq("id", sectorId)
    .maybeSingle();
  if (sErr) fail("sector", sErr);
  if (!sector) return null;

  const { data: tags, error: tErr } = await db
    .from("document_sector_tags")
    // Only columns anonymous readers are granted (202612140001); this page is public.
    .select("document_id, documents(id,title,source_uri,review_status,licence_class)")
    .eq("sector_id", sectorId)
    .eq("review_status", "approved");
  if (tErr) fail("sector documents", tErr);

  const documents: SectorDocument[] = [];
  const seen = new Set<string>();
  for (const tag of tags ?? []) {
    const doc = tag.documents as unknown as {
      id: string; title: string; source_uri: string;
      review_status: string; licence_class: string;
    } | null;
    if (!doc || doc.review_status !== "approved" || doc.licence_class === "unverified") continue;
    if (seen.has(doc.id)) continue;
    seen.add(doc.id);
    documents.push({
      id: doc.id,
      title: doc.title,
      sourceUri: doc.source_uri,
    });
  }

  const { data: sTags, error: stErr } = await db
    .from("series_sector_tags")
    // Anonymous readers may read these economic_series columns but not data_providers,
    // so provider names come from the application registry.
    .select("series_id, economic_series(id,name,unit,frequency,provider_id)")
    .eq("sector_id", sectorId)
    .eq("review_status", "approved");
  if (stErr) fail("sector series", stErr);

  const series: SectorSeries[] = [];
  const seenSeries = new Set<string>();
  for (const tag of sTags ?? []) {
    const s = tag.economic_series as unknown as {
      id: string; name: string; unit: string; frequency: string;
      provider_id: string;
    } | null;
    if (!s || seenSeries.has(s.id)) continue;
    seenSeries.add(s.id);
    series.push({
      id: s.id,
      name: s.name,
      unit: s.unit,
      frequency: s.frequency,
      providerName: (PROVIDERS as Record<string, { name: string } | undefined>)[s.provider_id]?.name ?? s.provider_id,
    });
  }

  return { id: sector.id, name: sector.name, documents, series };
}

/**
 * Approved AI storylines for a sector. Empty unless both
 * sector_storylines.enabled and isa.adviser_registration_resolved are on.
 */
export async function listPublicStorylines(sectorId: string): Promise<PublicStoryline[]> {
  const db = await createClient();
  const { data, error } = await db.rpc("public_sector_storylines", { p_sector: sectorId });
  if (error) fail("sector storylines", error);
  type Row = {
    id: string; title: string; body: string; approved_at: string;
    citations: { title: string; source_uri: string | null; page: number | null;
      period_start: string | null; period_end: string | null; retrieved_at: string }[];
  };
  return ((data ?? []) as Row[]).map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    approvedAt: row.approved_at,
    citations: (row.citations ?? []).map((c) => ({
      title: c.title,
      sourceUri: safeCitationUrl(c.source_uri),
      page: c.page,
      periodStart: c.period_start,
      periodEnd: c.period_end,
      retrievedAt: c.retrieved_at,
    })),
  }));
}
