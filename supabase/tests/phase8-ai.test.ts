import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { asUser, createTestDatabase, createUser, expectSqlError } from "./db";

let db: PGlite;
let reader: string;
let otherReader: string;

beforeAll(async () => {
  db = await createTestDatabase();
  reader = await createUser(db);
  otherReader = await createUser(db);
}, 30_000);

describe("Phase 8 AI boundaries", () => {
  it("grants the planned free AI and event-map entitlements without payment state", async () => {
    const { rows } = await db.query<{ feature: string }>(
      `select e.feature from public.entitlements e join public.subscription_plans p on p.id = e.plan_id
       where p.slug = 'free' and e.feature in ('ai_assistant', 'event_impact_map') order by e.feature`,
    );
    expect(rows.map((row) => row.feature)).toEqual(["ai_assistant", "event_impact_map"]);
  });

  it("allows retrieval only for an authenticated entitled user", async () => {
    const rows = await asUser(db, reader, async () => {
      const result = await db.query("select * from public.ai_retrieve_evidence(array['no-match'], 4)");
      const eventImpact = await db.query("select * from public.reader_event_impact()");
      return { evidence: result.rows, eventImpact: eventImpact.rows };
    });
    expect(rows).toEqual({ evidence: [], eventImpact: [] });
    const unauthenticated = await expectSqlError(db.query("select * from public.ai_retrieve_evidence(array['anything'], 4)"));
    expect(unauthenticated.code).toBe("42501");
  });

  it("prevents browser clients from forging AI audit rows", async () => {
    const result = await expectSqlError(asUser(db, reader, async () => db.query(
      `insert into public.ai_runs (user_id, question, request_kind, outcome, prompt_version, uncertainty)
       values ($1, 'forged answer', 'general', 'abstained', 'test', 'insufficient_evidence')`, [reader],
    )));
    expect(result.code).toBe("42501");
  });

  it("keeps the event desk and approval functions behind staff roles", async () => {
    const sourceId = randomUUID();
    const documentId = randomUUID();
    const insertError = await expectSqlError(asUser(db, reader, async () => db.query(
      `insert into public.events (title,event_type,summary,source_record_id,document_id,created_by)
       values ('Untrusted event','policy','Untrusted summary',$1,$2,$3)`, [sourceId, documentId, reader],
    )));
    const reviewError = await expectSqlError(asUser(db, reader, async () => db.query(
      "select public.review_ai_event($1, 'approved')", [randomUUID()],
    )));
    expect(["42501", "23514"]).toContain(insertError.code);
    const { rows } = await db.query("select id from public.events where title = 'Untrusted event'");
    expect(rows).toHaveLength(0);
    expect(reviewError.code).toBe("42501");
  });

  it("rejects evidence retrieval with invalid search terms", async () => {
    const tooMany = Array.from({ length: 13 }, (_, i) => `term${i}`);
    const cases: [string, unknown[]][] = [
      ["select * from public.ai_retrieve_evidence(null, 4)", []],
      ["select * from public.ai_retrieve_evidence(array[]::text[], 4)", []],
      ["select * from public.ai_retrieve_evidence($1::text[], 4)", [tooMany]],
      ["select * from public.ai_retrieve_evidence(array['a'], 4)", []],
      ["select * from public.ai_retrieve_evidence(array['DROP TABLE'], 4)", []],
    ];
    for (const [sql, params] of cases) {
      const err = await expectSqlError(asUser(db, reader, () => db.query(sql, params)));
      expect(err.code).toBe("22023");
    }
  });

  it("escapes underscores in evidence ILIKE patterns so they match literally", async () => {
    const result = await asUser(db, reader, async () =>
      db.query("select * from public.ai_retrieve_evidence(array['test_underscore'], 4)"),
    );
    expect(result.rows).toEqual([]);
  });

  it("keeps AI run records append-only and private to their owner", async () => {
    const { rows } = await db.query<{ id: string }>(
      `insert into public.ai_runs (user_id, question, request_kind, outcome, prompt_version, uncertainty)
       values ($1, 'test request', 'general', 'abstained', 'test', 'insufficient_evidence') returning id`, [reader],
    );
    const id = rows[0].id;
    const updateError = await expectSqlError(db.query("update public.ai_runs set question = 'changed' where id = $1", [id]));
    const deleteError = await expectSqlError(db.query("delete from public.ai_runs where id = $1", [id]));
    expect(updateError.code).toBe("42501");
    expect(deleteError.code).toBe("42501");

    const own = await asUser(db, reader, async () => db.query("select id from public.ai_runs where id = $1", [id]));
    const other = await asUser(db, otherReader, async () => db.query("select id from public.ai_runs where id = $1", [id]));
    expect(own.rows).toHaveLength(1);
    expect(other.rows).toHaveLength(0);
  });
});
