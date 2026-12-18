import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createSourceRecord, createTestDatabase, createUser, expectSqlError } from "./db";

let db: PGlite;
let admin: string;
let analyst: string;
let editor: string;
let reader: string;
let licenceId: string;
let approvedObs: number;
let pendingObs: number;
let otherSectorObs: number;

const SECTOR = "agriculture";

async function setSetting(key: string, value: boolean) {
  await db.query(
    `insert into public.platform_settings (key, value) values ($1, $2::jsonb)
     on conflict (key) do update set value = excluded.value`,
    [key, JSON.stringify(value)],
  );
}

async function addObservation(series: string, period: [string, string], value: string, status: "approved" | "pending" | "rejected") {
  const source = await createSourceRecord(db, "economy.observations");
  const { rows } = await db.query<{ id: number }>(
    `insert into public.economic_observations (series_id, period_start, period_end, value, published_at, source_record_id)
     values ($1, $2, $3, $4, now(), $5) returning id`,
    [series, period[0], period[1], value, source],
  );
  const id = Number(rows[0].id);
  if (status !== "pending") {
    await db.query(
      "update public.economic_observations set review_status = $1, reviewed_by = $2, reviewed_at = now() where id = $3",
      [status, admin, id],
    );
  }
  return id;
}

async function tagSeries(series: string, sector: string, status: "approved" | "pending") {
  await db.query(
    `insert into public.series_sector_tags (series_id, sector_id, tagged_by, tag_basis, review_status, reviewed_by, reviewed_at)
     values ($1, $2, $3, 'test tag', $4, $5, $6)`,
    [series, sector, admin, status, status === "approved" ? admin : null, status === "approved" ? new Date().toISOString() : null],
  );
}

async function evidence(actor: string, sector = SECTOR) {
  const { rows } = await db.query<{ evidence_type: string; observation_id: number | null; excerpt: string }>(
    "select * from public.sector_storyline_evidence($1, $2, 24)",
    [actor, sector],
  );
  return rows;
}

async function createDraft(sector: string, body = "Agriculture storyline text [1].") {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.ai_runs (user_id, question, request_kind, outcome, answer, provider_id, model_version, prompt_version, uncertainty)
     values ($1, 'Sector storyline', 'briefing', 'answered', $2, 'test_provider', 'test-v1', 'sfi-sector-storyline-v1', 'low')
     returning id`,
    [analyst, body],
  );
  const runId = rows[0].id;
  const draft = await db.query<{ id: string }>(
    `insert into public.ai_briefing_drafts (run_id, created_by, title, body, sector_id)
     values ($1, $2, 'Agriculture storyline', $3, $4) returning id`,
    [runId, analyst, body, sector],
  );
  return { runId, draftId: draft.rows[0].id };
}

beforeAll(async () => {
  db = await createTestDatabase();
  admin = await createUser(db, { admin: true });
  analyst = await createUser(db, { staff: ["analyst"] });
  editor = await createUser(db, { staff: ["editor"] });
  reader = await createUser(db);

  const { rows } = await db.query<{ id: string }>(
    `insert into public.data_licences (provider_id, product, status, allows_display, allows_ai_processing)
     values ('nbs', 'Test NBS terms', 'active', true, true) returning id`,
  );
  licenceId = rows[0].id;
  await db.query("update public.datasets set licence_id = $1, is_active = true where id = 'economy.observations'", [licenceId]);

  await tagSeries("cpi-food-yoy", SECTOR, "approved");
  await tagSeries("cpi-headline-yoy", SECTOR, "pending");
  await tagSeries("gdp-real-growth-yoy", "ict", "approved");

  approvedObs = await addObservation("cpi-food-yoy", ["2026-10-01", "2026-10-31"], "21.40", "approved");
  pendingObs = await addObservation("cpi-food-yoy", ["2026-11-01", "2026-11-30"], "20.10", "pending");
  await addObservation("cpi-food-yoy", ["2026-09-01", "2026-09-30"], "99.99", "rejected");
  await addObservation("cpi-headline-yoy", ["2026-10-01", "2026-10-31"], "16.00", "approved");
  otherSectorObs = await addObservation("gdp-real-growth-yoy", ["2026-07-01", "2026-09-30"], "3.10", "approved");
}, 180_000);

describe("Stage D — Sector storyline attack tests", () => {
  it("test 19: a draft cannot be UPDATEd to approved directly, only through review_ai_briefing_draft", async () => {
    const { draftId } = await createDraft(SECTOR);
    const direct = await expectSqlError(asUser(db, editor, () => db.query(
      "update public.ai_briefing_drafts set status = 'approved', reviewed_by = $1, reviewed_at = now() where id = $2",
      [editor, draftId],
    )));
    expect(direct.code).toBe("42501");

    const analystReview = await expectSqlError(asUser(db, analyst, () => db.query(
      "select public.review_ai_briefing_draft($1, 'approved')", [draftId],
    )));
    expect(analystReview.code).toBe("42501");

    await asUser(db, editor, () => db.query("select public.review_ai_briefing_draft($1, 'approved')", [draftId]));
    const { rows } = await db.query<{ status: string; sector_id: string }>(
      "select status, sector_id from public.ai_briefing_drafts where id = $1", [draftId],
    );
    expect(rows[0]).toEqual({ status: "approved", sector_id: SECTOR });
  });

  it("test 19b: a draft's sector cannot be changed after it is written", async () => {
    const { draftId } = await createDraft(SECTOR);
    const err = await expectSqlError(db.query(
      "update public.ai_briefing_drafts set sector_id = 'ict' where id = $1", [draftId],
    ));
    expect(err.message).toMatch(/immutable/i);
  });

  it("test 20: the context bundle holds only approved observations from approved sector tags", async () => {
    await setSetting("sector_storylines.enabled", true);
    try {
      const rows = await evidence(analyst);
      const ids = rows.map((r) => Number(r.observation_id));
      expect(ids).toEqual([approvedObs]);
      expect(ids).not.toContain(pendingObs);
      expect(ids).not.toContain(otherSectorObs);
      expect(rows[0].evidence_type).toBe("economic_observation");
      expect(rows[0].excerpt).toContain("21.4");
      expect(rows[0].excerpt).toContain("not calculated by SFI");
    } finally {
      await setSetting("sector_storylines.enabled", false);
    }
  });

  it("test 21: the storyline switch defaults off and blocks evidence retrieval", async () => {
    const { rows } = await db.query<{ on: boolean }>(
      "select public.setting_bool('sector_storylines.enabled', true) as on",
    );
    expect(rows[0].on).toBe(false);
    const err = await expectSqlError(db.query("select * from public.sector_storyline_evidence($1, $2, 24)", [analyst, SECTOR]));
    expect(err.code).toBe("55000");
  });

  it("test 22: only staff may assemble a context bundle, and only through the server", async () => {
    await setSetting("sector_storylines.enabled", true);
    try {
      const nonStaff = await expectSqlError(db.query("select * from public.sector_storyline_evidence($1, $2, 24)", [reader, SECTOR]));
      expect(nonStaff.code).toBe("42501");
      const nullActor = await expectSqlError(db.query("select * from public.sector_storyline_evidence(null, $1, 24)", [SECTOR]));
      expect(nullActor.code).toBe("42501");
      // Even a staff member's browser session cannot call it and forge p_actor.
      const browser = await expectSqlError(asUser(db, analyst, () => db.query(
        "select * from public.sector_storyline_evidence($1, $2, 24)", [admin, SECTOR],
      )));
      expect(browser.code).toBe("42501");
      const badSector = await expectSqlError(db.query("select * from public.sector_storyline_evidence($1, 'no_such_sector', 24)", [analyst]));
      expect(badSector.code).toBe("22023");
      const badLimit = await expectSqlError(db.query("select * from public.sector_storyline_evidence($1, $2, 1000)", [analyst, SECTOR]));
      expect(badLimit.code).toBe("22023");
    } finally {
      await setSetting("sector_storylines.enabled", false);
    }
  });

  it("test 23: public storylines show only approved drafts, with citations, behind both switches", async () => {
    const approved = await createDraft(SECTOR, "Approved storyline [1].");
    await db.query(
      `insert into public.ai_citations (run_id, evidence_type, evidence_id, observation_id, source_record_id, page,
         period_start, period_end, source_title, source_uri, retrieved_at, licence_id, licence_status,
         licence_allows_ai_processing, verified_at)
       select $1, 'economic_observation', md5('economic_observation:' || o.id::text)::uuid, o.id, o.source_record_id, null,
              o.period_start, o.period_end, 'Food inflation', 'https://example.test/release', now(), $2, 'active', true, now()
         from public.economic_observations o where o.id = $3`,
      [approved.runId, licenceId, approvedObs],
    );
    await asUser(db, editor, () => db.query("select public.review_ai_briefing_draft($1, 'approved')", [approved.draftId]));
    const pending = await createDraft(SECTOR, "Pending storyline must not show.");

    const read = () => asUser(db, reader, () => db.query<{ id: string; citations: { title: string }[] }>(
      "select * from public.public_sector_storylines($1)", [SECTOR],
    ));

    expect((await read()).rows).toHaveLength(0);
    await setSetting("sector_storylines.enabled", true);
    expect((await read()).rows).toHaveLength(0);
    await setSetting("isa.adviser_registration_resolved", true);
    try {
      const rows = (await read()).rows;
      const ids = rows.map((r) => r.id);
      expect(ids).toContain(approved.draftId);
      expect(ids).not.toContain(pending.draftId);
      const shown = rows.find((r) => r.id === approved.draftId)!;
      expect(shown.citations).toHaveLength(1);
      expect(shown.citations[0].title).toBe("Food inflation");
    } finally {
      await setSetting("isa.adviser_registration_resolved", false);
      await setSetting("sector_storylines.enabled", false);
    }
  });

  it("test 24: briefing body is stored verbatim; escaping happens at display", async () => {
    const xss = 'Normal text <script>alert("xss")</script> and {{template}}';
    const { draftId } = await createDraft(SECTOR, xss);
    const { rows } = await db.query<{ body: string }>("select body from public.ai_briefing_drafts where id = $1", [draftId]);
    expect(rows[0].body).toBe(xss);
  });

  it("test 25: data whose licence does not allow AI processing is excluded", async () => {
    await setSetting("sector_storylines.enabled", true);
    await db.query("update public.data_licences set allows_ai_processing = false where id = $1", [licenceId]);
    try {
      expect(await evidence(analyst)).toHaveLength(0);
    } finally {
      await db.query("update public.data_licences set allows_ai_processing = true where id = $1", [licenceId]);
      await setSetting("sector_storylines.enabled", false);
    }
  });

  it("test 26: review_sector_tag cannot be called from a browser session to forge the reviewer", async () => {
    const err = await expectSqlError(asUser(db, reader, () => db.query(
      "select public.review_sector_tag(gen_random_uuid(), $1, 'approved', null)", [admin],
    )));
    expect(err.code).toBe("42501");
  });

  it("test 27: an observation citation must name its observation", async () => {
    const { runId } = await createDraft(SECTOR);
    const err = await expectSqlError(db.query(
      `insert into public.ai_citations (run_id, evidence_type, evidence_id, source_record_id, source_title,
         retrieved_at, licence_id, licence_status, licence_allows_ai_processing, verified_at)
       select $1, 'economic_observation', gen_random_uuid(), o.source_record_id, 'x', now(), $2, 'active', true, now()
         from public.economic_observations o where o.id = $3`,
      [runId, licenceId, approvedObs],
    ));
    expect(err.code).toBe("23514");
  });
});
