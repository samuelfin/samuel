import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDatabase, createUser, expectSqlError, sha256 } from "./db";

let db: PGlite;
let owner: string;
let organisation: string;
let keyId: string;
const rawKey = "sfi_live_12345678901234567890123456789012";
const prefix = rawKey.slice(0, 18);

beforeAll(async () => {
  db = await createTestDatabase();
  owner = await createUser(db);
  const { rows } = await db.query<{ id: string }>("insert into public.organisations(name,created_by) values ('API test', $1) returning id", [owner]);
  organisation = rows[0].id;
  await db.query("insert into public.organisation_members(organisation_id,user_id,role) values ($1,$2,'owner')", [organisation, owner]);
  const result = await asUser(db, owner, () => db.query<{ create_api_key: string }>(
    "select public.create_api_key($1,'test key',$2,$3,array['announcements.read'],60) as create_api_key",
    [organisation, prefix, sha256(rawKey)],
  ));
  keyId = result.rows[0].create_api_key;
}, 180_000);

describe("Phase 9 Data API boundary", () => {
  it("grants free API access without introducing payment providers", async () => {
    const { rows } = await db.query("select feature from public.entitlements e join public.subscription_plans p on p.id=e.plan_id where p.slug='free' and feature='api_access'");
    expect(rows).toHaveLength(1);
    const { rows: gate } = await db.query<{ value: boolean }>("select value from public.platform_settings where key='api.compiled_financials_enabled'");
    expect(gate[0].value).toBe(false);
    const { rows: providers } = await db.query("select id from public.data_providers where id in ('paystack','flutterwave')");
    expect(providers).toHaveLength(0);
  });

  it("lets an organization owner create and list keys without exposing hashes", async () => {
    const listed = await asUser(db, owner, () => db.query("select * from public.list_api_keys($1)", [organisation]));
    expect(listed.rows).toHaveLength(1);
    expect(listed.rows[0]).toMatchObject({ id: keyId, key_prefix: prefix, scopes: ["announcements.read"] });
    expect(Object.keys(listed.rows[0] as Record<string, unknown>)).not.toContain("key_hash");
  });

  it("keeps key tables and data reads inaccessible to browser roles", async () => {
    const directRead = await expectSqlError(asUser(db, owner, () => db.query("select key_hash from public.api_keys")));
    expect(directRead.code).toBe("42501");
    const rawRead = await expectSqlError(asUser(db, owner, () => db.query("select * from public.api_read_announcements($1)", [keyId])));
    expect(rawRead.code).toBe("42501");
  });

  it("authenticates only by hash, enforces scopes, and records revocation", async () => {
    await db.exec("set role service_role");
    try {
      const auth = await db.query<{ authenticate_api_key: { valid: boolean; authorized: boolean } }>(
        "select public.authenticate_api_key($1,'announcements.read')", [sha256(rawKey)],
      );
      expect(auth.rows[0].authenticate_api_key).toMatchObject({ valid: true, authorized: true });
      const wrongScope = await db.query<{ authenticate_api_key: { authorized: boolean } }>(
        "select public.authenticate_api_key($1,'offers.read')", [sha256(rawKey)],
      );
      expect(wrongScope.rows[0].authenticate_api_key.authorized).toBe(false);
    } finally { await db.exec("reset role"); }
  });

  it("does not expose any data when no active redistribution licence exists", async () => {
    await db.exec("set role service_role");
    try {
      const { rows } = await db.query("select * from public.api_read_announcements($1)", [keyId]);
      expect(rows).toEqual([]);
    } finally { await db.exec("reset role"); }
  });

  it("executes the offers projection with its declared types and no eligible data", async () => {
    const result = await asUser(db, owner, () => db.query<{ id: string }>(
      "select public.create_api_key($1,'offers check','sfi_live_offerscheck',$2,array['offers.read'],60) as id",
      [organisation, sha256("offers projection check")],
    ));
    const id = result.rows[0].id;
    await db.exec("set role service_role");
    try {
      expect((await db.query("select * from public.api_read_public_offers($1)", [id])).rows).toEqual([]);
      const denied = await expectSqlError(db.query("select * from public.api_read_public_offers($1)", [keyId]));
      expect(denied.code).toBe("42501");
    } finally { await db.exec("reset role"); }
  });

  it("revokes keys so they can no longer authenticate", async () => {
    await asUser(db, owner, () => db.query("select public.revoke_api_key($1)", [keyId]));
    await db.exec("set role service_role");
    try {
      const revoked = await db.query<{ authenticate_api_key: { valid: boolean } }>(
        "select public.authenticate_api_key($1,'announcements.read')", [sha256(rawKey)],
      );
      expect(revoked.rows[0].authenticate_api_key.valid).toBe(false);
    } finally { await db.exec("reset role"); }
  });
});
