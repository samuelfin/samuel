import assert from "node:assert/strict";

const resources = ["announcements", "financial_statements", "economic_observations", "public_offers"];
const key = process.env.SFI_SMOKE_API_KEY;
const target = process.env.SFI_SMOKE_ORIGIN;

async function main() {
  if (key && !target) throw new Error("Set SFI_SMOKE_ORIGIN explicitly for keyed checks.");
  const url = new URL(target ?? "http://127.0.0.1:3100");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  assert(url.protocol === "https:" || (local && url.protocol === "http:"), "Use HTTPS or local HTTP.");
  assert(!url.username && !url.password && url.href === url.origin + "/", "Supply an origin only.");
  assert(!key || /^sfi_live_[A-Za-z0-9_-]{32,64}$/.test(key), "Expected an SFI test key.");

  async function get(path, status, authenticated = false) {
    const response = await fetch(url.origin + path, {
      redirect: "manual", signal: AbortSignal.timeout(30000),
      headers: authenticated ? { Authorization: "Bearer " + key } : {},
    });
    const label = path.split("?")[0];
    assert(response.status === status, label + " expected " + status + ", got " + response.status);
    return response;
  }

  const guide = await get("/api/docs", 200);
  assert((await guide.text()).includes("Data API v1"), "Missing API guide");
  const spec = await (await get("/api/openapi.json", 200)).json();
  assert(spec.security?.some(s => s.BearerAuth), "Missing bearer scheme");
  for (const resource of resources) {
    assert(spec.paths?.["/" + resource]?.get, "Missing OpenAPI operation for " + resource);
    const path = "/api/v1/" + resource;
    const denied = await get(path, 401);
    assert(denied.headers.get("www-authenticate") === "Bearer" &&
      (await denied.json()).error?.code === "unauthorized", "Missing bearer challenge for " + resource);
    console.log(resource + " — anonymous access denied");
    if (!key) continue;

    let cursor = null;
    let previousId;
    for (let i = 0; i < 2; i++) {
      const query = new URLSearchParams({ limit: "1" });
      if (cursor) query.set("cursor", cursor);
      const res = await get(path + "?" + query, 200, true);
      assert(res.headers.get("cache-control")?.includes("no-store"), "Missing no-store");
      for (const h of ["x-ratelimit-limit", "x-ratelimit-remaining"]) {
        assert(/^\d+$/.test(res.headers.get(h) ?? ""), "Missing " + h);
      }
      const { data, meta } = await res.json();
      assert(meta?.version === "v1" && meta.limit === 1 && Array.isArray(data) && data.length <= 1,
        "Invalid page for " + resource);
      if (resource === "financial_statements") assert(!data.length, "Financial gate needs review");
      for (const row of data) {
        assert(row.id != null && row.id !== previousId && !("cursor_at" in row), "Invalid or repeated row");
        assert(row.licence_id && row.source_uri && row.retrieved_at && (row.source_title || row.document_title),
          "Incomplete citation for " + resource);
        previousId = row.id;
      }
      console.log(resource + " — page " + (i + 1) + ", rows " + data.length);
      cursor = meta.next_cursor;
      if (cursor === null) break;
      assert(data.length && typeof cursor === "string" && cursor.length, "Invalid cursor");
    }
  }
  console.log(key ? "Keyed checks passed. Empty pages do not prove data availability."
    : "Public checks passed. Authenticated reads skipped.");
}

main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message : "API check failed. Check origin, connectivity and response format.");
  process.exitCode = 1;
});
