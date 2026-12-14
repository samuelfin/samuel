import { describe, expect, it } from "vitest";
import {
  formatOfferAmount,
  formatUnits,
  priceDescription,
  OFFER_TYPE_DISPLAY,
  SECURITY_TYPE_DISPLAY,
  MILESTONE_TYPE_DISPLAY,
  DOCUMENT_ROLE_DISPLAY,
  CHANNEL_TYPE_DISPLAY,
  POST_LISTING_DISPLAY,
} from "./rendering";

describe("formatOfferAmount", () => {
  it("formats NGN with naira symbol", () => {
    const result = formatOfferAmount(10, "NGN");
    expect(result).toContain("₦");
    expect(result).toContain("10.00");
  });

  it("preserves extra decimal places", () => {
    const result = formatOfferAmount(1.505, "NGN");
    expect(result).toContain("1.505");
  });

  it("falls back to currency code for unknown currencies", () => {
    const result = formatOfferAmount(100, "ZAR");
    expect(result).toContain("ZAR");
  });
});

describe("formatUnits", () => {
  it("formats with thousands separator", () => {
    const result = formatUnits(1000000);
    expect(result).toContain("1");
    expect(result).toContain("000");
  });
});

describe("priceDescription", () => {
  it("shows fixed price", () => {
    expect(priceDescription({ priceFixed: 25.5, priceLow: null, priceHigh: null, priceCurrency: "NGN" }))
      .toContain("25.50");
  });

  it("shows range with en-dash", () => {
    const desc = priceDescription({ priceFixed: null, priceLow: 8, priceHigh: 12, priceCurrency: "NGN" });
    expect(desc).toContain("–");
    expect(desc).toContain("8.00");
    expect(desc).toContain("12.00");
  });

  it("returns pending when no currency", () => {
    expect(priceDescription({ priceFixed: 10, priceLow: null, priceHigh: null, priceCurrency: null }))
      .toBe("Pending verification");
  });

  it("returns pending when no price at all", () => {
    expect(priceDescription({ priceFixed: null, priceLow: null, priceHigh: null, priceCurrency: "NGN" }))
      .toBe("Pending verification");
  });
});

describe("display label maps", () => {
  it("OFFER_TYPE_DISPLAY covers 4 types", () => {
    expect(Object.keys(OFFER_TYPE_DISPLAY)).toHaveLength(4);
  });
  it("SECURITY_TYPE_DISPLAY covers 3 types", () => {
    expect(Object.keys(SECURITY_TYPE_DISPLAY)).toHaveLength(3);
  });
  it("MILESTONE_TYPE_DISPLAY covers 8 types", () => {
    expect(Object.keys(MILESTONE_TYPE_DISPLAY)).toHaveLength(8);
  });
  it("DOCUMENT_ROLE_DISPLAY covers 7 roles", () => {
    expect(Object.keys(DOCUMENT_ROLE_DISPLAY)).toHaveLength(7);
  });
  it("CHANNEL_TYPE_DISPLAY covers 4 types", () => {
    expect(Object.keys(CHANNEL_TYPE_DISPLAY)).toHaveLength(4);
  });
  it("POST_LISTING_DISPLAY covers 5 statuses", () => {
    expect(Object.keys(POST_LISTING_DISPLAY)).toHaveLength(5);
  });
});
