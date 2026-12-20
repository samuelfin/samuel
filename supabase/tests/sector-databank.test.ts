import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDatabase, createUser, asUser, expectSqlError } from "./db";

let db: PGlite;
let admin: string;
let analyst: string;
let analyst2: string;

beforeAll(async () => {
  db = await createTestDatabase();
  admin = await createUser(db, { admin: true });
  analyst = await createUser(db, { staff: ["analyst"] });
  analyst2 = await createUser(db, { staff: ["analyst"] });
}, 180_000);

async function createDocument(uploadedBy: string): Promise<string> {
  const sha = Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  const { rows } = await db.query<{ id: string }>(
    `insert into public.documents (provider_id, kind, title, sha256, mime_type, size_bytes, licence_class, uploaded_by)
     values ('ngx', 'statistical_release', 'Test Document', $1, 'application/pdf', 1024, 'public_official', $2)
     returning id`,
    [sha, uploadedBy],
  );
  return rows[0].id;
}

async function tagDocument(
  docId: string,
  sectorId: string,
  opts: { system?: string | null; taggedBy?: string; basis?: string; confidence?: number } = {},
): Promise<string> {
  const system = opts.system === undefined ? "rule_classifier" : opts.system;
  const { rows } = await db.query<{ id: string }>(
    `insert into public.document_sector_tags
       (document_id, sector_id, tagged_by, tagged_by_system, tag_basis, confidence)
     values ($1, $2, $3, $4, $5, $6)
     returning id`,
    [docId, sectorId, opts.taggedBy ?? null, system, opts.basis ?? "Matched: test", opts.confidence ?? 0.8],
  );
  return rows[0].id;
}

describe("Stage A — Sector taxonomy and auto-tagging", () => {
  describe("sub_sectors table", () => {
    it("accepts valid sub-sector IDs", async () => {
      await db.query(
        "insert into public.sub_sectors (id, sector_id, name) values ('upstream', 'oil_and_gas', 'Upstream') on conflict do nothing",
      );
      const { rows } = await db.query<{ id: string }>("select id from public.sub_sectors where id = 'upstream'");
      expect(rows).toHaveLength(1);
    });

    it("rejects invalid sub-sector ID format", async () => {
      const err = await expectSqlError(
        db.query("insert into public.sub_sectors (id, sector_id, name) values ('BAD-ID', 'oil_and_gas', 'Bad')"),
      );
      expect(err.code).toBe("23514");
    });
  });

  describe("sector_versions — rule 6 immutability", () => {
    let versionId: number;

    it("records a version row", async () => {
      const { rows } = await db.query<{ id: number }>(
        `insert into public.sector_versions (sector_id, name, classification, changed_by, reason)
         values ('oil_and_gas', 'Oil and Gas', 'ngx', $1, 'Initial version')
         returning id`,
        [admin],
      );
      versionId = rows[0].id;
      expect(versionId).toBeGreaterThan(0);
    });

    it("test 8: cannot UPDATE a sector_versions row", async () => {
      const err = await expectSqlError(
        db.query("update public.sector_versions set name = 'Changed' where id = $1", [versionId]),
      );
      expect(err.code).toBe("42501");
    });

    it("test 8: cannot DELETE a sector_versions row", async () => {
      const err = await expectSqlError(
        db.query("delete from public.sector_versions where id = $1", [versionId]),
      );
      expect(err.code).toBe("42501");
    });
  });

  describe("document_sector_tags — write-once guards", () => {
    let docId: string;
    let tagId: string;

    beforeAll(async () => {
      docId = await createDocument(admin);
      tagId = await tagDocument(docId, "oil_and_gas");
    });

    it("tag starts as pending", async () => {
      const { rows } = await db.query<{ review_status: string }>(
        "select review_status from public.document_sector_tags where id = $1",
        [tagId],
      );
      expect(rows[0].review_status).toBe("pending");
    });

    it("test 1: direct UPDATE to approved is blocked", async () => {
      const err = await expectSqlError(
        db.query("update public.document_sector_tags set review_status = 'approved' where id = $1", [tagId]),
      );
      expect(err.code).toBe("42501");
    });

    it("test 2: direct UPDATE to approved bypassing review function is blocked", async () => {
      const err = await expectSqlError(
        db.query(
          "update public.document_sector_tags set review_status = 'approved', reviewed_by = $1, reviewed_at = now() where id = $2",
          [admin, tagId],
        ),
      );
      expect(err.code).toBe("42501");
    });

    it("test 3: direct DELETE is blocked", async () => {
      const err = await expectSqlError(
        db.query("delete from public.document_sector_tags where id = $1", [tagId]),
      );
      expect(err.code).toBe("42501");
    });
  });

  describe("review_sector_tag function", () => {
    let docId: string;
    let tagId: string;
    let tagForWithdraw: string;
    let tagForSelfReview: string;

    beforeAll(async () => {
      docId = await createDocument(analyst);

      tagId = await tagDocument(docId, "financial_services");

      const doc2 = await createDocument(analyst);
      tagForWithdraw = await tagDocument(doc2, "agriculture");

      const doc3 = await createDocument(analyst);
      tagForSelfReview = await tagDocument(doc3, "ict", { system: null, taggedBy: analyst });
    });

    it("analyst can approve a tag via review function", async () => {
      await db.query(
        "select public.review_sector_tag($1, $2, 'approved', null)",
        [tagId, analyst2],
      );
      const { rows } = await db.query<{ review_status: string; reviewed_by: string }>(
        "select review_status, reviewed_by from public.document_sector_tags where id = $1",
        [tagId],
      );
      expect(rows[0].review_status).toBe("approved");
      expect(rows[0].reviewed_by).toBe(analyst2);
    });

    it("test 4: withdrawal with blank reason is rejected", async () => {
      const err = await expectSqlError(
        db.query("select public.review_sector_tag($1, $2, 'withdrawn', '')", [tagForWithdraw, analyst]),
      );
      expect(err.message).toMatch(/reason/i);
    });

    it("test 4b: withdrawal with null reason is rejected", async () => {
      const err = await expectSqlError(
        db.query("select public.review_sector_tag($1, $2, 'withdrawn', null)", [tagForWithdraw, analyst]),
      );
      expect(err.message).toMatch(/reason/i);
    });

    it("test 5: withdrawn tag remains visible with reason", async () => {
      await db.query(
        "select public.review_sector_tag($1, $2, 'withdrawn', 'Incorrect classification')",
        [tagForWithdraw, analyst],
      );
      const { rows } = await db.query<{ review_status: string; withdrawal_reason: string; reviewed_at: string }>(
        "select review_status, withdrawal_reason, reviewed_at from public.document_sector_tags where id = $1",
        [tagForWithdraw],
      );
      expect(rows[0].review_status).toBe("withdrawn");
      expect(rows[0].withdrawal_reason).toBe("Incorrect classification");
      expect(rows[0].reviewed_at).toBeTruthy();
    });

    it("an approved tag can be withdrawn with a reason, and the approval is kept in the audit log", async () => {
      const tag = await tagDocument(await createDocument(admin), "consumer_goods");
      await db.query("select public.review_sector_tag($1, $2, 'approved', null)", [tag, analyst2]);
      const blank = await expectSqlError(
        db.query("select public.review_sector_tag($1, $2, 'withdrawn', ' ')", [tag, analyst]),
      );
      expect(blank.message).toMatch(/reason/i);
      await db.query("select public.review_sector_tag($1, $2, 'withdrawn', 'Wrong sector')", [tag, analyst]);
      const { rows } = await db.query<{ review_status: string; withdrawal_reason: string; reviewed_by: string }>(
        "select review_status, withdrawal_reason, reviewed_by from public.document_sector_tags where id = $1",
        [tag],
      );
      expect(rows[0]).toEqual({ review_status: "withdrawn", withdrawal_reason: "Wrong sector", reviewed_by: analyst });
      const { rows: audit } = await db.query<{ approved_by: string; reason: string }>(
        `select details->>'approved_by' as approved_by, details->>'reason' as reason
           from public.audit_logs where action = 'vault.sector_tag.withdrawn' and details->>'tag_id' = $1`,
        [tag],
      );
      expect(audit).toEqual([{ approved_by: analyst2, reason: "Wrong sector" }]);
    });

    it("approved and rejected tags cannot be decided again, and withdrawn is terminal", async () => {
      const tag = await tagDocument(await createDocument(admin), "industrial_goods");
      await db.query("select public.review_sector_tag($1, $2, 'approved', null)", [tag, analyst2]);
      expect((await expectSqlError(db.query("select public.review_sector_tag($1, $2, 'rejected', null)", [tag, analyst]))).code).toBe("23514");
      await db.query("select public.review_sector_tag($1, $2, 'withdrawn', 'Wrong sector')", [tag, analyst]);
      expect((await expectSqlError(db.query("select public.review_sector_tag($1, $2, 'approved', null)", [tag, analyst]))).code).toBe("23514");
      const rejected = await tagDocument(await createDocument(admin), "healthcare");
      await db.query("select public.review_sector_tag($1, $2, 'rejected', null)", [rejected, analyst2]);
      expect((await expectSqlError(db.query("select public.review_sector_tag($1, $2, 'withdrawn', 'x')", [rejected, analyst]))).code).toBe("23514");
    });

    it("test 6: self-review blocked when two-person required", async () => {
      await db.query(
        "insert into public.platform_settings (key, value) values ('review.require_two_person', 'true'::jsonb) on conflict (key) do update set value = 'true'::jsonb",
      );
      const manualTag = await tagDocument(await createDocument(analyst), "utilities", { system: null, taggedBy: analyst });
      const err = await expectSqlError(
        db.query("select public.review_sector_tag($1, $2, 'approved', null)", [manualTag, analyst]),
      );
      expect(err.code).toBe("42501");
      expect(err.message).toMatch(/two.person/i);
      await db.query(
        "insert into public.platform_settings (key, value) values ('review.require_two_person', 'false'::jsonb) on conflict (key) do update set value = 'false'::jsonb",
      );
    });

    it("test 7: self-review allowed when off, flagged as self_reviewed", async () => {
      await db.query(
        "insert into public.platform_settings (key, value) values ('review.require_two_person', 'false'::jsonb) on conflict (key) do update set value = 'false'::jsonb",
      );
      await db.query(
        "select public.review_sector_tag($1, $2, 'approved', null)",
        [tagForSelfReview, analyst],
      );
      const { rows } = await db.query<{ self_reviewed: boolean }>(
        "select self_reviewed from public.document_sector_tags where id = $1",
        [tagForSelfReview],
      );
      expect(rows[0].self_reviewed).toBe(true);
    });

    it("non-staff cannot review tags", async () => {
      const nobody = await createUser(db);
      const doc = await createDocument(admin);
      const tag = await tagDocument(doc, "healthcare");
      const err = await expectSqlError(
        db.query("select public.review_sector_tag($1, $2, 'approved', null)", [tag, nobody]),
      );
      expect(err.code).toBe("42501");
    });
  });

  describe("series_sector_tags", () => {
    it("can tag an economic series to a sector", async () => {
      const { rows } = await db.query<{ id: string }>(
        `insert into public.series_sector_tags (series_id, sector_id, tagged_by_system, tag_basis)
         values ('cpi-headline-yoy', 'financial_services', 'rule_classifier', 'CPI is a banking indicator')
         returning id`,
      );
      expect(rows).toHaveLength(1);
    });

    it("cannot DELETE a series tag", async () => {
      const err = await expectSqlError(
        db.query("delete from public.series_sector_tags where series_id = 'cpi-headline-yoy'"),
      );
      expect(err.code).toBe("42501");
    });
  });

  describe("sector_classification_rules", () => {
    it("can insert source and keyword rules", async () => {
      await db.query(
        `insert into public.sector_classification_rules (rule_type, match_pattern, sector_id, priority)
         values ('source', 'opec', 'oil_and_gas', 10), ('keyword', 'crude oil', 'oil_and_gas', 50)`,
      );
      const { rows } = await db.query<{ count: string }>(
        "select count(*) as count from public.sector_classification_rules where sector_id = 'oil_and_gas'",
      );
      expect(Number(rows[0].count)).toBeGreaterThanOrEqual(2);
    });
  });
});
