import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDatabase, createUser, expectSqlError } from "./db";

// Samuel Vault — Stage E attack tests (#26–31) plus the auto-tagger and the
// insert guard that keeps every new sector tag pending (rule 11).

let db: PGlite;
let analyst: string;

beforeAll(async () => {
  db = await createTestDatabase();
  analyst = await createUser(db, { staff: ["analyst"] });
}, 180_000);

let digestCounter = 0;
function digest(): string {
  digestCounter += 1;
  return digestCounter.toString(16).padStart(64, "e");
}

async function allowCollection(provider: string, switchOn = true) {
  await db.query(
    `insert into public.data_licences (provider_id, product, status, allows_display, allows_collection)
     values ($1, 'Stage E test terms', 'active', false, true)`,
    [provider],
  );
  await db.query("update public.platform_settings set value = $2::jsonb where key = $1", [
    `collector.${provider}.rights_approved`,
    switchOn ? "true" : "false",
  ]);
}

function item(sha: string, uri: string, title: string, text: string) {
  return {
    title,
    source_uri: uri,
    content_sha256: sha,
    metadata: { detector: "pdf-link" },
    quality_checks: [{ name: "pdf_signature", outcome: "pass", detail: {} }],
    document: { kind: "statistical_release", mime_type: "application/pdf", size_bytes: 10, storage_path: `collector-pending/${sha}` },
    extraction: { status: "succeeded", output: { kind: "text_extract", pages: [{ page: 1, text }] } },
  };
}

async function asCollector<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec("set role sfi_collector");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

async function batch(provider: string, dataset: string, items: unknown[]) {
  return asCollector(() =>
    db.query<{ job_id: string; records_inserted: number; records_duplicate: number }>(
      "select * from public.record_collector_batch($1, $2, $3::jsonb, 'manual')",
      [provider, dataset, JSON.stringify(items)],
    ),
  );
}

async function tagsFor(sha: string) {
  const { rows } = await db.query<{ sector_id: string; review_status: string; tagged_by_system: string; tag_basis: string }>(
    `select t.sector_id, t.review_status, t.tagged_by_system, t.tag_basis
       from public.document_sector_tags t join public.documents d on d.id = t.document_id
      where d.sha256 = $1 order by t.sector_id`,
    [sha],
  );
  return rows;
}

describe("Stage E — per-source rights switch", () => {
  it("#26 a collector whose rights switch is off cannot submit or look up documents", async () => {
    await allowCollection("opec", false);
    const sha = digest();
    await expectSqlError(batch("opec", "opec.publications", [item(sha, "https://www.opec.org/momr.pdf", "OPEC MOMR", "crude oil")]));
    await asCollector(async () => {
      const { rows } = await db.query<{ enabled: boolean }>("select public.collector_source_enabled('opec') as enabled");
      expect(rows[0].enabled).toBe(false);
      await expectSqlError(db.query("select public.collector_existing_document_path('opec','opec.publications',$1)", [sha]));
    });
    const { rows } = await db.query("select 1 from public.documents where sha256 = $1", [sha]);
    expect(rows).toHaveLength(0);
  });

  it("the switch alone is not enough: an active licence allowing collection is also required", async () => {
    await db.query("update public.platform_settings set value = 'true'::jsonb where key = 'collector.eia.rights_approved'");
    try {
      await asCollector(async () => {
        const { rows } = await db.query<{ enabled: boolean }>("select public.collector_source_enabled('eia') as enabled");
        expect(rows[0].enabled).toBe(false);
      });
      await expectSqlError(batch("eia", "eia.publications", [item(digest(), "https://www.eia.gov/a.pdf", "EIA STEO", "crude oil")]));
    } finally {
      await db.query("update public.platform_settings set value = 'false'::jsonb where key = 'collector.eia.rights_approved'");
    }
  });

  it("every collector switch ships off", async () => {
    const { rows } = await db.query<{ key: string; value: boolean }>(
      "select key, (value #>> '{}')::boolean as value from public.platform_settings where key like 'collector.%.rights_approved' order by key",
    );
    expect(rows.map((r) => r.key)).toEqual([
      "collector.cbn.rights_approved",
      "collector.eia.rights_approved",
      "collector.issuer_ir.rights_approved",
      "collector.nbs.rights_approved",
      "collector.ngx.rights_approved",
      "collector.nuprc.rights_approved",
      "collector.opec.rights_approved",
    ]);
    expect(rows.every((r) => r.value === false)).toBe(true);
  });
});

describe("Stage E — collected documents stay pending and are auto-tagged", () => {
  let opecSha: string;

  beforeAll(async () => {
    await allowCollection("opec");
    await allowCollection("eia");
    opecSha = digest();
    const { rows } = await batch("opec", "opec.publications", [
      item(opecSha, "https://www.opec.org/opec_web/static_files_project/media/downloads/MOMR.pdf",
        "OPEC Monthly Oil Market Report", "Nigeria crude oil production and the monetary policy outlook"),
    ]);
    expect(rows[0].records_inserted).toBe(1);
  });

  it("#27 the collected document is pending, unverified for OPEC, and cannot be approved directly", async () => {
    const { rows } = await db.query<{ review_status: string; licence_class: string }>(
      "select review_status, licence_class from public.documents where sha256 = $1", [opecSha],
    );
    expect(rows).toEqual([{ review_status: "pending", licence_class: "unverified" }]);
    await asCollector(() => expectSqlError(db.query("update public.documents set review_status = 'approved' where sha256 = $1", [opecSha])));
  });

  it("the auto-tagger proposes pending tags from source and keyword rules", async () => {
    const tags = await tagsFor(opecSha);
    expect(tags.map((t) => t.sector_id)).toEqual(["financial_services", "oil_and_gas"]);
    expect(tags.every((t) => t.review_status === "pending" && t.tagged_by_system === "rule_classifier")).toBe(true);
    expect(tags.find((t) => t.sector_id === "oil_and_gas")?.tag_basis).toBe("Source rule matched: opec");
    expect(tags.find((t) => t.sector_id === "financial_services")?.tag_basis).toBe("Keyword rule matched: monetary policy");
  });

  it("keyword rules match whole words only", async () => {
    const sha = digest();
    await batch("eia", "eia.publications", [item(sha, "https://www.eia.gov/outlooks/steo.pdf", "EIA outlook", "gridlock and subscriberships")]);
    const tags = await tagsFor(sha);
    // 'eia' source rule fires; 'grid' and 'subscribers' must not match inside other words.
    expect(tags.map((t) => t.sector_id)).toEqual(["oil_and_gas"]);
    const { rows } = await db.query<{ licence_class: string }>("select licence_class from public.documents where sha256 = $1", [sha]);
    expect(rows[0].licence_class).toBe("public_official");
  });

  it("#28 the collector cannot write or approve a sector tag directly", async () => {
    const { rows: doc } = await db.query<{ id: string }>("select id from public.documents where sha256 = $1", [opecSha]);
    await asCollector(async () => {
      await expectSqlError(db.query(
        `insert into public.document_sector_tags (document_id, sector_id, tagged_by_system, tag_basis)
         values ($1, 'utilities', 'rule_classifier', 'forged')`, [doc[0].id],
      ));
      await expectSqlError(db.query("update public.document_sector_tags set review_status = 'approved' where document_id = $1", [doc[0].id]));
    });
  });

  it("#28 no role can insert an already-approved tag", async () => {
    const { rows: doc } = await db.query<{ id: string }>("select id from public.documents where sha256 = $1", [opecSha]);
    const err = await expectSqlError(db.query(
      `insert into public.document_sector_tags (document_id, sector_id, tagged_by_system, tag_basis, review_status, reviewed_by, reviewed_at)
       values ($1, 'utilities', 'rule_classifier', 'forged', 'approved', $2, now())`, [doc[0].id, analyst],
    ));
    expect(err.code).toBe("42501");
    await expectSqlError(db.query(
      `insert into public.series_sector_tags (series_id, sector_id, tagged_by_system, tag_basis, review_status)
       select id, 'utilities', 'rule_classifier', 'forged', 'approved' from public.economic_series limit 1`,
    ));
  });

  it("#29 the collector cannot accept a figure suggestion", async () => {
    await asCollector(async () => {
      await expectSqlError(db.query("update public.figure_suggestions set status = 'accepted'"));
      await expectSqlError(db.query("select public.decide_figure_suggestion(gen_random_uuid(), gen_random_uuid(), 'accepted', null)"));
    });
  });

  it("#30 a duplicate document (same SHA-256) is counted as a duplicate and adds no rows", async () => {
    const before = await db.query<{ n: number }>("select count(*)::int as n from public.documents where sha256 = $1", [opecSha]);
    const { rows } = await batch("opec", "opec.publications", [
      item(opecSha, "https://www.opec.org/again.pdf", "OPEC Monthly Oil Market Report", "crude oil"),
    ]);
    expect(rows[0]).toMatchObject({ records_inserted: 0, records_duplicate: 1 });
    const after = await db.query<{ n: number }>("select count(*)::int as n from public.documents where sha256 = $1", [opecSha]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
    expect((await tagsFor(opecSha)).length).toBe(2);
  });

  it("#31 the collector is confined to the pending prefix and its own host", async () => {
    const sha = digest();
    const outside = { ...item(sha, "https://www.opec.org/x.pdf", "Outside prefix", "crude oil"),
      document: { kind: "statistical_release", mime_type: "application/pdf", size_bytes: 10, storage_path: `approved/${sha}` } };
    await expectSqlError(batch("opec", "opec.publications", [outside]));
    await expectSqlError(batch("opec", "opec.publications", [item(digest(), "https://opec.org.evil.example/x.pdf", "Wrong host", "crude oil")]));
    await expectSqlError(batch("eia", "eia.publications", [item(digest(), "https://www.opec.org/x.pdf", "Cross provider", "crude oil")]));
    await expectSqlError(batch("opec", "eia.publications", [item(digest(), "https://www.opec.org/x.pdf", "Mismatched dataset", "crude oil")]));
  });
});

describe("Stage E — staff auto-tagger entry point", () => {
  async function uploadedDocument(title: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `insert into public.documents (provider_id, kind, title, sha256, mime_type, size_bytes, licence_class, uploaded_by)
       values ('issuer_ir', 'annual_report', $1, $2, 'application/pdf', 1024, 'issuer_document', $3) returning id`,
      [title, digest(), analyst],
    );
    return rows[0].id;
  }

  it("tags a desk upload from its title, and is not callable by end users", async () => {
    const id = await uploadedDocument("Cement producer annual report");
    await db.exec("set role authenticated");
    try {
      await expectSqlError(db.query("select public.run_sector_auto_tagger($1, $2)", [analyst, id]));
      await expectSqlError(db.query("select public.apply_sector_rules($1)", [id]));
    } finally {
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    try {
      const { rows } = await db.query<{ n: number }>("select public.run_sector_auto_tagger($1, $2) as n", [analyst, id]);
      expect(rows[0].n).toBe(1);
    } finally {
      await db.exec("reset role");
    }
    const { rows } = await db.query<{ sector_id: string; review_status: string }>(
      "select sector_id, review_status from public.document_sector_tags where document_id = $1", [id],
    );
    expect(rows).toEqual([{ sector_id: "industrial_goods", review_status: "pending" }]);
  });

  it("refuses a non-staff actor", async () => {
    const id = await uploadedDocument("Telecoms operator results");
    const outsider = await createUser(db, {});
    await db.exec("set role service_role");
    try {
      await expectSqlError(db.query("select public.run_sector_auto_tagger($1, $2)", [outsider, id]));
    } finally {
      await db.exec("reset role");
    }
  });

  it("matches keyword rules whose edges are not word characters", async () => {
    await db.query(
      "insert into public.sector_classification_rules (rule_type, match_pattern, sector_id, priority) values ('keyword', 'c++', 'ict', 90)",
    );
    try {
      const id = await uploadedDocument("Software house adopts C++ toolchain");
      expect((await db.query<{ n: number }>("select public.apply_sector_rules($1) as n", [id])).rows[0].n).toBe(1);
    } finally {
      await db.query("update public.sector_classification_rules set is_active = false where match_pattern = 'c++'");
    }
  });

  it("never re-proposes a sector a reviewer rejected", async () => {
    const id = await uploadedDocument("Cement and grid annual report");
    expect((await db.query<{ n: number }>("select public.apply_sector_rules($1) as n", [id])).rows[0].n).toBe(2);
    const { rows: tag } = await db.query<{ id: string }>(
      "select id from public.document_sector_tags where document_id = $1 and sector_id = 'utilities'", [id],
    );
    await db.query("select public.review_sector_tag($1, $2, 'rejected', null)", [tag[0].id, analyst]);
    expect((await db.query<{ n: number }>("select public.apply_sector_rules($1) as n", [id])).rows[0].n).toBe(0);
  });
});
