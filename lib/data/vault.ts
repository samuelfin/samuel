import { createClient } from "@/lib/supabase/server";

export type SectorTagKind = "document" | "series";

export interface SectorTagQueueItem {
  id: string;
  kind: SectorTagKind;
  /** Document id or series id. */
  subjectId: string;
  /** Document title or series name. */
  subjectTitle: string;
  sectorId: string;
  sectorName: string;
  subSectorId: string | null;
  subSectorName: string | null;
  tagBasis: string;
  confidence: number | null;
  taggedBySystem: string | null;
  selfReviewed: boolean;
  reviewStatus: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  withdrawalReason: string | null;
  createdAt: string;
}

const TAG_COLUMNS = `
  id,
  sector_id,
  sectors!inner ( name ),
  sub_sector_id,
  sub_sectors ( name ),
  tag_basis,
  confidence,
  tagged_by_system,
  self_reviewed,
  review_status,
  reviewed_by,
  reviewed_at,
  withdrawal_reason,
  created_at
`;

const SOURCES = {
  document: { table: "document_sector_tags", subject: "document_id, documents!inner ( title )", rel: "documents", idCol: "document_id", titleCol: "title" },
  series: { table: "series_sector_tags", subject: "series_id, economic_series!inner ( name )", rel: "economic_series", idCol: "series_id", titleCol: "name" },
} as const;

function toItem(kind: SectorTagKind, row: Record<string, unknown>): SectorTagQueueItem {
  const src = SOURCES[kind];
  const subject = row[src.rel] as Record<string, unknown> | null;
  return {
    id: row.id as string,
    kind,
    subjectId: row[src.idCol] as string,
    subjectTitle: (subject?.[src.titleCol] as string | undefined) ?? "Unknown",
    sectorId: row.sector_id as string,
    sectorName: ((row.sectors as Record<string, unknown> | null)?.name as string | undefined) ?? (row.sector_id as string),
    subSectorId: row.sub_sector_id as string | null,
    subSectorName: ((row.sub_sectors as Record<string, unknown> | null)?.name as string | undefined) ?? null,
    tagBasis: row.tag_basis as string,
    confidence: row.confidence as number | null,
    taggedBySystem: row.tagged_by_system as string | null,
    selfReviewed: row.self_reviewed as boolean,
    reviewStatus: row.review_status as string,
    reviewedBy: row.reviewed_by as string | null,
    reviewedAt: row.reviewed_at as string | null,
    withdrawalReason: row.withdrawal_reason as string | null,
    createdAt: row.created_at as string,
  };
}

async function listTags(kind: SectorTagKind, pending: boolean): Promise<SectorTagQueueItem[]> {
  const supabase = await createClient();
  const src = SOURCES[kind];
  const base = supabase.from(src.table).select(`${src.subject}, ${TAG_COLUMNS}`);
  const query = pending
    ? base.eq("review_status", "pending").order("created_at", { ascending: true })
    : base.neq("review_status", "pending").order("reviewed_at", { ascending: false }).limit(50);
  const { data, error } = await query;
  if (error) throw error;
  return ((data ?? []) as unknown as Record<string, unknown>[]).map((row) => toItem(kind, row));
}

export async function listPendingSectorTags(): Promise<SectorTagQueueItem[]> {
  return listTags("document", true);
}

export async function listPendingSeriesTags(): Promise<SectorTagQueueItem[]> {
  return listTags("series", true);
}

/** Recently decided document and series tags, newest first. */
export async function listRecentlyReviewedTags(): Promise<SectorTagQueueItem[]> {
  const [docs, series] = await Promise.all([listTags("document", false), listTags("series", false)]);
  return [...docs, ...series]
    .sort((a, b) => (b.reviewedAt ?? "").localeCompare(a.reviewedAt ?? ""))
    .slice(0, 50);
}

export interface SectorSummary {
  id: string;
  name: string;
  pendingTagCount: number;
  approvedTagCount: number;
  approvedDocumentCount: number;
  approvedSeriesCount: number;
}

export async function listSectorSummaries(): Promise<SectorSummary[]> {
  const supabase = await createClient();
  const [sectors, docTags, serTags] = await Promise.all([
    supabase.from("sectors").select("id, name").order("name"),
    supabase.from("document_sector_tags").select("sector_id, review_status").in("review_status", ["pending", "approved"]),
    supabase.from("series_sector_tags").select("sector_id, review_status").in("review_status", ["pending", "approved"]),
  ]);
  if (sectors.error) throw sectors.error;
  if (docTags.error) throw docTags.error;
  if (serTags.error) throw serTags.error;

  const count = (rows: { sector_id: string; review_status: string }[], status: string) => {
    const map = new Map<string, number>();
    for (const row of rows) if (row.review_status === status) map.set(row.sector_id, (map.get(row.sector_id) ?? 0) + 1);
    return map;
  };
  const docPending = count(docTags.data ?? [], "pending");
  const docApproved = count(docTags.data ?? [], "approved");
  const serPending = count(serTags.data ?? [], "pending");
  const serApproved = count(serTags.data ?? [], "approved");

  return (sectors.data ?? []).map((s) => {
    const id = s.id as string;
    const approvedDocumentCount = docApproved.get(id) ?? 0;
    const approvedSeriesCount = serApproved.get(id) ?? 0;
    return {
      id,
      name: s.name as string,
      pendingTagCount: (docPending.get(id) ?? 0) + (serPending.get(id) ?? 0),
      approvedTagCount: approvedDocumentCount + approvedSeriesCount,
      approvedDocumentCount,
      approvedSeriesCount,
    };
  });
}

export async function listClassificationRules() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sector_classification_rules")
    .select("id, rule_type, match_pattern, sector_id, sub_sector_id, priority, is_active, applies_to, created_at")
    .order("priority", { ascending: true });

  if (error) throw error;
  return data ?? [];
}
