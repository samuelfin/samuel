import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatorAssuranceLevel } = vi.hoisted(() => ({ getAuthenticatorAssuranceLevel: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`REDIRECT:${path}`); } }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ auth: { mfa: { getAuthenticatorAssuranceLevel } } })),
}));

import { isStaffAalSatisfied, isStaffMfaRequired } from "./staff-mfa-policy";
import { requireStaffMfaIfEnabled } from "./staff-mfa";

beforeEach(() => getAuthenticatorAssuranceLevel.mockReset());
afterEach(() => vi.unstubAllEnvs());

describe("staff MFA enforcement switch", () => {
  it("stays off unless the production launch flag is explicitly enabled", () => {
    expect(isStaffMfaRequired(undefined)).toBe(false);
    expect(isStaffMfaRequired("false")).toBe(false);
    expect(isStaffMfaRequired("true")).toBe(true);
  });

  it("requires an aal2 session and fails closed for missing assurance data", () => {
    expect(isStaffAalSatisfied("aal2")).toBe(true);
    expect(isStaffAalSatisfied("aal1")).toBe(false);
    expect(isStaffAalSatisfied(null)).toBe(false);
  });

  it("does not call Supabase while enforcement is off", async () => {
    vi.stubEnv("SFI_REQUIRE_STAFF_MFA", "false");
    await expect(requireStaffMfaIfEnabled()).resolves.toBeUndefined();
    expect(getAuthenticatorAssuranceLevel).not.toHaveBeenCalled();
  });

  it("redirects low-assurance or unreadable sessions into MFA setup", async () => {
    vi.stubEnv("SFI_REQUIRE_STAFF_MFA", "true");
    getAuthenticatorAssuranceLevel.mockResolvedValueOnce({ data: { currentLevel: "aal1" }, error: null });
    await expect(requireStaffMfaIfEnabled()).rejects.toThrow("REDIRECT:/terminal/security/mfa?required=1");
    getAuthenticatorAssuranceLevel.mockResolvedValueOnce({ data: { currentLevel: null }, error: new Error("unavailable") });
    await expect(requireStaffMfaIfEnabled()).rejects.toThrow("REDIRECT:/terminal/security/mfa?required=1");
  });

  it("allows staff routes only at aal2 when enforcement is enabled", async () => {
    vi.stubEnv("SFI_REQUIRE_STAFF_MFA", "true");
    getAuthenticatorAssuranceLevel.mockResolvedValueOnce({ data: { currentLevel: "aal2" }, error: null });
    await expect(requireStaffMfaIfEnabled()).resolves.toBeUndefined();
  });
});
