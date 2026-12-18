import { describe, it, expect, beforeAll } from "vitest";
import { createTestDatabase, createUser, sha256, expectSqlError } from "./db";
import type { PGlite } from "@electric-sql/pglite";

let db: PGlite;
let admin: string;
let financial: string;
let analyst: string;
let company: string;
let document: string;

let counter = 0;
async function makeDocument(opts: { approve?: boolean; licence?: string } = {}): Promise<string> {
  counter += 1;
  const { rows } = await db.query<{ id: string }>(
    `select public.record_uploaded_document(
       $1, 'companies.documents', 'issuer_ir', 'annual_report', $2, $3, $4,
       'application/pdf', 4096, $5, $6, 'https://issuer.test/report.pdf'
     ) as id`,
    [
      analyst,
      `Sector figures doc ${counter}`,
      `sf/doc-${counter}.pdf`,
      sha256(`sector-figures-${counter}`),
      opts.licence ?? "issuer_document",
      company,
    ],
  );
  const id = rows[0].id;
  if (opts.approve !== false) {
    await db.query("select public.review_document($1, $2, 'approved')", [id, admin]);
  }
  return id;
}

let batchYear = 2040;
function nextPeriod(): { start: string; end: string } {
  batchYear += 1;
  return { start: `${batchYear}-01-01`, end: `${batchYear}-12-31` };
}

beforeAll(async () => {
  db = await createTestDatabase();
  admin = await createUser(db, { admin: true });
  financial = await createUser(db, { staff: ["financial_analyst"] });
  analyst = await createUser(db, { staff: ["analyst", "editor"] });

  const { rows } = await db.query<{ id: string }>(
    `select public.upsert_company_profile(
       $1, 'Sector Figures Plc', 'sector-figures-plc', 'listed',
       null, null, null, null, null, null, null, 'SFIG', null
     ) as id`,
    [analyst],
  );
  company = rows[0].id;
  await db.query("select public.review_company($1, $2, 'approved')", [company, admin]);
  document = await makeDocument();
}, 180_000);

describe("Stage B — PDF figure extraction pipeline", () => {
  it("test 11: suggestion cannot be accepted without decide_figure_suggestion", async () => {
    const period = nextPeriod();
    const { rows: batchRows } = await db.query<{ id: string }>(
      `select public.record_figure_suggestions(
         $1, $2, $3, 'income', 'FY', $4, $5, 'NGN', 'thousands', 'sector_extractor',
         '[{"line_item": "revenue", "value_reported": 5000, "source_page": 2}]'::jsonb, null, null, null
       ) as id`,
      [financial, company, document, period.start, period.end],
    );
    const batchId = batchRows[0].id;

    const { rows: suggestions } = await db.query<{ id: string; status: string }>(
      "select id, status from public.figure_suggestions where batch_id = $1",
      [batchId],
    );
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].status).toBe("pending");

    const err = await expectSqlError(
      db.query(
        "update public.figure_suggestions set status = 'accepted' where id = $1",
        [suggestions[0].id],
      ),
    );
    expect(err.message).toMatch(/decide_figure_suggestion|may only be changed|check constraint/i);
  });

  it("test 13: line_item not in sector template is rejected by record_figure_suggestions", async () => {
    const period = nextPeriod();
    const err = await expectSqlError(
      db.query(
        `select public.record_figure_suggestions(
           $1, $2, $3, 'income', 'FY', $4, $5, 'NGN', 'thousands', 'sector_extractor',
           '[{"line_item": "nonexistent_metric", "value_reported": 42, "source_page": 1}]'::jsonb, null, null, null
         )`,
        [financial, company, document, period.start, period.end],
      ),
    );
    expect(err.message).toMatch(/line.item|catalogue|not found/i);
  });

  it("figure suggestions from extraction are always pending (rule 11)", async () => {
    const period = nextPeriod();
    const { rows: batchRows } = await db.query<{ id: string }>(
      `select public.record_figure_suggestions(
         $1, $2, $3, 'income', 'FY', $4, $5, 'NGN', 'thousands', 'sector_extractor',
         '[{"line_item": "revenue", "value_reported": 9999, "source_page": 5}]'::jsonb, 'regex_v1', 'v0.1', null
       ) as id`,
      [financial, company, document, period.start, period.end],
    );

    const { rows } = await db.query<{ status: string }>(
      "select status from public.figure_suggestions where batch_id = $1",
      [batchRows[0].id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("pending");
  });

  it("non-financial-analyst cannot record figure suggestions", async () => {
    const nobody = await createUser(db);
    const period = nextPeriod();
    const err = await expectSqlError(
      db.query(
        `select public.record_figure_suggestions(
           $1, $2, $3, 'income', 'FY', $4, $5, 'NGN', 'thousands', 'sector_extractor',
           '[{"line_item": "revenue", "value_reported": 1, "source_page": 1}]'::jsonb, null, null, null
         )`,
        [nobody, company, document, period.start, period.end],
      ),
    );
    expect(err.code).toBe("42501");
  });
});
