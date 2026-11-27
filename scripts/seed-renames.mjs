#!/usr/bin/env node
// Seed the two recorded renames of the pilot universe: FBN Holdings -> First
// HoldCo, and Lafarge Africa -> HBM Nigeria.
//
//   node scripts/seed-renames.mjs                                  # say what it would do
//   node scripts/seed-renames.mjs --confirm --project=<sfi-dev ref> # write it
//
// What it writes, per company:
//
//   1. one company_renames row through record_company_rename, left PENDING. A
//      reader sees "Formerly …" only after a person approves it, and "the seed
//      script wrote it" is not an approval.
//   2. one CLOSED instrument_identifiers row on the company's equity
//      instrument, carrying the former NGX symbol with valid_to set to the day
//      before the rename took effect. The current symbol row is never touched.
//
// What it refuses to do. A rename is a published claim about a real company, so
// it cites the exchange's own notice. If that bulletin is not in `documents` as
// an approved row with a verified licence class, or its page has not been
// confirmed against the bulletin text, this script prints what to upload and
// exits without writing anything at all — not even the renames it could have
// written. A half-seeded pair is worse than none, and inventing a source is the
// one thing this platform must never do.
//
// On valid_from, which is a forced placeholder. instrument_identifiers.valid_from
// is NOT NULL, and nobody published the day on which these companies first
// carried WAPCO or FBNH. So the closed row opens at PILOT_HISTORY_FROM below:
// the earliest date SFI's own history covers, the same anchor seed-pilot.mjs
// uses for template assignment. It is NOT a claim about when the symbol was
// issued, and no reader surface prints an identifier's valid_from — there is a
// guard test holding that.
//
// Re-running is safe. A rename already recorded for a company is reported and
// left alone; so is a closed identifier row that already carries that symbol.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const PILOT = "scripts/pilot-companies.json";

/**
 * sfi-dev's project ref, allowlisted here rather than read from .env.local —
 * that file is exactly what could be pointing at production, so checking it
 * against itself proves nothing. Writing to any other project is refused.
 *
 * UNCONFIRMED, AND DELIBERATELY SO. This is the ref the technical lead named as
 * sfi-dev. The .env.local on this machine points at a different project
 * (hwvzpsgusxnbdgcffgcw), which is also the one the 3d migrations were pushed
 * to. One of the two is wrong, and a seed that guessed would be guessing about
 * which database gets written to. So the value stays as it was given, every
 * --confirm run refuses until somebody checks the project ref in the Supabase
 * dashboard and corrects this line, and the dry run prints the project it would
 * have written to so the mismatch is visible rather than inferred.
 */
export const SFI_DEV_PROJECT_REF = "clxidaituakksriafvhd";

/** The earliest date SFI's own history covers. See the note above. */
export const PILOT_HISTORY_FROM = "2020-01-01";

/** The day before an ISO date: the last day the company traded under the old symbol. */
export function dayBefore(iso) {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) throw new Error(`Not a date: ${iso}`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** The project ref in a Supabase API URL, or null if it is not one. */
export function projectRefOf(url) {
  const match = /^https:\/\/([a-z0-9]{16,32})\.supabase\.(co|in)$/.exec((url ?? "").trim());
  return match ? match[1] : null;
}

/**
 * Every rename the pilot list carries, as rows to write. Reads the `rename`
 * block rather than deriving anything: former_slug is data somebody checked,
 * not a slugification rule that might change under the redirect.
 */
export function planRenames(pilot) {
  return (pilot.companies ?? [])
    .filter((company) => company.rename)
    .map((company) => {
      const rename = company.rename;
      return {
        companyName: company.name,
        ticker: company.ticker,
        formerName: rename.formerName,
        formerSlug: rename.formerSlug,
        formerTicker: rename.formerTicker ?? null,
        effectiveOn: rename.effectiveOn,
        effectivePrecision: rename.effectivePrecision,
        note: rename.note ?? null,
        symbolClosedOn: rename.formerTicker ? dayBefore(rename.effectiveOn) : null,
        document: {
          reference: rename.document.reference,
          kind: rename.document.kind,
          page: rename.document.page ?? null,
        },
      };
    });
}

/**
 * The document that evidences one planned rename, or null. Matched on the
 * bulletin's own reference appearing in the title, against the company itself or
 * against no company — an exchange-wide bulletin belongs to neither.
 *
 * @param {{ document: { reference: string } }} entry
 * @param {Array<{ id: string, title: string|null, company_id: string|null, review_status: string, licence_class: string }>} documents
 * @param {string|null} [companyId]
 */
export function findSourceDocument(entry, documents, companyId = null) {
  const reference = entry.document.reference.toLowerCase();
  return (
    documents.find(
      (doc) =>
        (doc.title ?? "").toLowerCase().includes(reference) &&
        (doc.company_id === null || companyId === null || doc.company_id === companyId),
    ) ?? null
  );
}

/**
 * What stands between this plan and a writable rename, one line per problem.
 * Empty means every rename can be written; anything else means none are.
 */
export function missingSources(plan, documents) {
  const problems = [];
  for (const entry of plan) {
    const doc = findSourceDocument(entry, documents);
    const describe = (problem) => ({
      company: entry.companyName,
      reference: entry.document.reference,
      kind: entry.document.kind,
      problem,
    });
    if (!doc) {
      problems.push(describe("not in documents — upload the bulletin and have it reviewed"));
      continue;
    }
    if (doc.review_status !== "approved") {
      problems.push(describe(`uploaded but ${doc.review_status} — approve it on the documents desk`));
      continue;
    }
    if (doc.licence_class === "unverified") {
      problems.push(describe("licence class is unverified — a rename cannot cite it"));
      continue;
    }
    if (!entry.document.page) {
      problems.push(
        describe(
          `page not recorded — read the change-of-name wording in the bulletin and set rename.document.page in ${PILOT}`,
        ),
      );
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Everything below runs only when this file is the entry point.
// ---------------------------------------------------------------------------

function envValue(name) {
  const line = readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .find((l) => l.trim().startsWith(`${name}=`));
  return line ? line.trim().slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : "";
}

function printUploadList(problems) {
  console.log("");
  console.log("Nothing was written. Each rename cites the exchange's notice, and these are not usable yet:");
  console.log("");
  for (const problem of problems) {
    console.log(`  ${problem.reference}`);
    console.log(`    for        ${problem.company}`);
    console.log(`    document   kind "${problem.kind}", titled so the reference appears in the title`);
    console.log(`    source URL the bulletin's own page on the exchange's site, pasted when uploading`);
    console.log(`    problem    ${problem.problem}`);
    console.log("");
  }
  console.log("Upload each through the documents desk, approve it, then run this again.");
}

async function main() {
  const argv = process.argv.slice(2);
  const confirm = argv.includes("--confirm");
  const projectArg = argv.find((a) => a.startsWith("--project="))?.slice("--project=".length) ?? null;

  const pilot = JSON.parse(readFileSync(PILOT, "utf8"));
  const plan = planRenames(pilot);

  const url = envValue("NEXT_PUBLIC_SUPABASE_URL");
  const secret = envValue("SUPABASE_SECRET_KEY");
  const envRef = projectRefOf(url);

  console.log("");
  console.log(`Recorded renames — ${plan.length} in ${PILOT}`);
  console.log(confirm ? "Writing." : "Dry run. Nothing will be written.");
  console.log(
    `Would write to project ${envRef ?? "(no Supabase URL found in .env.local)"}` +
      (envRef === SFI_DEV_PROJECT_REF ? " — sfi-dev" : " — NOT sfi-dev; a write would be refused"),
  );
  console.log("");

  for (const entry of plan) {
    console.log(`  ${entry.companyName}`);
    console.log(
      `    formerly ${entry.formerName}` +
        (entry.formerTicker ? ` (${entry.formerTicker})` : "") +
        ` · /companies/${entry.formerSlug}`,
    );
    console.log(`    renamed  ${entry.effectiveOn} (${entry.effectivePrecision} precision)`);
    if (entry.formerTicker) {
      console.log(
        `    symbol   ${entry.formerTicker} closed ${entry.symbolClosedOn}, open from ${PILOT_HISTORY_FROM} (placeholder)`,
      );
    }
    console.log(
      `    cites    ${entry.document.reference}` +
        (entry.document.page ? `, page ${entry.document.page}` : ", page NOT YET CONFIRMED"),
    );
    console.log("");
  }

  if (!confirm) {
    console.log('Renames are written pending review: a reader sees no "Formerly" line until somebody approves it.');
    console.log(
      `Run \`npm run seed:renames -- --confirm --project=${SFI_DEV_PROJECT_REF}\` once the bulletins are uploaded and approved.`,
    );
    process.exit(0);
  }

  // sfi-dev only, and the ref is allowlisted above rather than read from the
  // file that could itself be pointing at production.
  if (projectArg !== SFI_DEV_PROJECT_REF) {
    console.error(
      projectArg
        ? `Refusing: --project=${projectArg} is not sfi-dev. This script writes to sfi-dev and nowhere else.`
        : `Refusing: pass --project=${SFI_DEV_PROJECT_REF} to confirm which project is being written to.`,
    );
    process.exit(2);
  }
  if (envRef !== SFI_DEV_PROJECT_REF) {
    console.error(`Refusing: .env.local points at ${envRef ?? "no project"}, not sfi-dev (${SFI_DEV_PROJECT_REF}).`);
    process.exit(2);
  }
  if (!secret) {
    console.error("Missing SUPABASE_SECRET_KEY in .env.local");
    process.exit(2);
  }

  const { createClient } = require("@supabase/supabase-js");
  const admin = createClient(url, secret, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });

  // Every reference the plan cites, checked before a single row is written.
  const { data: documents, error: documentError } = await admin
    .from("documents")
    .select("id, title, company_id, review_status, licence_class")
    .in("kind", ["circular", "regulatory_filing", "announcement", "other"])
    .limit(1000);
  if (documentError) {
    console.error(`Could not read the documents register: ${documentError.message}`);
    process.exit(2);
  }

  const problems = missingSources(plan, documents ?? []);
  if (problems.length > 0) {
    printUploadList(problems);
    process.exit(3);
  }

  const { data: admins, error: adminError } = await admin
    .from("platform_admins")
    .select("user_id")
    .order("granted_at")
    .limit(1);
  if (adminError || !admins || admins.length === 0) {
    console.error(`Could not find a platform administrator to attribute this to: ${adminError?.message ?? "none"}`);
    process.exit(2);
  }
  const actor = admins[0].user_id;

  let recorded = 0;
  let present = 0;
  let symbols = 0;
  let failed = 0;

  for (const entry of plan) {
    const { data: company, error: lookupError } = await admin
      .from("companies")
      .select("id, name")
      .eq("name", entry.companyName)
      .maybeSingle();
    if (lookupError || !company) {
      console.log(
        `  FAIL     ${entry.companyName}: ${lookupError?.message ?? "not on the register — run seed:pilot first"}`,
      );
      failed += 1;
      continue;
    }

    const document = findSourceDocument(entry, documents ?? [], company.id);

    const { data: existing, error: existingError } = await admin
      .from("company_renames")
      .select("id, review_status")
      .eq("company_id", company.id)
      .eq("former_slug", entry.formerSlug)
      .maybeSingle();
    if (existingError) {
      console.log(`  FAIL     ${entry.companyName}: ${existingError.message}`);
      failed += 1;
      continue;
    }

    let renameId = existing?.id ?? null;
    if (renameId) {
      console.log(`  present  ${entry.companyName} — rename already recorded (${existing.review_status}), left alone`);
      present += 1;
    } else {
      const { data: newId, error } = await admin.rpc("record_company_rename", {
        actor_user: actor,
        p_company_id: company.id,
        p_former_name: entry.formerName,
        p_former_slug: entry.formerSlug,
        p_effective_on: entry.effectiveOn,
        p_effective_precision: entry.effectivePrecision,
        p_former_symbol: entry.formerTicker,
        p_former_legal_name: null,
        p_document_id: document.id,
        p_source_page: entry.document.page,
        p_announcement_id: null,
        p_note: entry.note,
      });
      if (error) {
        console.log(`  FAIL     ${entry.companyName}: ${error.message}`);
        failed += 1;
        continue;
      }
      renameId = newId;
      recorded += 1;
      console.log(`  recorded ${entry.companyName} — pending review`);
    }

    if (!entry.formerTicker) continue;

    const { data: instrument, error: instrumentError } = await admin
      .from("instruments")
      .select("id")
      .eq("company_id", company.id)
      .eq("asset_class", "equity")
      .limit(1)
      .maybeSingle();
    if (instrumentError || !instrument) {
      console.log(`           no equity instrument: ${instrumentError?.message ?? "none"} — former symbol not written`);
      failed += 1;
      continue;
    }

    const { data: identifier, error: identifierError } = await admin
      .from("instrument_identifiers")
      .select("id, valid_to")
      .eq("instrument_id", instrument.id)
      .eq("scheme", "ngx_symbol")
      .eq("value", entry.formerTicker)
      .maybeSingle();
    if (identifierError) {
      console.log(`           former symbol lookup failed: ${identifierError.message}`);
      failed += 1;
      continue;
    }
    if (identifier) {
      console.log(
        `           ${entry.formerTicker} already recorded` +
          (identifier.valid_to ? ` (closed ${identifier.valid_to})` : " BUT STILL OPEN — fix this on the desk"),
      );
      continue;
    }

    const { data: written, error: insertError } = await admin
      .from("instrument_identifiers")
      .insert({
        instrument_id: instrument.id,
        scheme: "ngx_symbol",
        value: entry.formerTicker,
        valid_from: PILOT_HISTORY_FROM,
        valid_to: entry.symbolClosedOn,
      })
      .select("id")
      .single();
    if (insertError) {
      console.log(`           ${entry.formerTicker} failed: ${insertError.message}`);
      failed += 1;
      continue;
    }
    symbols += 1;
    console.log(`           ${entry.formerTicker} closed ${entry.symbolClosedOn}`);

    // record_company_rename audits the rename and names the former symbol; this
    // names the row that closed it, so the identifier write is not the one act
    // here without a trail. It is done from outside the function on purpose —
    // folding the identifier write into the RPC is a migration, not a seed.
    const { error: auditError } = await admin.from("audit_logs").insert({
      actor_user_id: actor,
      action: "company_rename.former_symbol_closed",
      details: {
        rename_id: renameId,
        company_id: company.id,
        instrument_id: instrument.id,
        identifier_id: written.id,
        scheme: "ngx_symbol",
        value: entry.formerTicker,
        valid_from: PILOT_HISTORY_FROM,
        valid_from_is_placeholder: true,
        valid_to: entry.symbolClosedOn,
        source: "scripts/seed-renames.mjs",
      },
    });
    if (auditError) console.log(`           audit entry failed: ${auditError.message}`);
  }

  console.log("");
  console.log(
    `${recorded} renames recorded, ${present} already present, ${symbols} former symbols closed, ${failed} failed.`,
  );
  console.log('Every rename is pending review. Approve each one before readers see a "Formerly" line.');
  process.exit(failed === 0 ? 0 : 1);
}

// Imported by the tests, which must not run any of the above.
const invokedDirectly = process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/seed-renames.mjs");
if (invokedDirectly) await main();
