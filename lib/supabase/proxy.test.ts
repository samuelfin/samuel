import { describe, expect, it } from "vitest";
import { isPublicPath } from "./proxy";

describe("isPublicPath", () => {
  it("allows the homepage, sign-in, reset and auth callback routes", () => {
    expect(isPublicPath("/")).toBe(true);
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/reset-password")).toBe(true);
    expect(isPublicPath("/auth/callback")).toBe(true);
    expect(isPublicPath("/signup")).toBe(true);
    expect(isPublicPath("/calendar")).toBe(true);
    expect(isPublicPath("/companies/MTNN")).toBe(true);
    expect(isPublicPath("/markets")).toBe(true);
    expect(isPublicPath("/economy")).toBe(true);
    expect(isPublicPath("/screeners")).toBe(true);
    expect(isPublicPath("/brief")).toBe(true);
    expect(isPublicPath("/enterprise")).toBe(true);
    expect(isPublicPath("/membership")).toBe(true);
    expect(isPublicPath("/intelligence-centre")).toBe(true);
    expect(isPublicPath("/economy/inflation")).toBe(true);
    expect(isPublicPath("/api/public/snapshot")).toBe(true);
  });

  it("protects terminal and admin routes", () => {
    expect(isPublicPath("/terminal/markets")).toBe(false);
    expect(isPublicPath("/admin")).toBe(false);
    expect(isPublicPath("/terminal/companies/MTNN")).toBe(false);
    expect(isPublicPath("/api/v1/financial_statements")).toBe(false);
  });

  it("does not treat look-alike prefixes as public", () => {
    expect(isPublicPath("/login-help")).toBe(false);
    expect(isPublicPath("/authority")).toBe(false);
  });
});
