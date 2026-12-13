import { describe, expect, it } from "vitest";
import { fieldSources } from "./provenance";
import type { FieldSourceRow } from "./types";

describe("fieldSources", () => {
  it("keys by rootActionId:fieldName so the dividends panel can look up sources", () => {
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

    const gross = map.get("r1:gross_per_share");
    expect(gross).toEqual({
      fieldName: "gross_per_share",
      fromVersion: 1,
      documentId: "doc-a",
      sourcePage: 42,
      announcementId: null,
    });

    const payment = map.get("r1:payment_on");
    expect(payment).toEqual({
      fieldName: "payment_on",
      fromVersion: 2,
      documentId: "doc-b",
      sourcePage: 3,
      announcementId: null,
    });

    expect(map.get("gross_per_share")).toBeUndefined();
  });

  it("distinguishes fields from different root actions", () => {
    const rows: FieldSourceRow[] = [
      {
        rootActionId: "r1",
        fieldName: "gross_per_share",
        fromVersion: 1,
        documentId: "doc-a",
        sourcePage: 10,
        announcementId: null,
        citedAt: "2025-01-01T00:00:00Z",
      },
      {
        rootActionId: "r2",
        fieldName: "gross_per_share",
        fromVersion: 1,
        documentId: "doc-b",
        sourcePage: 20,
        announcementId: null,
        citedAt: "2025-01-01T00:00:00Z",
      },
    ];

    const map = fieldSources(rows);
    expect(map.size).toBe(2);
    expect(map.get("r1:gross_per_share")?.sourcePage).toBe(10);
    expect(map.get("r2:gross_per_share")?.sourcePage).toBe(20);
  });

  it("returns no entry for a field with no source row", () => {
    const map = fieldSources([]);
    expect(map.get("r1:gross_per_share")).toBeUndefined();
  });
});
