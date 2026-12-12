import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: Array<{ table: string; method: string; args: unknown[] }> = [];

function builder(table: string) {
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "eq", "neq", "in", "order", "limit"]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ table, method, args });
      return chain;
    };
  }
  chain.then = (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null });
  return chain;
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/auth/staff", () => ({
  requireStaffRole: vi.fn(async () => ({
    userId: "79ce88a1-c175-47fa-ad36-e04b3e1d9509",
    email: "desk@example.test",
    name: "Desk",
    roles: ["financial_analyst"],
    isPlatformAdmin: false,
  })),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: (table: string) => builder(table) }),
}));

beforeEach(() => {
  calls.length = 0;
});

const { listCorporateActionSources } = await import("./corporate-actions-desk");

function filters(table: string) {
  return calls
    .filter((c) => c.table === table && (c.method === "eq" || c.method === "neq"))
    .map((c) => [c.method, ...c.args]);
}

describe("listCorporateActionSources", () => {
  it("offers only approved, licensed documents and published announcements as sources", async () => {
    await listCorporateActionSources();
    expect(filters("documents")).toEqual(
      expect.arrayContaining([
        ["eq", "review_status", "approved"],
        ["neq", "licence_class", "unverified"],
      ]),
    );
    expect(filters("announcements")).toEqual([["eq", "status", "published"]]);
  });
});
