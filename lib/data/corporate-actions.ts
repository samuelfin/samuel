import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { fieldSources } from "@/lib/corporate-actions/provenance";
import type { CompanyCorporateActions, PublishedAction, FieldSourceRow } from "@/lib/corporate-actions/types";

function fail(what: string, error: { message?: string } | null): never {
  throw new Error(`Could not load ${what}: ${error?.message ?? "unknown error"}`);
}

export async function corporateActionsForCompany(companyId: string): Promise<CompanyCorporateActions> {
  await requireUser();
  const supabase = await createClient();

  const { data: instruments, error: instErr } = await supabase
    .from("instruments")
    .select("id")
    .eq("company_id", companyId);
  if (instErr) fail("instruments", instErr);
  const instrumentIds = instruments.map((i: { id: string }) => i.id);

  if (instrumentIds.length === 0) return { actions: [], fieldSources: new Map() };

  const { data: actionRows, error: actErr } = await supabase
    .from("published_corporate_actions")
    .select("*")
    .in("instrument_id", instrumentIds)
    .order("created_at", { ascending: false });
  if (actErr) fail("corporate actions", actErr);

  const rootIds = actionRows.map((r: { root_action_id: string }) => r.root_action_id);

  let sourceRows: FieldSourceRow[] = [];
  if (rootIds.length > 0) {
    const { data: srcData, error: srcErr } = await supabase
      .from("corporate_action_field_sources")
      .select("root_action_id, field_name, from_version, document_id, source_page, announcement_id, cited_at")
      .in("root_action_id", rootIds);
    if (srcErr) fail("field sources", srcErr);
    sourceRows = srcData.map((r: Record<string, unknown>) => ({
      rootActionId: r.root_action_id as string,
      fieldName: r.field_name as string,
      fromVersion: r.from_version as number,
      documentId: (r.document_id as string) ?? null,
      sourcePage: (r.source_page as number) ?? null,
      announcementId: (r.announcement_id as string) ?? null,
      citedAt: r.cited_at as string,
    }));
  }

  const actions: PublishedAction[] = actionRows.map((r: Record<string, unknown>) => ({
    id: r.id as string,
    rootActionId: r.root_action_id as string,
    version: r.version as number,
    instrumentId: r.instrument_id as string,
    actionType: r.action_type as PublishedAction["actionType"],
    dividendKind: (r.dividend_kind as PublishedAction["dividendKind"]) ?? null,
    periodType: (r.period_type as string) ?? null,
    periodEnd: (r.period_end as string) ?? null,
    currency: (r.currency as string) ?? null,
    grossPerShare: (r.gross_per_share as number) ?? null,
    whtRate: (r.wht_rate as number) ?? null,
    netPerShareReported: (r.net_per_share_reported as number) ?? null,
    netPerShare: (r.net_per_share as number) ?? null,
    netPerShareBasis: (r.net_per_share_basis as PublishedAction["netPerShareBasis"]) ?? null,
    subscriptionPrice: (r.subscription_price as number) ?? null,
    ratioNew: (r.ratio_new as number) ?? null,
    ratioPerExisting: (r.ratio_per_existing as number) ?? null,
    declaredOn: (r.declared_on as string) ?? null,
    declaredPrecision: (r.declared_precision as PublishedAction["declaredPrecision"]) ?? null,
    qualificationOn: (r.qualification_on as string) ?? null,
    qualificationPrecision: (r.qualification_precision as PublishedAction["qualificationPrecision"]) ?? null,
    closureOn: (r.closure_on as string) ?? null,
    closurePrecision: (r.closure_precision as PublishedAction["closurePrecision"]) ?? null,
    agmOn: (r.agm_on as string) ?? null,
    agmPrecision: (r.agm_precision as PublishedAction["agmPrecision"]) ?? null,
    paymentOn: (r.payment_on as string) ?? null,
    paymentPrecision: (r.payment_precision as PublishedAction["paymentPrecision"]) ?? null,
    rightsOpenOn: (r.rights_open_on as string) ?? null,
    rightsOpenPrecision: (r.rights_open_precision as PublishedAction["rightsOpenPrecision"]) ?? null,
    rightsCloseOn: (r.rights_close_on as string) ?? null,
    rightsClosePrecision: (r.rights_close_precision as PublishedAction["rightsClosePrecision"]) ?? null,
    documentId: (r.document_id as string) ?? null,
    sourcePage: (r.source_page as number) ?? null,
    announcementId: (r.announcement_id as string) ?? null,
    sourceRecordId: (r.source_record_id as string) ?? null,
    note: (r.note as string) ?? null,
    reviewStatus: r.review_status as PublishedAction["reviewStatus"],
    withdrawalReason: (r.withdrawal_reason as string) ?? null,
    withdrawnAt: (r.withdrawn_at as string) ?? null,
    recordedBy: r.recorded_by as string,
    reviewedBy: r.reviewed_by as string,
    reviewSelfApproved: r.review_self_approved as boolean,
    createdAt: r.created_at as string,
  }));

  return { actions, fieldSources: fieldSources(sourceRows) };
}
