import { formatSourceDate } from "@/lib/financials/validation";
import type { CompanyDocument, CompanyRename } from "@/lib/data/companies";

/**
 * How a recorded rename reads on the page.
 *
 * Three rules, all of them about not saying more than was published:
 *
 *   * the date keeps the precision its notice gave. A bulletin that names a
 *     month is printed as "July 2026"; printing "1 July 2026" would invent a day
 *     nobody announced. That is `formatSourceDate`, the same formatter the
 *     leadership tenures use, reused rather than reimplemented.
 *   * the link goes to the notice's own copy, and only if that is an http(s)
 *     address. Anything else — a javascript: URI, a data: blob, a relative
 *     path — is not a notice a reader can check, so the line renders without a
 *     link rather than with a dangerous one.
 *   * a filing is placed before or after a rename by its own dates only.
 *
 * This module is pure and importable anywhere: no query, no server dependency.
 */

/** "Formerly Lafarge Africa Plc (WAPCO) · renamed 9 July 2026". */
export function formerlyLine(rename: CompanyRename): string {
  const ticker = rename.formerSymbol ? ` (${rename.formerSymbol})` : "";
  const when = formatSourceDate(rename.effectiveOn, rename.effectivePrecision);
  return `Formerly ${rename.formerName}${ticker} · renamed ${when}`;
}

/** The same fact in a sentence, for a note beside a filing. */
export function filedUnderFormerNameNote(rename: CompanyRename): string {
  const when = formatSourceDate(rename.effectiveOn, rename.effectivePrecision);
  return `Filed as ${rename.formerName}. The company was renamed ${when} and is the same company.`;
}

/**
 * The notice's address, or null when there is nothing safe to link to.
 * Accepts http and https and nothing else: a page that links a javascript: URI
 * because a row said so is a page that executes whatever a row says.
 */
export function noticeHref(uri: string | null | undefined): string | null {
  if (!uri) return null;
  let parsed: URL;
  try {
    parsed = new URL(uri.trim());
  } catch {
    return null;
  }
  return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
}

/**
 * The date a document carries, as the document itself states it: when it was
 * published, else the period it reports on. Never the review date — that is
 * SFI's, not the document's, and a 2019 annual report reviewed last week is
 * still a 2019 annual report.
 */
export function documentOwnDate(document: Pick<CompanyDocument, "publishedAt" | "periodEnd">): string | null {
  const published = (document.publishedAt ?? "").slice(0, 10);
  if (published) return published;
  const period = (document.periodEnd ?? "").slice(0, 10);
  return period || null;
}

/**
 * The rename a document predates, or null.
 *
 * Where a company has been renamed more than once, the one that matters is the
 * earliest rename that happened after the document — that is the name the
 * company carried when it filed. A document with no date of its own gets no
 * note at all: guessing which side of a rename it falls on would be a claim
 * about a real filing, made up.
 */
export function renameInForceFor(
  document: Pick<CompanyDocument, "publishedAt" | "periodEnd">,
  renames: readonly CompanyRename[],
): CompanyRename | null {
  const date = documentOwnDate(document);
  if (!date) return null;
  const later = renames
    .filter((rename) => date < rename.effectiveOn.slice(0, 10))
    .sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn));
  return later[0] ?? null;
}

/** Every approved rename of a company, keyed by company, for a list page. */
export function renamesByCompany(renames: readonly CompanyRename[]): Map<string, CompanyRename[]> {
  const byCompany = new Map<string, CompanyRename[]>();
  for (const rename of renames) {
    const list = byCompany.get(rename.companyId) ?? [];
    list.push(rename);
    byCompany.set(rename.companyId, list);
  }
  // Newest first, so a directory line names the most recent former name.
  for (const list of byCompany.values()) list.sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn));
  return byCompany;
}
