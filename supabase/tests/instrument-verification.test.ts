import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDatabase, createUser, expectSqlError, sha256 } from "./db";

/**
 * An instrument's identity is checked by a person, and the check is recorded.
 *
 * review_company approves a company's equity instrument along with it, by design,
 * with no evidence: "a reader may reach this symbol". That says nothing about
 * whether the ticker was ever checked against the NGX directory, and a corporate
 * action keyed on an unchecked ticker is a published claim about the wrong
 * company. So verification sits beside approval and never redefines it. All
 * fixtures here are fictional.
 */

let db: PGlite;
let analyst: string;
let financial: string;
let admin: string;
let reader: string;
let both: string;
let testco: string;
let testcoInstrument: string;
let notice: string;

beforeAll(async () => {
  db = await createTestDatabase();
  analyst = await createUser(db, { staff: ["analyst"] });
  financial = await createUser(db, { staff: ["financial_analyst"] });
  admin = await createUser(db, { admin: true });
  reader = await createUser(db);
  // Writes company profiles and may enter figures: the one person who can self-verify.
  both = await createUser(db, { staff: ["analyst", "financial_analyst"] });
  const made = await makeCompany("Testco Holdings Plc", "testco-holdings", "TESTCO");
  testco = made.company;
  testcoInstrument = made.instrument;
  notice = await makeDocument(testco);
}, 180_000);

afterEach(async () => {
  await db.query("rollback").catch(() => undefined);
});

let counter = 0;

async function makeCompany(name: string, slug: string, symbol: string, author = analyst) {
  const { rows } = await db.query<{ id: string }>(
    `select public.upsert_company_profile(
       $1, $2, $3, 'listed', null, null, null, null, null, null, null, $4, null
     ) as id`,
    [author, name, slug, symbol],
  );
  const inst = await db.query<{ id: string }>(
    "select id from public.instruments where company_id = $1 and asset_class = 'equity'",
    [rows[0].id],
  );
  return { company: rows[0].id, instrument: inst.rows[0].id };
}

async function makeDocument(companyId: string, opts: { approve?: boolean; licence?: string } = {}) {
  counter += 1;
  const { rows } = await db.query<{ id: string }>(
    `select public.record_uploaded_document(
       $1, 'companies.documents', 'issuer_ir', 'circular', $2, $3, $4,
       'application/pdf', 4096, $5, $6, 'https://ngx.test/directory.pdf'
     ) as id`,
    [
      analyst,
      `Directory extract ${counter}`,
      `ngx/dir-${counter}.pdf`,
      sha256(`dir-${counter}`),
      opts.licence ?? "issuer_document",
      companyId,
    ],
  );
  if (opts.approve !== false) await db.query("select public.review_document($1, $2, 'approved')", [rows[0].id, admin]);
  return rows[0].id;
}

/** Midnight UTC today: the earliest instant evidence may carry for a symbol opened today. */
function todayMidnightUtc(daysBack = 0): string {
  const d = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - daysBack);
  return d.toISOString();
}

async function liveSymbol(instrument: string): Promise<string | null> {
  const { rows } = await db.query<{ value: string }>(
    "select value from public.instrument_identifiers where instrument_id = $1 and scheme = 'ngx_symbol' and valid_to is null",
    [instrument],
  );
  return rows[0]?.value ?? null;
}

interface Input {
  /** The ticker the verifier says the page showed. Defaults to the live one; pass null for "none shown". */
  observed?: string | null;
  actor?: string;
  instrument?: string;
  uri?: string | null;
  documentId?: string | null;
  page?: number | null;
  retrievedAt?: string | null;
  note?: string | null;
}

async function verify(o: Input = {}) {
  const instrument = o.instrument ?? testcoInstrument;
  await db.query("select public.verify_instrument($1, $2, $3, $4, $5, $6, $7, $8)", [
    instrument,
    o.actor ?? financial,
    o.observed === undefined ? await liveSymbol(instrument) : o.observed,
    o.uri === undefined ? "https://ngx.test/directory/TESTCO" : o.uri,
    o.documentId ?? null,
    o.page ?? null,
    o.retrievedAt === undefined ? todayMidnightUtc() : o.retrievedAt,
    o.note ?? null,
  ]);
}

async function row(instrument = testcoInstrument) {
  const { rows } = await db.query<Record<string, unknown>>("select * from public.instruments where id = $1", [instrument]);
  return rows[0];
}

describe("verifying an instrument", () => {
  it("records the URL, the retrieval time and the verifier on the instrument", async () => {
    await db.query("begin");
    await verify();
    const r = await row();
    expect(r.verified_against_uri).toBe("https://ngx.test/directory/TESTCO");
    expect(new Date(r.verified_retrieved_at as string).toISOString()).toBe(todayMidnightUtc());
    expect(r.verified_by).toBe(financial);
    expect(r.verified_at).not.toBeNull();
    await db.query("rollback");
  });

  it("accepts a cited document with its page instead of a URL", async () => {
    await db.query("begin");
    await verify({ uri: null, documentId: notice, page: 3 });
    const r = await row();
    expect(r.verified_against_document_id).toBe(notice);
    expect(r.verified_source_page).toBe(3);
    await db.query("rollback");
  });

  it("refuses a verification citing neither a directory URL nor a document", async () => {
    const e = await expectSqlError(verify({ uri: null }));
    expect(e.code).toBe("23514");
    expect(e.message).toMatch(/directory page or a document/i);
  });

  it("refuses a verification with no retrieval time for its evidence", async () => {
    const e = await expectSqlError(verify({ retrievedAt: null }));
    expect(e.code).toBe("23514");
    expect(e.message).toMatch(/when the evidence was retrieved/i);
  });

  it("refuses a cited document with no page", async () => {
    const e = await expectSqlError(verify({ uri: null, documentId: notice, page: null }));
    expect(e.code).toBe("23514");
  });

  it("refuses a cited document that is not approved, or whose licence is unverified", async () => {
    const unapproved = await makeDocument(testco, { approve: false });
    const a = await expectSqlError(verify({ uri: null, documentId: unapproved, page: 1 }));
    expect(a.code).toBe("23514");
    expect(a.message).toMatch(/approved document/i);
    const unlicensed = await makeDocument(testco, { licence: "unverified" });
    const b = await expectSqlError(verify({ uri: null, documentId: unlicensed, page: 1 }));
    expect(b.code).toBe("23514");
    expect(b.message).toMatch(/licence is unverified/i);
  });

  it("refuses a verified_against_uri that is not http(s)", async () => {
    for (const uri of ["javascript:alert(1)", "ftp://ngx.test/x", "ngx.test/directory"]) {
      const e = await expectSqlError(verify({ uri }));
      expect(e.code).toBe("23514");
    }
  });

  it("refuses a retrieval time in the future", async () => {
    const e = await expectSqlError(verify({ retrievedAt: "2999-01-01T00:00:00Z" }));
    expect(e.code).toBe("23514");
  });

  it("refuses an actor who may not enter figures", async () => {
    const editor = await createUser(db, { staff: ["editor"] });
    for (const who of [reader, editor]) {
      const e = await expectSqlError(verify({ actor: who }));
      expect(e.code).toBe("42501");
    }
  });

  it("refuses an instrument that does not exist", async () => {
    const e = await expectSqlError(verify({ instrument: "00000000-0000-0000-0000-000000000000" }));
    expect(e.code).toBe("23503");
  });
});

describe("self-verification", () => {
  it("flags it against the earliest profile version's author, not the latest", async () => {
    const { company, instrument } = await makeCompany("Authorco Plc", "authorco", "AUTHCO", both);
    // A later edit by somebody else must not launder the flag.
    await db.query(
      `select public.upsert_company_profile(
         $1, 'Authorco Holdings Plc', 'authorco', 'listed', $2, null, null, null, null, null, null, 'AUTHCO', 'later edit'
       )`,
      [analyst, company],
    );
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int as n from public.company_profile_versions where company_id = $1",
      [company],
    );
    expect(rows[0].n).toBe(2);

    await db.query("begin");
    await verify({ instrument, actor: both });
    expect((await row(instrument)).verification_self_approved).toBe(true);
    await db.query("rollback");

    await db.query("begin");
    await verify({ instrument, actor: admin });
    expect((await row(instrument)).verification_self_approved).toBe(false);
    await db.query("rollback");
  });

  it("flags it when that author is unknown", async () => {
    const departed = await createUser(db, { staff: ["analyst"] });
    const { company, instrument } = await makeCompany("Ghostco Plc", "ghostco", "GHOSTC", departed);
    await db.query("begin");
    await db.query("delete from public.platform_staff where user_id = $1", [departed]);
    await db.query("delete from auth.users where id = $1", [departed]);
    const { rows } = await db.query<{ changed_by: string | null }>(
      "select changed_by from public.company_profile_versions where company_id = $1 order by version limit 1",
      [company],
    );
    expect(rows[0].changed_by).toBeNull();
    await verify({ instrument, actor: admin });
    expect((await row(instrument)).verification_self_approved).toBe(true);
    await db.query("rollback");
  });

  it("is refused when review.require_two_person is on", async () => {
    const { instrument } = await makeCompany("Soloco Plc", "soloco", "SOLOCO", both);
    await db.query("update public.platform_settings set value = 'true'::jsonb where key = 'review.require_two_person'");
    try {
      const e = await expectSqlError(verify({ instrument, actor: both }));
      expect(e.code).toBe("42501");
      await verify({ instrument, actor: admin });
    } finally {
      await db.query("update public.platform_settings set value = 'false'::jsonb where key = 'review.require_two_person'");
    }
  });
});

describe("the record", () => {
  it("writes an audit_logs row naming the instrument and company", async () => {
    await db.query("begin");
    await verify();
    const { rows } = await db.query<{ details: Record<string, unknown> }>(
      "select details from public.audit_logs where action = 'instrument.verified' order by created_at desc limit 1",
    );
    expect(rows[0].details.instrument_id).toBe(testcoInstrument);
    expect(rows[0].details.company_id).toBe(testco);
    await db.query("rollback");
  });

  it("re-verifies, overwriting the evidence and auditing the previous values", async () => {
    await db.query("begin");
    await verify();
    await verify({ uri: "https://ngx.test/directory/TESTCO-2", retrievedAt: todayMidnightUtc() });
    expect((await row()).verified_against_uri).toBe("https://ngx.test/directory/TESTCO-2");
    // Both rows share one transaction timestamp, so pick by content, not order:
    // only the second call has something to put in `previous`.
    const { rows } = await db.query<{ details: { previous: { verified_against_uri: string } | null } }>(
      "select details from public.audit_logs where action = 'instrument.verified' and details ->> 'instrument_id' = $1",
      [testcoInstrument],
    );
    expect(rows).toHaveLength(2);
    const replaced = rows.filter((r) => r.details.previous !== null);
    expect(replaced).toHaveLength(1);
    expect(replaced[0].details.previous?.verified_against_uri).toBe("https://ngx.test/directory/TESTCO");
    await db.query("rollback");
  });
});

describe("the approval cascade is untouched", () => {
  it("leaves review_company's approval cascade working, with no evidence required", async () => {
    const { company, instrument } = await makeCompany("Cascadeco Plc", "cascadeco", "CASCDE");
    await db.query("select public.review_company($1, $2, 'approved')", [company, admin]);
    const r = await row(instrument);
    expect(r.review_status).toBe("approved");
    expect(r.verified_retrieved_at).toBeNull();
    expect(r.verified_by).toBeNull();
  });

  it("does not approve an instrument it verifies", async () => {
    await db.query("begin");
    expect((await row()).review_status).toBe("pending");
    await verify();
    expect((await row()).review_status).toBe("pending");
    await db.query("rollback");
  });

  it("verifies an instrument that the cascade already approved", async () => {
    const { company, instrument } = await makeCompany("Afterco Plc", "afterco", "AFTRCO");
    await db.query("select public.review_company($1, $2, 'approved')", [company, admin]);
    await verify({ instrument, actor: financial });
    const r = await row(instrument);
    expect(r.review_status).toBe("approved");
    expect(r.verified_by).toBe(financial);
  });
});

describe("who authored the identity", () => {
  /**
   * The instrument is born at whichever profile version first supplies a ticker,
   * which need not be version 1: upsert_company_profile creates it inside
   * `if clean_symbol is not null`, and a symbol is mandatory only for a listed
   * company. So the author of the identity is the author of the earliest version
   * that carried a symbol, not the author of the company.
   */
  it("flags the person who added the ticker, not the person who created the company", async () => {
    const { rows } = await db.query<{ id: string }>(
      `select public.upsert_company_profile(
         $1, 'Laterco Plc', 'laterco', 'pre_listing', null, null, null, null, null, null, null, null, null
       ) as id`,
      [analyst],
    );
    const company = rows[0].id;
    const none = await db.query<{ n: number }>(
      "select count(*)::int as n from public.instruments where company_id = $1",
      [company],
    );
    expect(none.rows[0].n).toBe(0);

    // `both` adds the ticker at a later version, which creates the instrument.
    await db.query(
      `select public.upsert_company_profile(
         $1, 'Laterco Plc', 'laterco', 'listed', $2, null, null, null, null, null, null, 'LATRCO', 'ticker confirmed'
       )`,
      [both, company],
    );
    const inst = await db.query<{ id: string }>(
      "select id from public.instruments where company_id = $1 and asset_class = 'equity'",
      [company],
    );
    const instrument = inst.rows[0].id;

    await db.query("begin");
    await verify({ instrument, actor: both });
    expect((await row(instrument)).verification_self_approved).toBe(true);
    await db.query("rollback");

    await db.query("update public.platform_settings set value = 'true'::jsonb where key = 'review.require_two_person'");
    try {
      const e = await expectSqlError(verify({ instrument, actor: both }));
      expect(e.code).toBe("42501");
      expect(e.message).toMatch(/other than the person/i);
    } finally {
      await db.query("update public.platform_settings set value = 'false'::jsonb where key = 'review.require_two_person'");
    }
  });

  /**
   * "No symbol-bearing version" and "a symbol-bearing version whose author has
   * been deleted" are different facts. Falling back to the company's own author
   * in the second case would let a third person verify and be recorded as
   * independent of an identity whose author nobody can name.
   */
  it("flags it when the person who added the ticker has been deleted", async () => {
    const departed = await createUser(db, { staff: ["analyst"] });
    const { rows } = await db.query<{ id: string }>(
      `select public.upsert_company_profile(
         $1, 'Partedco Plc', 'partedco', 'pre_listing', null, null, null, null, null, null, null, null, null
       ) as id`,
      [analyst],
    );
    const company = rows[0].id;
    await db.query(
      `select public.upsert_company_profile(
         $1, 'Partedco Plc', 'partedco', 'listed', $2, null, null, null, null, null, null, 'PARTCO', 'ticker added'
       )`,
      [departed, company],
    );
    const inst = await db.query<{ id: string }>(
      "select id from public.instruments where company_id = $1 and asset_class = 'equity'",
      [company],
    );
    const instrument = inst.rows[0].id;

    await db.query("begin");
    await db.query("delete from public.platform_staff where user_id = $1", [departed]);
    await db.query("delete from auth.users where id = $1", [departed]);
    const authors = await db.query<{ version: number; changed_by: string | null; ngx_symbol: string | null }>(
      "select version, changed_by, ngx_symbol from public.company_profile_versions where company_id = $1 order by version",
      [company],
    );
    // The symbol-bearing version survives with no author; the first version still
    // names the person who created the company.
    expect(authors.rows[1].ngx_symbol).toBe("PARTCO");
    expect(authors.rows[1].changed_by).toBeNull();
    expect(authors.rows[0].changed_by).toBe(analyst);

    await verify({ instrument, actor: financial });
    expect((await row(instrument)).verification_self_approved).toBe(true);
    await db.query("rollback");
  });

  it("refuses an instrument that belongs to no company", async () => {
    const { rows } = await db.query<{ id: string }>(
      "insert into public.instruments (asset_class, name) values ('index', 'Test index') returning id",
    );
    const e = await expectSqlError(verify({ instrument: rows[0].id, actor: financial }));
    expect(e.code).toBe("23514");
    expect(e.message).toMatch(/company instrument/i);
  });
});

describe("verification cannot be forged", () => {
  it("gives no client any way to verify an instrument", async () => {
    for (const who of [reader, financial]) {
      await asUser(db, who, async () => {
        const direct = await expectSqlError(
          db.query("update public.instruments set verified_at = now(), verified_by = $1 where id = $2", [
            who,
            testcoInstrument,
          ]),
        );
        expect(direct.code).toBe("42501");
        const call = await expectSqlError(
          db.query("select public.verify_instrument($1, $2, 'TESTCO', 'https://ngx.test/x', null, null, now(), null)", [
            testcoInstrument,
            who,
          ]),
        );
        expect(call.code).toBe("42501");
      });
    }
  });

  it("refuses a direct update that claims verification with no evidence", async () => {
    const e = await expectSqlError(
      db.query(
        `update public.instruments
            set verified_at = now(), verified_by = $1, verification_self_approved = false
          where id = $2`,
        [financial, testcoInstrument],
      ),
    );
    expect(e.code).toBe("23514");
    expect(e.message).toMatch(/instruments_verified_needs_evidence/);
  });

  it("refuses a verified row that does not say whether it was self-verified", async () => {
    const e = await expectSqlError(
      db.query(
        `update public.instruments
            set verified_at = now(), verified_by = $1,
                verified_retrieved_at = now(), verified_against_uri = 'https://ngx.test/x'
          where id = $2`,
        [financial, testcoInstrument],
      ),
    );
    expect(e.code).toBe("23514");
    expect(e.message).toMatch(/instruments_verified_flag_present/);
  });
});

/**
 * Verification attests to a ticker, and the ticker lives in instrument_identifiers,
 * not on the instrument row. upsert_company_profile — open to an analyst, a role
 * that may never verify anything — closes one identifier and opens another against
 * the same instrument, so the evidence must not outlive the identity it certifies.
 * Rule 11: after the ticker changes, a person looks again.
 */
describe("verification follows the ticker", () => {
  const VERIFIED_COLUMNS = [
    "verified_by",
    "verified_at",
    "verification_self_approved",
    "verification_note",
    "verified_against_uri",
    "verified_against_document_id",
    "verified_source_page",
    "verified_retrieved_at",
    "verified_symbol",
  ];

  async function changeProfile(
    company: string,
    over: { symbol?: string | null; description?: string | null; actor?: string } = {},
  ) {
    await db.query(
      `select public.upsert_company_profile(
         $1, 'Testco Holdings Plc', 'testco-holdings', 'listed', $2, null, null, null, $3, null, null, $4, 'Fictional change'
       )`,
      [
        over.actor ?? analyst,
        company,
        over.description === undefined ? null : over.description,
        over.symbol === undefined ? "TESTCO" : over.symbol,
      ],
    );
  }

  it("clears all eight verification columns when an analyst changes the symbol, and records what was discarded", async () => {
    await db.query("begin");
    await verify({ note: "Checked against the directory" });
    const before = await row();
    expect(before.verified_at).not.toBeNull();

    await changeProfile(testco, { symbol: "TESTNEW" });

    const after = await row();
    for (const col of VERIFIED_COLUMNS) expect(after[col], col).toBeNull();

    const { rows } = await db.query<{ actor_user_id: string; details: Record<string, unknown> }>(
      "select actor_user_id, details from public.audit_logs where action = 'instrument.verification_cleared' and details ->> 'instrument_id' = $1",
      [testcoInstrument],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_user_id).toBe(analyst);
    expect(rows[0].details).toMatchObject({
      instrument_id: testcoInstrument,
      company_id: testco,
      old_symbol: "TESTCO",
      new_symbol: "TESTNEW",
      discarded: {
        verified_by: financial,
        self_approved: false,
        verified_against_uri: "https://ngx.test/directory/TESTCO",
        verified_symbol: "TESTCO",
        note: "Checked against the directory",
      },
    });
    expect((rows[0].details.discarded as Record<string, unknown>).verified_at).toBeTruthy();
    expect((rows[0].details.discarded as Record<string, unknown>).verified_retrieved_at).toBeTruthy();
    await db.query("rollback");
  });

  it("keeps the verification when something other than the symbol changes", async () => {
    await db.query("begin");
    await verify();
    await changeProfile(testco, { description: "A fictional description, edited." });
    const after = await row();
    expect(after.verified_at).not.toBeNull();
    expect(after.verified_by).toBe(financial);
    expect(after.verified_against_uri).toBe("https://ngx.test/directory/TESTCO");
    const { rows } = await db.query(
      "select 1 from public.audit_logs where action = 'instrument.verification_cleared' and details ->> 'instrument_id' = $1",
      [testcoInstrument],
    );
    expect(rows).toHaveLength(0);
    await db.query("rollback");
  });

  it("leaves a never-verified instrument alone when its symbol changes, and writes no clearing row", async () => {
    await db.query("begin");
    await changeProfile(testco, { symbol: "TESTNEW" });
    const { rows } = await db.query(
      "select 1 from public.audit_logs where action = 'instrument.verification_cleared' and details ->> 'instrument_id' = $1",
      [testcoInstrument],
    );
    expect(rows).toHaveLength(0);
    await db.query("rollback");
  });

  it("clears a verification recorded before any symbol existed when the first symbol is set", async () => {
    await db.query("begin");
    // An instrument with no ticker at all. upsert_company_profile never makes one,
    // so it is built directly, as the privileged role.
    const { rows: c } = await db.query<{ id: string }>(
      `select public.upsert_company_profile($1, 'Notick Holdings Plc', 'notick-holdings', 'unlisted') as id`,
      [analyst],
    );
    const { rows: i } = await db.query<{ id: string }>(
      "insert into public.instruments (company_id, asset_class, name, currency) values ($1, 'equity', 'Notick Holdings Plc', 'NGN') returning id",
      [c[0].id],
    );
    await db.query(
      `update public.instruments set verified_at = now(), verified_by = $2, verification_self_approved = false,
              verified_retrieved_at = now(), verified_against_uri = 'https://ngx.test/directory/none'
        where id = $1`,
      [i[0].id, financial],
    );
    await db.query(
      `select public.upsert_company_profile(
         $1, 'Notick Holdings Plc', 'notick-holdings', 'listed', $2, null, null, null, null, null, null, 'NOTICK', 'First ticker'
       )`,
      [analyst, c[0].id],
    );
    const after = await row(i[0].id);
    for (const col of VERIFIED_COLUMNS) expect(after[col], col).toBeNull();
    const log = await db.query<{ details: Record<string, unknown> }>(
      "select details from public.audit_logs where action = 'instrument.verification_cleared' and details ->> 'instrument_id' = $1",
      [i[0].id],
    );
    expect(log.rows).toHaveLength(1);
    expect(log.rows[0].details.old_symbol).toBeNull();
    expect(log.rows[0].details.new_symbol).toBe("NOTICK");
    await db.query("rollback");
  });

  it("can be verified again after the clearing, and the new evidence stands", async () => {
    await db.query("begin");
    await verify();
    await changeProfile(testco, { symbol: "TESTNEW" });
    await verify({ uri: "https://ngx.test/directory/TESTNEW" });
    const after = await row();
    expect(after.verified_against_uri).toBe("https://ngx.test/directory/TESTNEW");
    expect(after.verified_at).not.toBeNull();
    // The new evidence is stamped with the ticker it was recorded against.
    expect(after.verified_symbol).toBe("TESTNEW");
    await db.query("rollback");
  });
});

/**
 * The verification names the ticker it checked. Clearing the evidence when the
 * ticker moves is not enough on its own: a verification that was in flight when
 * the ticker moved commits afterwards, and the gate must refuse it by reading
 * what it attests to, not by trusting the order things happened in.
 */
describe("verification names its ticker", () => {
  it("records the instrument's live NGX symbol alongside the evidence", async () => {
    await db.query("begin");
    await verify();
    expect((await row()).verified_symbol).toBe("TESTCO");
    await db.query("rollback");
  });

  it("records the symbol that is live now, not the one the instrument began with", async () => {
    await db.query("begin");
    await db.query(
      `select public.upsert_company_profile(
         $1, 'Testco Holdings Plc', 'testco-holdings', 'listed', $2, null, null, null, null, null, null, 'TESTNEW', 'Fictional ticker change'
       )`,
      [analyst, testco],
    );
    await verify();
    expect((await row()).verified_symbol).toBe("TESTNEW");
    await db.query("rollback");
  });

  it("records no symbol, and says so, for an identity that carried no ticker when it was checked", async () => {
    await db.query("begin");
    const { rows: c } = await db.query<{ id: string }>(
      `select public.upsert_company_profile($1, 'Bare Holdings Plc', 'bare-holdings', 'unlisted') as id`,
      [analyst],
    );
    const { rows: i } = await db.query<{ id: string }>(
      "insert into public.instruments (company_id, asset_class, name, currency) values ($1, 'equity', 'Bare Holdings Plc', 'NGN') returning id",
      [c[0].id],
    );
    await verify({ instrument: i[0].id, uri: "https://ngx.test/directory/none" });
    const r = await row(i[0].id);
    expect(r.verified_at).not.toBeNull();
    expect(r.verified_symbol).toBeNull();
    await db.query("rollback");
  });

  it("writes the symbol it replaced into the audit row of a re-verification", async () => {
    await db.query("begin");
    await verify();
    await verify({ uri: "https://ngx.test/directory/TESTCO-again" });
    const { rows } = await db.query<{ details: { previous: Record<string, unknown> } }>(
      "select details from public.audit_logs where action = 'instrument.verified' and details ->> 'instrument_id' = $1 and details -> 'previous' <> 'null'::jsonb",
      [testcoInstrument],
    );
    expect(rows[0].details.previous.verified_symbol).toBe("TESTCO");
    await db.query("rollback");
  });
});


/**
 * verified_symbol is what a person says they SAW on the cited page, not a value
 * copied from the register. Copying it would only prove continuity: a re-verify
 * with the old page would read the new ticker off the row and stamp it. Asking
 * the verifier to name the ticker, and refusing a name that is not the live one,
 * makes the gate's comparison say something. It remains an attestation by a
 * named person, not a proof.
 */
describe("the verifier names the ticker", () => {
  async function change(symbol: string) {
    await db.query(
      `select public.upsert_company_profile(
         $1, 'Testco Holdings Plc', 'testco-holdings', 'listed', $2, null, null, null, null, null, null, $3, 'Fictional ticker change'
       )`,
      [analyst, testco, symbol],
    );
  }

  /** A refusal inside an open transaction must not poison it for the assertions that follow. */
  async function refuses(o: Input) {
    await db.query("savepoint refused");
    try {
      return await expectSqlError(verify(o));
    } finally {
      await db.query("rollback to savepoint refused");
    }
  }

  it("stores the ticker the verifier said they read", async () => {
    await db.query("begin");
    await verify({ observed: "TESTCO" });
    expect((await row()).verified_symbol).toBe("TESTCO");
    await db.query("rollback");
  });

  it("refuses a ticker that is not the one the instrument carries", async () => {
    await db.query("begin");
    const e = await refuses({ observed: "OTHERCO" });
    expect(e.code).toBe("23514");
    expect(e.message).toMatch(/not the ticker this instrument carries/i);
    expect((await row()).verified_at).toBeNull();
    await db.query("rollback");
  });

  it("refuses 'the page showed no ticker' for an instrument that carries one", async () => {
    await db.query("begin");
    const e = await refuses({ observed: null });
    expect(e.message).toMatch(/not the ticker this instrument carries/i);
    await db.query("rollback");
  });

  it("accepts no ticker for an identity that carries none, and refuses a claimed one", async () => {
    await db.query("begin");
    const { rows: c } = await db.query<{ id: string }>(
      `select public.upsert_company_profile($1, 'Bare Holdings Plc', 'bare-holdings', 'unlisted') as id`,
      [analyst],
    );
    const { rows: i } = await db.query<{ id: string }>(
      "insert into public.instruments (company_id, asset_class, name, currency) values ($1, 'equity', 'Bare Holdings Plc', 'NGN') returning id",
      [c[0].id],
    );
    const e = await refuses({ instrument: i[0].id, observed: "BARE" });
    expect(e.message).toMatch(/not the ticker this instrument carries/i);
    await db.query("rollback");
    await db.query("begin");
    const { rows: c2 } = await db.query<{ id: string }>(
      `select public.upsert_company_profile($1, 'Bare Holdings Plc', 'bare-holdings', 'unlisted') as id`,
      [analyst],
    );
    const { rows: i2 } = await db.query<{ id: string }>(
      "insert into public.instruments (company_id, asset_class, name, currency) values ($1, 'equity', 'Bare Holdings Plc', 'NGN') returning id",
      [c2[0].id],
    );
    await verify({ instrument: i2[0].id, observed: null, uri: "https://ngx.test/directory/none" });
    expect((await row(i2[0].id)).verified_symbol).toBeNull();
    await db.query("rollback");
  });

  it("reads the claim case- and space-insensitively", async () => {
    await db.query("begin");
    await verify({ observed: "  testco " });
    expect((await row()).verified_symbol).toBe("TESTCO");
    await db.query("rollback");
  });

  it("refuses to re-verify a changed ticker with the same stale page and the old ticker", async () => {
    await db.query("begin");
    await verify({ observed: "TESTCO" });
    await change("TESTNEW");
    const e = await refuses({ observed: "TESTCO" });
    expect(e.code).toBe("23514");
    expect(e.message).toMatch(/not the ticker this instrument carries/i);
    expect((await row()).verified_at).toBeNull();
    await db.query("rollback");
  });

  it("refuses evidence retrieved before the live ticker was opened, even when it names the new ticker", async () => {
    await db.query("begin");
    await verify({ observed: "TESTCO" });
    await change("TESTNEW");
    const e = await refuses({ observed: "TESTNEW", retrievedAt: todayMidnightUtc(2) });
    expect(e.code).toBe("23514");
    expect(e.message).toMatch(/before .* ticker|predates/i);
    expect((await row()).verified_at).toBeNull();
    await db.query("rollback");
  });

  it("accepts a verification of the new ticker retrieved after the change", async () => {
    await db.query("begin");
    await verify({ observed: "TESTCO" });
    await change("TESTNEW");
    await verify({ observed: "TESTNEW", uri: "https://ngx.test/directory/TESTNEW" });
    const r = await row();
    expect(r.verified_symbol).toBe("TESTNEW");
    expect(r.verified_at).not.toBeNull();
    await db.query("rollback");
  });

  it("leaves exactly one verify_instrument, taking the observed ticker, and refuses the old arity", async () => {
    const { rows } = await db.query<{ n: number }>(
      "select pronargs::int as n from pg_proc where proname = 'verify_instrument' and pronamespace = 'public'::regnamespace",
    );
    expect(rows.map((r) => r.n)).toEqual([8]);
    const e = await expectSqlError(
      db.query("select public.verify_instrument($1, $2, 'https://ngx.test/x', null, null, now(), null)", [
        testcoInstrument,
        financial,
      ]),
    );
    expect(e.code).toBe("42883");
  });
});
