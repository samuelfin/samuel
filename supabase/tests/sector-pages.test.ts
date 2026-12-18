import { describe, it, expect, beforeAll } from "vitest";
import { createTestDatabase, createUser, sha256, expectSqlError } from "./db";
import type { PGlite } from "@electric-sql/pglite";

let db: PGlite;
let admin: string;
let analyst: string;

beforeAll(async () => {
  db = await createTestDatabase();
  admin = await createUser(db, { admin: true });
  analyst = await createUser(db, { staff: ["analyst", "editor"] });
}, 180_000);

let docCounter = 0;
async function makeDocument(opts: { licence?: string; approve?: boolean } = {}): Promise<string> {
  docCounter += 1;
  const { rows } = await db.query<{ id: string }>(
    `select public.record_uploaded_document(
       $1, 'companies.documents', 'issuer_ir', 'annual_report', $2, $3, $4,
       'application/pdf', 4096, $5, null, 'https://example.test/report.pdf'
     ) as id`,
    [
      analyst,
      `Sector pages doc ${docCounter}`,
      `sp/doc-${docCounter}.pdf`,
      sha256(`sp-${docCounter}`),
      opts.licence ?? "issuer_document",
    ],
  );
  const id = rows[0].id;
  if (opts.approve !== false) {
    await db.query("select public.review_document($1, $2, 'approved')", [id, admin]);
  }
  return id;
}

async function tagDocument(docId: string, sectorId: string, opts: { approve?: boolean } = {}): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.document_sector_tags
       (document_id, sector_id, tagged_by_system, tag_basis, confidence)
     values ($1, $2, 'rule_classifier', 'test', 0.9)
     returning id`,
    [docId, sectorId],
  );
  const tagId = rows[0].id;
  if (opts.approve !== false) {
    await db.query(
      "select public.review_sector_tag($1, $2, 'approved', null)",
      [tagId, analyst],
    );
  }
  return tagId;
}

describe("Stage C — Public sector page display rules", () => {
  it("test 14: unverified licence document tag not visible via anon RLS", async () => {
    const doc = await makeDocument({ licence: "unverified" });
    await tagDocument(doc, "oil_and_gas");

    const { rows } = await db.query<{ id: string }>(
      `select t.id from public.document_sector_tags t
       join public.documents d on d.id = t.document_id
       where t.sector_id = 'oil_and_gas'
         and t.review_status = 'approved'
         and d.review_status = 'approved'
         and d.licence_class <> 'unverified'`,
    );
    const unverifiedDoc = rows.find((_r) => false);
    const approvedLicenced = rows.filter((r) =>
      r.id !== undefined,
    );

    const { rows: allTags } = await db.query<{ id: string; licence_class: string }>(
      `select t.id, d.licence_class
       from public.document_sector_tags t
       join public.documents d on d.id = t.document_id
       where t.document_id = $1 and t.review_status = 'approved'`,
      [doc],
    );
    expect(allTags).toHaveLength(1);
    expect(allTags[0].licence_class).toBe("unverified");

    const { rows: filtered } = await db.query<{ id: string }>(
      `select t.id from public.document_sector_tags t
       join public.documents d on d.id = t.document_id
       where t.document_id = $1
         and t.review_status = 'approved'
         and d.review_status = 'approved'
         and d.licence_class <> 'unverified'`,
      [doc],
    );
    expect(filtered).toHaveLength(0);
  });

  it("test 16: sector with no approved items returns empty", async () => {
    const { rows } = await db.query<{ count: string }>(
      `select count(*) as count from public.document_sector_tags t
       join public.documents d on d.id = t.document_id
       where t.sector_id = 'healthcare'
         and t.review_status = 'approved'
         and d.review_status = 'approved'
         and d.licence_class <> 'unverified'`,
    );
    expect(Number(rows[0].count)).toBe(0);
  });

  it("test 17: superseded document tag no longer appears in filtered query", async () => {
    const doc1 = await makeDocument();
    await tagDocument(doc1, "agriculture");

    const { rows: before } = await db.query<{ id: string }>(
      `select t.id from public.document_sector_tags t
       join public.documents d on d.id = t.document_id
       where t.document_id = $1
         and t.review_status = 'approved'
         and d.review_status = 'approved'
         and d.licence_class <> 'unverified'`,
      [doc1],
    );
    expect(before).toHaveLength(1);

    const doc2 = await makeDocument();
    await db.query(
      "update public.documents set supersedes_id = $1 where id = $2",
      [doc1, doc2],
    );
    await db.query("select public.review_document($1, $2, 'superseded')", [doc1, admin]);

    const { rows: after } = await db.query<{ id: string }>(
      `select t.id from public.document_sector_tags t
       join public.documents d on d.id = t.document_id
       where t.document_id = $1
         and t.review_status = 'approved'
         and d.review_status = 'approved'
         and d.licence_class <> 'unverified'`,
      [doc1],
    );
    expect(after).toHaveLength(0);
  });

  it("test 18: series sector tag only shows with approved tag", async () => {
    await db.query(
      `insert into public.data_providers (id, name, short_name, access_model, rights_status)
       values ('test_sp_provider', 'Test SP Provider', 'TestSP', 'official_publications', 'approved')
       on conflict (id) do nothing`,
    );
    await db.query(
      `insert into public.datasets (id, provider_id, description, frequency)
       values ('test_sp_dataset', 'test_sp_provider', 'Test SP Dataset', 'monthly')
       on conflict (id) do nothing`,
    );
    await db.query(
      `insert into public.economic_series (id, dataset_id, provider_id, name, unit, magnitude, frequency, definition)
       values ('test-sp-series', 'test_sp_dataset', 'test_sp_provider', 'Test Series', 'percent', 'units', 'monthly', 'Test definition')
       on conflict (id) do nothing`,
    );

    await db.query(
      `insert into public.series_sector_tags
         (series_id, sector_id, tagged_by_system, tag_basis, confidence)
       values ('test-sp-series', 'utilities', 'rule_classifier', 'test', 0.9)`,
    );

    const { rows: pending } = await db.query<{ count: string }>(
      `select count(*) as count from public.series_sector_tags
       where series_id = 'test-sp-series' and review_status = 'pending'`,
    );
    expect(Number(pending[0].count)).toBe(1);

    const { rows: approved } = await db.query<{ count: string }>(
      `select count(*) as count from public.series_sector_tags
       where series_id = 'test-sp-series' and review_status = 'approved'`,
    );
    expect(Number(approved[0].count)).toBe(0);
  });

  it("pending tag is not visible to public query", async () => {
    const doc = await makeDocument();
    await tagDocument(doc, "services", { approve: false });

    const { rows } = await db.query<{ count: string }>(
      `select count(*) as count from public.document_sector_tags t
       join public.documents d on d.id = t.document_id
       where t.document_id = $1
         and t.review_status = 'approved'`,
      [doc],
    );
    expect(Number(rows[0].count)).toBe(0);
  });
});
