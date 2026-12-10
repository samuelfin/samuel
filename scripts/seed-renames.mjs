#!/usr/bin/env node
// Seed the two recorded renames of the pilot universe: FBN Holdings -> First
// HoldCo, and Lafarge Africa -> HBM Nigeria.
//
//   node scripts/seed-renames.mjs                                  # say what it would do
//   node scripts/seed-renames.mjs --confirm --project=<sfi-dev ref> # write it
//
// What it writes, per company:
//
//   1. one company_renames row, left PENDING, with the pilot source text. A
//      reader sees "Formerly …" only after a person approves it against the
//      uploaded notice; "the seed script wrote it" is not an approval.
//   2. one CLOSED instrument_identifiers row on the company's equity
//      instrument, carrying the former NGX symbol with valid_to set to the day
//      before the rename took effect. The current symbol row is never touched.
//
// What it refuses to do. It cannot approve or publish a rename. The database
// permits approval only when an approved, licensed document with a page or a
// published announcement has been attached by a person.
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
 * Every rename the pilot list carries, as rows to write. Identity evidence is
 * sourced from priorName/priorTicker/source; only the effective-date precision
 * and checked former address are carried in the per-entry implementation note.
 */
export function planRenames(pilot) {
  return (pilot.companies ?? [])
    .filter((company) => company.priorName && company.priorTicker && company.source && company.rename)
    .map((company) => {
      const rename = company.rename;
      return {
        companyName: company.name,
        ticker: company.ticker,
        formerName: company.priorName,
        formerSlug: rename.formerSlug,
        formerTicker: company.priorTicker,
        sourceReference: company.source,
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

// ---------------------------------------------------------------------------
// Everything below runs only when this file is the entry point.
// ---------------------------------------------------------------------------

function envValue(name) {
  const line = readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .find((l) => l.trim().startsWith(`${name}=`));
  return line ? line.trim().slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : "";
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
    console.log('Renames are written pending review; the cited notice must be reviewed before approval and display.');
    console.log(
      `Run \`npm run seed:renames -- --confirm --project=${SFI_DEV_PROJECT_REF}\` to write the pending rename records.`,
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
      const { data: created, error } = await admin.from("company_renames").insert({
        company_id: company.id,
        former_name: entry.formerName,
        former_slug: entry.formerSlug,
        former_symbol: entry.formerTicker,
        effective_on: entry.effectiveOn,
        effective_precision: entry.effectivePrecision,
        source_reference: entry.sourceReference,
        note: entry.note,
        review_status: "pending",
        recorded_by: actor,
      }).select("id").single();
      if (error) {
        console.log(`  FAIL     ${entry.companyName}: ${error.message}`);
        failed += 1;
        continue;
      }
      renameId = created.id;
      recorded += 1;
      console.log(`  recorded ${entry.companyName} — pending review; notice must be uploaded before approval`);
      const { error: renameAuditError } = await admin.from("audit_logs").insert({
        actor_user_id: actor,
        action: "company_rename.recorded",
        details: {
          rename_id: renameId,
          company_id: company.id,
          former_name: entry.formerName,
          former_symbol: entry.formerTicker,
          effective_on: entry.effectiveOn,
          source_reference: entry.sourceReference,
          source: "scripts/seed-renames.mjs",
        },
      });
      if (renameAuditError) console.log(`           rename audit entry failed: ${renameAuditError.message}`);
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

    // Name the row that closed the symbol so this identifier write is not an
    // unrecorded act. The rename itself has its own audit event above.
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
