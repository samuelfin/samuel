"use server";

import { revalidatePath } from "next/cache";
import { requireStaffRole } from "@/lib/auth/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { validateCorporateActionInput } from "@/lib/corporate-actions/validation";
import { CORRECTABLE_FIELDS, DATE_NAMES, sameEvent } from "@/lib/corporate-actions/corrections";
import type { ActionDate, DateName } from "@/lib/corporate-actions/types";

export interface CorporateActionState {
  error?: string;
  notice?: string;
  warning?: string;
  actionId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AMOUNT = /^\d+(\.\d+)?$/;
const WHOLE = /^[1-9]\d{0,8}$/;
const PAGE = /^[1-9]\d{0,4}$/;

const MONEY_FIELDS = [
  ["grossPerShare", "gross per share"],
  ["whtRate", "withholding tax rate"],
  ["netPerShareReported", "net per share"],
  ["subscriptionPrice", "subscription price"],
] as const;

const RATIO_FIELDS = [
  ["ratioNew", "first number of the ratio"],
  ["ratioPerExisting", "second number of the ratio"],
] as const;

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

type DbError = { code?: string; message?: string; details?: string };

function explain(error: DbError, fallback: string): string {
  const message = error.message ?? "";
  if (error.code === "42501") {
    if (/someone other than/i.test(message)) return message.endsWith(".") ? message : `${message}.`;
    if (/immutable|append-only/i.test(message)) {
      return "A corporate action is never edited in place. Record a correction against the published version instead.";
    }
    return "You may not record, review or withdraw corporate actions.";
  }
  if (error.code === "23514" || error.code === "23505" || error.code === "23503") return message || fallback;
  return fallback;
}

interface Parsed {
  input: Record<string, unknown>;
  exact: Record<string, string | null>;
  errors: string[];
}

function parseForm(form: FormData): Parsed {
  const errors: string[] = [];
  const exact: Record<string, string | null> = {};
  const supersedesId = field(form, "supersedesId");

  const input: Record<string, unknown> = {
    instrumentId: field(form, "instrumentId"),
    actionType: field(form, "actionType"),
    dividendKind: field(form, "dividendKind"),
    periodType: field(form, "periodType"),
    periodEnd: field(form, "periodEnd"),
    currency: field(form, "currency").toUpperCase(),
    note: field(form, "note"),
    supersedesId,
    correctionReason: field(form, "correctionReason"),
  };

  for (const [name, label] of MONEY_FIELDS) {
    exact[name] = null;
    const raw = field(form, name).replace(/,/g, "");
    if (!raw) continue;
    if (!AMOUNT.test(raw)) {
      errors.push(`The ${label} must be a number, written as the notice prints it.`);
      continue;
    }
    exact[name] = raw;
    input[name] = Number(raw);
  }

  for (const [name, label] of RATIO_FIELDS) {
    const raw = field(form, name);
    if (!raw) continue;
    if (!WHOLE.test(raw)) {
      errors.push(`The ${label} must be a whole number greater than zero.`);
      continue;
    }
    input[name] = Number(raw);
  }

  const source = field(form, "source");
  const colon = source.indexOf(":");
  const kind = colon > 0 ? source.slice(0, colon) : "";
  const id = colon > 0 ? source.slice(colon + 1) : "";
  if (kind === "document" && UUID.test(id)) {
    input.documentId = id;
    const page = field(form, "sourcePage");
    if (!page) errors.push("Give the page of the document the action appears on.");
    else if (!PAGE.test(page)) errors.push("The page must be a whole number, 1 or more.");
    else input.sourcePage = Number(page);
  } else if (kind === "announcement" && UUID.test(id)) {
    input.announcementId = id;
  } else {
    errors.push("Cite the notice: choose an approved document or a published announcement.");
  }

  const dates: Partial<Record<DateName, ActionDate>> = {};
  for (const name of DATE_NAMES) {
    const on = field(form, `date:${name}`);
    if (!on) continue;
    const precision = field(form, `precision:${name}`) || "day";
    dates[name] = { on, precision: precision as ActionDate["precision"] };
  }
  input.dates = dates;

  const declared = form.getAll("changedFields").filter((v): v is string => typeof v === "string");
  const unknown = declared.filter((f) => !CORRECTABLE_FIELDS.includes(f));
  if (unknown.length) errors.push(`Not a field a correction can declare: ${unknown.join(", ")}.`);
  input.changedFields = supersedesId ? declared : null;

  return { input, exact, errors };
}

export async function recordAction(
  _prev: CorporateActionState,
  form: FormData,
): Promise<CorporateActionState> {
  const staff = await requireStaffRole(["financial_analyst"]);

  const parsed = parseForm(form);
  if (parsed.errors.length) return { error: parsed.errors.join(" ") };

  const validation = validateCorporateActionInput(parsed.input);
  if (!validation.ok) return { error: `${validation.errors.join("; ")}.` };
  const value = validation.value;

  const admin = createAdminClient();
  if (!admin) return { error: "Server credentials are not configured." };

  let warning: string | undefined;
  if (!value.supersedesId) {
    const { data: existing, error: lookupError } = await admin
      .from("corporate_actions")
      .select("root_action_id, review_status, instrument_id, action_type, dividend_kind, period_type, period_end")
      .eq("instrument_id", value.instrumentId)
      .eq("action_type", value.actionType)
      .in("review_status", ["pending", "approved"]);
    if (lookupError) {
      warning = "Could not check for a matching action. Look through the corrections view before anyone approves this one.";
    } else {
      const rows = (existing ?? []) as Array<{
        root_action_id: string;
        instrument_id: string;
        action_type: string;
        dividend_kind: string | null;
        period_type: string | null;
        period_end: string | null;
      }>;
      const matches = new Set(
        rows
          .filter((row) =>
            sameEvent(
              {
                instrumentId: row.instrument_id,
                actionType: row.action_type,
                dividendKind: row.dividend_kind,
                periodType: row.period_type,
                periodEnd: row.period_end,
              },
              value,
            ),
          )
          .map((row) => row.root_action_id),
      );
      if (matches.size > 0) {
        warning =
          `${matches.size === 1 ? "An action" : `${matches.size} actions`} with the same instrument, type, kind and period already ` +
          `${matches.size === 1 ? "exists" : "exist"}. Recorded anyway, because two such events can both be real — but check this ` +
          "is not the same notice entered twice before anyone approves it.";
      }
    }
  }

  const { data: savedId, error } = await admin.rpc("record_corporate_action", {
    actor_user: staff.userId,
    p_instrument_id: value.instrumentId,
    p_action_type: value.actionType,
    p_dividend_kind: value.dividendKind,
    p_period_type: value.periodType,
    p_period_end: value.periodEnd,
    p_currency: value.currency,
    p_gross_per_share: parsed.exact.grossPerShare,
    p_wht_rate: parsed.exact.whtRate,
    p_net_per_share_reported: parsed.exact.netPerShareReported,
    p_subscription_price: parsed.exact.subscriptionPrice,
    p_ratio_new: value.ratioNew,
    p_ratio_per_existing: value.ratioPerExisting,
    p_dates: Object.keys(value.dates).length > 0 ? value.dates : null,
    p_document_id: value.documentId,
    p_source_page: value.sourcePage,
    p_announcement_id: value.announcementId,
    p_note: value.note,
    p_supersedes_id: value.supersedesId,
    p_changed_fields: value.supersedesId ? value.changedFields : null,
    p_correction_reason: value.supersedesId ? value.correctionReason : null,
  });
  if (error) return { error: explain(error, "The corporate action could not be saved.") };

  revalidatePath("/admin/corporate-actions");
  return {
    notice: "Recorded, and waiting for review. Nothing is published until someone approves it.",
    warning,
    actionId: typeof savedId === "string" ? savedId : undefined,
  };
}

export async function reviewAction(
  _prev: CorporateActionState,
  form: FormData,
): Promise<CorporateActionState> {
  const staff = await requireStaffRole(["financial_analyst"]);

  const actionId = field(form, "actionId");
  const decision = field(form, "decision");
  const reason = field(form, "reason");
  if (!UUID.test(actionId)) return { error: "Choose a corporate action to review." };
  if (decision !== "approved" && decision !== "rejected") return { error: "Approve or reject it." };
  if (decision === "rejected" && !reason) return { error: "Say why it is being rejected." };

  const admin = createAdminClient();
  if (!admin) return { error: "Server credentials are not configured." };

  const { error } = await admin.rpc("review_corporate_action", {
    target_action: actionId,
    actor_user: staff.userId,
    p_decision: decision,
    p_reason: reason || null,
  });
  if (error) return { error: explain(error, "The review could not be saved.") };

  revalidatePath("/admin/corporate-actions");
  revalidatePath("/companies/[slug]", "page");
  return {
    notice:
      decision === "approved"
        ? "Approved. It shows on the Dividends tab once its instrument is verified against the NGX directory and every source under it is licensed for display."
        : "Rejected, with your reason kept beside it.",
  };
}

export async function withdrawAction(
  _prev: CorporateActionState,
  form: FormData,
): Promise<CorporateActionState> {
  const staff = await requireStaffRole(["financial_analyst"]);

  const actionId = field(form, "actionId");
  const reason = field(form, "reason");
  if (!UUID.test(actionId)) return { error: "Choose a corporate action to withdraw." };
  if (reason.length < 2) return { error: "Say why it is being withdrawn. The reason stays visible beside it." };
  if (reason.length > 500) return { error: "Keep the reason to 500 characters." };

  const admin = createAdminClient();
  if (!admin) return { error: "Server credentials are not configured." };

  const { error } = await admin.rpc("withdraw_corporate_action", {
    target_action: actionId,
    actor_user: staff.userId,
    p_reason: reason,
  });
  if (error) return { error: explain(error, "The withdrawal could not be saved.") };

  revalidatePath("/admin/corporate-actions");
  revalidatePath("/companies/[slug]", "page");
  return { notice: "Withdrawn. Readers still see it, marked withdrawn, with your reason." };
}
