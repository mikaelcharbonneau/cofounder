import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../helpers/db";

let db: TestDatabase;

before(async () => {
  db = await createTestDatabase();
});
after(async () => {
  await db?.drop();
});

const APP_TABLES = [
  "mail_threads",
  "conversations",
  "tasks",
  "contacts",
  "meetings",
  "roadmap_milestones",
  "domains",
  "files",
  "social_posts",
  "ad_campaigns",
  "sales",
  "chat_turns",
];

describe("migrations", () => {
  test("apply cleanly and create every table with RLS on", async () => {
    const rows = await db.sql`
      select c.relname, c.relrowsecurity from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
    `;
    const tables = new Map(rows.map((r) => [String(r.relname), Boolean(r.relrowsecurity)]));
    for (const t of [
      ...APP_TABLES,
      "profiles",
      "companies",
      "company_members",
      "approvals",
      "agent_runs",
      "wallet_transactions",
    ]) {
      assert.ok(tables.has(t), `missing table ${t}`);
      assert.equal(tables.get(t), true, `RLS is off on ${t}`);
    }
  });

  test("policy helpers live in the private schema, not the API schema", async () => {
    const rows = await db.sql`
      select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where p.proname in ('is_company_member', 'is_company_owner')
    `;
    assert.deepEqual(
      rows.map((r) => `${r.nspname}.${r.proname}`).sort(),
      ["private.is_company_member", "private.is_company_owner"]
    );
  });

  test("every app table has a (company_id, sort_at) index and a members policy", async () => {
    for (const t of APP_TABLES) {
      const [idx] = await db.sql`select 1 from pg_indexes where schemaname = 'public' and indexname = ${t + "_sort_idx"}`;
      assert.ok(idx, `missing ${t}_sort_idx`);
      const [policy] = await db.sql`select 1 from pg_policies where tablename = ${t} and policyname = 'members: full access'`;
      assert.ok(policy, `missing members policy on ${t}`);
    }
  });

  test("chat history has restrictive policies that veto member writes", async () => {
    const rows = await db.sql`
      select policyname, cmd from pg_policies
      where tablename = 'chat_turns' and permissive = 'RESTRICTIVE' order by cmd
    `;
    assert.deepEqual(rows.map((r) => r.cmd), ["DELETE", "INSERT", "UPDATE"]);
  });

  test("the sign-up trigger creates a profile", async () => {
    const [u] = await db.sql`
      insert into auth.users (email, raw_user_meta_data) values ('ada@example.com', ${db.sql.json({ full_name: "Ada L" })})
      returning id
    `;
    const [p] = await db.sql`select email, name from profiles where id = ${u.id}`;
    assert.deepEqual({ ...p }, { email: "ada@example.com", name: "Ada L" });
  });
});
