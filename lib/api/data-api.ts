import "server-only";
import { createHash, randomBytes } from "node:crypto";

export const API_RESOURCES = {
  announcements: { scope: "announcements.read", rpc: "api_read_announcements", endpoint: "announcements" },
  financial_statements: { scope: "financials.read", rpc: "api_read_financial_statements", endpoint: "financial-statements" },
  economic_observations: { scope: "economy.read", rpc: "api_read_economic_observations", endpoint: "economic-observations" },
  public_offers: { scope: "offers.read", rpc: "api_read_public_offers", endpoint: "public-offers" },
} as const;

export type ApiResource = keyof typeof API_RESOURCES;
export type ApiCursor = { at: string; id: string | number };

export function issueApiKey() {
  const secret = `sfi_live_${randomBytes(32).toString("base64url")}`;
  return {
    secret,
    prefix: secret.slice(0, 18),
    hash: createHash("sha256").update(secret).digest("hex"),
  };
}

export function hashPresentedApiKey(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function parseBearerKey(request: Request): string | null {
  const header = request.headers.get("authorization");
  const match = header?.match(/^Bearer (sfi_live_[A-Za-z0-9_-]{32,64})$/);
  return match?.[1] ?? null;
}

export function encodeCursor(cursor: ApiCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

export function decodeCursor(value: string | null): ApiCursor | null {
  if (!value) return null;
  if (value.length > 256 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid cursor");
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null || !("at" in parsed) || !("id" in parsed)) throw new Error();
    const cursor = parsed as ApiCursor;
    if (typeof cursor.at !== "string" || Number.isNaN(Date.parse(cursor.at)) || !(typeof cursor.id === "string" || typeof cursor.id === "number")) throw new Error();
    return cursor;
  } catch {
    throw new Error("Invalid cursor");
  }
}

export function apiError(code: string, message: string, status: number, headers?: HeadersInit) {
  return Response.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store", ...Object.fromEntries(new Headers(headers)) } });
}
