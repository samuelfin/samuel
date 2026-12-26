import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const state = vi.hoisted(() => ({ admin: true, failing: "", tables: {} as Record<string, unknown[]>, read: [] as string[] }));
vi.mock("@/lib/auth/staff", () => ({ requireStaffRole: async (allowed: string[]) => {
  if (!state.admin && !allowed.length) throw new Error("REDIRECT");
  return { userId: "u", isPlatformAdmin: state.admin };
} }));
vi.mock("@/components/admin/admin-shell", () => ({ AdminShell: ({ children }: { children: unknown }) => children }));
vi.mock("@/lib/data/public", () => ({ dashboardIndicators: async () => ({ checked: Date.now(), indicators: [], review: ["mpr"], unavailable: [], failed: false }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from(table: string) {
  state.read.push(table);
  const rows = state.tables[table] ?? [];
  const failed = state.failing === table;
  // Only reads exist here, so any write from this page would throw.
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "gt", "gte", "is", "in", "order", "limit"]) chain[m] = () => chain;
  chain.then = (done: (v: unknown) => unknown) => done(failed ? { data: null, count: null, error: { message: "x" } } : { data: rows, count: rows.length, error: null });
  return chain;
} }) }));

import DataQuality from "./page";
const render = async () => renderToStaticMarkup(await DataQuality());
beforeEach(() => { state.admin = true; state.failing = ""; state.tables = {}; state.read = []; });

it("reads nothing for anyone but a platform administrator", async () => {
  state.admin = false;
  await expect(DataQuality()).rejects.toThrow();
  expect(state.read).toEqual([]);
});

it("shows held and missing figures without inventing values", async () => {
  const html = await render();
  expect(html).toContain("Monetary policy rate: under review");
  expect(html).toContain("USD/NGN official rate: no verified figure");
  expect(html).not.toContain("₦");
});

it("reports a failed read as unknown rather than healthy", async () => {
  state.failing = "documents";
  const html = await render();
  expect(html).toContain("Could not read: document queue");
  expect(html).toContain("<td>Unknown</td>");
});

it("raises failed runs and lapsed licences, and escapes provider text", async () => {
  state.tables = {
    data_providers: [{ id: "cbn", name: "CBN" }], datasets: [{ id: "cbn.publications", provider_id: "cbn", is_active: true }],
    ingestion_jobs: [{ dataset_id: "cbn.publications", status: "failed", error_message: "<script>x</script>", created_at: "2001-01-01T00:00Z", finished_at: null, records_quarantined: 0 }],
    data_licences: [{ id: "l", provider_id: "cbn", product: "CBN terms", status: "active", valid_from: null, valid_to: "2001-01-01", raw_retention_days: null, allows_display: true }],
  };
  const html = await render();
  expect(html).toContain("cbn.publications: last collection failed");
  expect(html).toContain("CBN terms licence: expired");
  expect(html).not.toContain("<script>");
});
