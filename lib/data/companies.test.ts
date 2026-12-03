import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Which staff roles the company desk's readers demand.
 *
 * This matters because the two halves of the desk are gated differently and the
 * database is the arbiter: `may_enter_figures` admits `financial_analyst` and
 * platform admins, and does not admit `analyst` at all. So a financial analyst
 * has to be able to open a company to verify its ticker, while the profile
 * history stays with the role that writes profiles. A reader gated on the wrong
 * role redirects the person off the page before they reach the control, which is
 * how stage 3e.0 shipped the verification form reachable only by the one role the
 * database refuses.
 */

const roleCalls: string[][] = [];

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(async () => ({ mode: "authenticated", id: "u", isPlatformAdmin: false })),
}));
vi.mock("@/lib/auth/staff", () => ({
  requireStaffRole: vi.fn(async (allowed: readonly string[]) => {
    roleCalls.push([...allowed]);
    return { userId: "u", email: "u@example.test", name: "U", roles: [], isPlatformAdmin: true };
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      // Nothing of substance comes back: these tests are about the gate, not the
      // mapping. An empty list rather than null, because the readers treat a
      // null list as a failed query and throw.
      const list = Promise.resolve({ data: [], error: null });
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        then: (onFulfilled: (value: unknown) => unknown) => list.then(onFulfilled),
      };
      return chain;
    },
  }),
}));

const { getCompanyForDesk, listProfileVersions } = await import("./companies");

beforeEach(() => {
  roleCalls.length = 0;
});

describe("the company desk's readers", () => {
  it("lets a financial analyst read a company row, so they can reach the verification control", async () => {
    await getCompanyForDesk("11111111-1111-4111-8111-111111111111");
    expect(roleCalls).toHaveLength(1);
    expect([...roleCalls[0]].sort()).toEqual(["analyst", "financial_analyst"]);
  });

  it("keeps the profile history with the role that writes profiles", async () => {
    await listProfileVersions("11111111-1111-4111-8111-111111111111");
    expect(roleCalls).toEqual([["analyst"]]);
  });
});
