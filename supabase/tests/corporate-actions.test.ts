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
 * Rows were first inserted directly as the privileged role, which is how the other
 * schema tests exercise their CHECKs. Since 3e.3 a row cannot be born in any state
 * but pending, so a fixture that needs another state reaches it through the desk
 * (record_corporate_action, then review_corporate_action).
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

type Args = Record<string, unknown>;

/** Named arguments, so a test names only what it changes. (Hoisted from the recording tests so the desk fixtures below can use it.) */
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
    // p_changed_fields is the one text[] argument; p_dates may itself be a (malformed) array.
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

async function rowOf(id: string) {
  const { rows } = await db.query<Record<string, unknown>>("select * from public.corporate_actions where id = $1", [id]);
  return rows[0];
}

/** A person decides on a pending action. The default reviewer is not the recorder. */
async function review(id: string, decision: "approved" | "rejected", actor = admin, reason: string | null = null) {
  await db.query("select public.review_corporate_action($1, $2, $3, $4)", [id, actor, decision, reason]);
}

async function withdraw(id: string, reason: string | null = "Withdrawn for the fixture", actor = financial) {
  await db.query("select public.withdraw_corporate_action($1, $2, $3)", [id, actor, reason]);
}

/** Record a correction of `previous`, naming the fields it changes. */
async function correct(previous: string, fields: string[] | null, over: Args = {}, reason: string | null = "Corrected for the fixture", actor = financial) {
  return record(
    { p_supersedes_id: previous, p_changed_fields: fields, p_correction_reason: reason, ...over },
    actor,
  );
}

/**
 * An action in the named state, reached the only way it can now be reached: through
 * the desk. Until this stage nothing could approve one, so fixtures inserted rows
 * with the status already set; the database now refuses a row born in any state but
 * pending. `over` is whatever the recording call should change (an instrument, say).
 * For superseded the action returned is the one that was corrected.
 */
async function deskAction(status: "pending" | "approved" | "rejected" | "superseded" | "withdrawn", over: Args = {}): Promise<string> {
  const id = await record(over);
  if (status === "pending") return id;
  if (status === "rejected") {
    await review(id, "rejected", admin, "Rejected for the fixture");
    return id;
  }
  await review(id, "approved");
  if (status === "withdrawn") await withdraw(id);
  if (status === "superseded") {
    const next = await correct(id, ["gross_per_share"], { ...over, p_gross_per_share: 2 });
    await review(next, "approved");
  }
  return id;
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
    // Each of the five is reached the only way it now can be: through the desk.
    await db.query("begin");
    for (const s of ["pending", "approved", "rejected", "superseded", "withdrawn"] as const) {
      const id = await deskAction(s);
      expect((await rowOf(id)).review_status).toBe(s);
    }
    await db.query("rollback");
    // A direct insert of any other value is now refused by the born-pending guard
    // before the CHECK is reached, so the guard's refusal is what is asserted here...
    const e = await expectSqlError(insert(dividend({ review_status: "published" })));
    expect(e.code).toBe("42501");
    expect(e.message).toContain("no row is born");
    // ...and the CHECK stays as the backstop, exercised with the triggers out of the way.
    await db.query("begin");
    await db.exec("set local session_replication_role = replica");
    const backstop = await expectSqlError(insert(dividend({ review_status: "published" })));
    expect(backstop.code).toBe("23514");
    expect(backstop.message).toContain('"corporate_actions_review_status_check"');
    await db.query("rollback");
  });

  it("refuses control characters and over-long text in the free-text columns", async () => {
    await refuses(dividend({ note: "bad\u0007note" }), "note_check");
    // A row cannot be inserted carrying a withdrawal now (the born-pending guard
    // refuses it first), so the CHECK is reached through the withdrawal transition.
    await db.query("begin");
    const approved = await deskAction("approved");
    const bad = await expectSqlError(
      db.query(
        "update public.corporate_actions set review_status = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdrawal_reason = 'x' where id = $1",
        [approved, financial],
      ),
    );
    expect(bad.code).toBe("23514");
    expect(bad.message).toContain('"corporate_actions_withdrawal_reason_check"');
    await db.query("rollback");
    // A first version may not carry a correction reason now (the diff trigger
    // refuses it first), so the CHECK is reached on a correction, whose diff is valid.
    await db.query("begin");
    const first = await deskAction("approved");
    await refuses(
      dividend({
        supersedes_id: first,
        root_action_id: first,
        version: 2,
        gross_per_share: 2,
        changed_fields: "{gross_per_share}",
        correction_reason: "y".repeat(501),
      }),
      "correction_reason_check",
    );
    await db.query("rollback");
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
    const id = await deskAction("approved");
    expect(await idsSeenBy(reader)).toContain(id);
    await db.query("rollback");
  });

  it("a withdrawn action stays visible to a reader", async () => {
    await db.query("begin");
    const id = await deskAction("withdrawn");
    expect(await idsSeenBy(reader)).toContain(id);
    await db.query("rollback");
  });

  it("a signed-in reader does not see a pending, rejected or superseded action", async () => {
    await db.query("begin");
    const ids = [] as string[];
    for (const s of ["pending", "rejected", "superseded"] as const) ids.push(await deskAction(s));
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
    await deskAction("approved");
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
    const id = await deskAction("approved", { p_instrument_id: other.instrument });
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
    const id = await deskAction("approved", { p_instrument_id: other.instrument });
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
    const id = await deskAction("approved", { p_instrument_id: other.instrument });
    expect(await idsSeenBy(reader)).not.toContain(id);
    await verifyInstrument(other.instrument);
    expect(await idsSeenBy(reader)).toContain(id);
    await db.query("rollback");
  });

  it("a reader stops seeing an action when its source dataset's licence lapses", async () => {
    await db.query("begin");
    const id = await deskAction("approved");
    expect(await idsSeenBy(reader)).toContain(id);
    await db.query("update public.data_licences set status = 'expired' where id = $1", [licenceId]);
    expect(await idsSeenBy(reader)).not.toContain(id);
    await db.query("rollback");
  });

  it("the published predicate is false for an action whose source is not displayable", async () => {
    await db.query("begin");
    const id = await deskAction("approved");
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

  // 3e.2 refused a supersede with 0A000 "not implemented" so that no half of it
  // existed to inherit. 3e.3 implements it; what remains true is that the new
  // version is pending and the one it corrects is untouched.
  it("records a supersede as a pending version and leaves the corrected one as it was", async () => {
    await db.query("begin");
    const first = await deskAction("approved");
    const next = await correct(first, ["gross_per_share"], { p_gross_per_share: 2 });
    expect((await rowOf(next)).review_status).toBe("pending");
    expect((await rowOf(first)).review_status).toBe("approved");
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
    const id = await deskAction("approved", { p_instrument_id: other.instrument });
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
    const id = await deskAction("approved", { p_instrument_id: other.instrument });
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
    const id = await deskAction("approved", { p_instrument_id: other.instrument });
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
    const id = await deskAction("approved", { p_instrument_id: other.instrument });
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
    const id = await deskAction("approved", { p_instrument_id: other.instrument });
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
    const id = await deskAction("approved", { p_instrument_id: i[0].id });
    const { rows: r } = await db.query<{ verified_symbol: string | null }>("select verified_symbol from public.instruments where id = $1", [i[0].id]);
    expect(r[0].verified_symbol).toBeNull();
    expect(await published(id)).toBe(true);

    await change(c[0].id, "Tickerless Plc", "tickerless", "TKLS");
    await lateVerification(i[0].id, null);
    expect(await published(id)).toBe(false);
    await db.query("rollback");
  });
});

/**
 * Stage 3e.3: the version chain, what a version declares, review and withdrawal.
 *
 * Every fixture is fictional and every figure is a placeholder. Refusals inside a
 * transaction run under a savepoint, so one refused statement does not abort the
 * test's own setup.
 */

/** Run an attempt that must be refused, leaving the surrounding transaction usable. */
async function refusedIn(attempt: () => Promise<unknown>, code: string, fragment: string) {
  await db.query("savepoint attempt");
  const e = await expectSqlError(attempt());
  await db.query("rollback to savepoint attempt");
  expect(e.code, e.message).toBe(code);
  expect(e.message).toContain(fragment);
  return e;
}

async function idsSeenByReader(): Promise<string[]> {
  return asUser(db, reader, async () => {
    const { rows } = await db.query<{ id: string }>("select id from public.corporate_actions");
    return rows.map((r) => r.id);
  });
}

async function auditOf(action: string, id: string): Promise<Record<string, unknown>> {
  const { rows } = await db.query<{ details: Record<string, unknown> }>(
    "select details from public.audit_logs where action = $1 and details ->> 'corporate_action_id' = $2",
    [action, id],
  );
  expect(rows).toHaveLength(1);
  return rows[0].details;
}

async function versionsOf(ids: string[]): Promise<unknown[]> {
  return Promise.all(ids.map(async (id) => (await rowOf(id)).version));
}

const PAYMENT = (on: string, precision = "day") => ({ payment: { on, precision } });

describe("version chain", () => {
  it("a superseding version carries the root of the version it supersedes", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    await review(v2, "approved");
    const v3 = await correct(v2, ["gross_per_share"], { p_gross_per_share: 3 });
    for (const id of [v2, v3]) expect((await rowOf(id)).root_action_id).toBe(v1);
    expect((await rowOf(v2)).supersedes_id).toBe(v1);
    expect((await rowOf(v3)).supersedes_id).toBe(v2);
    await db.query("rollback");
  });

  it("numbers versions consecutively per root", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    await review(v2, "approved");
    const v3 = await correct(v2, ["gross_per_share"], { p_gross_per_share: 3 });
    expect(await versionsOf([v1, v2, v3])).toEqual([1, 2, 3]);
    await db.query("rollback");
  });

  it("refuses a version whose number is not the next in its chain, or whose root is another", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const other = await deskAction("approved");
    const row = (over: Cols) => ({
      id: randomUUID(),
      instrument_id: testcoInstrument,
      action_type: "cash_dividend",
      dividend_kind: "final",
      period_type: "FY",
      period_end: "2025-12-31",
      currency: "NGN",
      gross_per_share: 2,
      document_id: notice,
      source_page: 1,
      source_record_id: source,
      supersedes_id: v1,
      changed_fields: "{gross_per_share}",
      correction_reason: "Corrected for the fixture",
      root_action_id: v1,
      version: 2,
      ...over,
    });
    await refusedIn(() => insert(row({ version: 5 })), "23514", "numbered consecutively");
    await refusedIn(() => insert(row({ root_action_id: other })), "23514", "carries the root");
    await insert(row({}));
    await db.query("rollback");
  });

  it("requires a correction_reason on every version after the first", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    for (const reason of [null, "", "   "]) {
      await refusedIn(
        () => correct(v1, ["gross_per_share"], { p_gross_per_share: 2 }, reason),
        "23514",
        "Say why this version changes",
      );
    }
    await db.query("rollback");
  });

  it("requires a non-empty changed_fields on every version after the first", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    for (const fields of [null, [] as string[]]) {
      await refusedIn(() => correct(v1, fields, { p_gross_per_share: 2 }), "23514", "declares which fields it changes");
    }
    await db.query("rollback");
  });

  it("refuses changed_fields on version 1", async () => {
    await db.query("begin");
    await refusedIn(() => record({ p_changed_fields: ["gross_per_share"] }), "23514", "first version has no changed fields");
    await refusedIn(
      () => insert(dividend({ changed_fields: "{gross_per_share}" })),
      "23514",
      "first version has no changed fields",
    );
    await refusedIn(() => insert(dividend({ version: 2 })), "23514", "version 1 and the root");
    await refusedIn(() => insert(dividend({ root_action_id: randomUUID() })), "23514", "version 1 and the root");
    await db.query("rollback");
  });

  it("refuses a version that supersedes an action on another company's instrument", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const other = await makeCompany("Elsewhere Plc", "elsewhere", "ELSW");
    await refusedIn(
      () => correct(v1, ["instrument_id"], { p_instrument_id: other.instrument }),
      "23514",
      "instrument_id cannot change",
    );
    await db.query("rollback");
  });

  it("refuses a version that supersedes a pending, rejected, superseded or withdrawn version", async () => {
    await db.query("begin");
    for (const status of ["pending", "rejected", "superseded", "withdrawn"] as const) {
      const v = await deskAction(status);
      await refusedIn(
        () => correct(v, ["gross_per_share"], { p_gross_per_share: 3 }),
        "23514",
        `must supersede an approved version; version 1 of this action is ${status}`,
      );
    }
    await refusedIn(() => correct(randomUUID(), ["gross_per_share"]), "23503", "No such corporate action to correct");
    await db.query("rollback");
  });

  // design 6.9: five columns are immutable across a chain, even when declared
  it("refuses a version changing instrument_id, action_type, dividend_kind, period_type or period_end, even when declared", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const other = await makeCompany("Another Plc", "another", "ANTH");
    const cases: Array<[string, Args]> = [
      ["instrument_id", { p_instrument_id: other.instrument }],
      ["dividend_kind", { p_dividend_kind: "interim" }],
      ["period_type", { p_period_type: "H1" }],
      ["period_end", { p_period_end: "2024-12-31" }],
    ];
    for (const [column, over] of cases) {
      await refusedIn(() => correct(v1, [column], over), "23514", `${column} cannot change`);
    }
    // Only the type moves between a bonus issue and a rights issue on the same ratio.
    const bonus = {
      p_action_type: "bonus_issue",
      p_dividend_kind: null,
      p_period_type: null,
      p_period_end: null,
      p_currency: null,
      p_gross_per_share: null,
      p_ratio_new: 1,
      p_ratio_per_existing: 2,
    };
    const bonusId = await deskAction("approved", bonus);
    await refusedIn(
      () => correct(bonusId, ["action_type"], { ...bonus, p_action_type: "rights_issue" }),
      "23514",
      "action_type cannot change",
    );
    await db.query("rollback");
  });

  // owner change 1: one live successor per version
  it("refuses a second pending supersede of the same version", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const first = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    const e = await refusedIn(
      () => correct(v1, ["gross_per_share"], { p_gross_per_share: 3 }),
      "23505",
      "already corrects that version",
    );
    expect(e.message).toContain(first);
    await db.query("rollback");
  });

  it("accepts a new supersede once the first was rejected", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const first = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    await review(first, "rejected", admin, "Rejected for the fixture");
    const second = await correct(v1, ["gross_per_share"], { p_gross_per_share: 3 });
    // The rejected version keeps its number; the chain is numbered, not reused.
    expect((await rowOf(second)).version).toBe(3);
    await db.query("rollback");
  });
});

describe("the declared diff", () => {
  // the owner's condition 2
  it("accepts a version declaring {payment_on} that changes only payment_on", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved", { p_dates: PAYMENT("2026-04-15") });
    const v2 = await correct(v1, ["payment_on"], { p_dates: PAYMENT("2026-04-20") });
    const row = await rowOf(v2);
    expect(row.changed_fields).toEqual(["payment_on"]);
    expect(row.review_status).toBe("pending");
    await db.query("rollback");
  });

  it("refuses a version declaring {payment_on} that also changes gross_per_share", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved", { p_dates: PAYMENT("2026-04-15") });
    await refusedIn(
      () => correct(v1, ["payment_on"], { p_dates: PAYMENT("2026-04-20"), p_gross_per_share: 2 }),
      "23514",
      "changes gross_per_share but does not declare it",
    );
    await db.query("rollback");
  });

  it("refuses a version declaring {gross_per_share} that changes nothing", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved", { p_dates: PAYMENT("2026-04-15") });
    await refusedIn(
      () => correct(v1, ["gross_per_share"], { p_dates: PAYMENT("2026-04-15") }),
      "23514",
      "declares gross_per_share as changed, but its value is the same",
    );
    // One real change and one that did not happen: refused, naming the second.
    await refusedIn(
      () => correct(v1, ["payment_on", "wht_rate"], { p_dates: PAYMENT("2026-04-20") }),
      "23514",
      "declares wht_rate as changed",
    );
    await db.query("rollback");
  });

  it("accepts a declared gross_per_share correction with a reason that says so", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 }, "The gross amount per share was mis-entered");
    const row = await rowOf(v2);
    expect(row.changed_fields).toEqual(["gross_per_share"]);
    expect(row.correction_reason).toBe("The gross amount per share was mis-entered");
    await db.query("rollback");
  });

  it("compares values, not their text: 1.000 is the amount 1, and a null is a value", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved", { p_dates: PAYMENT("2026-04-15"), p_wht_rate: 0.1 });
    // gross 1 -> 1.000 and wht 0.1 -> 0.1000 are no change; only payment_on moved.
    const v2 = await correct(v1, ["payment_on"], {
      p_dates: PAYMENT("2026-04-20"),
      p_gross_per_share: "1.000",
      p_wht_rate: "0.1000",
    });
    expect((await rowOf(v2)).review_status).toBe("pending");
    await db.query("rollback");
  });

  // owner change 3: the exclusion list, spelled out and column-by-column
  it("refuses an unknown column name in changed_fields, naming it", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    await refusedIn(() => correct(v1, ["gross_per_shares"], { p_gross_per_share: 2 }), "23514", "gross_per_shares");
    // Provenance and bookkeeping columns are not declarable either.
    for (const name of ["document_id", "source_page", "review_status", "version", "correction_reason"]) {
      await refusedIn(
        () => correct(v1, [name], { p_gross_per_share: 2 }),
        "23514",
        `Not a field a version can declare: ${name}`,
      );
    }
    await db.query("rollback");
  });

  it("requires declaring payment_precision when only the precision changes", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved", { p_dates: PAYMENT("2026-04-15", "day") });
    await refusedIn(
      () => correct(v1, ["payment_on"], { p_dates: PAYMENT("2026-04-15", "month") }),
      "23514",
      "changes payment_precision but does not declare it",
    );
    const v2 = await correct(v1, ["payment_precision"], { p_dates: PAYMENT("2026-04-15", "month") });
    expect((await rowOf(v2)).changed_fields).toEqual(["payment_precision"]);
    await db.query("rollback");
  });

  it("accepts a version citing a different document without declaring provenance", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved", { p_dates: PAYMENT("2026-04-15") });
    const bulletin = await makeDocument(testco);
    const v2 = await correct(v1, ["payment_on"], {
      p_dates: PAYMENT("2026-04-20"),
      p_document_id: bulletin,
      p_source_page: 2,
    });
    const row = await rowOf(v2);
    expect(row.document_id).toBe(bulletin);
    expect(row.source_page).toBe(2);
    expect(row.source_record_id).not.toBe((await rowOf(v1)).source_record_id);
    // The citation alone is not a change the version can declare, and moves nothing.
    await refusedIn(
      () => correct(v1, ["document_id"], { p_dates: PAYMENT("2026-04-15"), p_document_id: bulletin }),
      "23514",
      "Not a field a version can declare: document_id",
    );
    await refusedIn(
      () => correct(v1, ["payment_on"], { p_dates: PAYMENT("2026-04-15"), p_document_id: bulletin }),
      "23514",
      "declares payment_on as changed",
    );
    await db.query("rollback");
  });

  it("refuses a version whose newly cited document is unapproved or unlicensed", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved", { p_dates: PAYMENT("2026-04-15") });
    const { rows } = await db.query<{ id: string }>(
      `select public.record_uploaded_document(
         $1, 'companies.documents', 'issuer_ir', 'circular', 'Unreviewed bulletin', 'div/unreviewed-bulletin.pdf', $2,
         'application/pdf', 4096, 'issuer_document', $3, 'https://issuer.test/unreviewed-bulletin.pdf'
       ) as id`,
      [analyst, sha256("unreviewed-bulletin"), testco],
    );
    const move = { p_dates: PAYMENT("2026-04-20") };
    await refusedIn(() => correct(v1, ["payment_on"], { ...move, p_document_id: rows[0].id }), "23514", "approved document");
    const unlicensed = await makeDocument(testco);
    await db.query("update public.documents set licence_class = 'unverified' where id = $1", [unlicensed]);
    await refusedIn(
      () => correct(v1, ["payment_on"], { ...move, p_document_id: unlicensed }),
      "23514",
      "licence is unverified",
    );
    await db.query("rollback");
  });
});

describe("one live successor", () => {
  // owner change 2: approval locks and re-checks the predecessor. PGlite has one
  // connection, so the interleaving cannot be run; this builds the state it
  // leaves behind (the corrected version withdrawn while its correction waits) by
  // the one route that can, a direct transition by the privileged role.
  it("refuses approval when the superseded version was withdrawn in the meantime", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    await db.query(
      "update public.corporate_actions set review_status = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdrawal_reason = 'Withdrawn in the meantime' where id = $1",
      [v1, financial],
    );
    await refusedIn(() => review(v2, "approved"), "23514", "no longer published");
    expect((await rowOf(v2)).review_status).toBe("pending");
    expect((await rowOf(v1)).review_status).toBe("withdrawn");
    await db.query("rollback");
  });

  it("refuses withdrawing a version that has a pending successor, naming the successor", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    const e = await refusedIn(() => withdraw(v1), "23514", "waiting for review and corrects this one");
    expect(e.message).toContain(v2);
    expect(e.message).toContain("reject it first");
    expect((await rowOf(v1)).review_status).toBe("approved");
    await db.query("rollback");
  });

  it("allows the withdrawal once that successor is rejected", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    await review(v2, "rejected", admin, "Rejected for the fixture");
    await withdraw(v1);
    expect((await rowOf(v1)).review_status).toBe("withdrawn");
    await db.query("rollback");
  });
});

describe("review and withdrawal", () => {
  async function transitions(id: string, to: string[]) {
    for (const status of to) {
      await refusedIn(
        () => db.query("update public.corporate_actions set review_status = $2 where id = $1", [id, status]),
        "23514",
        "Invalid review transition",
      );
    }
  }

  it("approves a pending version and moves the superseded one to superseded in one transaction", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    await review(v2, "approved", admin, "Checked against the notice");
    const next = await rowOf(v2);
    expect(next.review_status).toBe("approved");
    expect(next.reviewed_by).toBe(admin);
    expect(next.reviewed_at).not.toBeNull();
    expect(next.review_reason).toBe("Checked against the notice");
    expect((await rowOf(v1)).review_status).toBe("superseded");
    await db.query("rollback");
  });

  it("rejects a pending version without disturbing the published one", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    await review(v2, "rejected", admin, "The notice says otherwise");
    expect((await rowOf(v2)).review_status).toBe("rejected");
    expect((await rowOf(v2)).review_reason).toBe("The notice says otherwise");
    expect((await rowOf(v1)).review_status).toBe("approved");
    const seen = await idsSeenByReader();
    expect(seen).toContain(v1);
    expect(seen).not.toContain(v2);
    await db.query("rollback");
  });

  it("requires a reason to reject", async () => {
    await db.query("begin");
    const id = await record();
    for (const reason of [null, "", "  "]) {
      await refusedIn(() => review(id, "rejected", admin, reason), "23514", "Say why this corporate action is being rejected");
    }
    await refusedIn(() => review(id, "maybe" as "approved"), "23514", "approved or rejected");
    expect((await rowOf(id)).review_status).toBe("pending");
    await db.query("rollback");
  });

  it("flags review_self_approved when the reviewer entered it", async () => {
    await db.query("begin");
    const own = await record({}, financial);
    await review(own, "approved", financial);
    expect((await rowOf(own)).review_self_approved).toBe(true);
    const independent = await record({}, financial);
    await review(independent, "approved", admin);
    expect((await rowOf(independent)).review_self_approved).toBe(false);
    await db.query("rollback");
  });

  it("flags review_self_approved when the recorder is unknown", async () => {
    await db.query("begin");
    const leaver = await createUser(db, { staff: ["financial_analyst"] });
    const id = await record({}, leaver);
    await db.query("delete from auth.users where id = $1", [leaver]);
    expect((await rowOf(id)).recorded_by).toBeNull();
    await review(id, "approved", admin);
    expect((await rowOf(id)).review_self_approved).toBe(true);
    await db.query("rollback");
  });

  it("lets an account be removed after it approved, leaving the approval's date", async () => {
    await db.query("begin");
    const approver = await createUser(db, { staff: ["financial_analyst"] });
    const id = await record();
    await review(id, "approved", approver);
    await db.query("delete from auth.users where id = $1", [approver]);
    const row = await rowOf(id);
    expect(row.reviewed_by).toBeNull();
    expect(row.reviewed_at).not.toBeNull();
    expect(row.review_status).toBe("approved");
    await db.query("rollback");
  });

  it("refuses self-review when review.require_two_person is on", async () => {
    await db.query("begin");
    await db.query("update public.platform_settings set value = 'true'::jsonb where key = 'review.require_two_person'");
    const own = await record({}, financial);
    await refusedIn(() => review(own, "approved", financial), "42501", "Someone other than the person who recorded");
    await refusedIn(() => review(own, "rejected", financial, "Own work"), "42501", "Someone other than the person who recorded");
    const leaver = await createUser(db, { staff: ["financial_analyst"] });
    const orphan = await record({}, leaver);
    await db.query("delete from auth.users where id = $1", [leaver]);
    await refusedIn(() => review(orphan, "approved", admin), "42501", "Someone other than the person who recorded");
    await review(own, "approved", admin);
    expect((await rowOf(own)).review_status).toBe("approved");
    await db.query("rollback");
  });

  it("withdraws an approved action, keeping it visible with its reason", async () => {
    await db.query("begin");
    const id = await deskAction("approved");
    await withdraw(id, "Issued in error by the registrar", financial);
    const row = await rowOf(id);
    expect(row.review_status).toBe("withdrawn");
    expect(row.withdrawn_by).toBe(financial);
    expect(row.withdrawn_at).not.toBeNull();
    expect(row.withdrawal_reason).toBe("Issued in error by the registrar");
    expect(await idsSeenByReader()).toContain(id);
    await db.query("rollback");
  });

  it("refuses a withdrawal by an actor who may not enter figures", async () => {
    await db.query("begin");
    const id = await deskAction("approved");
    for (const actor of [analyst, reader]) {
      await refusedIn(() => withdraw(id, "Not mine to withdraw", actor), "42501", "may not withdraw");
      await refusedIn(() => review(id, "approved", actor), "42501", "may not review");
    }
    await db.query("rollback");
  });

  it("refuses a withdrawal by the recorder or approver when review.require_two_person is on", async () => {
    await db.query("begin");
    const id = await record({}, financial);
    await review(id, "approved", admin);
    await db.query("update public.platform_settings set value = 'true'::jsonb where key = 'review.require_two_person'");
    await refusedIn(() => withdraw(id, "Recorder withdrawing", financial), "42501", "must withdraw it");
    await refusedIn(() => withdraw(id, "Approver withdrawing", admin), "42501", "must withdraw it");
    const third = await createUser(db, { staff: ["financial_analyst"] });
    await withdraw(id, "A third person withdrawing", third);
    expect((await rowOf(id)).review_status).toBe("withdrawn");
    // With the switch off, the recorder may.
    await db.query("update public.platform_settings set value = 'false'::jsonb where key = 'review.require_two_person'");
    const mine = await record({}, financial);
    await review(mine, "approved", admin);
    await withdraw(mine, "Recorder withdrawing, switch off", financial);
    expect((await rowOf(mine)).review_status).toBe("withdrawn");
    await db.query("rollback");
  });

  it("requires a reason to withdraw", async () => {
    await db.query("begin");
    const id = await deskAction("approved");
    for (const reason of [null, "", "   "]) {
      await refusedIn(() => withdraw(id, reason), "23514", "Say why this corporate action is being withdrawn");
    }
    await refusedIn(() => withdraw(id, "x"), "23514", "2 to 500 characters");
    expect((await rowOf(id)).review_status).toBe("approved");
    await db.query("rollback");
  });

  it("refuses to withdraw a pending action", async () => {
    await db.query("begin");
    const id = await deskAction("pending");
    await refusedIn(() => withdraw(id), "23514", "reject it instead");
    await db.query("rollback");
  });

  it("refuses to approve a withdrawn action", async () => {
    await db.query("begin");
    const id = await deskAction("withdrawn");
    await refusedIn(() => review(id, "approved"), "23514", "already been withdrawn");
    await refusedIn(() => withdraw(id), "23514", "already been withdrawn");
    await db.query("rollback");
  });

  it("refuses every other transition", async () => {
    await db.query("begin");
    await transitions(await deskAction("pending"), ["withdrawn", "superseded"]);
    await transitions(await deskAction("approved"), ["pending", "rejected"]);
    // A review function acts on a pending row only.
    const approved = await deskAction("approved");
    await refusedIn(() => review(approved, "approved"), "23514", "already been approved");
    await refusedIn(() => review(approved, "rejected", admin, "Too late"), "23514", "already been approved");
    await db.query("rollback");
  });

  it("refuses a direct update or removal of an approved row", async () => {
    await db.query("begin");
    const id = await deskAction("approved");
    for (const sql of [
      "update public.corporate_actions set gross_per_share = 9 where id = $1",
      "update public.corporate_actions set note = 'edited in place' where id = $1",
      "update public.corporate_actions set review_reason = 'edited in place' where id = $1",
      "update public.corporate_actions set review_self_approved = true where id = $1",
      "update public.corporate_actions set document_id = null, announcement_id = null where id = $1",
    ]) {
      await refusedIn(() => db.query(sql, [id]), "42501", "immutable");
    }
    await refusedIn(() => db.query("delete from public.corporate_actions where id = $1", [id]), "42501", "append-only");
    await db.query("rollback");
  });

  it("refuses a transition that carries more than its own columns", async () => {
    await db.query("begin");
    const pending = await record();
    await refusedIn(
      () =>
        db.query(
          "update public.corporate_actions set review_status = 'approved', reviewed_by = $2, reviewed_at = now(), gross_per_share = 9 where id = $1",
          [pending, admin],
        ),
      "42501",
      "immutable",
    );
    await refusedIn(
      () =>
        db.query(
          "update public.corporate_actions set review_status = 'approved', reviewed_by = $2, reviewed_at = now(), withdrawal_reason = 'early' where id = $1",
          [pending, admin],
        ),
      "42501",
      "immutable",
    );
    await refusedIn(
      () => db.query("update public.corporate_actions set review_status = 'approved' where id = $1", [pending]),
      "23514",
      "A review is made by a person",
    );
    await refusedIn(
      () =>
        db.query(
          "update public.corporate_actions set review_status = 'rejected', reviewed_by = $2, reviewed_at = now() where id = $1",
          [pending, admin],
        ),
      "23514",
      "A rejection carries its reason",
    );
    const approved = await deskAction("approved");
    await refusedIn(
      () => db.query("update public.corporate_actions set review_status = 'withdrawn' where id = $1", [approved]),
      "23514",
      "A withdrawal carries who made it",
    );
    await refusedIn(
      () => db.query("update public.corporate_actions set review_status = 'superseded' where id = $1", [approved]),
      "23514",
      "superseded only by an approved correction",
    );
    await db.query("rollback");
  });

  it("writes an audit row for each of approve, reject and withdraw", async () => {
    await db.query("begin");
    const approved = await deskAction("approved");
    const rejected = await deskAction("rejected");
    const withdrawn = await deskAction("withdrawn");
    expect((await auditOf("corporate_action.approved", approved)).company_id).toBe(testco);
    expect((await auditOf("corporate_action.rejected", rejected)).company_id).toBe(testco);
    expect((await auditOf("corporate_action.withdrawn", withdrawn)).company_id).toBe(testco);
    const { rows } = await db.query<{ actor_user_id: string }>(
      "select actor_user_id from public.audit_logs where action = 'corporate_action.withdrawn' and details ->> 'corporate_action_id' = $1",
      [withdrawn],
    );
    expect(rows[0].actor_user_id).toBe(financial);
    await db.query("rollback");
  });

  // owner change 4: the transition table is complete, and the grant backs the trigger
  it("treats superseded as terminal: nothing moves out of it", async () => {
    await db.query("begin");
    const id = await deskAction("superseded");
    await transitions(id, ["pending", "approved", "rejected", "withdrawn"]);
    await db.query("rollback");
  });

  it("treats rejected and withdrawn as terminal", async () => {
    await db.query("begin");
    await transitions(await deskAction("rejected"), ["pending", "approved", "superseded", "withdrawn"]);
    await transitions(await deskAction("withdrawn"), ["pending", "approved", "rejected", "superseded"]);
    await db.query("rollback");
  });

  it("refuses a signed-in staff user setting review_status by a plain UPDATE, on privilege", async () => {
    await db.query("begin");
    const id = await deskAction("pending");
    for (const user of [financial, admin, analyst]) {
      await asUser(db, user, async () => {
        await refusedIn(
          () => db.query("update public.corporate_actions set review_status = 'approved' where id = $1", [id]),
          "42501",
          "permission denied for table corporate_actions",
        );
        await refusedIn(
          () => db.query("delete from public.corporate_actions where id = $1", [id]),
          "42501",
          "permission denied for table corporate_actions",
        );
      });
    }
    await db.query("rollback");
  });

  it("backs the trigger with the grant: authenticated holds select only, and no policy writes", async () => {
    for (const privilege of ["insert", "update", "delete", "truncate"]) {
      const { rows } = await db.query<{ ok: boolean }>(
        "select has_table_privilege('authenticated', 'public.corporate_actions', $1) as ok",
        [privilege],
      );
      expect(rows[0].ok, privilege).toBe(false);
    }
    const select = await db.query<{ ok: boolean }>(
      "select has_table_privilege('authenticated', 'public.corporate_actions', 'select') as ok",
    );
    expect(select.rows[0].ok).toBe(true);
    const policies = await db.query<{ cmd: string }>(
      "select cmd from pg_policies where schemaname = 'public' and tablename = 'corporate_actions'",
    );
    expect(policies.rows.map((r) => r.cmd)).toEqual(["SELECT"]);
  });

  // owner addition A: no row is born approved, whoever inserts it
  it("refuses a direct insert by authenticated, on privilege, before any trigger", async () => {
    await db.query("begin");
    await asUser(db, financial, async () => {
      await refusedIn(() => insert(dividend()), "42501", "permission denied for table corporate_actions");
      await refusedIn(
        () => insert(dividend({ review_status: "approved" })),
        "42501",
        "permission denied for table corporate_actions",
      );
    });
    await db.query("rollback");
  });

  it("refuses a privileged insert of an approved row, with a sentence", async () => {
    await db.query("begin");
    for (const status of ["approved", "rejected", "superseded", "withdrawn"]) {
      await refusedIn(
        () => insert(dividend({ review_status: status })),
        "42501",
        "no row is born approved, rejected or withdrawn",
      );
    }
    await db.query("rollback");
  });

  it("refuses a privileged insert carrying reviewed_by, withdrawn_at or a true self-approval flag", async () => {
    await db.query("begin");
    const carried: Cols[] = [
      { reviewed_by: admin },
      { reviewed_at: new Date().toISOString() },
      { review_reason: "Born reviewed" },
      { review_self_approved: true },
      { withdrawn_by: admin },
      { withdrawn_at: new Date().toISOString() },
      { withdrawal_reason: "Born withdrawn" },
    ];
    for (const over of carried) {
      await refusedIn(() => insert(dividend(over)), "42501", "no row is born");
    }
    await db.query("rollback");
  });

  // owner change 5: the act can be rebuilt from the audit row
  it("records from-status, to-status, the reason and review_self_approved on review", async () => {
    await db.query("begin");
    const own = await record({}, financial);
    await review(own, "approved", financial, "Checked against the notice");
    expect(await auditOf("corporate_action.approved", own)).toMatchObject({
      from_status: "pending",
      to_status: "approved",
      reason: "Checked against the notice",
      review_self_approved: true,
      version: 1,
      root_action_id: own,
    });
    const other = await record({}, financial);
    await review(other, "rejected", admin, "The notice is for a different period");
    expect(await auditOf("corporate_action.rejected", other)).toMatchObject({
      from_status: "pending",
      to_status: "rejected",
      reason: "The notice is for a different period",
      review_self_approved: false,
      superseded_action_id: null,
    });
    await db.query("rollback");
  });

  it("records the superseded version's id on the audit row when approval moves it", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    await review(v2, "approved");
    expect(await auditOf("corporate_action.approved", v2)).toMatchObject({
      superseded_action_id: v1,
      superseded_version: 1,
      version: 2,
      root_action_id: v1,
    });
    expect(await auditOf("corporate_action.revised", v2)).toMatchObject({
      supersedes_id: v1,
      version: 2,
      changed_fields: ["gross_per_share"],
      correction_reason: "Corrected for the fixture",
    });
    await db.query("rollback");
  });

  it("records from-status, to-status and the reason on withdrawal", async () => {
    await db.query("begin");
    const id = await deskAction("approved");
    await withdraw(id, "Withdrawn at the issuer's request");
    expect(await auditOf("corporate_action.withdrawn", id)).toMatchObject({
      from_status: "approved",
      to_status: "withdrawn",
      reason: "Withdrawn at the issuer's request",
      review_self_approved: false,
    });
    await db.query("rollback");
  });

  // the stale-overload trap: one signature per function, callable by the service role only
  it("leaves exactly one of each function, executable by the service role and no one else", async () => {
    for (const name of ["record_corporate_action", "review_corporate_action", "withdraw_corporate_action"]) {
      const { rows } = await db.query<{ n: number; anon: boolean; authed: boolean; service: boolean }>(
        `select count(*)::int as n,
                bool_or(has_function_privilege('anon', p.oid, 'execute')) as anon,
                bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as authed,
                bool_and(has_function_privilege('service_role', p.oid, 'execute')) as service
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = $1`,
        [name],
      );
      expect(rows[0], name).toEqual({ n: 1, anon: false, authed: false, service: true });
    }
  });

  it("lets an account that recorded and withdrew an action be removed, on a withdrawn row", async () => {
    await db.query("begin");
    const user = await createUser(db, { staff: ["financial_analyst"] });
    const id = await record({}, user);
    await review(id, "approved", admin);
    await withdraw(id, "Withdrawn by a leaver", user);
    await db.query("delete from auth.users where id = $1", [user]);
    const row = await rowOf(id);
    expect(row.recorded_by).toBeNull();
    expect(row.withdrawn_by).toBeNull();
    expect(row.withdrawal_reason).toBe("Withdrawn by a leaver");
    expect(row.review_status).toBe("withdrawn");
    await db.query("rollback");
  });
});

/**
 * Stage 3e.3, fix round 1: authorship is erased only by an account going away, a
 * chain ends a transaction with at most one approved head, the review flag is
 * true however a row is approved, and a handful of smaller refusals.
 */
describe("fix round 1", () => {
  // I1: the null the foreign key writes when an account is deleted is the only null allowed
  it("refuses erasing who recorded, approved or withdrew a row while that account exists", async () => {
    await db.query("begin");
    const id = await deskAction("withdrawn");
    for (const column of ["recorded_by", "reviewed_by", "withdrawn_by"]) {
      await refusedIn(
        () => db.query(`update public.corporate_actions set ${column} = null where id = $1`, [id]),
        "42501",
        "immutable",
      );
    }
    const row = await rowOf(id);
    expect(row.recorded_by).toBe(financial);
    expect(row.reviewed_by).toBe(admin);
    expect(row.withdrawn_by).toBe(financial);
    await db.query("rollback");
  });

  it("refuses naming a different account where an account was", async () => {
    await db.query("begin");
    const id = await deskAction("approved");
    await refusedIn(
      () => db.query("update public.corporate_actions set reviewed_by = $2 where id = $1", [id, financial]),
      "42501",
      "immutable",
    );
    await db.query("rollback");
  });

  // I2: a chain has one approved head by the end of every transaction
  it("refuses a chain that ends a transaction with two approved heads", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    // The direct transition the privileged role can still make: it leaves v1 approved too.
    await db.query(
      "update public.corporate_actions set review_status = 'approved', reviewed_by = $2, reviewed_at = now(), review_self_approved = false where id = $1",
      [v2, admin],
    );
    const e = await expectSqlError(db.query("commit"));
    expect(e.code).toBe("23514");
    expect(e.message).toContain("more than one approved version");
    // The refused commit rolled the transaction back.
    const { rows } = await db.query("select 1 from public.corporate_actions where id = $1", [v2]);
    expect(rows).toHaveLength(0);
  });

  it("lets review's own two steps pass the check, which waits for the end of the transaction", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    await review(v2, "approved");
    await db.query("set constraints all immediate");
    expect((await rowOf(v1)).review_status).toBe("superseded");
    expect((await rowOf(v2)).review_status).toBe("approved");
    await db.query("rollback");
  });

  // rule 9: self-review is recorded truthfully however the row was approved
  it("refuses a transition whose review_self_approved does not say whether the reviewer recorded it", async () => {
    await db.query("begin");
    const id = await record({}, financial);
    await refusedIn(
      () =>
        db.query(
          "update public.corporate_actions set review_status = 'approved', reviewed_by = $2, reviewed_at = now(), review_self_approved = false where id = $1",
          [id, financial],
        ),
      "23514",
      "review_self_approved",
    );
    await refusedIn(
      () =>
        db.query(
          "update public.corporate_actions set review_status = 'approved', reviewed_by = $2, reviewed_at = now(), review_self_approved = true where id = $1",
          [id, admin],
        ),
      "23514",
      "review_self_approved",
    );
    await db.query(
      "update public.corporate_actions set review_status = 'approved', reviewed_by = $2, reviewed_at = now(), review_self_approved = true where id = $1",
      [id, financial],
    );
    expect((await rowOf(id)).review_self_approved).toBe(true);
    await db.query("rollback");
  });

  it("refuses a self-approving transition when review.require_two_person is on, even by a direct update", async () => {
    await db.query("begin");
    await db.query("update public.platform_settings set value = 'true'::jsonb where key = 'review.require_two_person'");
    const id = await record({}, financial);
    await refusedIn(
      () =>
        db.query(
          "update public.corporate_actions set review_status = 'approved', reviewed_by = $2, reviewed_at = now(), review_self_approved = true where id = $1",
          [id, financial],
        ),
      "42501",
      "while two-person review is on",
    );
    await db.query("rollback");
  });

  it("refuses a correction reason on a first version, however it arrives", async () => {
    await db.query("begin");
    await refusedIn(() => record({ p_correction_reason: "Not a correction" }), "23514", "first version has no correction reason");
    await refusedIn(
      () => insert(dividend({ correction_reason: "Not a correction" })),
      "23514",
      "first version has no correction reason",
    );
    await db.query("rollback");
  });

  it("refuses a field named twice in changed_fields, naming it", async () => {
    await db.query("begin");
    const v1 = await deskAction("approved");
    await refusedIn(
      () => correct(v1, ["gross_per_share", "gross_per_share"], { p_gross_per_share: 2 }),
      "23514",
      "names gross_per_share more than once",
    );
    await db.query("rollback");
  });

  it("keeps every helper and guard function out of reach of authenticated and anon", async () => {
    const denied = [
      "corporate_action_undeclarable_columns",
      "guard_corporate_action_born_pending",
      "guard_corporate_action_diff",
      "guard_corporate_action_row",
      "guard_corporate_action_one_head",
    ];
    for (const name of denied) {
      const { rows } = await db.query<{ n: number; anon: boolean; authed: boolean }>(
        `select count(*)::int as n,
                bool_or(has_function_privilege('anon', p.oid, 'execute')) as anon,
                bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as authed
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = $1`,
        [name],
      );
      expect(rows[0], name).toEqual({ n: 1, anon: false, authed: false });
    }

    // declarable_columns is granted to authenticated (the field-sources view
    // calls it and PostgreSQL checks EXECUTE as the calling user even for
    // owner-run views). It only returns column names, so this is safe.
    const { rows: dc } = await db.query<{ anon: boolean; authed: boolean }>(
      `select
         bool_or(has_function_privilege('anon', p.oid, 'execute')) as anon,
         bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as authed
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'corporate_action_declarable_columns'`,
    );
    expect(dc[0], "corporate_action_declarable_columns").toEqual({ anon: false, authed: true });
  });
});

// ---------------------------------------------------------------------------
// 3e.4 — The reader projection and per-field provenance
// ---------------------------------------------------------------------------

describe("published_corporate_actions", () => {
  it("shows version 1 while version 2 is pending", async () => {
    await db.query("begin");
    const v1 = await record();
    await review(v1, "approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 5 });
    // v2 is still pending

    const { rows } = await asUser(db, reader, () =>
      db.query<{ id: string; version: number; gross_per_share: string }>(
        "select id, version, gross_per_share from public.published_corporate_actions where root_action_id = $1",
        [v1],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].version).toBe(1);
    expect(Number(rows[0].gross_per_share)).toBe(1);
    await db.query("rollback");
  });

  it("shows version 2 once approved, and only version 2", async () => {
    await db.query("begin");
    const v1 = await record();
    await review(v1, "approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 5 });
    await review(v2, "approved");

    const { rows } = await asUser(db, reader, () =>
      db.query<{ id: string; version: number; gross_per_share: string }>(
        "select id, version, gross_per_share from public.published_corporate_actions where root_action_id = $1",
        [v1],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].version).toBe(2);
    expect(Number(rows[0].gross_per_share)).toBe(5);
    await db.query("rollback");
  });

  it("shows a withdrawn action, marked withdrawn, with its reason", async () => {
    await db.query("begin");
    const v1 = await record();
    await review(v1, "approved");
    await withdraw(v1, "Notice was retracted");

    const { rows } = await asUser(db, reader, () =>
      db.query<{ review_status: string; withdrawal_reason: string }>(
        "select review_status, withdrawal_reason from public.published_corporate_actions where root_action_id = $1",
        [v1],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].review_status).toBe("withdrawn");
    expect(rows[0].withdrawal_reason).toBe("Notice was retracted");
    await db.query("rollback");
  });

  it("never shows a rejected version", async () => {
    await db.query("begin");
    const v1 = await record();
    await review(v1, "rejected", admin, "Bad data");

    const { rows } = await asUser(db, reader, () =>
      db.query<{ id: string }>(
        "select id from public.published_corporate_actions where root_action_id = $1",
        [v1],
      ),
    );
    expect(rows).toHaveLength(0);
    await db.query("rollback");
  });

  it("reports net_per_share_basis 'reported' when the notice stated a net figure", async () => {
    await db.query("begin");
    const v1 = await record({ p_net_per_share_reported: 0.9, p_gross_per_share: 1, p_wht_rate: 0.1 });
    await review(v1, "approved");

    const { rows } = await asUser(db, reader, () =>
      db.query<{ net_per_share: string; net_per_share_basis: string }>(
        "select net_per_share, net_per_share_basis from public.published_corporate_actions where root_action_id = $1",
        [v1],
      ),
    );
    expect(Number(rows[0].net_per_share)).toBeCloseTo(0.9);
    expect(rows[0].net_per_share_basis).toBe("reported");
    await db.query("rollback");
  });

  it("derives net_per_share from gross and wht_rate, basis 'derived'", async () => {
    await db.query("begin");
    const v1 = await record({ p_gross_per_share: 2, p_wht_rate: 0.1 });
    await review(v1, "approved");

    const { rows } = await asUser(db, reader, () =>
      db.query<{ net_per_share: string; net_per_share_basis: string }>(
        "select net_per_share, net_per_share_basis from public.published_corporate_actions where root_action_id = $1",
        [v1],
      ),
    );
    expect(Number(rows[0].net_per_share)).toBeCloseTo(1.8);
    expect(rows[0].net_per_share_basis).toBe("derived");
    await db.query("rollback");
  });

  it("leaves net_per_share null, basis null, when wht_rate is absent", async () => {
    await db.query("begin");
    const v1 = await record({ p_gross_per_share: 2, p_wht_rate: null });
    await review(v1, "approved");

    const { rows } = await asUser(db, reader, () =>
      db.query<{ net_per_share: string | null; net_per_share_basis: string | null }>(
        "select net_per_share, net_per_share_basis from public.published_corporate_actions where root_action_id = $1",
        [v1],
      ),
    );
    expect(rows[0].net_per_share).toBeNull();
    expect(rows[0].net_per_share_basis).toBeNull();
    await db.query("rollback");
  });

  it("leaves net_per_share null when gross_per_share is absent, and never reads it as zero", async () => {
    await db.query("begin");
    // A ratio action has no gross — ensure the view does not produce 0 for it.
    const v1 = await record({
      p_action_type: "bonus_issue",
      p_dividend_kind: null,
      p_period_type: null,
      p_period_end: null,
      p_currency: null,
      p_gross_per_share: null,
      p_wht_rate: null,
      p_ratio_new: 1,
      p_ratio_per_existing: 4,
    });
    await review(v1, "approved");

    const { rows } = await asUser(db, reader, () =>
      db.query<{ net_per_share: string | null; net_per_share_basis: string | null }>(
        "select net_per_share, net_per_share_basis from public.published_corporate_actions where root_action_id = $1",
        [v1],
      ),
    );
    expect(rows[0].net_per_share).toBeNull();
    expect(rows[0].net_per_share_basis).toBeNull();
    await db.query("rollback");
  });

  it("shows exactly one published head per chain, and fails loudly if a chain has two", async () => {
    await db.query("begin");
    // Set up a chain with an approved v2 (v1 superseded).
    const v1 = await record();
    await review(v1, "approved");
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 5 });
    await review(v2, "approved");

    // The view should show exactly one row per root.
    const { rows } = await asUser(db, reader, () =>
      db.query<{ id: string }>(
        "select id from public.published_corporate_actions where root_action_id = $1",
        [v1],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(v2);

    // The deferred constraint trigger (3e.3) prevents two approved heads at commit.
    // Verify its existence.
    const { rows: triggers } = await db.query<{ tgname: string }>(
      "select tgname from pg_trigger where tgname = 'corporate_actions_one_head'",
    );
    expect(triggers).toHaveLength(1);
    await db.query("rollback");
  });
});

describe("corporate_action_field_sources", () => {
  it("cites gross_per_share to the results document after a bulletin adds a payment date", async () => {
    await db.query("begin");
    // v1: results doc p.118 — declared_on + gross_per_share
    const resultsDoc = notice; // the standard notice from beforeAll
    const v1 = await record({
      p_gross_per_share: 2.5,
      p_document_id: resultsDoc,
      p_source_page: 118,
      p_dates: JSON.stringify({ declared: { on: "2025-02-27", precision: "day" } }),
    });
    await review(v1, "approved");

    // v2: NGX bulletin p.2 — payment_on only
    const bulletinDoc = await makeDocument(testco);
    const v2 = await correct(
      v1,
      ["payment_on", "payment_precision"],
      {
        p_gross_per_share: 2.5,
        p_document_id: bulletinDoc,
        p_source_page: 2,
        p_dates: JSON.stringify({
          declared: { on: "2025-02-27", precision: "day" },
          payment: { on: "2025-04-15", precision: "day" },
        }),
      },
      "Payment date announced in NGX bulletin",
    );
    await review(v2, "approved");

    const rootId = v1; // v1 is the root
    const { rows } = await asUser(db, reader, () =>
      db.query<{ field_name: string; from_version: number; document_id: string; source_page: number }>(
        "select field_name, from_version, document_id, source_page from public.corporate_action_field_sources where root_action_id = $1 order by field_name",
        [rootId],
      ),
    );

    const byField = new Map(rows.map((r) => [r.field_name, r]));

    // gross_per_share was set in v1 and unchanged in v2 → cited to results doc
    const gross = byField.get("gross_per_share");
    expect(gross).toBeDefined();
    expect(gross!.from_version).toBe(1);
    expect(gross!.document_id).toBe(resultsDoc);
    expect(gross!.source_page).toBe(118);

    // declared_on was set in v1 and unchanged → cited to results doc
    const declared = byField.get("declared_on");
    expect(declared).toBeDefined();
    expect(declared!.from_version).toBe(1);
    expect(declared!.document_id).toBe(resultsDoc);

    // payment_on was null in v1, set in v2 → cited to bulletin
    const payment = byField.get("payment_on");
    expect(payment).toBeDefined();
    expect(payment!.from_version).toBe(2);
    expect(payment!.document_id).toBe(bulletinDoc);
    expect(payment!.source_page).toBe(2);

    await db.query("rollback");
  });

  it("cites a field to the version that last changed it, not the newest version", async () => {
    await db.query("begin");
    const v1 = await record({ p_gross_per_share: 1 });
    await review(v1, "approved");

    // v2 changes gross
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    await review(v2, "approved");

    // v3 changes wht_rate, leaves gross at 2
    const doc3 = await makeDocument(testco);
    const v3 = await correct(v2, ["wht_rate"], {
      p_gross_per_share: 2,
      p_wht_rate: 0.1,
      p_document_id: doc3,
      p_source_page: 5,
    });
    await review(v3, "approved");

    const { rows } = await asUser(db, reader, () =>
      db.query<{ field_name: string; from_version: number }>(
        "select field_name, from_version from public.corporate_action_field_sources where root_action_id = $1 order by field_name",
        [v1],
      ),
    );
    const byField = new Map(rows.map((r) => [r.field_name, r]));

    // gross_per_share changed in v2, unchanged in v3 → cited to v2
    expect(byField.get("gross_per_share")!.from_version).toBe(2);
    // wht_rate changed in v3 → cited to v3
    expect(byField.get("wht_rate")!.from_version).toBe(3);
    await db.query("rollback");
  });

  it("cites a twice-changed field to the later of its two changes", async () => {
    await db.query("begin");
    const v1 = await record({ p_gross_per_share: 1 });
    await review(v1, "approved");

    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 2 });
    await review(v2, "approved");

    const v3 = await correct(v2, ["gross_per_share"], { p_gross_per_share: 3 });
    await review(v3, "approved");

    const { rows } = await asUser(db, reader, () =>
      db.query<{ field_name: string; from_version: number }>(
        "select field_name, from_version from public.corporate_action_field_sources where root_action_id = $1 and field_name = 'gross_per_share'",
        [v1],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].from_version).toBe(3);
    await db.query("rollback");
  });

  it("gives a still-null field no source at all", async () => {
    await db.query("begin");
    // Record a dividend with no payment date
    const v1 = await record({ p_dates: null });
    await review(v1, "approved");

    const { rows } = await asUser(db, reader, () =>
      db.query<{ field_name: string }>(
        "select field_name from public.corporate_action_field_sources where root_action_id = $1 and field_name = 'payment_on'",
        [v1],
      ),
    );
    expect(rows).toHaveLength(0);
    await db.query("rollback");
  });

  it("ignores pending versions when resolving a source", async () => {
    await db.query("begin");
    const v1 = await record({ p_gross_per_share: 1 });
    await review(v1, "approved");

    // v2 changes gross but stays pending
    const v2 = await correct(v1, ["gross_per_share"], { p_gross_per_share: 5 });

    const { rows } = await asUser(db, reader, () =>
      db.query<{ field_name: string; from_version: number }>(
        "select field_name, from_version from public.corporate_action_field_sources where root_action_id = $1 and field_name = 'gross_per_share'",
        [v1],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].from_version).toBe(1);
    await db.query("rollback");
  });

  it("returns zero rows for an approved action on an unverified instrument", async () => {
    await db.query("begin");
    // Create a company and instrument but do NOT verify the instrument.
    const unv = await makeCompany("Unverified Co Plc", "unverified-co", "UNVER");
    const unvDoc = await makeDocument(unv.company);

    const v1 = await record({
      p_instrument_id: unv.instrument,
      p_document_id: unvDoc,
      p_gross_per_share: 3,
    });
    await review(v1, "approved");

    // published_corporate_actions: gated by RLS which calls
    // corporate_action_is_published, requiring a verified instrument.
    const pub = await asUser(db, reader, () =>
      db.query("select id from public.published_corporate_actions where root_action_id = $1", [v1]),
    );
    expect(pub.rows, "published_corporate_actions").toHaveLength(0);

    // corporate_action_field_sources: gated by the explicit
    // corporate_action_is_published check in the head CTE.
    const fs = await asUser(db, reader, () =>
      db.query("select root_action_id from public.corporate_action_field_sources where root_action_id = $1", [v1]),
    );
    expect(fs.rows, "corporate_action_field_sources").toHaveLength(0);

    // Now verify the instrument — both views should light up.
    await verifyInstrument(unv.instrument);

    const pub2 = await asUser(db, reader, () =>
      db.query("select id from public.published_corporate_actions where root_action_id = $1", [v1]),
    );
    expect(pub2.rows, "published after verification").toHaveLength(1);

    const fs2 = await asUser(db, reader, () =>
      db.query<{ field_name: string; document_id: string }>(
        "select field_name, document_id from public.corporate_action_field_sources where root_action_id = $1 and field_name = 'gross_per_share'",
        [v1],
      ),
    );
    expect(fs2.rows, "field_sources after verification").toHaveLength(1);
    expect(fs2.rows[0].document_id).toBe(unvDoc);

    await db.query("rollback");
  });
});
