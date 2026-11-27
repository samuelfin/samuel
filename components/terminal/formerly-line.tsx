import { formerlyLine, noticeHref } from "@/lib/companies/renames";
import type { CompanyRename } from "@/lib/data/companies";

/**
 * "Formerly Lafarge Africa Plc (WAPCO) · renamed 9 July 2026", linked to the
 * notice that announced it.
 *
 * The link is the issuer's or exchange's own copy, never SFI's stored object —
 * that is licensed material behind a signed URL. And it is a link only when the
 * recorded address is http(s): `noticeHref` returns null for anything else, and
 * the line then renders as plain text rather than as something a row in the
 * database talked the page into executing.
 *
 * A rename a reader can see has already been approved; row-level security and
 * the query both say so. This component renders what it is given.
 */
export function FormerlyLine({
  rename,
  className = "panel-note",
}: {
  rename: CompanyRename;
  className?: string;
}) {
  const text = formerlyLine(rename);
  const href = noticeHref(rename.noticeUri);

  return (
    <p className={className}>
      {href ? (
        <a href={href} rel="noopener noreferrer" target="_blank" title={rename.noticeTitle ?? undefined}>
          {text}
        </a>
      ) : (
        text
      )}
    </p>
  );
}
