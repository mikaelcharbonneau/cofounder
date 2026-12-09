import postgres from "postgres";
import { ConfigError } from "./errors";

export type Sql = postgres.Sql;
export type TransactionSql = postgres.TransactionSql;
/** A pool or an open transaction: anything that can run a query. */
export type Db = Sql | TransactionSql;

const globalForDb = globalThis as unknown as { __cofounderSql?: Sql };

function isLocal(url: string) {
  return /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
}

/**
 * Shared Postgres pool. On Vercel use Supabase's transaction pooler
 * (port 6543), which does not support prepared statements.
 */
export function getSql(): Sql {
  if (!globalForDb.__cofounderSql) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new ConfigError(
        "DATABASE_URL is not set. Add your Supabase connection string (transaction pooler) to the environment."
      );
    }
    globalForDb.__cofounderSql = postgres(url, {
      prepare: false,
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      idle_timeout: 20,
      connect_timeout: 10,
      ssl: isLocal(url) || process.env.DATABASE_SSL === "disable" ? false : "require",
      onnotice: () => {},
    });
  }
  return globalForDb.__cofounderSql;
}

export async function closeSql() {
  const sql = globalForDb.__cofounderSql;
  globalForDb.__cofounderSql = undefined;
  if (sql) await sql.end({ timeout: 5 });
}
