import { describe, expect, it } from "vitest";
import { isTerminalPermitted } from "./terminal-access-policy";

describe("terminal access", () => {
  it("refuses a signed-in reader with no staff role", () => {
    expect(isTerminalPermitted({ mode: "authenticated", isPlatformAdmin: false, staffRoleCount: 0 })).toBe(false);
  });

  it("admits staff", () => {
    expect(isTerminalPermitted({ mode: "authenticated", isPlatformAdmin: false, staffRoleCount: 1 })).toBe(true);
  });

  it("admits a platform administrator without a staff role", () => {
    expect(isTerminalPermitted({ mode: "authenticated", isPlatformAdmin: true, staffRoleCount: 0 })).toBe(true);
  });

  it("admits local preview, which exists only in development without Supabase", () => {
    expect(isTerminalPermitted({ mode: "local_preview", isPlatformAdmin: false, staffRoleCount: 0 })).toBe(true);
  });
});
