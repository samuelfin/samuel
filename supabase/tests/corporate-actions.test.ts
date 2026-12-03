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

async function verifyInstrument(instrument: string) {
  await db.query("select public.verify_instrument($1, $2, $3, null, null, $4, null)", [
    instrument,
    financial,
    "https://ngx.test/directory/fictional",
    "2026-11-30T10:00:00Z",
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
