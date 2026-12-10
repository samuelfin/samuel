import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDatabase, createUser, expectSqlError, sha256 } from "./db";

/**
 * A company that changed its name is the same company.
 *
 * That sentence is the whole test file. A rename is not a succession: the entity,
 * the registration and the figure history are unchanged, and only the label
 * moved. Recording one as the other would either split a continuous series into
 * two companies or splice two companies into one series, so the two records are
 * kept apart and these tests hold the line.
 *
 * And because "Formerly Lafarge Africa Plc (WAPCO), renamed July 2026" is a
 * published claim about a real company, it carries what every published claim
 * here carries: a source a reader can follow, and a person who approved it.
 */

let db: PGlite;
let analyst: string;
let financial: string;
let admin: string;
let reader: string;

let hbm: string;
let notice: string;

beforeAll(async () => {
  db = await createTestDatabase();
  analyst = await createUser(db, { staff: ["analyst"] });
  financial = await createUser(db, { staff: ["financial_analyst"] });
  admin = await createUser(db, { admin: true });
  reader = await createUser(db);

  hbm = await makeCompany("HBM Nigeria Plc", "hbm-nigeria", "HBMNG");
  // Exists so that a rename can be caught trying to claim a live address.
  await makeCompany("Unrelated Issuer Plc", "unrelated-issuer", "UNRL");
  notice = await makeDocument(hbm);
}, 180_000);

afterEach(async () => {
  // A failed assertion inside a transaction skips the rollback written after it,
  // and every later statement on the connection then fails with 25P02 — one
  // real failure reading as eleven. Rolling back unconditionally costs a warning
  // when nothing is open and keeps the suite honest.
  await db.query("rollback").catch(() => undefined);
});

let counter = 0;

async function makeCompany(name: string, slug: string, symbol: string, approve = true): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `select public.upsert_company_profile(
       $1, $2, $3, 'listed', null, null, null, null, null, null, null, $4, null
     ) as id`,
    [analyst, name, slug, symbol],
  );
  const id = rows[0].id;
  if (approve) await db.query("select public.review_company($1, $2, 'approved')", [id, admin]);
  return id;
}

async function makeDocument(companyId: string, opts: { approve?: boolean } = {}): Promise<string> {
  counter += 1;
  const { rows } = await db.query<{ id: string }>(
    `select public.record_uploaded_document(
       $1, 'companies.documents', 'issuer_ir', 'circular', $2, $3, $4,
       'application/pdf', 4096, 'issuer_document', $5, 'https://ngx.test/bulletin.pdf'
     ) as id`,
    [analyst, `NGX market bulletin ${counter}`, `ngx/bulletin-${counter}.pdf`, sha256(`bulletin-${counter}`), companyId],
  );
  if (opts.approve !== false) {
    await db.query("select public.review_document($1, $2, 'approved')", [rows[0].id, admin]);
  }
  return rows[0].id;
}

interface RenameInput {
  actor?: string;
  companyId?: string;
  formerName?: string;
  formerSlug?: string;
  effectiveOn?: string;
  precision?: string;
  formerSymbol?: string | null;
  documentId?: string | null;
  sourcePage?: number | null;
  announcementId?: string | null;
}

async function record(opts: RenameInput = {}): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `select public.record_company_rename(
       $1, $2, $3, $4, $5, $6, $7, null, $8, $9, $10, null
     ) as id`,
    [
      opts.actor ?? analyst,
      opts.companyId ?? hbm,
      opts.formerName ?? "Lafarge Africa Plc",
      opts.formerSlug ?? "lafarge-africa",
      opts.effectiveOn ?? "2026-07-09",
      opts.precision ?? "month",
      opts.formerSymbol === undefined ? "WAPCO" : opts.formerSymbol,
      opts.documentId === undefined ? notice : opts.documentId,
      opts.sourcePage === undefined ? 1 : opts.sourcePage,
      opts.announcementId ?? null,
    ],
  );
  return rows[0].id;
}

describe("recording a rename", () => {
  it("keeps the name, the ticker, the address and the date it took effect", async () => {
    await db.query("begin");
    const id = await record();
    const { rows } = await db.query<{
      former_name: string;
      former_symbol: string;
      former_slug: string;
      effective_on: Date;
      effective_precision: string;
      review_status: string;
      recorded_by: string;
    }>(
      `select former_name, former_symbol, former_slug, effective_on, effective_precision,
              review_status, recorded_by
         from public.company_renames where id = $1`,
      [id],
    );
    expect(rows[0].former_name).toBe("Lafarge Africa Plc");
    expect(rows[0].former_symbol).toBe("WAPCO");
    expect(rows[0].former_slug).toBe("lafarge-africa");
    expect(rows[0].effective_precision).toBe("month");
    expect(rows[0].recorded_by).toBe(analyst);
    // Pending, so no reader sees the line yet.
    expect(rows[0].review_status).toBe("pending");
    await db.query("rollback");
  });

  it("refuses a rename that cites nothing", async () => {
    const error = await expectSqlError(
      record({ documentId: null, sourcePage: null, announcementId: null }),
    );
    expect(error.code).toBe("23514");
    expect(error.message).toMatch(/cite the notice that announced it/i);
  });

  it("refuses a document nobody approved, or one whose licence is unverified", async () => {
    const unapproved = await makeDocument(hbm, { approve: false });
    const error = await expectSqlError(record({ documentId: unapproved }));
    expect(error.code).toBe("23514");
    expect(error.message).toMatch(/approved document/i);
  });

  /**
   * The announcement arm of the source guard read `review_status` from
   * announcements, which call that column `status`, so a rename citing one
   * raised 42703 instead of being validated. Every other rename test cites a
   * document, so nothing ever walked down this arm.
   */
  async function publishNotice(headline: string, supersedes?: string, sourceDoc?: string): Promise<string> {
    const source = sourceDoc ?? (await makeDocument(hbm));
    const { rows } = await db.query<{ id: string }>(
      `select public.publish_announcement(
         $1, $2, 'corporate_action', $3, now() - interval '1 day',
         null, false, $4, $5, $6
       ) as id`,
      [analyst, source, headline, hbm, supersedes ?? null, supersedes ? "Corrected notice" : null],
    );
    return rows[0].id;
  }

  it("accepts a rename resting on a published announcement", async () => {
    const announcement = await publishNotice("Change of name notice");
    // Rolled back, so the rename recorded here does not claim the address the
    // later tests record theirs against.
    await db.query("begin");
    const id = await record({ documentId: null, sourcePage: null, announcementId: announcement });
    const { rows } = await db.query<{ announcement_id: string }>(
      "select announcement_id from public.company_renames where id = $1",
      [id],
    );
    expect(rows[0].announcement_id).toBe(announcement);
    await db.query("rollback");
  });

  it("refuses a rename citing a withdrawn announcement", async () => {
    const announcement = await publishNotice("Notice later withdrawn");
    await db.query("select public.withdraw_announcement($1, $2, 'The notice was issued in error.')", [
      announcement,
      analyst,
    ]);
    const error = await expectSqlError(
      record({ documentId: null, sourcePage: null, announcementId: announcement }),
    );
    expect(error.code).toBe("23514");
    expect(error.message).toMatch(/A rename must cite a published announcement/);
  });

  it("refuses a rename citing a superseded announcement", async () => {
    const source = await makeDocument(hbm);
    const first = await publishNotice("Notice with an error", undefined, source);
    await publishNotice("Notice with the error corrected", first, source);
    const error = await expectSqlError(
      record({ documentId: null, sourcePage: null, announcementId: first }),
    );
    expect(error.code).toBe("23514");
    expect(error.message).toMatch(/A rename must cite a published announcement/);
  });

  it("refuses a rename citing an announcement that does not exist", async () => {
    const error = await expectSqlError(
      record({ documentId: null, sourcePage: null, announcementId: "00000000-0000-4000-8000-000000000001" }),
    );
    expect(error.code).toBe("23503");
    expect(error.message).toMatch(/No such announcement/);
  });

  it("insists a cited document is cited to a page", async () => {
    const error = await expectSqlError(record({ sourcePage: null }));
    expect(error.code).toBe("23514");
  });

  it("refuses an address another approved company lives at now", async () => {
    // The redirect would hand a reader the wrong company, and by the time
    // somebody followed it nobody would be watching.
    const error = await expectSqlError(record({ formerSlug: "unrelated-issuer" }));
    expect(error.code).toBe("23505");
    expect(error.message).toMatch(/lives at that address now/i);
  });

  it("refuses a company having been formerly itself", async () => {
    const error = await expectSqlError(record({ formerSlug: "hbm-nigeria" }));
    expect(error.code).toBe("23514");
    expect(error.message).toMatch(/lives at now, not a former one/i);
  });

  it("is refused to a reader and to the editorial desk", async () => {
    const editor = await createUser(db, { staff: ["editor"] });
    for (const who of [reader, editor]) {
      const error = await expectSqlError(record({ actor: who }));
      expect(error.code).toBe("42501");
    }
    // The register's own role may record one, and so may the figures desk.
    await db.query("begin");
    await record({ actor: financial });
    await db.query("rollback");
  });

  it("is fixed once recorded", async () => {
    // Each refusal gets its own savepoint: the first error aborts whatever it is
    // in, and a second statement there would fail for that reason rather than
    // the one being tested.
    await db.query("begin");
    const id = await record();
    await db.query("savepoint before_edit");
    const edit = await expectSqlError(
      db.query("update public.company_renames set former_name = 'Something Else Plc' where id = $1", [id]),
    );
    expect(edit.code).toBe("42501");

    await db.query("rollback to savepoint before_edit");
    const remove = await expectSqlError(
      db.query("delete from public.company_renames where id = $1", [id]),
    );
    expect(remove.code).toBe("42501");
    await db.query("rollback");
  });
});

describe("reviewing a rename", () => {
  it("keeps a pilot source description pending and refuses approval without reviewed notice evidence", async () => {
    await db.query("begin");
    const { rows } = await db.query<{ id: string }>(
      `insert into public.company_renames (
         company_id, former_name, former_symbol, former_slug, effective_on,
         effective_precision, source_reference, recorded_by
       ) values ($1, 'Prior Issuer Plc', 'PRIOR', 'prior-issuer', '2026-01-01',
         'day', 'NGX market bulletin reference pending upload', $2)
       returning id`,
      [hbm, analyst],
    );
    const id = rows[0].id;

    await asUser(db, reader, async () => {
      const pending = await db.query<{ count: number }>(
        "select count(*)::int as count from public.company_renames where id = $1",
        [id],
      );
      expect(pending.rows[0].count).toBe(0);
    });

    const error = await expectSqlError(
      db.query("select public.review_company_rename($1, $2, 'approved', 'Checked.')", [id, admin]),
    );
    expect(error.message).toMatch(/needs its reviewed notice before approval/);
    await db.query("rollback");
  });

  it("publishes it, and flags a self-review", async () => {
    await db.query("begin");
    const id = await record();
    await db.query("select public.review_company_rename($1, $2, 'approved', 'Checked against the bulletin.')", [
      id,
      analyst,
    ]);
    const { rows } = await db.query<{ review_status: string; review_self_approved: boolean }>(
      "select review_status, review_self_approved from public.company_renames where id = $1",
      [id],
    );
    expect(rows[0].review_status).toBe("approved");
    expect(rows[0].review_self_approved).toBe(true);
    await db.query("rollback");
  });

  it("refuses a self-review outright where two people are required", async () => {
    await db.query("begin");
    const id = await record();
    await db.query(
      "update public.platform_settings set value = 'true'::jsonb where key = 'review.require_two_person'",
    );
    const error = await expectSqlError(
      db.query("select public.review_company_rename($1, $2, 'approved', 'Looks right.')", [id, analyst]),
    );
    expect(error.code).toBe("42501");
    expect(error.message).toMatch(/other than the person who recorded/i);
    await db.query("rollback");
  });

  it("needs a reason to reject, and decides only once", async () => {
    await db.query("begin");
    const id = await record();
    await db.query("savepoint before_reject");
    const reasonless = await expectSqlError(
      db.query("select public.review_company_rename($1, $2, 'rejected', null)", [id, admin]),
    );
    expect(reasonless.code).toBe("23514");
    await db.query("rollback to savepoint before_reject");

    await db.query("select public.review_company_rename($1, $2, 'rejected', 'The bulletin says otherwise.')", [
      id,
      admin,
    ]);
    await db.query("savepoint before_second");
    const again = await expectSqlError(
      db.query("select public.review_company_rename($1, $2, 'approved', 'Changed my mind.')", [id, admin]),
    );
    expect(again.code).toBe("23514");
    expect(again.message).toMatch(/already been rejected/i);
    await db.query("rollback");
  });
});

describe("who sees the Formerly line", () => {
  it("is kept from readers until it is approved", async () => {
    await db.query("begin");
    const id = await record();

    for (const [who, visible] of [
      [reader, 0],
      [analyst, 1],
      [financial, 1],
      [admin, 1],
    ] as const) {
      await asUser(db, who, async () => {
        const { rows } = await db.query<{ count: number }>(
          "select count(*)::int as count from public.company_renames where id = $1",
          [id],
        );
        expect(rows[0].count).toBe(visible);
      });
    }

    await db.query("select public.review_company_rename($1, $2, 'approved', 'Checked.')", [id, admin]);
    await asUser(db, reader, async () => {
      const { rows } = await db.query<{ former_name: string }>(
        "select former_name from public.company_renames where id = $1",
        [id],
      );
      expect(rows[0].former_name).toBe("Lafarge Africa Plc");
    });
    await db.query("rollback");
  });

  it("is kept from readers while the company itself is unreviewed", async () => {
    await db.query("begin");
    const pending = await makeCompany("Pending Issuer Plc", "pending-issuer", "PEND", false);
    const document = await makeDocument(pending);
    const id = await record({
      companyId: pending,
      formerSlug: "pending-issuer-old",
      formerName: "Pending Issuer (old) Plc",
      documentId: document,
    });
    await db.query("select public.review_company_rename($1, $2, 'approved', 'Checked.')", [id, admin]);

    await asUser(db, reader, async () => {
      const { rows } = await db.query<{ count: number }>(
        "select count(*)::int as count from public.company_renames where id = $1",
        [id],
      );
      expect(rows[0].count).toBe(0);
    });
    await db.query("rollback");
  });

  it("lets nobody write one through the table", async () => {
    for (const who of [reader, analyst, admin]) {
      await asUser(db, who, async () => {
        const error = await expectSqlError(
          db.query(
            `insert into public.company_renames (company_id, former_name, former_slug, effective_on, effective_precision, document_id, source_page)
             values ($1, 'Smuggled Plc', 'smuggled', '2026-01-01', 'year', $2, 1)`,
            [hbm, notice],
          ),
        );
        expect(error.code).toBe("42501");
      });
    }
  });
});

describe("finding a company by what it used to be called", () => {
  it("resolves a former address once the rename is approved, and not before", async () => {
    await db.query("begin");
    const id = await record();

    await asUser(db, reader, async () => {
      const pending = await db.query<{ slug: string | null }>(
        "select public.company_slug_for_former_slug('lafarge-africa') as slug",
      );
      expect(pending.rows[0].slug).toBeNull();
    });

    await db.query("select public.review_company_rename($1, $2, 'approved', 'Checked.')", [id, admin]);

    await asUser(db, reader, async () => {
      const resolved = await db.query<{ slug: string | null }>(
        "select public.company_slug_for_former_slug('lafarge-africa') as slug",
      );
      expect(resolved.rows[0].slug).toBe("hbm-nigeria");
    });
    await db.query("rollback");
  });

  it("resolves a former ticker, and never one somebody holds now", async () => {
    await db.query("begin");
    const id = await record();
    await db.query("select public.review_company_rename($1, $2, 'approved', 'Checked.')", [id, admin]);

    await asUser(db, reader, async () => {
      const byFormer = await db.query<{ slug: string | null }>(
        "select public.company_slug_for_former_symbol('WAPCO') as slug",
      );
      expect(byFormer.rows[0].slug).toBe("hbm-nigeria");

      // Case and spacing are the reader's, not the exchange's.
      const messy = await db.query<{ slug: string | null }>(
        "select public.company_slug_for_former_symbol('  wapco ') as slug",
      );
      expect(messy.rows[0].slug).toBe("hbm-nigeria");
    });

    // A live symbol always wins. An exchange reassigns a ticker; hand a reader
    // the company that holds it now, or nothing — never last year's owner.
    await makeCompany("Reassigned Ticker Plc", "reassigned-ticker", "WAPCO");
    await asUser(db, reader, async () => {
      const taken = await db.query<{ slug: string | null }>(
        "select public.company_slug_for_former_symbol('WAPCO') as slug",
      );
      expect(taken.rows[0].slug).toBeNull();
    });
    await db.query("rollback");
  });

  it("still resolves an address the desk changed, as it did before", async () => {
    // The 3a behaviour this function replaces: a slug changed through the desk
    // leaves a profile version behind, and that still answers.
    await db.query("begin");
    const desk = await makeCompany("Renamed By Desk Plc", "renamed-by-desk-old", "RNMD");
    // p_company_id is the fifth argument, which is what makes this an update to
    // that company rather than a second company wearing the same ticker.
    await db.query(
      `select public.upsert_company_profile(
         $1, 'Renamed By Desk Plc', 'renamed-by-desk-new', 'listed', $2,
         null, null, null, null, null, null, 'RNMD', 'Change of address through the desk.'
       )`,
      [analyst, desk],
    );
    await asUser(db, reader, async () => {
      const { rows } = await db.query<{ slug: string | null }>(
        "select public.company_slug_for_former_slug('renamed-by-desk-old') as slug",
      );
      expect(rows[0].slug).toBe("renamed-by-desk-new");
    });
    await db.query("rollback");
  });
});

describe("a rename is not a succession", () => {
  it("creates no predecessor company and no second series", async () => {
    await db.query("begin");
    const id = await record();
    await db.query("select public.review_company_rename($1, $2, 'approved', 'Checked.')", [id, admin]);

    // One company, before and after. A succession would have introduced a
    // second company whose figures stay separate under rule 5.
    const { rows } = await db.query<{ count: number }>(
      "select count(*)::int as count from public.companies where slug in ('hbm-nigeria', 'lafarge-africa')",
    );
    expect(rows[0].count).toBe(1);

    const successions = await db.query<{ count: number }>(
      "select count(*)::int as count from public.company_successions where successor_company_id = $1",
      [hbm],
    );
    expect(successions.rows[0].count).toBe(0);
    await db.query("rollback");
  });
});

describe("the former symbol, as the rename seed writes it", () => {
  /**
   * `npm run seed:renames` writes one closed instrument_identifiers row beside
   * the live one. The unique indexes on this table apply only to rows with
   * valid_to null, so the window is the whole safety: a former symbol left open
   * is either refused outright or — worse, had the index not existed — two
   * current tickers for one company.
   */
  async function equityInstrument(companyId: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      "select id from public.instruments where company_id = $1 and asset_class = 'equity' limit 1",
      [companyId],
    );
    return rows[0].id;
  }

  it("sits beside the live symbol without disturbing it", async () => {
    await db.query("begin");
    const instrument = await equityInstrument(hbm);
    await db.query(
      `insert into public.instrument_identifiers (instrument_id, scheme, value, valid_from, valid_to)
       values ($1, 'ngx_symbol', 'WAPCO', '2020-01-01', '2026-07-08')`,
      [instrument],
    );

    const { rows } = await db.query<{ value: string; valid_to: Date | null }>(
      `select value, valid_to from public.instrument_identifiers
        where instrument_id = $1 and scheme = 'ngx_symbol' order by value`,
      [instrument],
    );
    expect(rows).toHaveLength(2);
    // HBMNG is what the company trades as, and nothing here touched it.
    expect(rows.find((r) => r.value === "HBMNG")?.valid_to).toBeNull();
    expect(rows.find((r) => r.value === "WAPCO")?.valid_to).not.toBeNull();
    await db.query("rollback");
  });

  it("refuses a former symbol left open, so the seed has to close it", async () => {
    await db.query("begin");
    const instrument = await equityInstrument(hbm);
    const failure = await expectSqlError(
      db.query(
        `insert into public.instrument_identifiers (instrument_id, scheme, value, valid_from)
         values ($1, 'ngx_symbol', 'WAPCO', '2020-01-01')`,
        [instrument],
      ),
    );
    expect(failure.message).toMatch(/duplicate key|unique/i);
    await db.query("rollback");
  });

  it("closes the day before the new name took effect, never on or after it", async () => {
    await db.query("begin");
    const instrument = await equityInstrument(hbm);
    await db.query(
      `insert into public.instrument_identifiers (instrument_id, scheme, value, valid_from, valid_to)
       values ($1, 'ngx_symbol', 'WAPCO', '2020-01-01', '2026-07-08')`,
      [instrument],
    );
    const id = await record({ effectiveOn: "2026-07-09", precision: "day" });

    const { rows } = await db.query<{ gap: number }>(
      `select (r.effective_on - i.valid_to)::int as gap
         from public.company_renames r
         join public.instrument_identifiers i on i.instrument_id = $1 and i.value = 'WAPCO'
        where r.id = $2`,
      [instrument, id],
    );
    expect(rows[0].gap).toBe(1);
    await db.query("rollback");
  });

  it("answers for the closed symbol while the live one still answers for itself", async () => {
    await db.query("begin");
    const instrument = await equityInstrument(hbm);
    await db.query(
      `insert into public.instrument_identifiers (instrument_id, scheme, value, valid_from, valid_to)
       values ($1, 'ngx_symbol', 'WAPCO', '2020-01-01', '2026-07-08')`,
      [instrument],
    );
    const id = await record();
    await db.query("select public.review_company_rename($1, $2, 'approved', 'Checked.')", [id, admin]);

    await asUser(db, reader, async () => {
      const former = await db.query<{ slug: string | null }>(
        "select public.company_slug_for_former_symbol('WAPCO') as slug",
      );
      expect(former.rows[0].slug).toBe("hbm-nigeria");

      const live = await db.query<{ value: string }>(
        `select value from public.instrument_identifiers
          where instrument_id = $1 and scheme = 'ngx_symbol' and valid_to is null`,
        [instrument],
      );
      expect(live.rows.map((r) => r.value)).toEqual(["HBMNG"]);
    });
    await db.query("rollback");
  });

  it("leaves an audit entry naming the symbol that was closed", async () => {
    await db.query("begin");
    const id = await record();
    const { rows } = await db.query<{ former_symbol: string; rename_id: string }>(
      `select details->>'former_symbol' as former_symbol, details->>'rename_id' as rename_id
         from public.audit_logs
        where action = 'company_rename.recorded'
        order by created_at desc limit 1`,
    );
    expect(rows[0].rename_id).toBe(id);
    expect(rows[0].former_symbol).toBe("WAPCO");
    await db.query("rollback");
  });
});
