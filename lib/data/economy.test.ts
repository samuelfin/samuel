import { beforeEach, describe, expect, it, vi } from "vitest";

const state: { rows: unknown[]; error: unknown; series: unknown[] } = { rows: [], error: null, series: [] };

vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn(async () => ({ mode: "authenticated" })) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    from(table: string) {
      const result = table === "economic_series" ? { data: state.series, error: null } : { data: state.rows, error: state.error };
      const chain: Record<string, unknown> = {};
      for (const method of ["select", "in", "order", "limit"]) chain[method] = () => chain;
      chain.then = (resolve: (value: unknown) => unknown) => resolve(result);
      return chain;
    },
  })),
}));

import { getLiveDatasetIds } from "./economy";

describe("terminal economic indicators", () => {
  beforeEach(() => { state.rows = []; state.error = null; state.series = []; });

  it("counts a dataset as live only when it has approved observations", async () => {
    state.rows = [{ series_id: "wb-nga-gdp-usd" }];
    state.series = [{ id: "wb-nga-gdp-usd", dataset_id: "world_bank.nga_gdp" }];
    expect([...(await getLiveDatasetIds())]).toEqual(["world_bank.nga_gdp"]);
    state.rows = [];
    expect((await getLiveDatasetIds()).size).toBe(0);
  });
});
