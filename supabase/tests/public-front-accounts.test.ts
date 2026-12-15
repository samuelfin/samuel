import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDatabase, createUser, expectSqlError } from "./db";

let db: PGlite;
let firstUser: string;

beforeAll(async () => {
  db = await createTestDatabase();
  firstUser = await createUser(db);
}, 180_000);

describe("Phase 5 account boundaries", () => {
  it("creates a profile for a new user and defaults them to free", async () => {
    const result = await asUser(db, firstUser, async () => db.query<{ display_name: string; tier: string }>(
      `select p.display_name, public.user_tier($1) as tier
       from public.user_profiles p where p.user_id = $1`, [firstUser],
    ));
    expect(result.rows[0]?.tier).toBe("free");
    expect(result.rows[0]?.display_name).toBe(firstUser.slice(0, 8));
  });

  it("scopes profiles to their owner", async () => {
    const count = await asUser(db, firstUser, async () => {
      const { rows } = await db.query<{ count: string }>("select count(*)::text as count from public.user_profiles");
      return Number(rows[0].count);
    });
    expect(count).toBe(1);
  });

  it("does not let a caller inspect another user's tier or entitlement", async () => {
    const other = await createUser(db);
    const result = await asUser(db, firstUser, async () => db.query<{ tier: string | null; entitled: boolean }>(
      "select public.user_tier($1) as tier, public.check_entitlement($1, 'watchlists') as entitled", [other],
    ));
    expect(result.rows[0]?.tier).toBeNull();
    expect(result.rows[0]?.entitled).toBe(false);
  });

  it("enforces free watchlist and alert quotas in the database", async () => {
    await asUser(db, firstUser, async () => {
      for (let n = 1; n <= 3; n++) await db.query("insert into public.watchlists(user_id,name) values ($1,$2)", [firstUser, `List ${n}`]);
      for (let n = 1; n <= 5; n++) await db.query(
        `insert into public.alerts(user_id,alert_type,target_type,target_name)
         values ($1,'announcement','company','Fictional company')`, [firstUser],
      );
      const watchlistError = await expectSqlError(db.query("insert into public.watchlists(user_id) values ($1)", [firstUser]));
      const alertError = await expectSqlError(db.query(
        `insert into public.alerts(user_id,alert_type,target_type,target_name)
         values ($1,'announcement','company','Fictional company')`, [firstUser],
      ));
      expect(watchlistError.message).toMatch(/quota/i);
      expect(alertError.message).toMatch(/quota/i);
    });
  });

  it("does not let a user read another user's workspace", async () => {
    const owner = await createUser(db);
    const reader = await createUser(db);
    await asUser(db, owner, async () => {
      await db.query("insert into public.watchlists(user_id,name) values ($1,'Private')", [owner]);
    });
    const count = await asUser(db, reader, async () => {
      const { rows } = await db.query<{ count: string }>("select count(*)::text as count from public.watchlists");
      return Number(rows[0].count);
    });
    expect(count).toBe(0);
  });

  it("limits anonymous company access to published profile columns", async () => {
    const columns = await db.query<{ column_name: string }>(
      `select column_name from information_schema.column_privileges
       where table_schema='public' and table_name='companies' and grantee='anon' and privilege_type='SELECT'`,
    );
    expect(columns.rows.map((row) => row.column_name).sort()).toEqual(["id", "listing_status", "name", "sector_id", "slug"]);
  });

  it("lets anonymous readers query only the displayable economic projection", async () => {
    await db.exec("set role anon");
    try {
      await db.query("select series_id, value, source_uri from public.reader_economic_observations limit 1");
      const error = await expectSqlError(db.query("select payload from public.source_records limit 1"));
      expect(error.code).toBe("42501");
    } finally {
      await db.exec("reset role");
    }
  });

  it("can safely resume when the migration was partially applied", async () => {
    const migration = fileURLToPath(new URL("../migrations/202612140001_public_front_accounts.sql", import.meta.url));
    await db.exec(readFileSync(migration, "utf8"));
    const { rows } = await db.query<{ count: string }>("select count(*)::text as count from public.subscription_plans where slug = 'free'");
    expect(rows[0]?.count).toBe("1");
  });
});
