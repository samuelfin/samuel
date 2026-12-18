import "server-only";
import { createClient } from "@/lib/supabase/server";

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
  uploadedAt: string;
}

export interface SectorSeries {
  id: string;
  name: string;
  unit: string;
  frequency: string;
  providerName: string;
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

  const docMap = new Map<string, number>();
  for (const tag of docTags ?? []) {
    const doc = tag.documents as unknown as { review_status: string; licence_class: string } | null;
    if (!doc || doc.review_status !== "approved" || doc.licence_class === "unverified") continue;
    docMap.set(tag.sector_id, (docMap.get(tag.sector_id) ?? 0) + 1);
  }

  const serMap = new Map<string, number>();
  for (const tag of serTags ?? []) {
    serMap.set(tag.sector_id, (serMap.get(tag.sector_id) ?? 0) + 1);
  }

  return sectors.map((s) => ({
    id: s.id,
    name: s.name,
    documentCount: docMap.get(s.id) ?? 0,
    seriesCount: serMap.get(s.id) ?? 0,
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
    .select("document_id, documents(id,title,source_uri,uploaded_at,review_status,licence_class)")
    .eq("sector_id", sectorId)
    .eq("review_status", "approved");
  if (tErr) fail("sector documents", tErr);

  const documents: SectorDocument[] = [];
  const seen = new Set<string>();
  for (const tag of tags ?? []) {
    const doc = tag.documents as unknown as {
      id: string; title: string; source_uri: string;
      uploaded_at: string; review_status: string; licence_class: string;
    };
    if (!doc || doc.review_status !== "approved" || doc.licence_class === "unverified") continue;
    if (seen.has(doc.id)) continue;
    seen.add(doc.id);
    documents.push({
      id: doc.id,
      title: doc.title,
      sourceUri: doc.source_uri,
      uploadedAt: doc.uploaded_at,
    });
  }

  const { data: sTags, error: stErr } = await db
    .from("series_sector_tags")
    .select("series_id, economic_series(id,name,unit,frequency,provider_id,data_providers(name))")
    .eq("sector_id", sectorId)
    .eq("review_status", "approved");
  if (stErr) fail("sector series", stErr);

  const series: SectorSeries[] = [];
  const seenSeries = new Set<string>();
  for (const tag of sTags ?? []) {
    const s = tag.economic_series as unknown as {
      id: string; name: string; unit: string; frequency: string;
      provider_id: string; data_providers: { name: string } | null;
    };
    if (!s || seenSeries.has(s.id)) continue;
    seenSeries.add(s.id);
    series.push({
      id: s.id,
      name: s.name,
      unit: s.unit,
      frequency: s.frequency,
      providerName: s.data_providers?.name ?? s.provider_id,
    });
  }

  return { id: sector.id, name: sector.name, documents, series };
}
