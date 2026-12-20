import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createSourceRecord, createTestDatabase, createUser, expectSqlError } from "./db";

// Attack tests: who checked a statement is a provenance record. Readers must not
// write or rewrite it, and it must not reveal statements they cannot see.
let db: PGlite;
let reader: string;
let admin: string;
let statementId: string;

beforeAll(async () => {
  db = await createTestDatabase();
  reader = await createUser(db);
  admin = await createUser(db, { admin: true });
  const company = await db.query<{ id: string }>(
    "insert into public.companies (name, slug) values ('Verify Plc', 'verify-plc') returning id",
  );
  const source = await createSourceRecord(db, "companies.financials");
  const statement = await db.query<{ id: string }>(
    "insert into public.financial_statements (company_id, statement_type, period_type, period_start, period_end, audited, source_record_id) values ($1, 'income', 'FY', '2025-01-01', '2025-12-31', true, $2) returning id",
    [company.rows[0].id, source],
  );
  statementId = statement.rows[0].id;
  await db.query(
    "insert into public.statement_verifications (statement_id, verifier_kind, agent_name, instructed_by, note) values ($1, 'ai_agent', 'Claude (AI agent)', $2, 'Checked against the page')",
    [statementId, admin],
  );
}, 180_000);

describe("statement verifications", () => {
  it("a signed-in reader cannot record a verification", async () => {
    const error = await asUser(db, reader, () =>
      expectSqlError(
        db.query("insert into public.statement_verifications (statement_id, verifier_kind) values ($1, 'person')", [statementId]),
      ),
    );
    expect(error.code).toBe("42501");
  });

  it("a recorded verification cannot be changed or deleted, even by the server", async () => {
    const update = await expectSqlError(
      db.query("update public.statement_verifications set verifier_kind = 'person' where statement_id = $1", [statementId]),
    );
    expect(update.message).toMatch(/append-only/);
    const remove = await expectSqlError(db.query("delete from public.statement_verifications where statement_id = $1", [statementId]));
    expect(remove.message).toMatch(/append-only/);
  });

  it("an AI-agent verification must name the agent", async () => {
    await expectSqlError(
      db.query("insert into public.statement_verifications (statement_id, verifier_kind) values ($1, 'ai_agent')", [statementId]),
    );
  });

  it("does not reveal a verification for a statement the reader cannot see", async () => {
    const asReader = await asUser(db, reader, () =>
      db.query("select id from public.statement_verifications where statement_id = $1", [statementId]),
    );
    expect(asReader.rows).toHaveLength(0);
    const asAdmin = await asUser(db, admin, () =>
      db.query("select id from public.statement_verifications where statement_id = $1", [statementId]),
    );
    expect(asAdmin.rows).toHaveLength(1);
  });
});
