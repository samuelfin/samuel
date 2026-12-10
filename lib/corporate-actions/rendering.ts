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

function formatAmount(value: number, currency: string): string {
  const sym = currencySymbol(currency);
  const formatted = value.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${sym}${formatted}`;
}

export function renderRatio(newShares: number, perExisting: number, type: RatioActionType): string {
  switch (type) {
    case "bonus_issue":
      return `${newShares} new ordinary share${newShares === 1 ? "" : "s"} for every ${perExisting} held`;
    case "rights_issue":
      return `${newShares} new share${newShares === 1 ? "" : "s"} for every ${perExisting} held`;
    case "share_split":
      return `1 share becomes ${newShares}`;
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

  const currencies = new Set(active.map((d) => d.currency));

  if (currencies.size > 1) {
    return (
      `SFI holds ${noticeCount(active.length)} for FY${financialYear} in different currencies; ` +
      `a sum across currencies is not made.` +
      withdrawnClause(withdrawn)
    );
  }

  const currency = active.length > 0 ? active[0].currency : withdrawn[0].currency;
  const grossSum = active.reduce((sum, d) => sum + d.grossPerShare, 0);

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

  if (filed.value === grossSum) {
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
