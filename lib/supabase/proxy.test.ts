import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isPublicPath } from "./proxy";

describe("bearer API route guard", () => {
  it("every route.ts under app/api/v1 is covered by the BEARER_API_PREFIX", () => {
    const v1Dir = join(process.cwd(), "app", "api", "v1");
    const routes: string[] = [];
    function walk(dir: string) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(join(dir, entry.name));
        else if (entry.name === "route.ts") routes.push(join(dir, entry.name));
      }
    }
    walk(v1Dir);
    expect(routes.length).toBeGreaterThan(0);

    const proxySrc = readFileSync(join(process.cwd(), "lib", "supabase", "proxy.ts"), "utf-8");
    expect(proxySrc).toContain('BEARER_API_PREFIX = "/api/v1/"');

    for (const route of routes) {
      const rel = route.replace(join(process.cwd(), "app"), "").replace(/\\/g, "/").replace("/route.ts", "");
      expect(isPublicPath(rel)).toBe(false);
    }
  });
});

describe("isPublicPath", () => {
  it("allows only the exact reader search page", () => {
    expect(isPublicPath("/search")).toBe(true);
    for (const path of ["/search/admin", "/searching", "/terminal/search", "/admin/search"]) {
      expect(isPublicPath(path)).toBe(false);
    }
  });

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
    expect(isPublicPath("/sectors")).toBe(true);
    expect(isPublicPath("/sectors/oil_and_gas")).toBe(true);
    expect(isPublicPath("/sectorsx")).toBe(false);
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
