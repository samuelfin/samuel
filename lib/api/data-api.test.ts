import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { isPublicPath, updateSession } from "@/lib/supabase/proxy";
import { GET } from "@/app/api/v1/[resource]/route";
import { API_RESOURCES, issueApiKey } from "@/lib/api/data-api";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

function read(resource: string, authorization?: string, query = "") {
  const headers = new Headers({ cookie: "session=ignored" });
  if (authorization) headers.set("Authorization", authorization);
  return GET(new Request(`https://example.test/api/v1/${resource}${query}`, { headers }), {
    params: Promise.resolve({ resource }),
  });
}

describe("Data API without browser sign-in", () => {
  it.each(["/api/docs", "/api/openapi.json"])("allows %s", (path) => {
    expect(isPublicPath(path)).toBe(true);
  });

  it.each(["/terminal/api-keys", "/api/docs/private", "/api/openapi.json/x",
    "/api/v1", "/api/v1/other", "/api/v1/announcements/private", "/api/v1/announcements-extra",
  ])("keeps %s behind sign-in", (path) => {
    expect(isPublicPath(path)).toBe(false);
  });

  it.each(Object.keys(API_RESOURCES))("requires a bearer key for %s", async (resource) => {
    rpc.mockReset();
    const path = "/api/v1/" + resource;
    expect(isPublicPath(path)).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test");
    try {
      const response = await updateSession(new NextRequest("https://example.test" + path));
      expect(response.headers.get("x-middleware-next")).toBe("1");
    } finally {
      vi.unstubAllEnvs();
    }
    for (const header of [undefined, "Bearer malformed"]) {
      const result = await read(resource, header);
      expect(result.status).toBe(401);
      expect(result.headers.get("WWW-Authenticate")).toBe("Bearer");
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it.each([
    [{ valid: false }, 401],
    [{ valid: true, api_key_id: "test", authorized: false }, 403],
    [{ valid: true, api_key_id: "test", authorized: true, rate_limited: true }, 429],
  ] as const)("denies requests before reading records (%j)", async (data, status) => {
    const key = issueApiKey();
    rpc.mockReset().mockResolvedValueOnce({ data }).mockResolvedValue({ error: null });
    const result = await read("announcements", "Bearer " + key.secret);
    expect(result.status).toBe(status);
    expect(rpc).toHaveBeenNthCalledWith(1, "authenticate_api_key", {
      p_key_hash: key.hash, required_scope: "announcements.read",
    });
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(status === 401
      ? ["authenticate_api_key"] : ["authenticate_api_key", "record_api_usage"]);
  });

  it("passes the last returned row to the next read and strips internal timestamps", async () => {
    const auth = { data: { valid: true, authorized: true, api_key_id: "test" } };
    const header = "Bearer " + issueApiKey().secret;
    const at = "2026-01-01T00:00:00Z";
    rpc.mockReset().mockResolvedValueOnce(auth)
      .mockResolvedValueOnce({ data: [{ id: 1, cursor_at: at }, { id: 2, cursor_at: at }] })
      .mockResolvedValueOnce({}).mockResolvedValueOnce(auth)
      .mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({});
    const first = await (await read("economic_observations", header, "?limit=1")).json();
    expect(first.data).toEqual([{ id: 1 }]);
    const second = await read("economic_observations", header, "?limit=1&cursor=" + first.meta.next_cursor);
    expect(rpc).toHaveBeenNthCalledWith(5, "api_read_economic_observations", {
      p_key_id: "test", p_after: at, p_after_id: 1, p_limit: 1,
    });
    expect((await second.json()).meta.next_cursor).toBeNull();
  });
});
