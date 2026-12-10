import type { ActionType, CorporateActionInput, DateName, DatePrecision } from "./types";

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTION_TYPES: ReadonlySet<string> = new Set([
  "cash_dividend",
  "bonus_issue",
  "rights_issue",
  "share_split",
  "share_consolidation",
]);

const DIVIDEND_KINDS: ReadonlySet<string> = new Set(["interim", "final", "special"]);

const RATIO_TYPES: ReadonlySet<string> = new Set([
  "bonus_issue",
  "rights_issue",
  "share_split",
  "share_consolidation",
]);

const DATE_NAMES: ReadonlySet<string> = new Set([
  "declared",
  "qualification",
  "closure",
  "agm",
  "payment",
  "rights_open",
  "rights_close",
]);

const PRECISIONS: ReadonlySet<string> = new Set(["day", "month", "year"]);

type Result =
  | { ok: true; value: CorporateActionInput }
  | { ok: false; errors: string[] };

export function validateCorporateActionInput(input: unknown): Result {
  const errors: string[] = [];
  if (input == null || typeof input !== "object") return { ok: false, errors: ["Input must be an object"] };
  const o = input as Record<string, unknown>;

  const instrumentId = str(o, "instrumentId");
  if (!instrumentId || !UUID.test(instrumentId)) errors.push("instrumentId must be a UUID");

  const actionType = str(o, "actionType");
  if (!actionType || !ACTION_TYPES.has(actionType)) errors.push(`actionType must be one of ${[...ACTION_TYPES].join(", ")}`);

  const isCash = actionType === "cash_dividend";
  const isRatio = actionType != null && RATIO_TYPES.has(actionType);

  const dividendKind = str(o, "dividendKind");
  if (isCash) {
    if (!dividendKind || !DIVIDEND_KINDS.has(dividendKind))
      errors.push("A cash dividend must have a dividendKind (interim, final, special)");
  }

  const periodType = str(o, "periodType");
  const periodEnd = str(o, "periodEnd");
  if (isCash) {
    if (!periodType) errors.push("A cash dividend must have a periodType");
    if (!periodEnd) errors.push("A cash dividend must have a periodEnd");
  }

  const currency = str(o, "currency");
  if (isCash && !currency) errors.push("A cash dividend must have a currency");

  const grossPerShare = num(o, "grossPerShare");
  const whtRate = num(o, "whtRate");
  const netPerShareReported = num(o, "netPerShareReported");
  const subscriptionPrice = num(o, "subscriptionPrice");
  const ratioNew = num(o, "ratioNew");
  const ratioPerExisting = num(o, "ratioPerExisting");

  if (whtRate != null && (whtRate < 0 || whtRate > 1))
    errors.push("whtRate must be between 0 and 1 (inclusive)");

  if (isRatio) {
    if (ratioNew == null) errors.push(`A ${actionType} must have ratioNew`);
    if (ratioPerExisting == null) errors.push(`A ${actionType} must have ratioPerExisting`);
  }

  const dates: Partial<Record<DateName, { on: string; precision: DatePrecision }>> = {};
  if (o.dates != null && typeof o.dates === "object") {
    for (const [name, val] of Object.entries(o.dates as Record<string, unknown>)) {
      if (!DATE_NAMES.has(name)) {
        errors.push(`Unknown date name: ${name}`);
        continue;
      }
      if (val == null || typeof val !== "object") {
        errors.push(`Date ${name} must be an object with on and precision`);
        continue;
      }
      const dv = val as Record<string, unknown>;
      const on = typeof dv.on === "string" ? dv.on : null;
      const precision = typeof dv.precision === "string" ? dv.precision : null;
      if (!on) errors.push(`Date ${name} must have an 'on' value`);
      if (!precision || !PRECISIONS.has(precision))
        errors.push(`Date ${name} must have a precision (day, month, year)`);
      if (on && precision && PRECISIONS.has(precision))
        dates[name as DateName] = { on, precision: precision as DatePrecision };
    }
  }

  const documentId = str(o, "documentId");
  const sourcePage = num(o, "sourcePage");
  const announcementId = str(o, "announcementId");
  if (documentId && !UUID.test(documentId)) errors.push("documentId must be a UUID");
  if (announcementId && !UUID.test(announcementId)) errors.push("announcementId must be a UUID");

  const note = str(o, "note");
  if (note && CONTROL.test(note)) errors.push("note must not contain control characters");

  const supersedesId = str(o, "supersedesId");
  if (supersedesId && !UUID.test(supersedesId)) errors.push("supersedesId must be a UUID");

  const changedFields = arr(o, "changedFields");
  const correctionReason = str(o, "correctionReason");
  if (correctionReason && CONTROL.test(correctionReason))
    errors.push("correctionReason must not contain control characters");

  if (supersedesId) {
    if (!changedFields || changedFields.length === 0)
      errors.push("A correction must declare at least one changed field");
    if (!correctionReason)
      errors.push("A correction must give a reason");
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      instrumentId: instrumentId!,
      actionType: actionType as ActionType,
      dividendKind: (dividendKind as CorporateActionInput["dividendKind"]) ?? null,
      periodType: periodType ?? null,
      periodEnd: periodEnd ?? null,
      currency: currency ?? null,
      grossPerShare: grossPerShare ?? null,
      whtRate: whtRate ?? null,
      netPerShareReported: netPerShareReported ?? null,
      subscriptionPrice: subscriptionPrice ?? null,
      ratioNew: ratioNew ?? null,
      ratioPerExisting: ratioPerExisting ?? null,
      dates,
      documentId: documentId ?? null,
      sourcePage: sourcePage ?? null,
      announcementId: announcementId ?? null,
      note: note ?? null,
      supersedesId: supersedesId ?? null,
      changedFields: changedFields ?? null,
      correctionReason: correctionReason ?? null,
    },
  };
}

function str(o: Record<string, unknown>, key: string): string | null {
  const v = o[key];
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function num(o: Record<string, unknown>, key: string): number | null {
  const v = o[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function arr(o: Record<string, unknown>, key: string): string[] | null {
  const v = o[key];
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : null;
}
