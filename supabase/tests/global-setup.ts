import { readdirSync, readFileSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated, service_role;

  create schema storage;
  grant usage on schema storage to anon, authenticated, service_role;
  create table storage.buckets (
    id text primary key,
    name text not null,
    public boolean not null default false,
    file_size_limit bigint,
    allowed_mime_types text[],
    created_at timestamptz not null default now()
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text not null references storage.buckets (id),
    name text not null,
    owner uuid,
    created_at timestamptz not null default now()
  );
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  grant select on storage.buckets to anon, authenticated;
`;

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
}

function migrationFingerprint(): string {
  const files = migrationFiles();
  const h = createHash("sha256");
  for (const file of files) {
    h.update(file);
    h.update(readFileSync(`${MIGRATIONS_DIR}${file}`, "utf8"));
  }
  return h.digest("hex");
}

const DUMP_PATH = join(tmpdir(), "sfi-pglite-template.tar");
const FP_PATH = join(tmpdir(), "sfi-pglite-template.fingerprint");

export async function setup() {
  const fp = migrationFingerprint();

  if (existsSync(DUMP_PATH) && existsSync(FP_PATH) && readFileSync(FP_PATH, "utf8") === fp) {
    return;
  }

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
