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

import { getIndicatorRows, getLiveDatasetIds } from "./economy";

const row = (overrides: Record<string, unknown> = {}) => ({
  series_id: "wb-nga-gdp-usd", provider_id: "world_bank", unit: "USD", magnitude: "units",
  period_start: "2025-01-01", period_end: "2025-12-31", value: "290790000000",
  published_at: "2026-07-01T00:00:00Z", retrieved_at: "2026-12-19T07:00:00Z",
  source_uri: "https://data.worldbank.org/indicator/NY.GDP.MKTP.CD?locations=NG", ...overrides,
});

describe("terminal economic indicators", () => {
  beforeEach(() => { state.rows = []; state.error = null; state.series = []; });

  it("shows the latest approved observation with its source", async () => {
    state.rows = [row(), row({ period_end: "2024-12-31", value: "1" })];
    const [result] = await getIndicatorRows(["wb-nga-gdp-usd"]);
    expect(result.latest.state).toBe("ok");
    if (result.latest.state !== "ok") return;
    expect(result.latest.data.value).toBe("290790000000");
    expect(result.latest.data.provenance.providerName).toBe("World Bank");
    expect(result.latest.data.provenance.sourceRef).toContain("worldbank.org");
  });

  it("keeps an indicator with nothing approved as not connected, never zero", async () => {
    const [result] = await getIndicatorRows(["wb-nga-gdp-usd"]);
    expect(result.latest.state).toBe("unavailable");
  });

  it("reports a failed query as a provider error, not an empty feed", async () => {
    state.error = { message: "boom" };
    const [result] = await getIndicatorRows(["wb-nga-gdp-usd"]);
    expect(result.latest.state).toBe("unavailable");
    if (result.latest.state === "unavailable") expect(result.latest.reason).toBe("provider_error");
  });

  it("counts a dataset as live only when it has approved observations", async () => {
    state.rows = [{ series_id: "wb-nga-gdp-usd" }];
    state.series = [{ id: "wb-nga-gdp-usd", dataset_id: "world_bank.nga_gdp" }];
    expect([...(await getLiveDatasetIds())]).toEqual(["world_bank.nga_gdp"]);
    state.rows = [];
    expect((await getLiveDatasetIds()).size).toBe(0);
  });
});
