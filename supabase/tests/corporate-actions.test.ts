import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createSourceRecord, createTestDatabase, createUser, expectSqlError, sha256 } from "./db";

/**
 * The register of dividends and corporate actions: its shape, and who may read it.
 *
 * A row here is a published claim about a company's shareholders' entitlements,
 * so two things are held by the database rather than by convention: the row is
 * the right shape for what it says it is (a dividend has a kind and a period, a
 * split has a ratio and no money), and a reader sees it only while the identity
 * it is keyed on has been checked by a person and the licence under every source
 * it rests on still holds.
 *
 * Rows are inserted directly as the privileged role, which is how the other
 * schema tests exercise their CHECKs: the recording function arrives in 3e.2.
 * Every fixture is fictional; none of these figures describes a real company.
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

beforeAll(async () => {
  db = await createTestDatabase();
  analyst = await createUser(db, { staff: ["analyst"] });
  financial = await createUser(db, { staff: ["financial_analyst"] });
  admin = await createUser(db, { admin: true });
  reader = await createUser(db);

  // The terms under which an issuer's own documents may be shown, as the
  // financial tests record them.
  const { rows } = await db.query<{ id: string }>(
    `insert into public.data_licences (provider_id, product, status, allows_display)
     values ('issuer_ir', 'Issuer-published notices', 'active', true) returning id`,
  );
  licenceId = rows[0].id;
  await db.query("update public.datasets set licence_id = $1, is_active = true where id = 'companies.documents'", [
    licenceId,
  ]);

  const made = await makeCompany("Testco Holdings Plc", "testco-holdings", "TESTCO");
  testco = made.company;
  testcoInstrument = made.instrument;
  await verifyInstrument(testcoInstrument);
  notice = await makeDocument(testco);
  source = await createSourceRecord(db, "companies.documents");
}, 180_000);

afterEach(async () => {
  await db.query("rollback").catch(() => undefined);
});

let counter = 0;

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
    [analyst, `Dividend notice ${counter}`, `div/notice-${counter}.pdf`, sha256(`notice-${counter}`), companyId],
  );
  await db.query("select public.review_document($1, $2, 'approved')", [rows[0].id, admin]);
  return rows[0].id;
}

/**
 * A person checks the instrument: they name the ticker they read (the live one,
 * unless a test says otherwise) on a page retrieved today, which is never before
 * a symbol opened today.
 */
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

type Cols = Record<string, unknown>;

/** A valid cash dividend, with whatever the test wants changed. A null removes a default. */
function dividend(over: Cols = {}): Cols {
  const id = randomUUID();
  return {
    id,
    root_action_id: id,
    instrument_id: testcoInstrument,
    action_type: "cash_dividend",
    dividend_kind: "final",
    period_type: "FY",
    period_end: "2025-12-31",
    currency: "NGN",
    gross_per_share: 1,
    document_id: notice,
    source_page: 1,
    source_record_id: source,
    ...over,
  };
}

/** A valid ratio action (bonus, split, ...), with no money and no period. */
function ratio(type: string, over: Cols = {}): Cols {
  return dividend({
    action_type: type,
    dividend_kind: null,
    period_type: null,
    period_end: null,
    currency: null,
    gross_per_share: null,
    ratio_new: 1,
    ratio_per_existing: 2,
    ...over,
  });
}

async function insert(cols: Cols): Promise<string> {
  const entries = Object.entries(cols).filter(([, v]) => v !== undefined);
  const names = entries.map(([k]) => k).join(", ");
  const marks = entries.map((_, i) => `$${i + 1}`).join(", ");
  const { rows } = await db.query<{ id: string }>(
    `insert into public.corporate_actions (${names}) values (${marks}) returning id`,
    entries.map(([, v]) => v),
  );
  return rows[0].id;
}

/**
 * The row must be refused by the named constraint, not merely by some CHECK: a
 * clause deleted from one constraint must not be covered for by another.
 */
async function refuses(cols: Cols, constraint: string) {
  const e = await expectSqlError(insert(cols));
  expect(e.code).toBe("23514");
  expect(e.message).toContain(`"corporate_actions_${constraint}"`);
  return e;
}

describe("corporate_actions shape", () => {
  it("accepts a valid cash dividend and a valid bonus issue", async () => {
    await db.query("begin");
    await insert(dividend());
    await insert(ratio("bonus_issue"));
    await db.query("rollback");
  });

  it("requires a dividend_kind for a cash dividend and refuses one elsewhere", async () => {
    await refuses(dividend({ dividend_kind: null }), "kind_check");
    await refuses(ratio("share_split", { dividend_kind: "final" }), "kind_check");
    await refuses(dividend({ dividend_kind: "quarterly" }), "dividend_kind_check");
  });

  it("requires both ratio integers for bonus, rights, split and consolidation", async () => {
    for (const type of ["bonus_issue", "rights_issue", "share_split", "share_consolidation"]) {
      await refuses(ratio(type, { ratio_new: null }), "ratio_check");
      await refuses(ratio(type, { ratio_per_existing: null }), "ratio_check");
    }
  });

  it("refuses a ratio on a cash dividend", async () => {
    await refuses(dividend({ ratio_new: 1, ratio_per_existing: 4 }), "ratio_check");
  });

  it("refuses zero or negative ratio integers", async () => {
    await refuses(ratio("bonus_issue", { ratio_new: 0 }), "ratio_new_check");
    await refuses(ratio("bonus_issue", { ratio_per_existing: -1 }), "ratio_per_existing_check");
  });

  it("requires a period_end for a cash dividend and allows none for a split", async () => {
    // Both period columns null, so only the dividend-needs-a-period clause can
    // fire: the pair check is satisfied.
    await refuses(dividend({ period_type: null, period_end: null }), "period_check");
    await refuses(ratio("share_split", { period_type: "FY", period_end: "2025-12-31" }), "period_check");
    await db.query("begin");
    await insert(ratio("share_split"));
    await db.query("rollback");
  });

  it("refuses a period type without its period end, and the reverse, on an action that may carry one", async () => {
    await refuses(ratio("bonus_issue", { period_type: "FY" }), "period_pair_check");
    await refuses(ratio("bonus_issue", { period_end: "2025-12-31" }), "period_pair_check");
  });

  it("uses the period vocabulary financial_statements already has", async () => {
    await db.query("begin");
    for (const p of ["FY", "H1", "Q1", "Q2", "Q3", "Q4", "9M"]) {
      await insert(dividend({ period_type: p }));
    }
    await db.query("rollback");
    await refuses(dividend({ period_type: "HY" }), "period_type_check");
    await refuses(dividend({ period_type: "H2" }), "period_type_check");
  });

  it("refuses a date without its precision, and a precision without its date", async () => {
    const pairs = [
      "declared",
      "qualification",
      "closure",
      "agm",
      "payment",
      "rights_open",
      "rights_close",
    ];
    for (const p of pairs) {
      await refuses(dividend({ [`${p}_on`]: "2026-03-01" }), `${p}_pair_check`);
      await refuses(dividend({ [`${p}_precision`]: "day" }), `${p}_pair_check`);
    }
    await db.query("begin");
    await insert(dividend({ declared_on: "2026-03-01", declared_precision: "day" }));
    await db.query("rollback");
  });

  it("accepts only day, month or year as a precision", async () => {
    await db.query("begin");
    for (const p of ["day", "month", "year"]) {
      await insert(dividend({ payment_on: "2026-03-01", payment_precision: p }));
    }
    await db.query("rollback");
    await refuses(dividend({ payment_on: "2026-03-01", payment_precision: "week" }), "payment_precision_check");
  });

  it("refuses a row citing neither a document nor an announcement", async () => {
    await refuses(dividend({ document_id: null, source_page: null }), "source_check");
  });

  it("refuses a cited document with no source_page", async () => {
    await refuses(dividend({ source_page: null }), "page_check");
    await refuses(dividend({ source_page: 0 }), "source_page_check");
  });

  it("refuses a gross_per_share of zero or less", async () => {
    await refuses(dividend({ gross_per_share: 0 }), "gross_per_share_check");
    await refuses(dividend({ gross_per_share: -1 }), "gross_per_share_check");
  });

  it("refuses a wht_rate below 0 or above 1", async () => {
    await refuses(dividend({ wht_rate: -0.01 }), "wht_rate_check");
    await refuses(dividend({ wht_rate: 1.01 }), "wht_rate_check");
    await db.query("begin");
    await insert(dividend({ wht_rate: 0 }));
    await insert(dividend({ wht_rate: 1 }));
    await db.query("rollback");
  });

  it("refuses a subscription_price on anything but a rights issue", async () => {
    await refuses(dividend({ subscription_price: 1 }), "subscription_check");
    await refuses(ratio("bonus_issue", { subscription_price: 1, currency: "NGN" }), "subscription_check");
    await db.query("begin");
    await insert(ratio("rights_issue", { subscription_price: 1, currency: "NGN" }));
    await db.query("rollback");
  });

  it("refuses a review_status outside the five it admits", async () => {
    await db.query("begin");
    for (const s of ["pending", "approved", "rejected", "superseded", "withdrawn"]) {
      await insert(dividend({ review_status: s }));
    }
    await db.query("rollback");
    await refuses(dividend({ review_status: "published" }), "review_status_check");
  });

  it("refuses control characters and over-long text in the free-text columns", async () => {
    await refuses(dividend({ note: "bad\u0007note" }), "note_check");
    await refuses(dividend({ withdrawal_reason: "x" }), "withdrawal_reason_check");
    await refuses(dividend({ correction_reason: "y".repeat(501) }), "correction_reason_check");
  });
});

describe("corporate_actions visibility", () => {
  async function idsSeenBy(user: string): Promise<string[]> {
    return asUser(db, user, async () => {
      const { rows } = await db.query<{ id: string }>("select id from public.corporate_actions");
      return rows.map((r) => r.id);
    });
  }

  it("a signed-in reader sees an approved action", async () => {
    await db.query("begin");
    const id = await insert(dividend({ review_status: "approved" }));
    expect(await idsSeenBy(reader)).toContain(id);
    await db.query("rollback");
  });

  it("a withdrawn action stays visible to a reader", async () => {
    await db.query("begin");
    const id = await insert(dividend({ review_status: "withdrawn" }));
    expect(await idsSeenBy(reader)).toContain(id);
    await db.query("rollback");
  });

  it("a signed-in reader does not see a pending, rejected or superseded action", async () => {
    await db.query("begin");
    const ids = [] as string[];
    for (const s of ["pending", "rejected", "superseded"]) ids.push(await insert(dividend({ review_status: s })));
    const seen = await idsSeenBy(reader);
    for (const id of ids) expect(seen).not.toContain(id);
    await db.query("rollback");
  });

  it("the figures desk and an administrator see the queue", async () => {
    await db.query("begin");
    const id = await insert(dividend());
    expect(await idsSeenBy(financial)).toContain(id);
    expect(await idsSeenBy(admin)).toContain(id);
    await db.query("rollback");
  });

  it("anon sees nothing, and cannot even select", async () => {
    await db.query("begin");
    await insert(dividend({ review_status: "approved" }));
    await db.exec("set role anon");
    try {
      const e = await expectSqlError(db.query("select id from public.corporate_actions"));
      expect(e.code).toBe("42501");
    } finally {
      // The failed select aborted the transaction; leave it before resetting.
      await db.query("rollback");
      await db.exec("reset role");
    }
  });

  // The two clauses are isolated from each other: review_company cascades an
  // approval to the instrument, so a test that only unapproves the company
  // would pass on either clause alone. The instrument's status is set directly,
  // as the privileged role, to pull them apart.
  it("a reader does not see an approved action whose instrument is not approved, though its company is", async () => {
    await db.query("begin");
    const other = await makeCompany("Approved Issuer Plc", "approved-issuer", "APPR");
    await verifyInstrument(other.instrument);
    const id = await insert(dividend({ instrument_id: other.instrument, review_status: "approved" }));
    expect(await idsSeenBy(reader)).toContain(id);
    await db.query("update public.instruments set review_status = 'pending' where id = $1", [other.instrument]);
    expect(await idsSeenBy(reader)).not.toContain(id);
    await db.query("rollback");
  });

  it("a reader does not see an approved action whose company is not approved, though its instrument is", async () => {
    await db.query("begin");
    // Never approved, so its instrument is pending; approve the instrument alone.
    const other = await makeCompany("Pending Issuer Plc", "pending-issuer", "PEND", false);
    await db.query("update public.instruments set review_status = 'approved' where id = $1", [other.instrument]);
    await verifyInstrument(other.instrument);
    const id = await insert(dividend({ instrument_id: other.instrument, review_status: "approved" }));
    const { rows } = await db.query<{ review_status: string }>(
      "select review_status from public.instruments where id = $1",
      [other.instrument],
    );
    expect(rows[0].review_status).toBe("approved");
    expect(await idsSeenBy(reader)).not.toContain(id);
    await db.query("select public.review_company($1, $2, 'approved')", [other.company, admin]);
    expect(await idsSeenBy(reader)).toContain(id);
    await db.query("rollback");
  });

  it("a reader does not see an approved action whose instrument carries no verification evidence", async () => {
    await db.query("begin");
    // Approved with its company by review_company, and never checked by anyone.
    const other = await makeCompany("Unverified Issuer Plc", "unverified-issuer", "UNVF");
    const id = await insert(dividend({ instrument_id: other.instrument, review_status: "approved" }));
    expect(await idsSeenBy(reader)).not.toContain(id);
    await verifyInstrument(other.instrument);
    expect(await idsSeenBy(reader)).toContain(id);
    await db.query("rollback");
  });

  it("a reader stops seeing an action when its source dataset's licence lapses", async () => {
    await db.query("begin");
    const id = await insert(dividend({ review_status: "approved" }));
    expect(await idsSeenBy(reader)).toContain(id);
    await db.query("update public.data_licences set status = 'expired' where id = $1", [licenceId]);
    expect(await idsSeenBy(reader)).not.toContain(id);
    await db.query("rollback");
  });

  it("the published predicate is false for an action whose source is not displayable", async () => {
    await db.query("begin");
    const id = await insert(dividend({ review_status: "approved" }));
    const { rows } = await db.query<{ p: boolean }>("select public.corporate_action_is_published($1) as p", [id]);
    expect(rows[0].p).toBe(true);
    await db.query("update public.datasets set is_active = false where id = 'companies.documents'");
    const after = await db.query<{ p: boolean }>("select public.corporate_action_is_published($1) as p", [id]);
    expect(after.rows[0].p).toBe(false);
    await db.query("rollback");
  });
});

/**
 * Recording an action. The function writes a pending row and nothing else: it
 * never approves, and it never accepts the provenance it is going to carry.
 */
describe("record_corporate_action", () => {
  type Args = Record<string, unknown>;

  /** Named arguments, so a test names only what it changes. */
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
      entries.map(([, v]) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v)),
    );
    return rows[0].id;
  }

  async function rowOf(id: string) {
    const { rows } = await db.query<Record<string, unknown>>("select * from public.corporate_actions where id = $1", [id]);
    return rows[0];
  }

  async function refusedRecord(over: Args, code: string, message: string, actor = financial) {
    const e = await expectSqlError(record(over, actor));
    expect(e.code).toBe(code);
    expect(e.message).toContain(message);
  }

  async function publishedAnnouncement(documentId: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `select public.publish_announcement($1, $2, 'corporate_action', 'Fictional dividend notice',
         now() - interval '1 hour', null, false, null, null, null) as id`,
      [analyst, documentId],
    );
    return rows[0].id;
  }

  it("writes a pending row and returns its id", async () => {
    await db.query("begin");
    const id = await record();
    const row = await rowOf(id);
    expect(row.review_status).toBe("pending");
    expect(row.action_type).toBe("cash_dividend");
    expect(row.instrument_id).toBe(testcoInstrument);
    expect(row.document_id).toBe(notice);
    await db.query("rollback");
  });

  it("sets version 1 and root_action_id to the row's own id", async () => {
    await db.query("begin");
    const row = await rowOf(await record());
    expect(row.version).toBe(1);
    expect(row.supersedes_id).toBeNull();
    expect(row.root_action_id).toBe(row.id);
    await db.query("rollback");
  });

  it("refuses an actor who may not enter figures (role: analyst)", async () => {
    await refusedRecord({}, "42501", "may not enter", analyst);
    await refusedRecord({}, "42501", "may not enter", reader);
  });

  it("accepts a platform admin and a financial_analyst", async () => {
    await db.query("begin");
    await record({}, admin);
    await record({}, financial);
    await db.query("rollback");
  });

  it("derives source_record_id from the cited document, ignoring any caller value", async () => {
    await db.query("begin");
    const other = await makeDocument(testco);
    const expected = await db.query<{ id: string }>(
      "select id from public.source_records where document_id = $1 order by retrieved_at, id limit 1",
      [other],
    );
    expect(expected.rows).toHaveLength(1);
    // The function has no parameter to carry a source record, so a caller cannot name one.
    const e = await expectSqlError(record({ p_source_record_id: source }));
    expect(e.message).toMatch(/p_source_record_id/);
    await db.query("rollback");
    await db.query("begin");
    const other2 = await makeDocument(testco);
    const expected2 = await db.query<{ id: string }>(
      "select id from public.source_records where document_id = $1 order by retrieved_at, id limit 1",
      [other2],
    );
    const row = await rowOf(await record({ p_document_id: other2 }));
    expect(row.source_record_id).toBe(expected2.rows[0].id);
    expect(row.source_record_id).not.toBe(source);
    await db.query("rollback");
  });

  it("refuses an unapproved document", async () => {
    await db.query("begin");
    const { rows } = await db.query<{ id: string }>(
      `select public.record_uploaded_document(
         $1, 'companies.documents', 'issuer_ir', 'circular', 'Unreviewed notice', 'div/unreviewed.pdf', $2,
         'application/pdf', 4096, 'issuer_document', $3, 'https://issuer.test/unreviewed.pdf'
       ) as id`,
      [analyst, sha256("unreviewed"), testco],
    );
    await refusedRecord({ p_document_id: rows[0].id }, "23514", "approved document");
    await db.query("rollback");
  });

  it("refuses a document whose licence_class is unverified", async () => {
    await db.query("begin");
    const doc = await makeDocument(testco);
    await db.query("update public.documents set licence_class = 'unverified' where id = $1", [doc]);
    await refusedRecord({ p_document_id: doc }, "23514", "licence is unverified");
    await db.query("rollback");
  });

  it("refuses an unpublished announcement", async () => {
    await db.query("begin");
    const ann = await publishedAnnouncement(await makeDocument(testco));
    await db.query("select public.withdraw_announcement($1, $2, 'Published in error')", [ann, analyst]);
    await refusedRecord({ p_announcement_id: ann }, "23514", "published announcement");
    await db.query("rollback");
  });

  it("accepts a published announcement, and one that cites no document takes the announcement's source", async () => {
    await db.query("begin");
    const doc = await makeDocument(testco);
    const ann = await publishedAnnouncement(doc);
    const annSource = await db.query<{ source_record_id: string }>(
      "select source_record_id from public.announcements where id = $1",
      [ann],
    );
    const row = await rowOf(await record({ p_document_id: null, p_source_page: null, p_announcement_id: ann }));
    expect(row.announcement_id).toBe(ann);
    expect(row.source_record_id).toBe(annSource.rows[0].source_record_id);
    await db.query("rollback");
  });

  it("refuses a record that cites neither a document nor an announcement", async () => {
    await refusedRecord({ p_document_id: null, p_source_page: null }, "23514", "cite a document or an announcement");
  });

  it("refuses a document that has no provenance record", async () => {
    await db.query("begin");
    const doc = await makeDocument(testco);
    await db.query("delete from public.source_records where document_id = $1", [doc]);
    await refusedRecord({ p_document_id: doc }, "23503", "no provenance record");
    await db.query("rollback");
  });

  it("refuses an instrument that does not exist", async () => {
    await refusedRecord({ p_instrument_id: randomUUID() }, "23503", "No such instrument");
  });

  it("writes an audit_logs row naming the action, root, company and version", async () => {
    await db.query("begin");
    const id = await record();
    const { rows } = await db.query<{ actor_user_id: string; details: Record<string, unknown> }>(
      "select actor_user_id, details from public.audit_logs where action = 'corporate_action.recorded' and details ->> 'corporate_action_id' = $1",
      [id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_user_id).toBe(financial);
    expect(rows[0].details).toMatchObject({
      corporate_action_id: id,
      root_action_id: id,
      company_id: testco,
      version: 1,
      action_type: "cash_dividend",
    });
    await db.query("rollback");
  });

  it("records recorded_by and leaves review_status pending", async () => {
    await db.query("begin");
    const row = await rowOf(await record({}, admin));
    expect(row.recorded_by).toBe(admin);
    expect(row.review_status).toBe("pending");
    expect(row.reviewed_by).toBeNull();
    expect(row.reviewed_at).toBeNull();
    await db.query("rollback");
  });

  it("raises 'not implemented' for a supersede, leaving no half-path for 3e.3", async () => {
    await db.query("begin");
    const first = await record();
    await refusedRecord({ p_supersedes_id: first }, "0A000", "not implemented");
    await db.query("rollback");
  });

  it("parses p_dates into the date and precision columns, and leaves absent keys null", async () => {
    await db.query("begin");
    const row = await rowOf(
      await record({
        p_dates: {
          declared: { on: "2026-03-01", precision: "month" },
          payment: { on: "2026-04-15", precision: "day" },
        },
      }),
    );
    expect(String(row.declared_on)).toContain("2026");
    expect(row.declared_precision).toBe("month");
    expect(row.payment_precision).toBe("day");
    expect(row.qualification_on).toBeNull();
    expect(row.qualification_precision).toBeNull();
    expect(row.rights_close_on).toBeNull();
    await db.query("rollback");
  });

  it("refuses a malformed date entry rather than dropping it", async () => {
    const bad: Array<[Args, string]> = [
      [{ p_dates: { payment: { on: "2026-04-15" } } }, "precision"],
      [{ p_dates: { payment: { on: "2026-04-15", precision: "week" } } }, "precision"],
      [{ p_dates: { payment: { on: "15 April", precision: "day" } } }, "not a date"],
      [{ p_dates: { payment: { on: "2026-02-30", precision: "day" } } }, "not a date"],
      [{ p_dates: { payment: "2026-04-15" } }, "must be an object"],
      [{ p_dates: { paymnet: { on: "2026-04-15", precision: "day" } } }, "Unknown date"],
      [{ p_dates: ["2026-04-15"] }, "p_dates must be"],
    ];
    for (const [over, fragment] of bad) {
      await db.query("begin");
      await refusedRecord(over, "23514", fragment);
      await db.query("rollback");
    }
  });

  it("maps each of the seven date names to its own column pair, with the exact date and precision", async () => {
    await db.query("begin");
    const id = await record({
      p_dates: {
        declared: { on: "2026-01-11", precision: "day" },
        qualification: { on: "2026-02-12", precision: "month" },
        closure: { on: "2026-03-13", precision: "year" },
        agm: { on: "2026-04-14", precision: "day" },
        payment: { on: "2026-05-15", precision: "month" },
        rights_open: { on: "2026-06-16", precision: "year" },
        rights_close: { on: "2026-07-17", precision: "day" },
      },
    });
    const { rows } = await db.query<Record<string, string>>(
      `select declared_on::text as declared_on, declared_precision,
              qualification_on::text as qualification_on, qualification_precision,
              closure_on::text as closure_on, closure_precision,
              agm_on::text as agm_on, agm_precision,
              payment_on::text as payment_on, payment_precision,
              rights_open_on::text as rights_open_on, rights_open_precision,
              rights_close_on::text as rights_close_on, rights_close_precision
         from public.corporate_actions where id = $1`,
      [id],
    );
    expect(rows[0]).toEqual({
      declared_on: "2026-01-11",
      declared_precision: "day",
      qualification_on: "2026-02-12",
      qualification_precision: "month",
      closure_on: "2026-03-13",
      closure_precision: "year",
      agm_on: "2026-04-14",
      agm_precision: "day",
      payment_on: "2026-05-15",
      payment_precision: "month",
      rights_open_on: "2026-06-16",
      rights_open_precision: "year",
      rights_close_on: "2026-07-17",
      rights_close_precision: "day",
    });
    await db.query("rollback");
  });

  it("derives the earliest of a document's source records, not the latest", async () => {
    await db.query("begin");
    const doc = await makeDocument(testco);
    const earlier = await db.query<{ id: string }>(
      `insert into public.source_records (dataset_id, document_id, retrieved_at, content_sha256, source_uri)
       values ('companies.documents', $1, now() - interval '2 days', $2, 'https://issuer.test/earlier') returning id`,
      [doc, sha256("earlier-record")],
    );
    await db.query(
      `insert into public.source_records (dataset_id, document_id, retrieved_at, content_sha256, source_uri)
       values ('companies.documents', $1, now() + interval '2 days', $2, 'https://issuer.test/later')`,
      [doc, sha256("later-record")],
    );
    const count = await db.query<{ n: number }>(
      "select count(*)::int as n from public.source_records where document_id = $1",
      [doc],
    );
    expect(count.rows[0].n).toBe(3);
    const row = await rowOf(await record({ p_document_id: doc }));
    expect(row.source_record_id).toBe(earlier.rows[0].id);
    await db.query("rollback");
  });

  it("says plainly when a cited document or announcement does not exist", async () => {
    await refusedRecord({ p_document_id: randomUUID() }, "23503", "No such document");
    await refusedRecord({ p_document_id: null, p_source_page: null, p_announcement_id: randomUUID() }, "23503", "No such announcement");
  });

  it("names the problem in a sentence, before the table's CHECKs would, for each reachable shape error", async () => {
    const split = { p_action_type: "share_split", p_dividend_kind: null, p_period_type: null, p_period_end: null, p_currency: null, p_gross_per_share: null, p_ratio_new: 1, p_ratio_per_existing: 2 };
    const cases: Array<[Args, string]> = [
      [{ p_action_type: "stock_swap" }, "Unknown action type"],
      [{ p_dividend_kind: null }, "needs a dividend kind"],
      [{ p_dividend_kind: "quarterly" }, "dividend kind must be"],
      [{ ...split, p_dividend_kind: "final" }, "Only a cash dividend has a dividend kind"],
      [{ p_period_type: "FY", p_period_end: null }, "needs both its type and its end date"],
      [{ p_period_type: "XX" }, "period type must be"],
      [{ p_period_type: null, p_period_end: null }, "needs the period it relates to"],
      [{ ...split, p_period_type: "FY", p_period_end: "2025-12-31" }, "does not relate to a period"],
      [{ ...split, p_ratio_per_existing: null }, "needs both ratio numbers"],
      [{ ...split, p_ratio_new: 0 }, "must be positive"],
      [{ p_ratio_new: 1, p_ratio_per_existing: 4 }, "carries no ratio"],
      [{ ...split, p_gross_per_share: 1, p_currency: "NGN" }, "carries no dividend money"],
      [{ p_subscription_price: 5 }, "belongs to a rights issue"],
      [{ p_gross_per_share: 0 }, "greater than zero"],
      [{ p_wht_rate: 1.5 }, "fraction between 0 and 1"],
      [{ p_currency: null }, "needs a currency"],
      [{ p_currency: "ng" }, "three-letter"],
      [{ p_source_page: null }, "page"],
      [{ p_source_page: 0 }, "page"],
      [{ p_note: "x" }, "note must be"],
    ];
    for (const [over, fragment] of cases) {
      await db.query("begin");
      const e = await expectSqlError(record(over));
      expect(e.code, fragment).toBe("23514");
      expect(e.message, fragment).toContain(fragment);
      expect(e.message, fragment).not.toContain("violates check constraint");
      await db.query("rollback");
    }
  });

  it("records the document, announcement, source record and period in the audit entry", async () => {
    await db.query("begin");
    const id = await record();
    const src = await rowOf(id);
    const { rows } = await db.query<{ details: Record<string, unknown> }>(
      "select details from public.audit_logs where action = 'corporate_action.recorded' and details ->> 'corporate_action_id' = $1",
      [id],
    );
    expect(rows[0].details).toMatchObject({
      instrument_id: testcoInstrument,
      document_id: notice,
      announcement_id: null,
      source_record_id: src.source_record_id,
      period_type: "FY",
      period_end: "2025-12-31",
    });
    await db.query("rollback");
  });
});

/**
 * The finding's own exploit path. An analyst may change a ticker but never verify
 * one; the verification must not survive the change, and the gate must read the
 * column the constraints actually pin.
 */
describe("a published action follows its instrument's verification", () => {
  async function idsSeenBy(user: string): Promise<string[]> {
    return asUser(db, user, async () => {
      const { rows } = await db.query<{ id: string }>("select id from public.corporate_actions");
      return rows.map((r) => r.id);
    });
  }

  it("stops being visible when an analyst changes the instrument's symbol", async () => {
    await db.query("begin");
    const other = await makeCompany("Moving Ticker Plc", "moving-ticker", "MOVE");
    await verifyInstrument(other.instrument);
    const id = await insert(dividend({ instrument_id: other.instrument, review_status: "approved" }));
    expect(await idsSeenBy(reader)).toContain(id);

    await db.query(
      `select public.upsert_company_profile(
         $1, 'Moving Ticker Plc', 'moving-ticker', 'listed', $2, null, null, null, null, null, null, 'MOVED', 'Fictional ticker change'
       )`,
      [analyst, other.company],
    );

    expect(await idsSeenBy(reader)).not.toContain(id);
    const { rows } = await db.query<{ p: boolean }>("select public.corporate_action_is_published($1) as p", [id]);
    expect(rows[0].p).toBe(false);
    await db.query("rollback");
  });

  it("does not publish a row carrying retrieval evidence but no verification", async () => {
    await db.query("begin");
    const other = await makeCompany("Half Verified Plc", "half-verified", "HALF");
    // The shape instruments_verified_needs_evidence permits: it keys off verified_at.
    await db.query(
      "update public.instruments set verified_retrieved_at = now(), verified_against_uri = 'https://ngx.test/x' where id = $1",
      [other.instrument],
    );
    const id = await insert(dividend({ instrument_id: other.instrument, review_status: "approved" }));
    const { rows } = await db.query<{ p: boolean }>("select public.corporate_action_is_published($1) as p", [id]);
    expect(rows[0].p).toBe(false);
    expect(await idsSeenBy(reader)).not.toContain(id);
    await db.query("rollback");
  });
});

/**
 * The gate is evidence-relative: an instrument publishes only while the symbol its
 * verification names is still the live one. These tests write the verification
 * columns directly, as the privileged role, to stand in for a verification that
 * committed AFTER a symbol change. Clearing the evidence on a change cannot hide
 * the gate's own clause from them. (PGlite runs one connection, so two
 * overlapping transactions cannot be expressed; this reproduces the state the
 * overlap leaves behind, not the overlap.)
 */
describe("a published action follows the ticker its verification names", () => {
  async function idsSeenBy(user: string): Promise<string[]> {
    return asUser(db, user, async () => {
      const { rows } = await db.query<{ id: string }>("select id from public.corporate_actions");
      return rows.map((r) => r.id);
    });
  }
  async function published(id: string): Promise<boolean> {
    const { rows } = await db.query<{ p: boolean }>("select public.corporate_action_is_published($1) as p", [id]);
    return rows[0].p;
  }
  async function change(company: string, name: string, slug: string, symbol: string) {
    await db.query(
      `select public.upsert_company_profile(
         $1, $2, $3, 'listed', $4, null, null, null, null, null, null, $5, 'Fictional ticker change'
       )`,
      [analyst, name, slug, company, symbol],
    );
  }
  /** What a verification that committed late leaves behind: evidence naming `symbol`. */
  async function lateVerification(instrument: string, symbol: string | null) {
    await db.query(
      `update public.instruments
          set verified_by = $2, verified_at = now(), verification_self_approved = false,
              verified_retrieved_at = '2026-11-30T10:00:00Z', verified_against_uri = 'https://ngx.test/directory/stale',
              verified_symbol = $3
        where id = $1`,
      [instrument, financial, symbol],
    );
  }

  it("is visible while the verified symbol is the live one, and not once the live symbol is replaced", async () => {
    await db.query("begin");
    const other = await makeCompany("Naming Plc", "naming", "NAME");
    await verifyInstrument(other.instrument);
    const id = await insert(dividend({ instrument_id: other.instrument, review_status: "approved" }));
    expect(await published(id)).toBe(true);

    await change(other.company, "Naming Plc", "naming", "NAMED");
    // The in-flight verification commits now, naming the ticker that was just closed.
    await lateVerification(other.instrument, "NAME");

    const { rows } = await db.query<{ verified_at: string | null }>("select verified_at from public.instruments where id = $1", [other.instrument]);
    expect(rows[0].verified_at).not.toBeNull();
    expect(await published(id)).toBe(false);
    expect(await idsSeenBy(reader)).not.toContain(id);
    await db.query("rollback");
  });

  it("stays hidden when the same stale page is re-submitted for the changed ticker, and shows again only on a genuine check", async () => {
    await db.query("begin");
    const other = await makeCompany("Stale Page Plc", "stale-page", "STAL");
    await verifyInstrument(other.instrument);
    const id = await insert(dividend({ instrument_id: other.instrument, review_status: "approved" }));
    expect(await published(id)).toBe(true);

    await change(other.company, "Stale Page Plc", "stale-page", "STALD");
    expect(await published(id)).toBe(false);

    // The old page, naming the old ticker: refused, so nothing re-opens the gate.
    await db.query("savepoint stale");
    await expectSqlError(verifyInstrument(other.instrument, "STAL"));
    await db.query("rollback to savepoint stale");
    // The new ticker claimed on a page retrieved before it was opened: refused.
    await db.query("savepoint early");
    await expectSqlError(verifyInstrument(other.instrument, "STALD", "2026-01-01T00:00:00Z"));
    await db.query("rollback to savepoint early");
    expect(await published(id)).toBe(false);
    expect(await idsSeenBy(reader)).not.toContain(id);

    await verifyInstrument(other.instrument, "STALD");
    expect(await published(id)).toBe(true);
    await db.query("rollback");
  });

  it("is visible again once the new ticker has itself been verified", async () => {
    await db.query("begin");
    const other = await makeCompany("Renaming Plc", "renaming", "RENM");
    await verifyInstrument(other.instrument);
    const id = await insert(dividend({ instrument_id: other.instrument, review_status: "approved" }));
    await change(other.company, "Renaming Plc", "renaming", "RENMD");
    expect(await published(id)).toBe(false);
    await verifyInstrument(other.instrument);
    expect(await published(id)).toBe(true);
    await db.query("rollback");
  });

  it("publishes for an instrument verified while it carried no ticker, and stops when a first ticker is added", async () => {
    await db.query("begin");
    const { rows: c } = await db.query<{ id: string }>(
      `select public.upsert_company_profile($1, 'Tickerless Plc', 'tickerless', 'unlisted') as id`,
      [analyst],
    );
    const { rows: i } = await db.query<{ id: string }>(
      "insert into public.instruments (company_id, asset_class, name, currency) values ($1, 'equity', 'Tickerless Plc', 'NGN') returning id",
      [c[0].id],
    );
    await db.query("select public.review_company($1, $2, 'approved')", [c[0].id, admin]);
    await db.query("update public.instruments set review_status = 'approved' where id = $1", [i[0].id]);
    await verifyInstrument(i[0].id);
    const id = await insert(dividend({ instrument_id: i[0].id, review_status: "approved" }));
    const { rows: r } = await db.query<{ verified_symbol: string | null }>("select verified_symbol from public.instruments where id = $1", [i[0].id]);
    expect(r[0].verified_symbol).toBeNull();
    expect(await published(id)).toBe(true);

    await change(c[0].id, "Tickerless Plc", "tickerless", "TKLS");
    await lateVerification(i[0].id, null);
    expect(await published(id)).toBe(false);
    await db.query("rollback");
  });
});
