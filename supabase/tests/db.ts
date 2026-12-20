import { readdirSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { inject } from "vitest";

export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
}

export function migrationFingerprint(): string {
  const files = migrationFiles();
  const h = createHash("sha256");
  for (const file of files) {
    h.update(file);
    h.update(readFileSync(`${MIGRATIONS_DIR}${file}`, "utf8"));
  }
  return h.digest("hex");
}

export const SUPABASE_STUB = `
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
  create table auth.identities (
    id text not null,
    user_id uuid not null references auth.users (id) on delete cascade,
    provider text not null,
    created_at timestamptz not null default now(),
    primary key (provider, id)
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

declare module "vitest" {
  export interface ProvidedContext {
    sfiDumpPath: string;
    sfiFpPath: string;
  }
}

export async function createTestDatabase(): Promise<PGlite> {
  const DUMP_PATH = inject("sfiDumpPath");
  const FP_PATH = inject("sfiFpPath");
  if (!existsSync(DUMP_PATH) || !existsSync(FP_PATH)) {
    throw new Error("PGlite template dump not found — globalSetup did not run");
  }
  const savedFp = readFileSync(FP_PATH, "utf8");
  const liveFp = migrationFingerprint();
  if (savedFp !== liveFp) {
    throw new Error(
      "PGlite template dump is stale — migrations changed since globalSetup ran. " +
      "Re-run the suite to rebuild.",
    );
  }
  const blob = new Blob([readFileSync(DUMP_PATH)]);
  return new PGlite({ loadDataDir: blob });
}

/** Run `fn` as a signed-in user (role `authenticated`, auth.uid() = userId), so RLS applies. */
export async function asUser<T>(db: PGlite, userId: string, fn: () => Promise<T>): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
  await db.exec("set role authenticated");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

export type StaffRole = "editor" | "analyst" | "fact_checker" | "publisher" | "financial_analyst";

export async function createUser(
  db: PGlite,
  opts: { admin?: boolean; staff?: StaffRole[]; email?: string } = {},
): Promise<string> {
  const id = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, opts.email ?? `${id.slice(0, 8)}@example.test`]);
  if (opts.admin) await db.query("insert into public.platform_admins (user_id, granted_by) values ($1, $1)", [id]);
  for (const role of opts.staff ?? []) {
    await db.query("insert into public.platform_staff (user_id, role, granted_by) values ($1, $2, $1)", [id, role]);
  }
  return id;
}

export async function createSsoUser(
  db: PGlite,
  ssoProviderId: string,
  email: string,
  opts: { admin?: boolean; staff?: StaffRole[] } = {},
): Promise<string> {
  const id = await createUser(db, { ...opts, email });
  await db.query(
    "insert into auth.identities (id, user_id, provider) values ($1, $2, $3)",
    [randomUUID(), id, `sso:${ssoProviderId}`],
  );
  return id;
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/**
 * Approve the seeded metric library as a platform administrator.
 *
 * The library arrives as proposals and computes nothing until a person approves
 * it, so any test about a calculated figure has to do what the desk does. Only
 * the newest version of each metric is offered: an earlier one no longer
 * supersedes the latest, and the database refuses it for that reason.
 */
export async function approveMetricLibrary(db: PGlite, adminUser: string): Promise<void> {
  const { rows } = await db.query<{ id: string }>(
    `select d.id from public.metric_definitions d
      where d.approved_at is null
        and d.rejected_at is null
        and d.version = (select max(o.version) from public.metric_definitions o where o.code = d.code)
      order by d.code`,
  );
  for (const row of rows) {
    await db.query("select public.decide_metric_definition($1, $2, 'approved', $3)", [
      row.id,
      adminUser,
      "Approved for the test fixture.",
    ]);
  }
}

/** Insert a source record for a dataset and return its id. */
export async function createSourceRecord(db: PGlite, dataset: string, content: string = randomUUID()): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "insert into public.source_records (dataset_id, retrieved_at, content_sha256, source_uri) values ($1, now(), $2, 'https://example.test/release') returning id",
    [dataset, sha256(content)],
  );
  return rows[0].id;
}

/** Errors from PGlite carry the SQLSTATE in `code`. */
export async function expectSqlError(promise: Promise<unknown>): Promise<{ code?: string; message: string }> {
  try {
    await promise;
  } catch (error) {
    return error as { code?: string; message: string };
  }
  throw new Error("Expected the statement to fail, but it succeeded");
}
