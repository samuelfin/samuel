import { readFileSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProvidedContext } from "vitest";
import { SUPABASE_STUB, migrationFiles, MIGRATIONS_DIR, migrationFingerprint } from "./db.js";

const suffix = `${process.pid}-${Date.now()}`;
const DUMP_PATH = join(tmpdir(), `sfi-pglite-template-${suffix}.tar`);
const FP_PATH = join(tmpdir(), `sfi-pglite-template-${suffix}.fingerprint`);

export async function setup({ provide }: { provide: <K extends keyof ProvidedContext & string>(key: K, value: ProvidedContext[K]) => void }) {
  provide("sfiDumpPath", DUMP_PATH);
  provide("sfiFpPath", FP_PATH);

  const fp = migrationFingerprint();

  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const file of migrationFiles()) {
    try {
      await db.exec(readFileSync(`${MIGRATIONS_DIR}${file}`, "utf8"));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
    }
  }

  const dump = await db.dumpDataDir();
  const buf = Buffer.from(await dump.arrayBuffer());
  writeFileSync(DUMP_PATH, buf);
  writeFileSync(FP_PATH, fp);
  await db.close();
}

export async function teardown() {
  for (const p of [DUMP_PATH, FP_PATH]) {
    if (existsSync(p)) unlinkSync(p);
  }
}
