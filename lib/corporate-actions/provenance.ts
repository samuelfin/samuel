import type { FieldSource, FieldSourceRow } from "./types";

export function fieldSources(rows: readonly FieldSourceRow[]): Map<string, FieldSource> {
  const map = new Map<string, FieldSource>();
  for (const row of rows) {
    map.set(`${row.rootActionId}:${row.fieldName}`, {
      fieldName: row.fieldName,
      fromVersion: row.fromVersion,
      documentId: row.documentId,
      sourcePage: row.sourcePage,
      announcementId: row.announcementId,
    });
  }
  return map;
}
