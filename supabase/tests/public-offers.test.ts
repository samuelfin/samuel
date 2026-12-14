import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createSourceRecord, createTestDatabase, createUser, expectSqlError, sha256 } from "./db";

/**
 * Phase 4 — IPO Centre: tables, guards, entry functions, review functions.
 *
 * Every fixture is fictional; none of these figures describes a real company.
 */

let db: PGlite;
let analyst: string;
let financial: string;
let admin: string;
let reader: string;

let testco: string;
let testcoInstrument: string;
let doc: string;
let source: string;
let licenceId: string;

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

  const made = await makeCompany("Fictional IPO Corp Plc", "fictional-ipo-corp", "FICIPO");
  testco = made.company;
  testcoInstrument = made.instrument;
  doc = await makeDocument(testco);
  source = await createSourceRecord(db, "companies.documents");
}, 180_000);

afterEach(async () => {
  await db.query("rollback").catch(() => undefined);
});

let counter = 0;

async function makeCompany(name: string, slug: string, symbol: string) {
  const { rows } = await db.query<{ id: string }>(
    `select public.upsert_company_profile(
       $1, $2, $3, 'listed', null, null, null, null, null, null, null, $4, null
     ) as id`,
    [analyst, name, slug, symbol],
  );
  await db.query("select public.review_company($1, $2, 'approved')", [rows[0].id, admin]);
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
       'application/pdf', 4096, 'issuer_document', $5, 'https://issuer.test/prospectus.pdf'
     ) as id`,
    [analyst, `Prospectus ${counter}`, `ipo/prospectus-${counter}.pdf`, sha256(`prospectus-${counter}`), companyId],
  );
  await db.query("select public.review_document($1, $2, 'approved')", [rows[0].id, admin]);
  return rows[0].id;
}

type Args = Record<string, unknown>;

async function recordOffer(over: Args = {}, actor = financial) {
  const args: Args = {
    actor_user: actor,
    p_company_id: testco,
    p_offer_type: "ipo",
    p_security_type: "ordinary_shares",
    p_offer_name: "Fictional IPO Corp Initial Public Offering",
    p_price_low: null,
    p_price_high: null,
    p_price_fixed: 10,
    p_price_currency: "NGN",
    p_units_offered: 1000000,
    p_min_application_units: 100,
    p_min_application_value: 1000,
    p_expected_proceeds_low: null,
    p_expected_proceeds_high: null,
    p_proceeds_currency: null,
    p_post_listing_status: null,
    p_document_id: doc,
    p_source_page: 1,
    p_note: null,
    ...over,
  };
  const entries = Object.entries(args);
  const call = entries.map(([k], i) => `${k} => $${i + 1}`).join(", ");
  const { rows } = await db.query<{ id: string }>(
    `select public.record_public_offer(${call}) as id`,
    entries.map(([k, v]) =>
      k === "p_changed_fields" && Array.isArray(v)
        ? `{${v.join(",")}}`
        : v,
    ),
  );
  return rows[0].id;
}

async function reviewOffer(id: string, decision: "approved" | "rejected", actor = admin, reason: string | null = null) {
  await db.query("select public.review_public_offer($1, $2, $3, $4)", [id, actor, decision, reason]);
}

async function withdrawOffer(id: string, reason = "Withdrawn for the fixture", actor = financial) {
  await db.query("select public.withdraw_public_offer($1, $2, $3)", [id, actor, reason]);
}

async function correctOffer(previous: string, fields: string[], over: Args = {}, reason = "Corrected for the fixture", actor = financial) {
  return recordOffer(
    { p_supersedes_id: previous, p_changed_fields: fields, p_correction_reason: reason, ...over },
    actor,
  );
}

async function approvedOffer(over: Args = {}) {
  const id = await recordOffer(over);
  await reviewOffer(id, "approved");
  return id;
}

// ---------------------------------------------------------------------------
// Happy path: public_offers
// ---------------------------------------------------------------------------

describe("public_offers", () => {
  it("tables exist", async () => {
    for (const table of [
      "public_offers",
      "public_offer_milestones",
      "public_offer_documents",
      "public_offer_risks",
      "public_offer_participation_channels",
    ]) {
      const { rows } = await db.query(
        "select 1 from information_schema.tables where table_schema = 'public' and table_name = $1",
        [table],
      );
      expect(rows.length, `${table} should exist`).toBe(1);
    }
  });

  it("records a pending offer through the entry function", async () => {
    const id = await recordOffer();
    const { rows } = await db.query<Record<string, unknown>>(
      "select * from public.public_offers where id = $1",
      [id],
    );
    expect(rows[0].review_status).toBe("pending");
    expect(rows[0].offer_type).toBe("ipo");
    expect(rows[0].version).toBe(1);
    expect(rows[0].root_offer_id).toBe(id);
    expect(rows[0].recorded_by).toBe(financial);
  });

  it("approves an offer", async () => {
    const id = await recordOffer();
    await reviewOffer(id, "approved");
    const { rows } = await db.query<Record<string, unknown>>(
      "select review_status, reviewed_by from public.public_offers where id = $1",
      [id],
    );
    expect(rows[0].review_status).toBe("approved");
    expect(rows[0].reviewed_by).toBe(admin);
  });

  it("rejects an offer with reason", async () => {
    const id = await recordOffer();
    await reviewOffer(id, "rejected", admin, "Prospectus incomplete");
    const { rows } = await db.query<Record<string, unknown>>(
      "select review_status, review_reason from public.public_offers where id = $1",
      [id],
    );
    expect(rows[0].review_status).toBe("rejected");
    expect(rows[0].review_reason).toBe("Prospectus incomplete");
  });

  it("withdraws an approved offer with reason", async () => {
    const id = await approvedOffer();
    await withdrawOffer(id, "Offer cancelled by issuer");
    const { rows } = await db.query<Record<string, unknown>>(
      "select review_status, withdrawal_reason from public.public_offers where id = $1",
      [id],
    );
    expect(rows[0].review_status).toBe("withdrawn");
    expect(rows[0].withdrawal_reason).toBe("Offer cancelled by issuer");
  });

  it("corrects an approved offer with version chain", async () => {
    const v1 = await approvedOffer();
    const v2 = await correctOffer(v1, ["price_fixed"], { p_price_fixed: 12 });
    const { rows } = await db.query<Record<string, unknown>>(
      "select version, root_offer_id, supersedes_id, changed_fields from public.public_offers where id = $1",
      [v2],
    );
    expect(rows[0].version).toBe(2);
    expect(rows[0].root_offer_id).toBe(v1);
    expect(rows[0].supersedes_id).toBe(v1);
    expect(rows[0].changed_fields).toContain("price_fixed");
  });

  it("supersedes v1 when v2 is approved", async () => {
    const v1 = await approvedOffer();
    const v2 = await correctOffer(v1, ["price_fixed"], { p_price_fixed: 15 });
    await reviewOffer(v2, "approved");
    const { rows } = await db.query<Record<string, unknown>>(
      "select review_status from public.public_offers where id = $1",
      [v1],
    );
    expect(rows[0].review_status).toBe("superseded");
  });
});

// ---------------------------------------------------------------------------
// Happy path: milestones
// ---------------------------------------------------------------------------

describe("public_offer_milestones", () => {
  it("records and reviews a milestone", async () => {
    const offer = await approvedOffer();
    const { rows } = await db.query<{ id: string }>(
      `select public.record_public_offer_milestone($1, $2, 'opening', '2027-01-15', 'day', $3, 1, null) as id`,
      [financial, offer, doc],
    );
    const msId = rows[0].id;
    const ms = await db.query<Record<string, unknown>>(
      "select * from public.public_offer_milestones where id = $1",
      [msId],
    );
    expect(ms.rows[0].review_status).toBe("pending");
    expect(ms.rows[0].milestone_type).toBe("opening");

    await db.query("select public.review_public_offer_milestone($1, $2, 'approved')", [msId, admin]);
    const after = await db.query<Record<string, unknown>>(
      "select review_status from public.public_offer_milestones where id = $1",
      [msId],
    );
    expect(after.rows[0].review_status).toBe("approved");
  });
});

// ---------------------------------------------------------------------------
// Happy path: offer documents
// ---------------------------------------------------------------------------

describe("public_offer_documents", () => {
  it("records and reviews an offer document", async () => {
    const offer = await approvedOffer();
    const { rows } = await db.query<{ id: string }>(
      `select public.record_public_offer_document($1, $2, $3, 'prospectus', null) as id`,
      [financial, offer, doc],
    );
    const odId = rows[0].id;
    const od = await db.query<Record<string, unknown>>(
      "select * from public.public_offer_documents where id = $1",
      [odId],
    );
    expect(od.rows[0].review_status).toBe("pending");
    expect(od.rows[0].role).toBe("prospectus");

    await db.query("select public.review_public_offer_document($1, $2, 'approved')", [odId, admin]);
    const after = await db.query<Record<string, unknown>>(
      "select review_status from public.public_offer_documents where id = $1",
      [odId],
    );
    expect(after.rows[0].review_status).toBe("approved");
  });
});

// ---------------------------------------------------------------------------
// Happy path: risks
// ---------------------------------------------------------------------------

describe("public_offer_risks", () => {
  it("records and reviews a risk", async () => {
    const offer = await approvedOffer();
    const { rows } = await db.query<{ id: string }>(
      `select public.record_public_offer_risk($1, $2, 'Market risk', 'The share price may fall below the offer price', $3, 5, null) as id`,
      [financial, offer, doc],
    );
    const riskId = rows[0].id;
    const rk = await db.query<Record<string, unknown>>(
      "select * from public.public_offer_risks where id = $1",
      [riskId],
    );
    expect(rk.rows[0].review_status).toBe("pending");
    expect(rk.rows[0].risk_category).toBe("Market risk");

    await db.query("select public.review_public_offer_risk($1, $2, 'approved')", [riskId, admin]);
    const after = await db.query<Record<string, unknown>>(
      "select review_status from public.public_offer_risks where id = $1",
      [riskId],
    );
    expect(after.rows[0].review_status).toBe("approved");
  });
});

// ---------------------------------------------------------------------------
// Happy path: participation channels
// ---------------------------------------------------------------------------

describe("public_offer_participation_channels", () => {
  it("records and reviews a channel with evidence", async () => {
    const offer = await approvedOffer();
    const { rows } = await db.query<{ id: string }>(
      `select public.record_public_offer_channel($1, $2, 'Stanbic IBTC Stockbrokers', 'stockbroker', 'https://stanbicibtc.example.test/apply', $3, 3, null) as id`,
      [financial, offer, doc],
    );
    const chId = rows[0].id;
    const ch = await db.query<Record<string, unknown>>(
      "select * from public.public_offer_participation_channels where id = $1",
      [chId],
    );
    expect(ch.rows[0].review_status).toBe("pending");
    expect(ch.rows[0].channel_type).toBe("stockbroker");
    expect(ch.rows[0].link).toBe("https://stanbicibtc.example.test/apply");

    await db.query("select public.review_public_offer_channel($1, $2, 'approved')", [chId, admin]);
    const after = await db.query<Record<string, unknown>>(
      "select review_status from public.public_offer_participation_channels where id = $1",
      [chId],
    );
    expect(after.rows[0].review_status).toBe("approved");
  });
});

// ---------------------------------------------------------------------------
// Born-pending guard
// ---------------------------------------------------------------------------

describe("born-pending guard", () => {
  it("refuses a public_offer born approved", async () => {
    const id = randomUUID();
    const err = await expectSqlError(
      db.query(
        `insert into public.public_offers (
          id, company_id, offer_type, security_type, offer_name,
          price_fixed, price_currency, document_id, source_page, source_record_id,
          root_offer_id, review_status, recorded_by
        ) values ($1, $2, 'ipo', 'ordinary_shares', 'Born approved test',
          10, 'NGN', $3, 1, $4, $1, 'approved', $5)`,
        [id, testco, doc, source, financial],
      ),
    );
    expect(err.message).toMatch(/recorded pending/i);
  });
});

// ===========================================================================
// ATTACK TESTS (permanent)
// ===========================================================================

describe("Attack tests", () => {

  // 1. Role enforcement
  describe("1. Role enforcement", () => {
    it("analyst cannot record a public offer", async () => {
      const err = await expectSqlError(recordOffer({}, analyst));
      expect(err.code).toBe("42501");
    });

    it("reader cannot record a public offer", async () => {
      const err = await expectSqlError(recordOffer({}, reader));
      expect(err.code).toBe("42501");
    });

    it("financial_analyst can record", async () => {
      const id = await recordOffer({}, financial);
      expect(id).toBeTruthy();
    });

    it("platform_admin can record", async () => {
      const adminFinancial = await createUser(db, { admin: true, staff: ["financial_analyst"] });
      const id = await recordOffer({}, adminFinancial);
      expect(id).toBeTruthy();
    });
  });

  // 2. Direct mutation: INSERT/UPDATE/DELETE bypass refused
  describe("2. Direct mutation bypass refused", () => {
    it("authenticated user cannot INSERT directly", async () => {
      const id = randomUUID();
      const err = await expectSqlError(
        asUser(db, reader, () =>
          db.query(
            `insert into public.public_offers (
              id, company_id, offer_type, security_type, offer_name,
              price_fixed, price_currency, document_id, source_page, source_record_id,
              root_offer_id, review_status, recorded_by
            ) values ($1, $2, 'ipo', 'ordinary_shares', 'Direct insert',
              10, 'NGN', $3, 1, $4, $1, 'pending', $5)`,
            [id, testco, doc, source, reader],
          ),
        ),
      );
      expect(err.code).toBe("42501");
    });

    it("authenticated user cannot UPDATE directly", async () => {
      const id = await recordOffer();
      const err = await expectSqlError(
        asUser(db, financial, () =>
          db.query("update public.public_offers set offer_name = 'Hacked' where id = $1", [id]),
        ),
      );
      expect(err.code).toBe("42501");
    });

    it("authenticated user cannot DELETE directly", async () => {
      const id = await recordOffer();
      const err = await expectSqlError(
        asUser(db, financial, () =>
          db.query("delete from public.public_offers where id = $1", [id]),
        ),
      );
      expect(err.code).toBe("42501");
    });

    it("service_role DELETE is refused by trigger", async () => {
      const id = await recordOffer();
      const err = await expectSqlError(
        db.query("delete from public.public_offers where id = $1", [id]),
      );
      expect(err.message).toMatch(/append-only/i);
    });
  });

  // 3. Declared-diff attacks
  describe("3. Declared-diff attacks", () => {
    it("declaring a field changed when it did not change is refused", async () => {
      const v1 = await approvedOffer();
      const err = await expectSqlError(
        correctOffer(v1, ["price_fixed"], {}),
      );
      expect(err.message).toMatch(/declares.*changed.*same/i);
    });

    it("changing a field without declaring it is refused", async () => {
      const v1 = await approvedOffer();
      const err = await expectSqlError(
        correctOffer(v1, ["offer_name"], { p_offer_name: "Changed name", p_price_fixed: 20 }),
      );
      expect(err.message).toMatch(/changes.*does not declare/i);
    });

    it("a first version with changed_fields is refused", async () => {
      const err = await expectSqlError(
        recordOffer({ p_changed_fields: ["price_fixed"] }),
      );
      expect(err.message).toMatch(/first version has no changed fields/i);
    });
  });

  // 4. Cross-company supersede
  describe("4. Cross-company supersede", () => {
    it("offer on company A cannot supersede offer on company B", async () => {
      const other = await makeCompany("Other Corp Plc", "other-corp", "OTHCORP");
      const otherDoc = await makeDocument(other.company);
      const v1 = await approvedOffer();
      const err = await expectSqlError(
        recordOffer({
          p_company_id: other.company,
          p_document_id: otherDoc,
          p_supersedes_id: v1,
          p_changed_fields: ["price_fixed"],
          p_correction_reason: "Cross-company attack",
          p_price_fixed: 20,
        }),
      );
      expect(err.message).toMatch(/same company/i);
    });
  });

  // 5. Text injection
  describe("5. Text injection", () => {
    it("control characters in offer_name are refused", async () => {
      const err = await expectSqlError(
        recordOffer({ p_offer_name: "Offer\x00Name" }),
      );
      expect(err.message).toMatch(/control character|invalid byte sequence/i);
    });

    it("null byte in note is refused", async () => {
      const err = await expectSqlError(
        recordOffer({ p_note: "Note with \x00 null" }),
      );
      expect(err.message).toMatch(/control character|invalid byte sequence/i);
    });

    it("SQL injection in offer_name does not execute", async () => {
      const id = await recordOffer({
        p_offer_name: "Robert'); DROP TABLE public_offers;--",
      });
      expect(id).toBeTruthy();
      const { rows } = await db.query(
        "select 1 from information_schema.tables where table_name = 'public_offers'",
      );
      expect(rows.length).toBe(1);
    });
  });

  // 6. Numeric boundaries
  describe("6. Numeric boundaries", () => {
    it("negative price is refused", async () => {
      const err = await expectSqlError(
        recordOffer({ p_price_fixed: -5 }),
      );
      expect(err.message).toMatch(/positive/i);
    });

    it("zero units is refused", async () => {
      const err = await expectSqlError(
        recordOffer({ p_units_offered: 0 }),
      );
      expect(err.message).toMatch(/positive/i);
    });

    it("negative expected proceeds is refused", async () => {
      const err = await expectSqlError(
        recordOffer({ p_expected_proceeds_low: -100, p_expected_proceeds_high: -50, p_proceeds_currency: "NGN" }),
      );
      expect(err.message).toMatch(/positive/i);
    });
  });

  // 7. Published predicate — reader base-table queries (each with positive control)
  describe("7. Published predicate guards on base tables", () => {
    // Helper: make a fully published IPO (approved offer + approved regulator_approval doc)
    async function publishedIpo(over: Args = {}) {
      const offerId = await recordOffer(over);
      await reviewOffer(offerId, "approved");
      const offerDocId = await db.query<{ id: string }>(
        `select public.record_public_offer_document($1, $2, $3, 'regulator_approval', null) as id`,
        [financial, offerId, doc],
      );
      await db.query("select public.review_public_offer_document($1, $2, 'approved')", [
        offerDocId.rows[0].id, admin,
      ]);
      return offerId;
    }

    it("7a. reader cannot see approved channels when switch is off; can when on", async () => {
      const offerId = await publishedIpo();
      const chanId = await db.query<{ id: string }>(
        `select public.record_public_offer_channel($1, $2, 'Test Broker', 'stockbroker', null, $3, 1, null) as id`,
        [financial, offerId, doc],
      );
      await db.query("select public.review_public_offer_channel($1, $2, 'approved')", [
        chanId.rows[0].id, admin,
      ]);

      // Switch off — reader sees nothing
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'false'::jsonb, $1)",
        [admin],
      );
      const hidden = await asUser(db, reader, () =>
        db.query<{ id: string }>(
          "select id from public.public_offer_participation_channels where offer_id = $1",
          [offerId],
        ),
      );
      expect(hidden.rows.length).toBe(0);

      // Positive control: switch on — reader sees the channel
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'true'::jsonb, $1)",
        [admin],
      );
      const visible = await asUser(db, reader, () =>
        db.query<{ id: string }>(
          "select id from public.public_offer_participation_channels where offer_id = $1",
          [offerId],
        ),
      );
      expect(visible.rows.length).toBe(1);

      // Reset
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'false'::jsonb, $1)",
        [admin],
      );
    });

    it("7b. reader cannot see IPO without regulator doc; can after adding one", async () => {
      // Approved offer with NO regulator_approval or exchange_notice document
      const offerId = await recordOffer();
      await reviewOffer(offerId, "approved");

      const hidden = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.public_offers where id = $1", [offerId]),
      );
      expect(hidden.rows.length).toBe(0);

      // Positive control: add the regulator_approval document → now visible
      const offerDocId = await db.query<{ id: string }>(
        `select public.record_public_offer_document($1, $2, $3, 'regulator_approval', null) as id`,
        [financial, offerId, doc],
      );
      await db.query("select public.review_public_offer_document($1, $2, 'approved')", [
        offerDocId.rows[0].id, admin,
      ]);
      const visible = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.public_offers where id = $1", [offerId]),
      );
      expect(visible.rows.length).toBe(1);
    });

    it("7c. reader sees published offer; cannot see it after source licence lapses", async () => {
      const offerId = await publishedIpo();

      // Positive control: reader sees it while licence is active
      const visible = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.public_offers where id = $1", [offerId]),
      );
      expect(visible.rows.length).toBe(1);

      // Deactivate the dataset → hidden
      await db.query("update public.datasets set is_active = false where id = 'companies.documents'");
      const hidden = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.public_offers where id = $1", [offerId]),
      );
      expect(hidden.rows.length).toBe(0);

      // Restore
      await db.query("update public.datasets set is_active = true where id = 'companies.documents'");
    });

    it("7d. reader cannot see children of an unpublished offer", async () => {
      // Approved offer with no regulator doc = unpublished IPO
      const offerId = await recordOffer();
      await reviewOffer(offerId, "approved");

      const msId = await db.query<{ id: string }>(
        `select public.record_public_offer_milestone($1, $2, 'opening', '2027-03-01', 'day', $3, 1, null) as id`,
        [financial, offerId, doc],
      );
      await db.query("select public.review_public_offer_milestone($1, $2, 'approved')", [
        msId.rows[0].id, admin,
      ]);

      const riskId = await db.query<{ id: string }>(
        `select public.record_public_offer_risk($1, $2, 'market', 'Fictional risk summary for the fixture', $3, 1, null) as id`,
        [financial, offerId, doc],
      );
      await db.query("select public.review_public_offer_risk($1, $2, 'approved')", [
        riskId.rows[0].id, admin,
      ]);

      const milestones = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.public_offer_milestones where offer_id = $1", [offerId]),
      );
      expect(milestones.rows.length).toBe(0);

      const risks = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.public_offer_risks where offer_id = $1", [offerId]),
      );
      expect(risks.rows.length).toBe(0);
    });

    it("7e. child with lapsed source is hidden even when parent offer is published", async () => {
      const offerId = await publishedIpo();

      // Create a second dataset + licence for the milestone's own source
      const { rows: lic2 } = await db.query<{ id: string }>(
        `insert into public.data_licences (provider_id, product, status, allows_display)
         values ('issuer_ir', 'Milestone notices', 'active', true) returning id`,
      );
      await db.query(
        "insert into public.datasets (id, provider_id, description, frequency, licence_id, is_active) values ('offers.milestones', 'issuer_ir', 'Milestone notices', 'per_event', $1, true) on conflict (id) do update set licence_id = $1, is_active = true",
        [lic2[0].id],
      );

      // Create a document on the second dataset so its source_record comes from there
      counter += 1;
      const { rows: msDocRows } = await db.query<{ id: string }>(
        `select public.record_uploaded_document(
           $1, 'offers.milestones', 'issuer_ir', 'circular', $2, $3, $4,
           'application/pdf', 4096, 'issuer_document', $5, 'https://issuer.test/milestone-notice.pdf'
         ) as id`,
        [analyst, `Milestone Notice ${counter}`, `ipo/milestone-${counter}.pdf`, sha256(`milestone-${counter}`), testco],
      );
      await db.query("select public.review_document($1, $2, 'approved')", [msDocRows[0].id, admin]);

      // Record and approve a milestone citing this second-dataset document
      const msId = await db.query<{ id: string }>(
        `select public.record_public_offer_milestone($1, $2, 'opening', '2027-06-01', 'day', $3, 1, null) as id`,
        [financial, offerId, msDocRows[0].id],
      );
      await db.query("select public.review_public_offer_milestone($1, $2, 'approved')", [
        msId.rows[0].id, admin,
      ]);

      // Positive control: reader sees the milestone while its own source is active
      const visible = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.public_offer_milestones where id = $1", [msId.rows[0].id]),
      );
      expect(visible.rows.length).toBe(1);

      // Deactivate only the milestone's dataset — reader loses the milestone
      await db.query("update public.datasets set is_active = false where id = 'offers.milestones'");
      const hidden = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.public_offer_milestones where id = $1", [msId.rows[0].id]),
      );
      expect(hidden.rows.length).toBe(0);

      // But the parent offer is still visible (its own source is fine)
      const offerStillVisible = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.public_offers where id = $1", [offerId]),
      );
      expect(offerStillVisible.rows.length).toBe(1);

      // Restore
      await db.query("update public.datasets set is_active = true where id = 'offers.milestones'");
    });
  });

  // 15. withdraw_public_offer_child refuses unknown table names
  describe("15. withdraw_public_offer_child table allowlist", () => {
    it("refuses a table name outside the allowlist", async () => {
      const err = await expectSqlError(
        db.query(
          "select public.withdraw_public_offer_child('platform_settings', $1, $2, 'Testing allowlist')",
          [randomUUID(), financial],
        ),
      );
      expect(err.message).toMatch(/unknown child table/i);
    });
  });

  // 14. Switch admin-only
  describe("14. Switch admin-only: non-platform_admin cannot change show_participation_channels", () => {
    it("financial_analyst cannot change the setting", async () => {
      const err = await expectSqlError(
        db.query(
          "select public.set_platform_setting('ipo.show_participation_channels', 'true'::jsonb, $1)",
          [financial],
        ),
      );
      expect(err.code).toBe("42501");
      expect(err.message).toMatch(/not a platform administrator/i);
    });

    it("reader cannot change the setting", async () => {
      const err = await expectSqlError(
        db.query(
          "select public.set_platform_setting('ipo.show_participation_channels', 'true'::jsonb, $1)",
          [reader],
        ),
      );
      expect(err.code).toBe("42501");
    });

    it("platform_admin can change the setting and it is audit-logged", async () => {
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'true'::jsonb, $1)",
        [admin],
      );
      const { rows } = await db.query<{ value: unknown }>(
        "select value from public.platform_settings where key = 'ipo.show_participation_channels'",
      );
      expect(rows[0].value).toBe(true);

      const logs = await db.query<{ action: string; details: Record<string, unknown> }>(
        "select action, details from public.audit_logs where action = 'platform.setting.changed' and details->>'key' = 'ipo.show_participation_channels' order by created_at desc limit 1",
      );
      expect(logs.rows.length).toBe(1);
      expect(logs.rows[0].details.to).toBe(true);
      expect(logs.rows[0].details.from).toBe(false);

      // Reset
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'false'::jsonb, $1)",
        [admin],
      );
    });

    it("authenticated user cannot UPDATE platform_settings directly via RLS", async () => {
      const err = await expectSqlError(
        asUser(db, financial, () =>
          db.query(
            "update public.platform_settings set value = 'true'::jsonb where key = 'ipo.show_participation_channels'",
          ),
        ),
      );
      expect(err.code).toBe("42501");
    });
  });

  // =========================================================================
  // Reader projection view tests (Task 2, attack tests 7v–11v)
  // =========================================================================
  // These test the reader_* views specifically, complementing the base-table
  // RLS tests (7a–7e) above. Each has a positive control.

  describe("Reader projection views exist", () => {
    it("all five views exist", async () => {
      for (const view of [
        "reader_public_offers",
        "reader_public_offer_milestones",
        "reader_public_offer_documents",
        "reader_public_offer_risks",
        "reader_public_offer_channels",
      ]) {
        const { rows } = await db.query(
          "select 1 from information_schema.views where table_schema = 'public' and table_name = $1",
          [view],
        );
        expect(rows.length, `${view} should exist`).toBe(1);
      }
    });
  });

  describe("Reader projection views — published predicate", () => {
    // Helper: make a fully published IPO via views
    async function publishedIpoForViews(over: Args = {}) {
      const offerId = await recordOffer(over);
      await reviewOffer(offerId, "approved");
      const offerDocId = await db.query<{ id: string }>(
        `select public.record_public_offer_document($1, $2, $3, 'regulator_approval', null) as id`,
        [financial, offerId, doc],
      );
      await db.query("select public.review_public_offer_document($1, $2, 'approved')", [
        offerDocId.rows[0].id, admin,
      ]);
      return offerId;
    }

    it("7v. IPO without regulator doc invisible in reader_public_offers; visible after adding doc", async () => {
      const offerId = await recordOffer();
      await reviewOffer(offerId, "approved");

      const hidden = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.reader_public_offers where id = $1", [offerId]),
      );
      expect(hidden.rows.length).toBe(0);

      // Positive control: add regulator_approval → visible
      const offerDocId = await db.query<{ id: string }>(
        `select public.record_public_offer_document($1, $2, $3, 'regulator_approval', null) as id`,
        [financial, offerId, doc],
      );
      await db.query("select public.review_public_offer_document($1, $2, 'approved')", [
        offerDocId.rows[0].id, admin,
      ]);
      const visible = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.reader_public_offers where id = $1", [offerId]),
      );
      expect(visible.rows.length).toBe(1);
    });

    it("8v. secondary offer on unverified instrument invisible; visible after verification", async () => {
      // Create a second company for a rights issue — instrument not yet verified
      const co2 = await makeCompany("Secondary Offer Corp Plc", "secondary-offer-corp", "SECOFF");
      const doc2 = await makeDocument(co2.company);

      const offerId = await recordOffer({
        p_company_id: co2.company,
        p_offer_type: "rights_issue",
        p_offer_name: "Secondary Offer Corp Rights Issue",
        p_document_id: doc2,
      });
      await reviewOffer(offerId, "approved");

      // Instrument not verified → invisible through the view
      const hidden = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.reader_public_offers where id = $1", [offerId]),
      );
      expect(hidden.rows.length).toBe(0);

      // Positive control: verify the instrument → visible
      await db.query(
        `select public.verify_instrument($1, $2, 'SECOFF', 'https://ngxgroup.com/listing/SECOFF', null, null, $3, null)`,
        [co2.instrument, admin, new Date().toISOString()],
      );
      const visible = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.reader_public_offers where id = $1", [offerId]),
      );
      expect(visible.rows.length).toBe(1);
    });

    it("9v. licence lapse hides offer from reader_public_offers; visible before lapse", async () => {
      const offerId = await publishedIpoForViews();

      // Positive control: visible while licence active
      const visible = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.reader_public_offers where id = $1", [offerId]),
      );
      expect(visible.rows.length).toBe(1);

      // Deactivate dataset → hidden
      await db.query("update public.datasets set is_active = false where id = 'companies.documents'");
      const hidden = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.reader_public_offers where id = $1", [offerId]),
      );
      expect(hidden.rows.length).toBe(0);

      // Restore
      await db.query("update public.datasets set is_active = true where id = 'companies.documents'");
    });

    it("10v. pending channel never appears in reader_public_offer_channels", async () => {
      const offerId = await publishedIpoForViews();
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'true'::jsonb, $1)",
        [admin],
      );

      // Record a channel but do NOT approve it
      await db.query<{ id: string }>(
        `select public.record_public_offer_channel($1, $2, 'Pending Broker', 'stockbroker', null, $3, 1, null) as id`,
        [financial, offerId, doc],
      );

      const hidden = await asUser(db, reader, () =>
        db.query<{ id: string }>(
          "select id from public.reader_public_offer_channels where offer_id = $1",
          [offerId],
        ),
      );
      expect(hidden.rows.length).toBe(0);

      // Positive control: approve the channel → visible
      const pending = await db.query<{ id: string }>(
        "select id from public.public_offer_participation_channels where offer_id = $1 and review_status = 'pending'",
        [offerId],
      );
      await db.query("select public.review_public_offer_channel($1, $2, 'approved')", [
        pending.rows[0].id, admin,
      ]);
      const visible = await asUser(db, reader, () =>
        db.query<{ id: string }>(
          "select id from public.reader_public_offer_channels where offer_id = $1",
          [offerId],
        ),
      );
      expect(visible.rows.length).toBe(1);

      // Reset
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'false'::jsonb, $1)",
        [admin],
      );
    });

    it("11v. channel settings switch hides approved channels from reader_public_offer_channels", async () => {
      const offerId = await publishedIpoForViews();
      const chanId = await db.query<{ id: string }>(
        `select public.record_public_offer_channel($1, $2, 'Visible Broker', 'stockbroker', null, $3, 1, null) as id`,
        [financial, offerId, doc],
      );
      await db.query("select public.review_public_offer_channel($1, $2, 'approved')", [
        chanId.rows[0].id, admin,
      ]);

      // Switch off → invisible
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'false'::jsonb, $1)",
        [admin],
      );
      const hidden = await asUser(db, reader, () =>
        db.query<{ id: string }>(
          "select id from public.reader_public_offer_channels where offer_id = $1",
          [offerId],
        ),
      );
      expect(hidden.rows.length).toBe(0);

      // Positive control: switch on → visible
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'true'::jsonb, $1)",
        [admin],
      );
      const visible = await asUser(db, reader, () =>
        db.query<{ id: string }>(
          "select id from public.reader_public_offer_channels where offer_id = $1",
          [offerId],
        ),
      );
      expect(visible.rows.length).toBe(1);

      // Reset
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'false'::jsonb, $1)",
        [admin],
      );
    });

    it("milestones and risks visible through views when parent offer is published", async () => {
      const offerId = await publishedIpoForViews();

      const msId = await db.query<{ id: string }>(
        `select public.record_public_offer_milestone($1, $2, 'opening', '2027-04-01', 'day', $3, 1, null) as id`,
        [financial, offerId, doc],
      );
      await db.query("select public.review_public_offer_milestone($1, $2, 'approved')", [
        msId.rows[0].id, admin,
      ]);

      const riskId = await db.query<{ id: string }>(
        `select public.record_public_offer_risk($1, $2, 'market', 'Fictional risk for view test', $3, 1, null) as id`,
        [financial, offerId, doc],
      );
      await db.query("select public.review_public_offer_risk($1, $2, 'approved')", [
        riskId.rows[0].id, admin,
      ]);

      // Positive control: reader sees milestones and risks through views
      const milestones = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.reader_public_offer_milestones where offer_id = $1", [offerId]),
      );
      expect(milestones.rows.length).toBe(1);

      const risks = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.reader_public_offer_risks where offer_id = $1", [offerId]),
      );
      expect(risks.rows.length).toBe(1);
    });

    it("documents visible through reader_public_offer_documents when parent is published", async () => {
      const offerId = await publishedIpoForViews();

      // The regulator_approval doc was already added by publishedIpoForViews
      const docs = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.reader_public_offer_documents where offer_id = $1", [offerId]),
      );
      expect(docs.rows.length).toBeGreaterThanOrEqual(1);
    });

    it("pending offer never appears in reader_public_offers", async () => {
      const offerId = await recordOffer();

      const hidden = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.reader_public_offers where id = $1", [offerId]),
      );
      expect(hidden.rows.length).toBe(0);
    });

    it("rejected offer never appears in reader_public_offers", async () => {
      const offerId = await recordOffer();
      await reviewOffer(offerId, "rejected", admin, "Not ready");

      const hidden = await asUser(db, reader, () =>
        db.query<{ id: string }>("select id from public.reader_public_offers where id = $1", [offerId]),
      );
      expect(hidden.rows.length).toBe(0);
    });

    it("withdrawn channel excluded from reader_public_offer_channels", async () => {
      const offerId = await publishedIpoForViews();
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'true'::jsonb, $1)",
        [admin],
      );

      const chanId = await db.query<{ id: string }>(
        `select public.record_public_offer_channel($1, $2, 'Withdrawn Broker', 'stockbroker', null, $3, 1, null) as id`,
        [financial, offerId, doc],
      );
      await db.query("select public.review_public_offer_channel($1, $2, 'approved')", [
        chanId.rows[0].id, admin,
      ]);

      // Visible while approved
      const before = await asUser(db, reader, () =>
        db.query<{ id: string }>(
          "select id from public.reader_public_offer_channels where id = $1",
          [chanId.rows[0].id],
        ),
      );
      expect(before.rows.length).toBe(1);

      // Withdraw → no longer in reader view
      await db.query(
        "select public.withdraw_public_offer_child('public_offer_participation_channels', $1, $2, 'Broker withdrew')",
        [chanId.rows[0].id, financial],
      );
      const after = await asUser(db, reader, () =>
        db.query<{ id: string }>(
          "select id from public.reader_public_offer_channels where id = $1",
          [chanId.rows[0].id],
        ),
      );
      expect(after.rows.length).toBe(0);

      // Reset
      await db.query(
        "select public.set_platform_setting('ipo.show_participation_channels', 'false'::jsonb, $1)",
        [admin],
      );
    });
  });
});
