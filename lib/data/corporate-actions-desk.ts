import "server-only";
import { requireStaffRole } from "@/lib/auth/staff";
import { createClient } from "@/lib/supabase/server";
import { verificationIsCurrent } from "@/lib/companies/verification";
import {
  listCitableAnnouncements,
  listCitableFilings,
  type CitableAnnouncement,
  type CitableFiling,
} from "@/lib/data/financials";
import { DATE_NAMES, type DeskActionVersion, type DeskReviewStatus } from "@/lib/corporate-actions/corrections";
import type { ActionDate, ActionType, DateName, DatePrecision, DividendKind } from "@/lib/corporate-actions/types";

function reportFailure(what: string, error: { message?: string } | null): never {
  throw new Error(`Could not load ${what}: ${error?.message ?? "unknown error"}`);
}

export interface DeskInstrument {
  id: string;
  companyId: string;
  companyName: string;
  symbol: string | null;
  verified: boolean;
}

export async function listInstrumentsForDesk(): Promise<DeskInstrument[]> {
  await requireStaffRole(["financial_analyst"]);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("instruments")
    .select("id, company_id, verified_at, verified_symbol, companies(name), instrument_identifiers(scheme, value, valid_to)")
    .eq("asset_class", "equity");
  if (error || !data) reportFailure("the instruments", error);

  type Row = {
    id: string;
    company_id: string;
    verified_at: string | null;
    verified_symbol: string | null;
    companies: { name: string } | null;
    instrument_identifiers: Array<{ scheme: string; value: string; valid_to: string | null }> | null;
  };

  return (data as unknown as Row[])
    .map((row) => {
      const symbol =
        (row.instrument_identifiers ?? []).find((i) => i.scheme === "ngx_symbol" && i.valid_to === null)?.value ?? null;
      return {
        id: row.id,
        companyId: row.company_id,
        companyName: row.companies?.name ?? "Unknown company",
        symbol,
        verified: verificationIsCurrent(row.verified_at, row.verified_symbol, symbol),
      };
    })
    .sort((a, b) => a.companyName.localeCompare(b.companyName));
}

const ACTION_COLUMNS = [
  "id, root_action_id, version, supersedes_id, instrument_id, action_type, dividend_kind",
  "period_type, period_end, currency, gross_per_share, wht_rate, net_per_share_reported, subscription_price",
  "ratio_new, ratio_per_existing",
  "declared_on, declared_precision, qualification_on, qualification_precision, closure_on, closure_precision",
  "agm_on, agm_precision, payment_on, payment_precision",
  "rights_open_on, rights_open_precision, rights_close_on, rights_close_precision",
  "document_id, source_page, announcement_id, note, changed_fields, correction_reason",
  "review_status, review_reason, recorded_by, reviewed_by, review_self_approved, withdrawal_reason, created_at",
].join(", ");

function text(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function num(v: unknown): number | null {
  return v == null ? null : Number(v);
}

function toVersion(r: Record<string, unknown>): DeskActionVersion {
  const dates: Partial<Record<DateName, ActionDate>> = {};
  for (const name of DATE_NAMES) {
    const on = text(r[`${name}_on`]);
    const precision = text(r[`${name}_precision`]);
    if (on && precision) dates[name] = { on, precision: precision as DatePrecision };
  }
  return {
    id: r.id as string,
    rootActionId: r.root_action_id as string,
    version: r.version as number,
    supersedesId: text(r.supersedes_id),
    instrumentId: r.instrument_id as string,
    actionType: r.action_type as ActionType,
    dividendKind: text(r.dividend_kind) as DividendKind | null,
    periodType: text(r.period_type),
    periodEnd: text(r.period_end),
    currency: text(r.currency),
    grossPerShare: num(r.gross_per_share),
    whtRate: num(r.wht_rate),
    netPerShareReported: num(r.net_per_share_reported),
    subscriptionPrice: num(r.subscription_price),
    ratioNew: num(r.ratio_new),
    ratioPerExisting: num(r.ratio_per_existing),
    dates,
    documentId: text(r.document_id),
    sourcePage: num(r.source_page),
    announcementId: text(r.announcement_id),
    note: text(r.note),
    changedFields: Array.isArray(r.changed_fields) ? (r.changed_fields as string[]) : null,
    correctionReason: text(r.correction_reason),
    reviewStatus: r.review_status as DeskReviewStatus,
    reviewReason: text(r.review_reason),
    recordedBy: text(r.recorded_by),
    reviewedBy: text(r.reviewed_by),
    reviewSelfApproved: Boolean(r.review_self_approved),
    withdrawalReason: text(r.withdrawal_reason),
    createdAt: r.created_at as string,
  };
}

export async function listCorporateActionsForDesk(limit = 500): Promise<DeskActionVersion[]> {
  await requireStaffRole(["financial_analyst"]);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("corporate_actions")
    .select(ACTION_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error || !data) reportFailure("the corporate actions", error);
  return (data as unknown as Array<Record<string, unknown>>).map(toVersion);
}

export async function listCorporateActionSources(): Promise<{
  filings: CitableFiling[];
  announcements: CitableAnnouncement[];
}> {
  const [filings, announcements] = await Promise.all([listCitableFilings(), listCitableAnnouncements()]);
  return { filings, announcements };
}
