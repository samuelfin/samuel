import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createSourceRecord, createTestDatabase, createUser, expectSqlError, sha256 } from "./db";

/**
 * Permanent attack tests for the corporate actions register.
 *
 * These exist to prove that security-critical invariants hold under adversarial
 * input.  They are never deleted when they pass — design §7 and binding rule 12.
 */

let db: PGlite;
let analyst: string;
let financial: string;
let admin: string;
let reader: string;

let testco: string;
let testcoInstrument: string;
let notice: string;
let source: string;
let licenceId: string;

let counter = 0;

beforeAll(async () => {
  db = await createTestDatabase();
  analyst = await createUser(db, { staff: ["analyst"] });
  financial = await createUser(db, { staff: ["financial_analyst"] });
  admin = await createUser(db, { admin: true });
  reader = await createUser(db);

  const { rows } = await db.query<{ id: string }>(
    `insert into public.data_licences (provider_id, product, status, allows_display)
     values ('issuer_ir', 'Issuer-published notices', 'active', true) returning id`,
  );
  licenceId = rows[0].id;
  await db.query("update public.datasets set licence_id = $1, is_active = true where id = 'companies.documents'", [
    licenceId,
  ]);

  const made = await makeCompany("Attack Holdings Plc", "attack-holdings", "ATTACK");
  testco = made.company;
  testcoInstrument = made.instrument;
  await verifyInstrument(testcoInstrument);
  notice = await makeDocument(testco);
  source = await createSourceRecord(db, "companies.documents");
}, 180_000);

type Args = Record<string, unknown>;

async function record(over: Args = {}, actor = financial) {
  const args: Args = {
    actor_user: actor,
    p_instrument_id: testcoInstrument,
    p_action_type: "cash_dividend",
    p_dividend_kind: "final",
    p_period_type: "FY",
    p_period_end: "2025-12-31",
    p_currency: "NGN",
    p_gross_per_share: 1,
    p_wht_rate: null,
    p_net_per_share_reported: null,
    p_subscription_price: null,
    p_ratio_new: null,
    p_ratio_per_existing: null,
    p_dates: null,
    p_document_id: notice,
    p_source_page: 1,
    p_announcement_id: null,
    p_note: null,
    ...over,
  };
  const entries = Object.entries(args);
  const call = entries.map(([k], i) => `${k} => $${i + 1}`).join(", ");
  const { rows } = await db.query<{ id: string }>(
    `select public.record_corporate_action(${call}) as id`,
    entries.map(([k, v]) =>
      k === "p_changed_fields" && Array.isArray(v)
        ? `{${v.join(",")}}`
        : v !== null && typeof v === "object"
          ? JSON.stringify(v)
          : v,
    ),
  );
  return rows[0].id;
}

async function review(id: string, decision: "approved" | "rejected", actor = admin, reason: string | null = null) {
  await db.query("select public.review_corporate_action($1, $2, $3, $4)", [id, actor, decision, reason]);
}

async function withdraw(id: string, reason: string | null = "Withdrawn by attack test", actor = financial) {
  await db.query("select public.withdraw_corporate_action($1, $2, $3)", [id, actor, reason]);
}

async function correct(previous: string, fields: string[] | null, over: Args = {}, reason = "Correction fixture", actor = financial) {
  return record(
    { p_supersedes_id: previous, p_changed_fields: fields, p_correction_reason: reason, ...over },
    actor,
  );
}

async function makeCompany(name: string, slug: string, symbol: string, approve = true) {
  const { rows } = await db.query<{ id: string }>(
    `select public.upsert_company_profile(
       $1, $2, $3, 'listed', null, null, null, null, null, null, null, $4, null
     ) as id`,
    [analyst, name, slug, symbol],
  );
  if (approve) await db.query("select public.review_company($1, $2, 'approved')", [rows[0].id, admin]);
  const inst = await db.query<{ id: string }>(
    "select id from public.instruments where company_id = $1 and asset_class = 'equity'",
    [rows[0].id],
  );
  return { company: rows[0].id, instrument: inst.rows[0].id };
}

async function makeDocument(companyId: string): Promise<string> {
  counter += 1;
  const { rows } = await db.query<{ id: string }>(
    `select public.record_uploaded_document(
       $1, 'companies.documents', 'issuer_ir', 'circular', $2, $3, $4,
       'application/pdf', 4096, 'issuer_document', $5, 'https://issuer.test/notice.pdf'
     ) as id`,
    [analyst, `Attack notice ${counter}`, `atk/notice-${counter}.pdf`, sha256(`atk-notice-${counter}`), companyId],
  );
  await db.query("select public.review_document($1, $2, 'approved')", [rows[0].id, admin]);
  return rows[0].id;
}

async function verifyInstrument(instrument: string, observed?: string | null, retrievedAt?: string) {
  const { rows } = await db.query<{ value: string }>(
    "select value from public.instrument_identifiers where instrument_id = $1 and scheme = 'ngx_symbol' and valid_to is null",
    [instrument],
  );
  await db.query("select public.verify_instrument($1, $2, $3, $4, null, null, $5, null)", [
    instrument,
    financial,
    observed === undefined ? (rows[0]?.value ?? null) : observed,
    "https://ngx.test/directory/fictional",
    retrievedAt ?? `${new Date().toISOString().slice(0, 10)}T00:00:00Z`,
  ]);
}

async function asAnon<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec("set role anon");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

// ---------------------------------------------------------------------------
// 1. Visibility: anon and readers cannot see pending or rejected actions
// ---------------------------------------------------------------------------
describe("visibility attacks", () => {
  let pendingId: string;
  let rejectedId: string;
  let approvedId: string;

  beforeAll(async () => {
    pendingId = await record();
    rejectedId = await record({ p_period_end: "2024-12-31" });
    await review(rejectedId, "rejected", admin, "Bad data");
    approvedId = await record({ p_period_end: "2023-12-31" });
    await review(approvedId, "approved");
  });

  it("anon sees no corporate actions", async () => {
    // The anon role has no SELECT privilege on the table at all — a permission
    // error is a stronger guarantee than an empty result set.
    const e = await expectSqlError(
      asAnon(() => db.query("select id from public.corporate_actions")),
    );
    expect(e.message).toMatch(/permission denied/i);
  });

  it("a signed-in reader does not see a pending action", async () => {
    const { rows } = await asUser(db, reader, () =>
      db.query("select id from public.corporate_actions where id = $1", [pendingId]),
    );
    expect(rows).toHaveLength(0);
  });

  it("a signed-in reader does not see a rejected action", async () => {
    const { rows } = await asUser(db, reader, () =>
      db.query("select id from public.corporate_actions where id = $1", [rejectedId]),
    );
    expect(rows).toHaveLength(0);
  });

  it("a signed-in reader sees an approved action", async () => {
    const { rows } = await asUser(db, reader, () =>
      db.query("select id from public.corporate_actions where id = $1", [approvedId]),
    );
    expect(rows).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// 2. Licence lapse hides actions (is_displayable_source at read time)
// ---------------------------------------------------------------------------
describe("licence lapse attack", () => {
  let actionId: string;

  beforeAll(async () => {
    actionId = await record({ p_period_end: "2022-12-31" });
    await review(actionId, "approved");
  });

  it("an action whose source dataset licence has lapsed stops displaying", async () => {
    const before = await asUser(db, reader, () =>
      db.query("select id from public.corporate_actions where id = $1", [actionId]),
    );
    expect(before.rows).toHaveLength(1);

    await db.query("update public.data_licences set status = 'expired' where id = $1", [licenceId]);

    const after = await asUser(db, reader, () =>
      db.query("select id from public.corporate_actions where id = $1", [actionId]),
    );
    expect(after.rows).toHaveLength(0);

    await db.query("update public.data_licences set status = 'active' where id = $1", [licenceId]);
  });
});

// ---------------------------------------------------------------------------
// 3. Role enforcement: analyst cannot record or review
// ---------------------------------------------------------------------------
describe("role enforcement attacks", () => {
  it("the analyst role cannot record a corporate action", async () => {
    const e = await expectSqlError(record({}, analyst));
    expect(e.message).toMatch(/may not enter/i);
  });

  it("financial_analyst can record", async () => {
    const id = await record({ p_period_end: "2019-12-31" });
    expect(id).toBeTruthy();
  });

  it("platform admin can record", async () => {
    const id = await record({ p_period_end: "2018-12-31" }, admin);
    expect(id).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// 4. Source validation attacks
// ---------------------------------------------------------------------------
describe("source validation attacks", () => {
  it("recording refused against an unapproved document", async () => {
    counter += 1;
    const { rows } = await db.query<{ id: string }>(
      `select public.record_uploaded_document(
         $1, 'companies.documents', 'issuer_ir', 'circular', $2, $3, $4,
         'application/pdf', 4096, 'issuer_document', $5, 'https://issuer.test/unapproved.pdf'
       ) as id`,
      [analyst, `Unapproved notice ${counter}`, `atk/unapproved-${counter}.pdf`, sha256(`unapproved-${counter}`), testco],
    );
    const unapprovedDoc = rows[0].id;
    const e = await expectSqlError(
      record({ p_document_id: unapprovedDoc, p_period_end: "2017-12-31" }),
    );
    expect(e.message).toMatch(/approved/i);
  });

  it("recording refused against a document with no page", async () => {
    const e = await expectSqlError(
      record({ p_source_page: null, p_period_end: "2016-12-31" }),
    );
    expect(e.message).toMatch(/page/i);
  });
});

// ---------------------------------------------------------------------------
// 5. Direct mutation attacks: append-only guarantee
// ---------------------------------------------------------------------------
describe("direct mutation attacks", () => {
  let approvedId: string;

  beforeAll(async () => {
    approvedId = await record({ p_period_end: "2014-12-31" });
    await review(approvedId, "approved");
  });

  it("direct UPDATE on an approved row is refused", async () => {
    const e = await expectSqlError(
      db.query("update public.corporate_actions set gross_per_share = 999 where id = $1", [approvedId]),
    );
    expect(e.message).toMatch(/immutable|cannot|not permitted/i);
  });

  it("direct DELETE on an approved row is refused", async () => {
    const e = await expectSqlError(
      db.query("delete from public.corporate_actions where id = $1", [approvedId]),
    );
    expect(e.message).toMatch(/append-only|cannot|delete/i);
  });

  it("review_status cannot be written through PostgREST (authenticated has no UPDATE privilege)", async () => {
    const e = await expectSqlError(
      asUser(db, reader, () =>
        db.query("update public.corporate_actions set review_status = 'approved' where id = $1", [approvedId]),
      ),
    );
    expect(e.message).toMatch(/permission|denied|privilege/i);
  });

  it("reviewed_by cannot be written through PostgREST", async () => {
    const e = await expectSqlError(
      asUser(db, reader, () =>
        db.query("update public.corporate_actions set reviewed_by = $1 where id = $2", [reader, approvedId]),
      ),
    );
    expect(e.message).toMatch(/permission|denied|privilege/i);
  });

  it("review_self_approved cannot be written through PostgREST", async () => {
    const e = await expectSqlError(
      asUser(db, reader, () =>
        db.query("update public.corporate_actions set review_self_approved = true where id = $1", [approvedId]),
      ),
    );
    expect(e.message).toMatch(/permission|denied|privilege/i);
  });
});

// ---------------------------------------------------------------------------
// 6. Declared-diff attack: hiding a changed figure
// ---------------------------------------------------------------------------
describe("declared-diff attacks", () => {
  let v1: string;

  beforeAll(async () => {
    v1 = await record({ p_period_end: "2013-12-31" });
    await review(v1, "approved");
  });

  it("a v2 whose changed_fields hides a changed gross_per_share is refused", async () => {
    const e = await expectSqlError(
      correct(v1, ["payment_on"], {
        p_gross_per_share: 999,
        p_period_end: "2013-12-31",
        p_dates: { payment: { on: "2026-06-01", precision: "day" } },
      }),
    );
    expect(e.message).toMatch(/changed_fields|declared|undeclared|disagree/i);
  });

  it("a v2 declaring fields it did not change is refused", async () => {
    const e = await expectSqlError(
      correct(v1, ["gross_per_share"], {
        p_period_end: "2013-12-31",
      }),
    );
    expect(e.message).toMatch(/changed_fields|declares|declared|disagree|same/i);
  });
});

// ---------------------------------------------------------------------------
// 7. Cross-company attack: supersede on another company's instrument
// ---------------------------------------------------------------------------
describe("cross-company attacks", () => {
  let otherInstrument: string;
  let v1: string;

  beforeAll(async () => {
    const other = await makeCompany("Other Corp Plc", "other-corp", "OTHER");
    otherInstrument = other.instrument;
    await verifyInstrument(otherInstrument);
    v1 = await record({ p_period_end: "2012-12-31" });
    await review(v1, "approved");
  });

  it("an action cannot supersede one belonging to another company's instrument", async () => {
    const e = await expectSqlError(
      correct(v1, ["gross_per_share"], {
        p_instrument_id: otherInstrument,
        p_gross_per_share: 2,
        p_period_end: "2012-12-31",
      }),
    );
    expect(e.message).toMatch(/instrument|mismatch|different|same/i);
  });
});

// ---------------------------------------------------------------------------
// 8. Text injection attacks
// ---------------------------------------------------------------------------
describe("text injection attacks", () => {
  const controlChars = "Hello\x00World";
  const sqlInjection = "'; DROP TABLE corporate_actions; --";

  it("control characters in note are refused", async () => {
    const e = await expectSqlError(
      record({ p_note: controlChars, p_period_end: "2010-12-31" }),
    );
    expect(e.message).toMatch(/control character|invalid byte sequence|0x00/i);
  });

  it("control characters in withdrawal_reason are refused", async () => {
    const id = await record({ p_period_end: "2009-12-31" });
    await review(id, "approved");
    const e = await expectSqlError(withdraw(id, controlChars));
    expect(e.message).toMatch(/control character|invalid byte sequence|0x00/i);
  });

  it("SQL injection through correction_reason does not execute", async () => {
    const v1 = await record({ p_period_end: "2008-12-31" });
    await review(v1, "approved");
    try {
      await correct(v1, ["gross_per_share"], {
        p_gross_per_share: 2,
        p_period_end: "2008-12-31",
        p_correction_reason: sqlInjection,
      });
    } catch (_) {
      // Expected if the CHECK rejects it
    }
    const { rows } = await db.query<{ n: string }>("select count(*) as n from public.corporate_actions");
    expect(Number(rows[0].n)).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// 9. Numeric boundary attacks
// ---------------------------------------------------------------------------
describe("numeric boundary attacks", () => {
  it("negative gross_per_share is refused", async () => {
    const e = await expectSqlError(
      record({ p_gross_per_share: -1, p_period_end: "2007-12-31" }),
    );
    expect(e.message).toMatch(/greater than zero|positive/i);
  });

  it("zero gross_per_share is refused", async () => {
    const e = await expectSqlError(
      record({ p_gross_per_share: 0, p_period_end: "2006-12-31" }),
    );
    expect(e.message).toMatch(/greater than zero|positive/i);
  });

  it("zero ratio integers are refused", async () => {
    const e = await expectSqlError(
      record({
        p_action_type: "bonus_issue",
        p_dividend_kind: null,
        p_period_type: null,
        p_period_end: null,
        p_currency: null,
        p_gross_per_share: null,
        p_ratio_new: 0,
        p_ratio_per_existing: 1,
      }),
    );
    expect(e.message).toMatch(/positive/i);
  });

  it("negative ratio integers are refused", async () => {
    const e = await expectSqlError(
      record({
        p_action_type: "bonus_issue",
        p_dividend_kind: null,
        p_period_type: null,
        p_period_end: null,
        p_currency: null,
        p_gross_per_share: null,
        p_ratio_new: -1,
        p_ratio_per_existing: 2,
      }),
    );
    expect(e.message).toMatch(/positive/i);
  });

  it("WHT rate below 0 is refused", async () => {
    const e = await expectSqlError(
      record({ p_wht_rate: -0.01, p_period_end: "2005-12-31" }),
    );
    expect(e.message).toMatch(/withholding|fraction|between/i);
  });

  it("WHT rate above 1 is refused", async () => {
    const e = await expectSqlError(
      record({ p_wht_rate: 1.01, p_period_end: "2004-12-31" }),
    );
    expect(e.message).toMatch(/withholding|fraction|between/i);
  });
});

// ---------------------------------------------------------------------------
// 10. Cross-company read through PostgREST embed
// ---------------------------------------------------------------------------
describe("cross-company PostgREST embed attack", () => {
  let otherCo: string;
  let otherInstrument: string;
  let otherAction: string;

  beforeAll(async () => {
    const other = await makeCompany("Secret Corp Plc", "secret-corp", "SECRET");
    otherCo = other.company;
    otherInstrument = other.instrument;
    await verifyInstrument(otherInstrument);
    const otherNotice = await makeDocument(otherCo);
    otherAction = await record({
      p_instrument_id: otherInstrument,
      p_document_id: otherNotice,
      p_period_end: "2003-12-31",
    });
    await review(otherAction, "approved");
  });

  it("a reader querying one company's actions does not see another company's through the instrument join", async () => {
    const { rows } = await asUser(db, reader, () =>
      db.query(
        `select ca.id
         from public.corporate_actions ca
         join public.instruments i on i.id = ca.instrument_id
         where i.company_id = $1`,
        [testco],
      ),
    );
    const ids = rows.map((r) => (r as { id: string }).id);
    expect(ids).not.toContain(otherAction);
  });
});

// ---------------------------------------------------------------------------
// 11. Unverified instrument hides the action
// ---------------------------------------------------------------------------
describe("unverified instrument attack", () => {
  it("an action on an instrument with no verification evidence is hidden from readers", async () => {
    const unverified = await makeCompany("Unverified Corp Plc", "unverified-corp", "UNVER");
    const doc = await makeDocument(unverified.company);
    const id = await record({
      p_instrument_id: unverified.instrument,
      p_document_id: doc,
      p_period_end: "2002-12-31",
    });
    await review(id, "approved");

    const { rows } = await asUser(db, reader, () =>
      db.query("select id from public.corporate_actions where id = $1", [id]),
    );
    expect(rows).toHaveLength(0);
  });
});
