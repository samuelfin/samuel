import { describe, expect, it } from "vitest";
import { fieldSources } from "./provenance";
import type { FieldSourceRow } from "./types";

describe("fieldSources", () => {
  it("maps each field to its citing document and page", () => {
    const rows: FieldSourceRow[] = [
      {
        rootActionId: "r1",
        fieldName: "gross_per_share",
        fromVersion: 1,
        documentId: "doc-a",
        sourcePage: 42,
        announcementId: null,
        citedAt: "2025-01-01T00:00:00Z",
      },
      {
        rootActionId: "r1",
        fieldName: "payment_on",
        fromVersion: 2,
        documentId: "doc-b",
        sourcePage: 3,
        announcementId: null,
        citedAt: "2025-02-01T00:00:00Z",
      },
    ];

    const map = fieldSources(rows);
    expect(map.size).toBe(2);

    const gross = map.get("gross_per_share");
    expect(gross).toEqual({
      fieldName: "gross_per_share",
      fromVersion: 1,
      documentId: "doc-a",
      sourcePage: 42,
      announcementId: null,
    });

    const payment = map.get("payment_on");
    expect(payment).toEqual({
      fieldName: "payment_on",
      fromVersion: 2,
      documentId: "doc-b",
      sourcePage: 3,
      announcementId: null,
    });
  });

  it("returns no entry for a field with no source row", () => {
    const map = fieldSources([]);
    expect(map.get("gross_per_share")).toBeUndefined();
  });
});
