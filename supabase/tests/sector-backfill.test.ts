import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDatabase, createUser, expectSqlError } from "./db";

// Samuel Vault — classifying existing records (issuer rule, series tagger,
// staff re-run) and reviewing series tags. Every tag the taggers write starts
// pending (rule 11); decisions are append-only with withdrawal reasons (rule 6).

let db: PGlite;
let analyst: string;
let analyst2: string;

beforeAll(async () => {
  db = await createTestDatabase();
  analyst = await createUser(db, { staff: ["analyst"] });
  analyst2 = await createUser(db, { staff: ["analyst"] });
}, 180_000);

let shaCounter = 0;
function sha(): string {
  shaCounter += 1;
  return shaCounter.toString(16).padStart(64, "b");
}

async function company(name: string, sector: string | null, status: "approved" | "pending"): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "insert into public.companies (name, slug, sector_id, review_status) values ($1, $2, $3, $4) returning id",
    [name, `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${sha().slice(-6)}`, sector, status],
  );
  return rows[0].id;
}

async function issuerDocument(companyId: string | null, title = "Annual report 2025"): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.documents (provider_id, company_id, kind, title, sha256, mime_type, size_bytes, licence_class, uploaded_by)
     values ('issuer_ir', $1, 'annual_report', $2, $3, 'application/pdf', 1024, 'issuer_document', $4) returning id`,
    [companyId, title, sha(), analyst],
  );
  return rows[0].id;
}

async function seriesTags(seriesId: string) {
  const { rows } = await db.query<{ id: string; sector_id: string; review_status: string; tag_basis: string }>(
    "select id, sector_id, review_status, tag_basis from public.series_sector_tags where series_id = $1 order by sector_id",
    [seriesId],
  );
  return rows;
}

async function asRole<T>(role: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

describe("Vault backfill — series tagger", () => {
  it("the migration proposed pending tags for existing series from source and keyword rules", async () => {
    expect(await seriesTags("mpr")).toEqual([
      expect.objectContaining({ sector_id: "financial_services", review_status: "pending" }),
    ]);
    const all = await db.query<{ n: string }>("select count(*) as n from public.series_sector_tags where review_status <> 'pending' and tagged_by_system is not null");
    expect(Number(all.rows[0].n)).toBe(0);
  });

  it("does not apply the NBS source rule to series (GDP is not agriculture)", async () => {
    const tags = await seriesTags("gdp-real-growth-yoy");
    expect(tags.map((t) => t.sector_id)).not.toContain("agriculture");
  });

  it("is not callable by end users or the service role directly", async () => {
    await asRole("authenticated", () => expectSqlError(db.query("select public.apply_series_sector_rules('mpr')")));
    await asRole("service_role", () => expectSqlError(db.query("select public.apply_series_sector_rules('mpr')")));
  });
});

describe("Vault backfill — issuer rule", () => {
  it("proposes the filing company's sector, pending, with the company named in the basis", async () => {
    const id = await issuerDocument(await company("Example Cement Plc", "industrial_goods", "approved"), "Annual report");
    expect((await db.query<{ n: number }>("select public.apply_sector_rules($1) as n", [id])).rows[0].n).toBe(1);
    const { rows } = await db.query<{ sector_id: string; review_status: string; tag_basis: string }>(
      "select sector_id, review_status, tag_basis from public.document_sector_tags where document_id = $1", [id],
    );
    expect(rows).toEqual([{ sector_id: "industrial_goods", review_status: "pending", tag_basis: expect.stringContaining("Example Cement Plc") }]);
  });

  it("ignores a company that is not approved or has no sector", async () => {
    const pending = await issuerDocument(await company("Unreviewed Co", "ict", "pending"));
    const noSector = await issuerDocument(await company("No Sector Co", null, "approved"));
    expect((await db.query<{ n: number }>("select public.apply_sector_rules($1) as n", [pending])).rows[0].n).toBe(0);
    expect((await db.query<{ n: number }>("select public.apply_sector_rules($1) as n", [noSector])).rows[0].n).toBe(0);
  });
});

describe("Vault backfill — staff re-run", () => {
  it("refuses non-staff, is service-role only, and writes an audit row", async () => {
    const outsider = await createUser(db, {});
    await asRole("authenticated", () => expectSqlError(db.query("select public.run_sector_backfill($1)", [analyst])));
    await asRole("service_role", () => expectSqlError(db.query("select public.run_sector_backfill($1)", [outsider])));
    await issuerDocument(await company("Rerun Telecoms Plc", "ict", "approved"));
    const { rows } = await asRole("service_role", () =>
      db.query<{ r: { documents: number; series: number } }>("select public.run_sector_backfill($1) as r", [analyst]),
    );
    expect(rows[0].r.documents).toBeGreaterThanOrEqual(1);
    const audit = await db.query<{ n: string }>(
      "select count(*) as n from public.audit_logs where action = 'vault.sector_backfill' and actor_user_id = $1", [analyst],
    );
    expect(Number(audit.rows[0].n)).toBe(1);
  });

  it("never re-proposes a series sector a reviewer rejected", async () => {
    const [tag] = await seriesTags("crude-oil-production");
    expect(tag.sector_id).toBe("oil_and_gas");
    await db.query("select public.review_series_sector_tag($1, $2, 'rejected', null)", [tag.id, analyst]);
    await asRole("service_role", () => db.query("select public.run_sector_backfill($1)", [analyst]));
    expect((await seriesTags("crude-oil-production")).map((t) => t.review_status)).toEqual(["rejected"]);
  });
});

describe("Series tag review", () => {
  it("approves, then withdraws with a reason, keeping the approval in the audit log", async () => {
    const [tag] = await seriesTags("mpr");
    await db.query("select public.review_series_sector_tag($1, $2, 'approved', null)", [tag.id, analyst2]);
    expect((await expectSqlError(db.query("select public.review_series_sector_tag($1, $2, 'withdrawn', ' ')", [tag.id, analyst]))).message).toMatch(/reason/i);
    await db.query("select public.review_series_sector_tag($1, $2, 'withdrawn', 'Not sector specific')", [tag.id, analyst]);
    const { rows } = await db.query<{ review_status: string; withdrawal_reason: string }>(
      "select review_status, withdrawal_reason from public.series_sector_tags where id = $1", [tag.id],
    );
    expect(rows[0]).toEqual({ review_status: "withdrawn", withdrawal_reason: "Not sector specific" });
    const audit = await db.query<{ approved_by: string }>(
      "select details->>'approved_by' as approved_by from public.audit_logs where action = 'vault.series_tag.withdrawn' and details->>'tag_id' = $1",
      [tag.id],
    );
    expect(audit.rows).toEqual([{ approved_by: analyst2 }]);
    expect((await expectSqlError(db.query("select public.review_series_sector_tag($1, $2, 'approved', null)", [tag.id, analyst]))).code).toBe("23514");
  });

  it("refuses non-staff reviewers and end-user callers", async () => {
    const { rows } = await db.query<{ id: string }>(
      "select id from public.series_sector_tags where review_status = 'pending' limit 1",
    );
    const outsider = await createUser(db, {});
    expect((await expectSqlError(db.query("select public.review_series_sector_tag($1, $2, 'approved', null)", [rows[0].id, outsider]))).code).toBe("42501");
    await asRole("authenticated", () =>
      expectSqlError(db.query("select public.review_series_sector_tag($1, $2, 'approved', null)", [rows[0].id, analyst])),
    );
  });

  it("an approved series tag is not deleted or edited directly", async () => {
    const { rows } = await db.query<{ id: string }>(
      "select id from public.series_sector_tags where review_status = 'pending' limit 1",
    );
    await db.query("select public.review_series_sector_tag($1, $2, 'approved', null)", [rows[0].id, analyst]);
    expect((await expectSqlError(db.query("update public.series_sector_tags set review_status = 'pending' where id = $1", [rows[0].id]))).code).toBe("42501");
    expect((await expectSqlError(db.query("delete from public.series_sector_tags where id = $1", [rows[0].id]))).code).toBe("42501");
  });
});
