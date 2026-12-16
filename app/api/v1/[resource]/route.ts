import { createAdminClient } from "@/lib/supabase/admin";
import { apiError, API_RESOURCES, decodeCursor, encodeCursor, hashPresentedApiKey, parseBearerKey, type ApiResource } from "@/lib/api/data-api";

export const dynamic = "force-dynamic";

type AuthResult = { valid?: boolean; authorized?: boolean; rate_limited?: boolean; remaining?: number; rate_limit_per_minute?: number; api_key_id?: string };

export async function GET(request: Request, { params }: { params: Promise<{ resource: string }> }) {
  const started = Date.now();
  const { resource } = await params;
  if (!Object.hasOwn(API_RESOURCES, resource)) return apiError("not_found", "Unknown API resource.", 404);
  const name = resource as ApiResource;
  const definition = API_RESOURCES[name];
  const admin = createAdminClient();
  if (!admin) return apiError("unavailable", "The data API is temporarily unavailable.", 503);

  const rawKey = parseBearerKey(request);
  if (!rawKey) return apiError("unauthorized", "A valid bearer API key is required.", 401, { "WWW-Authenticate": "Bearer" });
  const { data: authData, error: authError } = await admin.rpc("authenticate_api_key", {
    p_key_hash: hashPresentedApiKey(rawKey), required_scope: definition.scope,
  });
  if (authError) return apiError("unavailable", "The data API is temporarily unavailable.", 503);
  const auth = authData as AuthResult;
  if (!auth?.valid || !auth.api_key_id) return apiError("unauthorized", "The API key is invalid or revoked.", 401, { "WWW-Authenticate": "Bearer" });

  const rateHeaders = { "X-RateLimit-Remaining": String(auth.remaining ?? 0), "X-RateLimit-Limit": String(auth.rate_limit_per_minute ?? 60) };
  const recordUsage = (status: number, count: number) =>
    admin.rpc("record_api_usage", {
      p_key_id: auth.api_key_id!, p_endpoint: definition.endpoint, p_status: status,
      p_count: count, p_duration: Math.max(0, Date.now() - started),
    });
  const finish = async (status: number, count: number, payload: Response) => {
    const { error } = await recordUsage(status, count);
    if (error && status >= 200 && status < 300) return payload;
    if (error) return apiError("metering_unavailable", "Request recording failed; retry later.", 503);
    return payload;
  };

  if (auth.rate_limited) return finish(429, 0, apiError("rate_limited", "The per-minute request limit was reached.", 429, { ...rateHeaders, "Retry-After": "60" }));
  if (!auth.authorized) return finish(403, 0, apiError("insufficient_scope", `This key needs the ${definition.scope} scope.`, 403, rateHeaders));

  const url = new URL(request.url);
  const limitRaw = url.searchParams.get("limit") ?? "50";
  const limit = Number(limitRaw);
  if (!/^\d{1,3}$/.test(limitRaw) || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return finish(400, 0, apiError("invalid_limit", "limit must be an integer from 1 to 100.", 400, rateHeaders));
  }
  let cursor;
  try { cursor = decodeCursor(url.searchParams.get("cursor")); }
  catch { return finish(400, 0, apiError("invalid_cursor", "The cursor is malformed.", 400, rateHeaders)); }

  const { data, error } = await admin.rpc(definition.rpc, {
    p_key_id: auth.api_key_id, p_after: cursor?.at ?? null, p_after_id: cursor?.id ?? null, p_limit: limit,
  });
  if (error) {
    const denied = error.code === "42501";
    return finish(denied ? 403 : 503, 0, apiError(denied ? "insufficient_scope" : "data_unavailable", denied ? "This key is not authorized for the requested resource." : "The data API is temporarily unavailable.", denied ? 403 : 503, rateHeaders));
  }
  const rows = (Array.isArray(data) ? data : []) as Array<Record<string, unknown> & { id: string | number; cursor_at: string }>;
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const next = hasMore && last ? encodeCursor({ at: last.cursor_at, id: last.id }) : null;
  const clean = page.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "cursor_at")) as Record<string, unknown>);
  const response = Response.json({ data: clean, meta: { version: "v1", limit, next_cursor: next } }, {
    headers: { "Cache-Control": "no-store", ...rateHeaders },
  });
  return finish(200, clean.length, response);
}
