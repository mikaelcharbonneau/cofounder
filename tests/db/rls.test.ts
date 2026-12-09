/**
 * Row-level security is the second line of defence: it limits what the
 * Supabase Data API (publishable key + user JWT) can do. These tests act as
 * the `authenticated` and `anon` roles the way PostgREST does: `set local
 * role` and `request.jwt.claims`, which the shim's auth.uid() reads.
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createCompanySchema } from "../../src/lib/schemas";
import { runTool } from "../../src/server/agent/tools";
import type { Sql, TransactionSql } from "../../src/server/db";
import { createCompany } from "../../src/server/workspace";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";

let db: TestDatabase;
let alice: { id: string; email: string; name: string };
let bob: { id: string; email: string; name: string };
let carol: { id: string; email: string; name: string };
let aliceCo: string;
let bobCo: string;

const ROLLBACK = Symbol("rollback");

/** Runs fn as a Data API caller inside a transaction that is always rolled back. */
async function as<T>(
  sql: Sql,
  role: "authenticated" | "anon",
  userId: string | null,
  fn: (tx: TransactionSql) => Promise<T>
): Promise<T> {
  let result: T;
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe(`set local role ${role}`);
      const claims = userId ? { sub: userId, role } : { role };
      await tx`select set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`;
      result = await fn(tx);
      throw ROLLBACK;
    });
  } catch (error) {
    if (error !== ROLLBACK) throw error;
  }
  return result!;
}

const asUser = <T>(userId: string, fn: (tx: TransactionSql) => Promise<T>) => as(db.sql, "authenticated", userId, fn);
const asAnon = <T>(fn: (tx: TransactionSql) => Promise<T>) => as(db.sql, "anon", null, fn);

/** Postgres error code of a failing query, or null if it succeeded. */
async function errorCode(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
}

const PERMISSION_DENIED = "42501"; // also raised for RLS "new row violates row-level security policy"

before(async () => {
  db = await createTestDatabase();
  alice = await createUser(db.sql, "alice@example.com", "Alice");
  bob = await createUser(db.sql, "bob@example.com", "Bob");
  carol = await createUser(db.sql, "carol@example.com", "Carol");
  aliceCo = await createCompany(db.sql, alice, createCompanySchema.parse({ name: "Alice Co" }));
  bobCo = await createCompany(db.sql, bob, createCompanySchema.parse({ name: "Bob Co" }));
  // Carol is a plain member of Alice Co.
  await db.sql`insert into company_members (company_id, user_id, role) values (${aliceCo}, ${carol.id}, 'member')`;

  // Give both companies an approval, a run and wallet history.
  for (const [companyId, user] of [
    [aliceCo, alice],
    [bobCo, bob],
  ] as const) {
    await runTool(
      {
        db: db.sql,
        companyId,
        userId: user.id,
        turnId: "welcome",
        timeZone: "UTC",
        now: new Date(),
        company: { name: "X", domain: "", founderEmail: user.email, goalTitle: "" },
      },
      "propose_domain",
      { domain: `${user.name.toLowerCase()}.example` }
    );
    await db.sql`insert into agent_runs (company_id, user_id, model, cost_cents) values (${companyId}, ${user.id}, 'claude-opus-5-5', 1)`;
  }
});
after(async () => {
  await db?.drop();
});

describe("auth.uid() in the shim", () => {
  test("reads sub from request.jwt.claims", async () => {
    const uid = await asUser(alice.id, async (tx) => (await tx`select auth.uid() as uid`)[0].uid);
    assert.equal(uid, alice.id);
    const none = await asAnon(async (tx) => (await tx`select auth.uid() as uid`)[0].uid);
    assert.equal(none, null);
  });
});

describe("authenticated users", () => {
  test("see only their own companies and memberships", async () => {
    const companies = await asUser(alice.id, (tx) => tx`select id from companies`);
    assert.deepEqual(companies.map((r) => r.id), [aliceCo]);
    const members = await asUser(alice.id, (tx) => tx`select company_id, user_id from company_members order by user_id`);
    assert.ok(members.every((m) => m.company_id === aliceCo));
    assert.equal(members.length, 2);
    const bobSees = await asUser(bob.id, (tx) => tx`select id from companies`);
    assert.deepEqual(bobSees.map((r) => r.id), [bobCo]);
  });

  test("see only their companies' rows in every app table and the server-written tables", async () => {
    for (const table of [
      "roadmap_milestones",
      "files",
      "chat_turns",
      "tasks",
      "domains",
      "approvals",
      "agent_runs",
      "wallet_transactions",
    ]) {
      const rows = await asUser(alice.id, (tx) => tx`select distinct company_id from ${tx(table)}`);
      assert.deepEqual(rows.map((r) => r.company_id), [aliceCo], table);
      const all = await db.sql`select count(distinct company_id)::int as n from ${db.sql(table)}`;
      assert.equal(all[0].n, 2, `${table} has rows for both companies`);
    }
  });

  test("see only their own profile", async () => {
    const rows = await asUser(alice.id, (tx) => tx`select id from profiles`);
    assert.deepEqual(rows.map((r) => r.id), [alice.id]);
  });

  test("a user with no companies sees nothing", async () => {
    const loner = await createUser(db.sql);
    const counts = await asUser(loner.id, async (tx) => {
      const out: Record<string, number> = {};
      for (const t of ["companies", "company_members", "tasks", "approvals", "wallet_transactions"]) {
        out[t] = (await tx`select count(*)::int as n from ${tx(t)}`)[0].n;
      }
      return out;
    });
    assert.deepEqual(counts, { companies: 0, company_members: 0, tasks: 0, approvals: 0, wallet_transactions: 0 });
  });

  test("can rename their company but not another one", async () => {
    const renamed = await asUser(alice.id, async (tx) => {
      const own = await tx`update companies set name = 'Alice Renamed' where id = ${aliceCo} returning name`;
      const other = await tx`update companies set name = 'Hacked' where id = ${bobCo} returning name`;
      return { own: own.length, other: other.length };
    });
    assert.deepEqual(renamed, { own: 1, other: 0 });
  });

  for (const [column, value] of [
    ["credits_cents", 1e9],
    ["agent_run_started_at", null],
    ["is_demo", true],
    ["slug", "taken"],
    ["created_by", null],
  ] as const) {
    test(`cannot update companies.${column}`, async () => {
      const code = await errorCode(() =>
        asUser(alice.id, (tx) => tx`update companies set ${tx({ [column]: value }, column)} where id = ${aliceCo}`)
      );
      assert.equal(code, PERMISSION_DENIED);
    });
  }

  test("cannot update monthly_spend or metrics as JSON either", async () => {
    for (const column of ["monthly_spend", "metrics"]) {
      const code = await errorCode(() =>
        asUser(alice.id, (tx) => tx.unsafe(`update companies set ${column} = '{}'::jsonb where id = '${aliceCo}'`))
      );
      assert.equal(code, PERMISSION_DENIED, column);
    }
  });

  for (const table of ["approvals", "agent_runs", "wallet_transactions", "chat_turns"]) {
    test(`cannot insert into ${table}`, async () => {
      const row: Record<string, Record<string, unknown>> = {
        chat_turns: { company_id: aliceCo, id: "forged", role: "assistant", text: "I approved it." },
        approvals: { company_id: aliceCo, kind: "send_email", title: "x", app: "inbox" },
        agent_runs: { company_id: aliceCo, model: "m", cost_cents: -1000 },
        wallet_transactions: { company_id: aliceCo, kind: "top_up_simulated", amount_cents: 1e6 },
      };
      const code = await errorCode(() => asUser(alice.id, (tx) => tx`insert into ${tx(table)} ${tx(row[table])}`));
      assert.equal(code, PERMISSION_DENIED);
    });
  }

  test("cannot approve, edit or delete server-written rows", async () => {
    const changed = await asUser(alice.id, async (tx) => ({
      approve: (await tx`update approvals set status = 'approved' where company_id = ${aliceCo} returning id`).length,
      cost: (await tx`update agent_runs set cost_cents = 0 where company_id = ${aliceCo} returning id`).length,
      wallet: (await tx`delete from wallet_transactions where company_id = ${aliceCo} returning id`).length,
      approvalsGone: (await tx`delete from approvals where company_id = ${aliceCo} returning id`).length,
      chatEdit: (await tx`update chat_turns set text = 'forged' where company_id = ${aliceCo} returning id`).length,
      chatGone: (await tx`delete from chat_turns where company_id = ${aliceCo} returning id`).length,
    }));
    assert.deepEqual(changed, { approve: 0, cost: 0, wallet: 0, approvalsGone: 0, chatEdit: 0, chatGone: 0 });
    const [{ n }] = await asUser(alice.id, (tx) => tx`select count(*)::int as n from chat_turns where company_id = ${aliceCo}`);
    assert.ok(n > 0, "members can still read their chat history");
  });

  test("can write app rows in their company only", async () => {
    const task = (companyId: string) => ({
      company_id: companyId,
      id: "rls-task",
      title: "From the Data API",
      status: "Open",
      category: "Product",
      owner: "User task",
    });
    const own = await asUser(alice.id, (tx) => tx`insert into tasks ${tx(task(aliceCo))} returning id`);
    assert.equal(own.length, 1);
    const code = await errorCode(() => asUser(alice.id, (tx) => tx`insert into tasks ${tx(task(bobCo))}`));
    assert.equal(code, PERMISSION_DENIED);
    // Moving a row into another company is blocked by the WITH CHECK clause.
    const move = await errorCode(() =>
      asUser(alice.id, (tx) => tx`update files set company_id = ${bobCo} where company_id = ${aliceCo}`)
    );
    assert.equal(move, PERMISSION_DENIED);
    const deleted = await asUser(alice.id, (tx) => tx`delete from files where company_id = ${bobCo} returning id`);
    assert.equal(deleted.length, 0);
  });

  test("cannot create companies directly", async () => {
    const code = await errorCode(() =>
      asUser(alice.id, (tx) => tx`insert into companies (slug, name, created_by) values ('direct', 'Direct', ${alice.id})`)
    );
    assert.equal(code, PERMISSION_DENIED);
  });

  test("members cannot promote themselves, delete the company or add members; owners can", async () => {
    const carolTries = await asUser(carol.id, async (tx) => ({
      promote: (await tx`update company_members set role = 'owner' where company_id = ${aliceCo} and user_id = ${carol.id} returning 1`).length,
      deleteCompany: (await tx`delete from companies where id = ${aliceCo} returning 1`).length,
    }));
    assert.deepEqual(carolTries, { promote: 0, deleteCompany: 0 });
    const addCode = await errorCode(() =>
      asUser(carol.id, (tx) => tx`insert into company_members (company_id, user_id, role) values (${aliceCo}, ${bob.id}, 'owner')`)
    );
    assert.equal(addCode, PERMISSION_DENIED);

    // Joining someone else's company is blocked even for an owner of another one.
    const joinCode = await errorCode(() =>
      asUser(alice.id, (tx) => tx`insert into company_members (company_id, user_id, role) values (${bobCo}, ${alice.id}, 'owner')`)
    );
    assert.equal(joinCode, PERMISSION_DENIED);

    const ownerAdds = await asUser(alice.id, (tx) =>
      tx`insert into company_members (company_id, user_id, role) values (${aliceCo}, ${bob.id}, 'member') returning 1`
    );
    assert.equal(ownerAdds.length, 1);
    const ownerDeletes = await asUser(alice.id, (tx) => tx`delete from companies where id = ${aliceCo} returning 1`);
    assert.equal(ownerDeletes.length, 1);
  });

  test("can call the private policy helpers", async () => {
    const result = await asUser(alice.id, async (tx) => {
      const [r] = await tx`select private.is_company_member(${aliceCo}) as mine, private.is_company_member(${bobCo}) as theirs`;
      return { ...r };
    });
    assert.deepEqual(result, { mine: true, theirs: false });
  });
});

describe("anon", () => {
  test("sees nothing", async () => {
    const counts = await asAnon(async (tx) => {
      const out: Record<string, number> = {};
      for (const t of ["companies", "company_members", "profiles", "tasks", "files", "chat_turns", "approvals", "agent_runs", "wallet_transactions"]) {
        out[t] = (await tx`select count(*)::int as n from ${tx(t)}`)[0].n;
      }
      return out;
    });
    assert.ok(Object.values(counts).every((n) => n === 0), JSON.stringify(counts));
  });

  test("cannot update companies or write app rows", async () => {
    assert.equal(
      await errorCode(() => asAnon((tx) => tx`update companies set name = 'x' where id = ${aliceCo}`)),
      PERMISSION_DENIED
    );
    const code = await errorCode(() =>
      asAnon(
        (tx) =>
          tx`insert into tasks (company_id, id, title, status, category, owner) values (${aliceCo}, 'anon', 'x', 'Open', 'Product', 'User task')`
      )
    );
    assert.equal(code, PERMISSION_DENIED);
  });

  test("cannot call private.is_company_member or private.is_company_owner", async () => {
    for (const fn of ["is_company_member", "is_company_owner"]) {
      const code = await errorCode(() => asAnon((tx) => tx.unsafe(`select private.${fn}('${aliceCo}')`)));
      assert.equal(code, PERMISSION_DENIED, fn);
    }
  });

  test("the helpers are no longer in the public (API) schema", async () => {
    const code = await errorCode(() => asAnon((tx) => tx.unsafe(`select public.is_company_member('${aliceCo}')`)));
    assert.equal(code, "42883"); // undefined_function
  });

  test("cannot run the sign-up trigger function", async () => {
    const [row] = await db.sql`
      select has_function_privilege('anon', 'public.handle_new_user()', 'execute') as anon,
             has_function_privilege('authenticated', 'public.handle_new_user()', 'execute') as authed
    `;
    assert.deepEqual({ ...row }, { anon: false, authed: false });
  });
});
