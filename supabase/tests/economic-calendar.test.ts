import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDatabase, createUser, expectSqlError } from "./db";

let db: PGlite;
let staff: string;
beforeAll(async () => {
  db = await createTestDatabase();
  staff = await createUser(db, { staff: ["analyst"] });
}, 180_000);

async function record(actor: string) {
  const { rows } = await db.query<{ id: string }>(
    `select public.record_economic_calendar_event(
      $1, 'mpc', 'MPC meeting', '2026-12-15T10:00:00Z', 'CBN notice',
      'https://cbn.gov.ng/notice', 2, '2026-12-14T10:00:00Z', null, null, null, 'scheduled', null
    ) as id`, [actor],
  );
  return rows[0].id;
}

describe("manual economic calendar boundaries", () => {
  it("is safe to reapply without deleting recorded entries", async () => {
    const migration = fileURLToPath(new URL("../migrations/202612140002_manual_economic_calendar.sql", import.meta.url));
    await db.exec(readFileSync(migration, "utf8"));
    await db.exec(readFileSync(migration, "utf8"));
    const { rows } = await db.query<{ count: string }>("select count(*)::text as count from public.economic_calendar_events");
    expect(rows[0].count).toBe("0");
  });

  it("starts pending and is invisible to anonymous readers", async () => {
    await db.exec("set role service_role");
    const id = await record(staff);
    await db.exec("reset role");
    await db.exec("set role anon");
    try {
      const { rows } = await db.query("select id from public.reader_economic_calendar where id = $1", [id]);
      expect(rows).toHaveLength(0);
    } finally { await db.exec("reset role"); }
  });

  it("publishes only after staff review and preserves source provenance", async () => {
    await db.exec("set role service_role");
    const id = await record(staff);
    await db.query("select public.review_economic_calendar_event($1, $2, 'approved', null)", [staff, id]);
    await db.exec("reset role");
    await db.exec("set role anon");
    try {
      const { rows } = await db.query<{ source_uri: string; source_page: number; review_self_approved: boolean }>(
        "select source_uri, source_page, review_self_approved from public.reader_economic_calendar where id = $1", [id],
      );
      expect(rows).toEqual([{ source_uri: "https://cbn.gov.ng/notice", source_page: 2, review_self_approved: true }]);
      const privateFields = await expectSqlError(db.query("select recorded_by from public.economic_calendar_events where id = $1", [id]));
      expect(privateFields.code).toBe("42501");
    } finally { await db.exec("reset role"); }
  });

  it("requires staff authorization for writes and review", async () => {
    const reader = await createUser(db);
    await db.exec("set role service_role");
    const error = await expectSqlError(record(reader));
    await db.exec("reset role");
    expect(error.code).toBe("42501");
  });

  it("keeps published event content immutable and rejects unsupported review transitions", async () => {
    await db.exec("set role service_role");
    const id = await record(staff);
    await db.query("select public.review_economic_calendar_event($1, $2, 'approved', null)", [staff, id]);
    const editError = await expectSqlError(db.query("update public.economic_calendar_events set title='Changed' where id=$1", [id]));
    const secondReview = await expectSqlError(db.query("select public.review_economic_calendar_event($1, $2, 'rejected', 'late')", [staff, id]));
    await db.exec("reset role");
    expect(editError.code).toBe("42501");
    expect(secondReview.code).toBe("23514");
  });

  it("publishes corrections as a new version and retires the prior public head", async () => {
    await db.exec("set role service_role");
    const previousId = await record(staff);
    await db.query("select public.review_economic_calendar_event($1, $2, 'approved', null)", [staff, previousId]);
    const { rows } = await db.query<{ event_id: string }>("select event_id from public.economic_calendar_events where id=$1", [previousId]);
    const rootId = rows[0].event_id;
    const { rows: correctionRows } = await db.query<{ id: string }>(
      `select public.record_economic_calendar_event(
        $1, 'mpc', 'MPC meeting rescheduled', '2026-12-16T10:00:00Z', 'CBN notice update',
        'https://cbn.gov.ng/update', null, '2026-12-14T11:00:00Z', null, $2, $3, 'scheduled', 'New official schedule'
      ) as id`, [staff, rootId, previousId],
    );
    const nextId = correctionRows[0].id;
    await db.query("select public.review_economic_calendar_event($1, $2, 'approved', null)", [staff, nextId]);
    const history = await db.query<{ id: string; review_status: string; version: number }>(
      "select id,review_status,version from public.economic_calendar_events where event_id=$1 order by version", [rootId],
    );
    await db.exec("set role anon");
    const publicRows = await db.query<{ id: string }>("select id from public.reader_economic_calendar where event_id=$1", [rootId]);
    await db.exec("reset role");
    expect(history.rows.map((row) => [row.version, row.review_status])).toEqual([[1, "superseded"], [2, "approved"]]);
    expect(publicRows.rows).toEqual([{ id: nextId }]);
  });
});
