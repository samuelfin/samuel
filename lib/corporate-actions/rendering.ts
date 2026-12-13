import type { DeclaredDividend, DividendKind, FiledDps, NetBasis, RatioActionType } from "./types";

const CURRENCY_SYMBOLS: Record<string, string> = {
  NGN: "₦",
  USD: "$",
  GBP: "£",
  EUR: "€",
};

function currencySymbol(code: string): string {
  return CURRENCY_SYMBOLS[code] ?? code;
}

function decimalPlaces(value: number): number {
  const s = String(value);
  const dot = s.indexOf(".");
  return dot < 0 ? 0 : s.length - dot - 1;
}

function formatAmount(value: number, currency: string): string {
  const sym = currencySymbol(currency);
  const dp = Math.max(2, decimalPlaces(value));
  const formatted = value.toLocaleString("en-NG", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return `${sym}${formatted}`;
}

function toUnits(value: number, scale: number): number {
  return Math.round(value * scale);
}

function exactEqual(a: number, b: number, scale: number): boolean {
  return toUnits(a, scale) === toUnits(b, scale);
}

export function renderRatio(newShares: number, perExisting: number, type: RatioActionType): string {
  switch (type) {
    case "bonus_issue":
      return `${newShares} new ordinary share${newShares === 1 ? "" : "s"} for every ${perExisting} held`;
    case "rights_issue":
      return `${newShares} new share${newShares === 1 ? "" : "s"} for every ${perExisting} held`;
    case "share_split":
      return `${perExisting} share${perExisting === 1 ? "" : "s"} become${perExisting === 1 ? "s" : ""} ${newShares}`;
    case "share_consolidation":
      return `${perExisting} shares become ${newShares}`;
  }
}

export function netBasisLabel(basis: NetBasis): string {
  if (basis === "reported") return "as reported in the notice";
  if (basis === "derived") return "derived: gross less withholding tax";
  return "";
}

export function reconciliationSentence(args: {
  financialYear: number;
  declared: readonly DeclaredDividend[];
  filed: FiledDps | null;
}): string {
  const { financialYear, declared, filed } = args;

  const active = declared.filter((d) => !d.withdrawn);
  const withdrawn = declared.filter((d) => d.withdrawn);

  if (active.length === 0 && withdrawn.length === 0) {
    return `SFI holds no dividend notices for FY${financialYear}.`;
  }

  if (active.length === 0) {
    return (
      `Every dividend notice SFI held for FY${financialYear} has been withdrawn.` +
      withdrawnClause(withdrawn)
    );
  }

  const currencies = new Set(active.map((d) => d.currency));

  if (currencies.size > 1) {
    return (
      `SFI holds ${noticeCount(active.length)} for FY${financialYear} in different currencies; ` +
      `a sum across currencies is not made.` +
      withdrawnClause(withdrawn)
    );
  }

  const currency = active.length > 0 ? active[0].currency : withdrawn[0].currency;

  const pendingGross = active.filter((d) => d.grossPerShare == null);
  if (pendingGross.length > 0) {
    const pending = pendingGross.length === 1
      ? "one notice without a gross figure (pending verification)"
      : `${pendingGross.length} notices without a gross figure (pending verification)`;
    return (
      `SFI holds ${noticeCount(active.length)} for FY${financialYear}; ` +
      `a total is not stated because ${pending}.` +
      withdrawnClause(withdrawn)
    );
  }

  const values = active.map((d) => d.grossPerShare!);
  const scale = Math.pow(10, Math.max(...values.map(decimalPlaces), filed ? decimalPlaces(filed.value) : 0, 2));
  const grossSumUnits = values.reduce((sum, v) => sum + toUnits(v, scale), 0);
  const grossSum = grossSumUnits / scale;

  const kindCounts = countKinds(active);
  const duplicateNote = kindCounts.length > 0 ? ` ${kindCounts.join("; ")}.` : "";

  const opening =
    `SFI holds ${noticeCount(active.length)} for FY${financialYear}, ` +
    `totalling ${formatAmount(grossSum, currency)} gross per share.`;

  if (filed == null) {
    return opening + duplicateNote + withdrawnClause(withdrawn);
  }

  if (filed.currency !== currency) {
    return (
      opening +
      ` The filing reports ${formatAmount(filed.value, filed.currency)}; ` +
      `a comparison is not made because the figures are in different currencies.` +
      duplicateNote +
      withdrawnClause(withdrawn)
    );
  }

  if (exactEqual(filed.value, grossSum, scale)) {
    return (
      opening +
      ` The filing reports the same figure.` +
      duplicateNote +
      withdrawnClause(withdrawn)
    );
  }

  return (
    opening +
    ` The filing reports ${formatAmount(filed.value, filed.currency)}. ` +
    `These are different measures — dividends declared for a period against what the filing reports — ` +
    `and this may not be every notice.` +
    duplicateNote +
    withdrawnClause(withdrawn)
  );
}

function noticeCount(n: number): string {
  if (n === 0) return "no non-withdrawn notices";
  if (n === 1) return "one notice";
  return `${n} notices`;
}

function withdrawnClause(withdrawn: readonly DeclaredDividend[]): string {
  if (withdrawn.length === 0) return "";
  if (withdrawn.length === 1) return " One dividend was withdrawn and excluded from the sum.";
  return ` ${withdrawn.length} dividends were withdrawn and excluded from the sum.`;
}

function countKinds(dividends: readonly DeclaredDividend[]): string[] {
  const counts = new Map<DividendKind, number>();
  for (const d of dividends) {
    counts.set(d.kind, (counts.get(d.kind) ?? 0) + 1);
  }
  const notes: string[] = [];
  for (const [kind, count] of counts) {
    if (count > 1) notes.push(`${kind} appears ${count} times`);
  }
  return notes;
}
