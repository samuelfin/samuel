import { createClient } from "@/lib/supabase/server";

export interface SectorTagQueueItem {
  id: string;
  documentId: string;
  documentTitle: string;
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

export async function listPendingSectorTags(): Promise<SectorTagQueueItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("document_sector_tags")
    .select(`
      id,
      document_id,
      documents!inner ( title ),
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
    `)
    .eq("review_status", "pending")
    .order("created_at", { ascending: true });

  if (error) throw error;

  return (data ?? []).map((row: Record<string, unknown>) => ({
    id: row.id as string,
    documentId: row.document_id as string,
    documentTitle: (row.documents as Record<string, unknown>)?.title as string ?? "Unknown",
    sectorId: row.sector_id as string,
    sectorName: (row.sectors as Record<string, unknown>)?.name as string ?? row.sector_id as string,
    subSectorId: row.sub_sector_id as string | null,
    subSectorName: (row.sub_sectors as Record<string, unknown> | null)?.name as string | null ?? null,
    tagBasis: row.tag_basis as string,
    confidence: row.confidence as number | null,
    taggedBySystem: row.tagged_by_system as string | null,
    selfReviewed: row.self_reviewed as boolean,
    reviewStatus: row.review_status as string,
    reviewedBy: row.reviewed_by as string | null,
    reviewedAt: row.reviewed_at as string | null,
    withdrawalReason: row.withdrawal_reason as string | null,
    createdAt: row.created_at as string,
  }));
}

export async function listRecentlyReviewedTags(): Promise<SectorTagQueueItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("document_sector_tags")
    .select(`
      id,
      document_id,
      documents!inner ( title ),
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
    `)
    .neq("review_status", "pending")
    .order("reviewed_at", { ascending: false })
    .limit(50);

  if (error) throw error;

  return (data ?? []).map((row: Record<string, unknown>) => ({
    id: row.id as string,
    documentId: row.document_id as string,
    documentTitle: (row.documents as Record<string, unknown>)?.title as string ?? "Unknown",
    sectorId: row.sector_id as string,
    sectorName: (row.sectors as Record<string, unknown>)?.name as string ?? row.sector_id as string,
    subSectorId: row.sub_sector_id as string | null,
    subSectorName: (row.sub_sectors as Record<string, unknown> | null)?.name as string | null ?? null,
    tagBasis: row.tag_basis as string,
    confidence: row.confidence as number | null,
    taggedBySystem: row.tagged_by_system as string | null,
    selfReviewed: row.self_reviewed as boolean,
    reviewStatus: row.review_status as string,
    reviewedBy: row.reviewed_by as string | null,
    reviewedAt: row.reviewed_at as string | null,
    withdrawalReason: row.withdrawal_reason as string | null,
    createdAt: row.created_at as string,
  }));
}

export interface SectorSummary {
  id: string;
  name: string;
  pendingTagCount: number;
  approvedTagCount: number;
}

export async function listSectorSummaries(): Promise<SectorSummary[]> {
  const supabase = await createClient();
  const { data: sectors, error: sectorError } = await supabase
    .from("sectors")
    .select("id, name")
    .order("name");

  if (sectorError) throw sectorError;

  const { data: pendingCounts, error: pendingError } = await supabase
    .from("document_sector_tags")
    .select("sector_id")
    .eq("review_status", "pending");

  if (pendingError) throw pendingError;

  const { data: approvedCounts, error: approvedError } = await supabase
    .from("document_sector_tags")
    .select("sector_id")
    .eq("review_status", "approved");

  if (approvedError) throw approvedError;

  const pendingMap = new Map<string, number>();
  for (const row of pendingCounts ?? []) {
    pendingMap.set(row.sector_id, (pendingMap.get(row.sector_id) ?? 0) + 1);
  }

  const approvedMap = new Map<string, number>();
  for (const row of approvedCounts ?? []) {
    approvedMap.set(row.sector_id, (approvedMap.get(row.sector_id) ?? 0) + 1);
  }

  return (sectors ?? []).map((s) => ({
    id: s.id as string,
    name: s.name as string,
    pendingTagCount: pendingMap.get(s.id as string) ?? 0,
    approvedTagCount: approvedMap.get(s.id as string) ?? 0,
  }));
}

export async function listClassificationRules() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sector_classification_rules")
    .select("id, rule_type, match_pattern, sector_id, sub_sector_id, priority, is_active, created_at")
    .order("priority", { ascending: true });

  if (error) throw error;
  return data ?? [];
}
