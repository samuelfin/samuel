export interface OfferFieldSourceRow {
  rootOfferId: string;
  fieldName: string;
  fromVersion: number;
  documentId: string | null;
  sourcePage: number | null;
}

export interface OfferFieldSource {
  fieldName: string;
  fromVersion: number;
  documentId: string | null;
  sourcePage: number | null;
}

export function offerFieldSources(rows: readonly OfferFieldSourceRow[]): Map<string, OfferFieldSource> {
  const map = new Map<string, OfferFieldSource>();
  for (const row of rows) {
    map.set(`${row.rootOfferId}:${row.fieldName}`, {
      fieldName: row.fieldName,
      fromVersion: row.fromVersion,
      documentId: row.documentId,
      sourcePage: row.sourcePage,
    });
  }
  return map;
}
