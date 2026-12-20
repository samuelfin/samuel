import { requireTerminalUser } from "@/lib/auth/terminal-access";
import { createClient } from "@/lib/supabase/server";
import { ApiKeyDesk } from "./key-desk";

type ListedApiKey = { id: string; label: string; key_prefix: string; scopes: string[]; rate_limit_per_minute: number; created_at: string; last_used_at: string | null; revoked_at: string | null };

export const dynamic = "force-dynamic";

export default async function ApiKeysPage() {
  const user = await requireTerminalUser();
  if (user.mode !== "authenticated") return <div className="page-wrap"><header className="page-heading"><div><p className="eyebrow">PHASE 9 · DATA API</p><h1>API access</h1></div></header><div className="surface-card"><p>Sign in with Supabase to manage organization API keys.</p></div></div>;
  const db = await createClient();
  const { data: memberships } = await db.from("organisation_members").select("organisation_id, role").eq("user_id", user.id);
  const organisationIds = (memberships ?? []).map((item) => item.organisation_id);
  const { data: rows } = organisationIds.length
    ? await db.from("organisations").select("id,name").in("id", organisationIds)
    : { data: [] };
  const organisations = (rows ?? []).map((org) => ({ ...org, role: memberships?.find((m) => m.organisation_id === org.id)?.role ?? "viewer" }));
  const keyResults = await Promise.all(organisations.map(async (org) => {
    const { data } = await db.rpc("list_api_keys", { target_organisation: org.id });
    return ((data ?? []) as ListedApiKey[]).map((key) => ({ ...key, organisation_id: org.id }));
  }));
  const keys = keyResults.flat();
  const entitled = await db.rpc("check_entitlement", { uid: user.id, feat: "api_access" });
  const canCreate = entitled.data === true && organisations.some((org) => org.role === "owner" || org.role === "admin");

  return <div className="page-wrap"><header className="page-heading"><div><p className="eyebrow">PHASE 9 · DATA API</p><h1>API access</h1><p>Use approved, attributable SFI records in your own tools. Every response enforces source redistribution rights.</p></div></header>
    <ApiKeyDesk organisations={organisations} keys={keys} canCreate={canCreate} />
    <section className="surface-card api-doc-summary"><div><p className="eyebrow">API REFERENCE</p><h2>Versioned endpoints</h2><p>Base path <code>/api/v1</code>. Use an API key as a bearer token. Maximum page size is 100; use the returned cursor to continue.</p></div><ul><li><code>/announcements</code></li><li><code>/financial_statements</code></li><li><code>/economic_observations</code></li><li><code>/public_offers</code></li></ul><p><a href="/api/openapi.json">OpenAPI specification (JSON)</a> · <a href="/api/docs">API usage guide</a></p><p className="muted">No market prices are available. API access is free and has no payment integration. Company profile redistribution rights remain under review.</p></section>
  </div>;
}
