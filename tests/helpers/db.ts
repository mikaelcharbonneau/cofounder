/**
 * A throwaway Postgres database per test file.
 *
 * `createTestDatabase()` makes `cofounder_test_<random>` on the local server
 * (TEST_PG_URL, default postgres://postgres@127.0.0.1:54329/postgres), applies
 * scripts/test/supabase-shim.sql and every supabase/migrations/*.sql in name
 * order, and points DATABASE_URL (and so getSql()) at it. `drop()` closes the
 * app pool and removes the database.
 */
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { closeSql, getSql, type Sql } from "../../src/server/db";

export const ROOT = path.resolve(import.meta.dirname, "../..");
export const MIGRATIONS_DIR = path.join(ROOT, "supabase/migrations");
export const SHIM_FILE = path.join(ROOT, "scripts/test/supabase-shim.sql");
export const ADMIN_URL = process.env.TEST_PG_URL ?? "postgres://postgres@127.0.0.1:54329/postgres";
export const TEST_DB_PREFIX = "cofounder_test_";

const quiet = { onnotice: () => {}, max: 1, prepare: false, ssl: false as const };

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => path.join(MIGRATIONS_DIR, f));
}

function urlFor(database: string) {
  const url = new URL(ADMIN_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

export interface TestDatabase {
  name: string;
  url: string;
  /** The app's pool (getSql()) for this database. */
  sql: Sql;
  /** Close every pool and drop the database. */
  drop: () => Promise<void>;
}

/** Applies the shim and the migrations to an empty database. */
export async function applyMigrations(url: string) {
  const db = postgres(url, quiet);
  try {
    // Roles are cluster-wide: serialise the shim across test processes so two
    // files never race on `create role`.
    await db.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('cofounder_test_shim'))`;
      await tx.unsafe(readFileSync(SHIM_FILE, "utf8"));
    });
    for (const file of migrationFiles()) {
      try {
        await db.unsafe(readFileSync(file, "utf8"));
      } catch (error) {
        throw new Error(`Migration ${path.basename(file)} failed: ${(error as Error).message}`);
      }
    }
  } finally {
    await db.end({ timeout: 5 });
  }
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `${TEST_DB_PREFIX}${randomBytes(6).toString("hex")}`;
  const admin = postgres(ADMIN_URL, quiet);
  await admin.unsafe(`create database "${name}"`);
  await admin.end({ timeout: 5 });
  const url = urlFor(name);
  try {
    await applyMigrations(url);
  } catch (error) {
    await dropDatabase(name);
    throw error;
  }

  await closeSql();
  process.env.DATABASE_URL = url;
  const sql = getSql();
  let dropped = false;
  return {
    name,
    url,
    sql,
    drop: async () => {
      if (dropped) return;
      dropped = true;
      await closeSql();
      await dropDatabase(name);
    },
  };
}

export async function dropDatabase(name: string) {
  if (!name.startsWith(TEST_DB_PREFIX)) throw new Error(`Refusing to drop ${name}`);
  const admin = postgres(ADMIN_URL, quiet);
  try {
    await admin.unsafe(`drop database if exists "${name}" with (force)`);
  } finally {
    await admin.end({ timeout: 5 });
  }
}

/** Databases this suite created and failed to drop (e.g. after a crash). */
export async function leftoverTestDatabases(): Promise<string[]> {
  const admin = postgres(ADMIN_URL, quiet);
  try {
    const rows = await admin`
      select datname from pg_database where datname like ${TEST_DB_PREFIX.replace(/_/g, "\\_") + "%"}
    `;
    return rows.map((r) => String(r.datname)).filter((n) => /^cofounder_test_[0-9a-f]{12}$/.test(n));
  } finally {
    await admin.end({ timeout: 5 });
  }
}

/** A Supabase auth user (the sign-up trigger adds the profile). */
export async function createUser(sql: Sql, email = `user-${randomBytes(4).toString("hex")}@example.com`, name?: string) {
  const [row] = await sql`
    insert into auth.users (email, raw_user_meta_data)
    values (${email}, ${sql.json(name ? { full_name: name } : {})})
    returning id
  `;
  return { id: String(row.id), email, name: name ?? email.split("@")[0] };
}
