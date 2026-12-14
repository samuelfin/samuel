import { describe, expect, it } from "vitest";
import { offerFieldSources } from "./provenance";
import type { OfferFieldSourceRow } from "./provenance";

describe("offerFieldSources", () => {
  it("returns an empty map for no rows", () => {
    expect(offerFieldSources([]).size).toBe(0);
  });

  it("keys by rootOfferId:fieldName", () => {
    const rows: OfferFieldSourceRow[] = [
      { rootOfferId: "r1", fieldName: "price_fixed", fromVersion: 1, documentId: "d1", sourcePage: 5 },
      { rootOfferId: "r1", fieldName: "units_offered", fromVersion: 2, documentId: "d2", sourcePage: 3 },
      { rootOfferId: "r2", fieldName: "price_fixed", fromVersion: 1, documentId: null, sourcePage: null },
    ];
    const map = offerFieldSources(rows);
    expect(map.size).toBe(3);
    expect(map.get("r1:price_fixed")?.fromVersion).toBe(1);
    expect(map.get("r1:price_fixed")?.documentId).toBe("d1");
    expect(map.get("r1:units_offered")?.fromVersion).toBe(2);
    expect(map.get("r2:price_fixed")?.documentId).toBeNull();
  });

  it("later row for same key overwrites earlier", () => {
    const rows: OfferFieldSourceRow[] = [
      { rootOfferId: "r1", fieldName: "note", fromVersion: 1, documentId: "d1", sourcePage: 1 },
      { rootOfferId: "r1", fieldName: "note", fromVersion: 3, documentId: "d3", sourcePage: 10 },
    ];
    const map = offerFieldSources(rows);
    expect(map.get("r1:note")?.fromVersion).toBe(3);
  });
});
