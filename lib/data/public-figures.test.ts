import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const db = vi.hoisted(() => ({ rows: {} as Record<string, unknown[]>, failing: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }), notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({
  from: () => {
    let id = "";
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "order", "limit"]) chain[m] = () => chain;
    chain.eq = (_: string, value: string) => { id = value; return chain; };
    chain.then = (done: (v: unknown) => unknown) => done(id === db.failing ? { data: null, error: { message: "x" } } : { data: db.rows[id] ?? [], error: null });
    return chain;
  },
  rpc: () => ({ limit: async () => ({ data: [], error: null }) }),
}) }));

import IndicatorPage from "@/app/(public)/economy/[id]/page";
import { checkedHistories, dashboardIndicators } from "./public";

const row = (day: string, value: string, uri = "https://www.cbn.gov.ng/example") => ({
  id: day, series_id: "usdngn-official", provider_id: "cbn", series_name: "Test", unit: "NGN_per_USD", magnitude: "units",
  period_start: day, period_end: day, value, published_at: day, retrieved_at: day + "T14:00Z", source_page: 1,
  source_uri: uri, source_title: "Fixture", version: 1, correction_reason: null,
});
const page = async () => renderToStaticMarkup(await IndicatorPage({ params: Promise.resolve({ id: "usdngn-official" }) }));
beforeEach(() => { db.rows = {}; db.failing = ""; vi.spyOn(console, "error").mockImplementation(() => {}); });

it("never presents an older figure as the latest while the newest is held for review", async () => {
  db.rows["usdngn-official"] = [row("2001-01-05", "1.25", "https://example.org/x"), row("2001-01-04", "1.23")];
  const { held, results } = await checkedHistories(["usdngn-official", "mpr"], 24);
  expect([...held]).toEqual(["usdngn-official"]);
  expect(results[0]).toMatchObject({ status: "fulfilled", value: [{ value: "1.23" }] });
  const latest = (await page()).split("Latest figure")[1].split("</section>")[0];
  expect(latest).toContain("Under review");
  expect(latest).not.toContain("1.23");
  db.rows["usdngn-official"] = [row("2001-01-05", "1.25"), row("2001-01-04", "1.23", "https://example.org/x")];
  expect([...(await checkedHistories(["usdngn-official"], 24)).held]).toEqual([]);
  expect((await page()).split("Latest figure")[1].split("</section>")[0]).toContain("₦1.25");
});

it("names the series that could not be read", async () => {
  db.failing = "usdngn-official";
  const snapshot = await dashboardIndicators();
  expect(snapshot.unavailable).toEqual(["usdngn-official"]);
  expect(snapshot.failed).toBe(true);
  expect(await page()).toContain("temporarily unavailable");
});
