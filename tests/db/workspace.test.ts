import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createCompanySchema, workspacePatchSchema, type WorkspacePatch } from "../../src/lib/schemas";
import { diffWorkspace } from "../../src/lib/sync";
import { PLANS } from "../../src/lib/plans";
import type { CompanyTask, CompanyWorkspace } from "../../src/lib/types";
import { requireMember } from "../../src/server/access";
import { HttpError } from "../../src/server/errors";
import {
  applyWorkspacePatch,
  createCompany,
  listCompanyIdsForUser,
  loadWorkspace,
  loadWorkspacesForUser,
  slugify,
  upsertCollectionItems,
} from "../../src/server/workspace";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";
import { assertValidWorkspace, plain } from "../helpers/workspace";

let db: TestDatabase;

before(async () => {
  db = await createTestDatabase();
});
after(async () => {
  await db?.drop();
});

const input = (over: Record<string, unknown> = {}) =>
  createCompanySchema.parse({
    name: "Acme Rockets",
    tagline: "Reusable rockets for small satellites.",
    domain: "acmerockets.com",
    goalTitle: "10 launch contracts",
    goalTarget: 10,
    ...over,
  });

const task = (id: string, over: Partial<CompanyTask> = {}): CompanyTask => ({
  id,
  title: `Task ${id}`,
  status: "Open",
  category: "Product",
  goal: "",
  owner: "User task",
  detail: "",
  updatedAt: "Just now",
  ...over,
});

async function rejectsWith(promise: Promise<unknown>, status: number) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof HttpError, `expected HttpError, got ${error}`);
    assert.equal(error.status, status);
    return true;
  });
}

describe("createCompany", () => {
  test("creates the owner membership, plan credit, starter records and welcome turn", async () => {
    const user = await createUser(db.sql, "founder@acme.test", "Wile E");
    const now = new Date("2026-12-09T15:00:00Z");
    const id = await createCompany(db.sql, user, input(), now);

    const members = await db.sql`select user_id, role from company_members where company_id = ${id}`;
    assert.deepEqual(plain(members), [{ user_id: user.id, role: "owner" }]);

    const wallet = await db.sql`select kind, amount_cents, created_by from wallet_transactions where company_id = ${id}`;
    assert.equal(wallet.length, 1);
    assert.equal(wallet[0].kind, "plan_credit");
    assert.equal(Number(wallet[0].amount_cents), PLANS.Starter.includedCreditCents);
    assert.equal(wallet[0].created_by, user.id);

    const [row] = await db.sql`select * from companies where id = ${id}`;
    assert.equal(row.created_by, user.id);
    assert.equal(row.is_demo, false);
    assert.equal(row.agent_run_started_at, null);

    const w = await loadWorkspace(db.sql, id);
    assertValidWorkspace(w);
    assert.equal(w.slug, "acme-rockets");
    assert.equal(w.name, "Acme Rockets");
    assert.equal(w.domain, "acmerockets.com");
    assert.equal(w.founderName, user.name);
    assert.equal(w.founderEmail, "founder@acme.test");
    assert.equal(w.goalTitle, "10 launch contracts");
    assert.equal(w.goalTarget, 10);
    assert.equal(w.goalCurrent, 0);
    assert.equal(w.plan, "Starter");
    assert.equal(w.creditsCents, PLANS.Starter.includedCreditCents);
    assert.equal(w.monthlyBudgetCents, PLANS.Starter.defaultMonthlyBudgetCents);
    assert.deepEqual(w.monthlySpend, { agentsCents: 0, toolsCents: 0, hostingCents: 0 });

    assert.deepEqual(
      w.roadmap.map((m) => m.key),
      ["idea", "brief", "identity", "customers"],
      "roadmap reads oldest first"
    );
    assert.equal(w.roadmap[0].detail, "Reusable rockets for small satellites.");
    assert.equal(w.roadmap[2].title, "Connect acmerockets.com and a mailbox");
    assert.equal(w.roadmap[3].title, "10 launch contracts");

    assert.equal(w.files.length, 1);
    assert.equal(w.files[0].id, "company-brief");
    assert.equal(w.files[0].kind, "document");
    assert.match(w.files[0].body!, /^# Acme Rockets/);
    assert.match(w.files[0].body!, /acmerockets\.com/);

    assert.equal(w.chat.length, 1);
    assert.equal(w.chat[0].id, "welcome");
    assert.equal(w.chat[0].role, "assistant");
    assert.match(w.chat[0].text, /Acme Rockets is set up/);

    for (const key of ["mail", "messages", "tasks", "contacts", "meetings", "domains", "socialPosts", "ads", "sales"] as const) {
      assert.deepEqual(w[key], [], `${key} starts empty`);
    }
  });

  test("Scale plan gets its own credit and budget", async () => {
    const user = await createUser(db.sql);
    const id = await createCompany(db.sql, user, input({ name: "Scale Co", plan: "Scale" }));
    const w = await loadWorkspace(db.sql, id);
    assert.equal(w.creditsCents, PLANS.Scale.includedCreditCents);
    assert.equal(w.monthlyBudgetCents, PLANS.Scale.defaultMonthlyBudgetCents);
  });

  test("a company without domain or goal gets placeholder starter text", async () => {
    const user = await createUser(db.sql);
    const id = await createCompany(db.sql, user, createCompanySchema.parse({ name: "Bare" }));
    const w = await loadWorkspace(db.sql, id);
    assertValidWorkspace(w);
    assert.equal(w.roadmap[2].title, "Pick a domain and set up a mailbox");
    assert.equal(w.roadmap[3].title, "Find the first customers");
    assert.match(w.files[0].body!, /_None yet\._/);
  });

  test("name collisions get unique slugs", async () => {
    const user = await createUser(db.sql);
    const a = await createCompany(db.sql, user, input({ name: "Slug Test" }));
    const b = await createCompany(db.sql, user, input({ name: "Slug Test" }));
    const c = await createCompany(db.sql, user, input({ name: "slug  test!" }));
    const slugs = await Promise.all([a, b, c].map(async (id) => (await loadWorkspace(db.sql, id)).slug));
    assert.deepEqual(slugs, ["slug-test", "slug-test-2", "slug-test-3"]);
  });

  test("concurrent creates with the same name all succeed with distinct slugs", async () => {
    const user = await createUser(db.sql);
    const ids = await Promise.all([1, 2, 3, 4].map(() => createCompany(db.sql, user, input({ name: "Race Co" }))));
    const rows = await db.sql`select slug from companies where id = any(${ids}) order by slug`;
    assert.deepEqual(
      rows.map((r) => r.slug),
      ["race-co", "race-co-2", "race-co-3", "race-co-4"]
    );
  });

  test("slugify", () => {
    assert.equal(slugify("Café Ünïcode!"), "cafe-unicode");
    assert.equal(slugify("  --Hello   World--  "), "hello-world");
    assert.equal(slugify("!!!"), "company");
    assert.equal(slugify("日本語"), "company");
    const long = slugify("a".repeat(47) + " bcd");
    assert.ok(long.length <= 48 && !long.endsWith("-"));
    assert.match(slugify("x".repeat(200)), /^[a-z0-9][a-z0-9-]{0,62}$/);
  });

  test("a long name still fits the slug column check", async () => {
    const user = await createUser(db.sql);
    const name = "The Extraordinarily Long Named Company of Many Words and Things Incorporated";
    const id = await createCompany(db.sql, user, input({ name }));
    const id2 = await createCompany(db.sql, user, input({ name }));
    const [w1, w2] = await Promise.all([loadWorkspace(db.sql, id), loadWorkspace(db.sql, id2)]);
    assert.equal(w2.slug, `${w1.slug}-2`);
  });
});

describe("listing and membership", () => {
  test("users see only their own companies, newest first", async () => {
    const alice = await createUser(db.sql);
    const bob = await createUser(db.sql);
    const a1 = await createCompany(db.sql, alice, input({ name: "Alice One" }));
    const a2 = await createCompany(db.sql, alice, input({ name: "Alice Two" }));
    const b1 = await createCompany(db.sql, bob, input({ name: "Bob One" }));
    assert.deepEqual(await listCompanyIdsForUser(db.sql, alice.id), [a2, a1]);
    assert.deepEqual(await listCompanyIdsForUser(db.sql, bob.id), [b1]);
    const workspaces = await loadWorkspacesForUser(db.sql, alice.id);
    assert.deepEqual(
      workspaces.map((w) => w.name),
      ["Alice Two", "Alice One"]
    );
  });

  test("requireMember returns the role for members and 404s everyone else", async () => {
    const owner = await createUser(db.sql);
    const stranger = await createUser(db.sql);
    const id = await createCompany(db.sql, owner, input({ name: "Members Co" }));
    assert.equal(await requireMember(db.sql, owner.id, id), "owner");

    await db.sql`insert into company_members (company_id, user_id, role) values (${id}, ${stranger.id}, 'member')`;
    assert.equal(await requireMember(db.sql, stranger.id, id), "member");
    await db.sql`delete from company_members where company_id = ${id} and user_id = ${stranger.id}`;

    await rejectsWith(requireMember(db.sql, stranger.id, id), 404);
    await rejectsWith(requireMember(db.sql, owner.id, "00000000-0000-0000-0000-000000000000"), 404);
    await rejectsWith(requireMember(db.sql, owner.id, "not-a-uuid"), 404);
    await rejectsWith(requireMember(db.sql, owner.id, "hoverboard"), 404);
    await rejectsWith(requireMember(db.sql, owner.id, `${id}' or '1'='1`), 404);
  });

  test("loadWorkspace 404s an unknown company", async () => {
    await rejectsWith(loadWorkspace(db.sql, "00000000-0000-0000-0000-000000000000"), 404);
  });
});

describe("applyWorkspacePatch", () => {
  let owner: { id: string; email: string; name: string };
  before(async () => {
    owner = await createUser(db.sql);
  });

  const patch = (p: unknown) => workspacePatchSchema.parse(p);

  test("upserts, updates and removes items in each collection", async () => {
    const id = await createCompany(db.sql, owner, input({ name: "Patch Co" }));
    await applyWorkspacePatch(db.sql, id, patch({ collections: { tasks: { upsert: [task("t1"), task("t2"), task("t3")] } } }));
    let w = await loadWorkspace(db.sql, id);
    assert.deepEqual(w.tasks.map((t) => t.id).sort(), ["t1", "t2", "t3"]);

    await applyWorkspacePatch(
      db.sql,
      id,
      patch({ collections: { tasks: { upsert: [task("t2", { status: "Done", proof: "shipped" })], remove: ["t3"] } } })
    );
    w = await loadWorkspace(db.sql, id);
    assert.deepEqual(w.tasks.map((t) => t.id).sort(), ["t1", "t2"]);
    const t2 = w.tasks.find((t) => t.id === "t2")!;
    assert.equal(t2.status, "Done");
    assert.equal(t2.proof, "shipped");

    // Roadmap items are keyed by `key`.
    const milestone = { ...w.roadmap[1], status: "done" as const };
    await applyWorkspacePatch(db.sql, id, patch({ collections: { roadmap: { upsert: [milestone], remove: ["customers"] } } }));
    w = await loadWorkspace(db.sql, id);
    assert.deepEqual(w.roadmap.map((m) => [m.key, m.status]), [
      ["idea", "done"],
      ["brief", "done"],
      ["identity", "pending"],
    ]);
  });

  test("an update keeps the item's position; new items go first in newest-first lists", async () => {
    const id = await createCompany(db.sql, owner, input({ name: "Order Co" }));
    await applyWorkspacePatch(db.sql, id, patch({ collections: { tasks: { upsert: [task("old")] } } }));
    await new Promise((r) => setTimeout(r, 5));
    await applyWorkspacePatch(db.sql, id, patch({ collections: { tasks: { upsert: [task("new")] } } }));
    await new Promise((r) => setTimeout(r, 5));
    await applyWorkspacePatch(db.sql, id, patch({ collections: { tasks: { upsert: [task("old", { title: "Edited" })] } } }));
    const w = await loadWorkspace(db.sql, id);
    assert.deepEqual(w.tasks.map((t) => t.id), ["new", "old"]);
    assert.equal(w.tasks[1].title, "Edited");
  });

  test("updates editable company fields, including JSON ones", async () => {
    const id = await createCompany(db.sql, owner, input({ name: "Fields Co" }));
    await applyWorkspacePatch(
      db.sql,
      id,
      patch({
        company: {
          name: "Fields Co Renamed",
          goalCurrent: 4,
          monthlyBudgetCents: 12345,
          autoTopUp: { enabled: true, thresholdCents: 100, amountCents: 900 },
        },
      })
    );
    const w = await loadWorkspace(db.sql, id);
    assert.equal(w.name, "Fields Co Renamed");
    assert.equal(w.goalCurrent, 4);
    assert.equal(w.monthlyBudgetCents, 12345);
    assert.deepEqual(w.autoTopUp, { enabled: true, thresholdCents: 100, amountCents: 900 });
    assert.equal(w.creditsCents, PLANS.Starter.includedCreditCents);
    assert.equal(w.slug, "fields-co", "renaming keeps the slug");
  });

  test("the plan can't be changed by a patch: it follows billing", () => {
    const parsed = workspacePatchSchema.safeParse({ company: { plan: "Scale" } });
    assert.equal(parsed.success, false);
  });

  test("ignores server-owned fields even if a caller skips validation", async () => {
    const id = await createCompany(db.sql, owner, input({ name: "Sneaky Co" }));
    await applyWorkspacePatch(db.sql, id, {
      company: { name: "Sneaky", creditsCents: 1e9, slug: "x", isDemo: true, plan: "Scale" } as unknown as WorkspacePatch["company"],
    });
    const w = await loadWorkspace(db.sql, id);
    assert.equal(w.name, "Sneaky");
    assert.equal(w.plan, "Starter");
    assert.equal(w.creditsCents, PLANS.Starter.includedCreditCents);
    assert.equal(w.slug, "sneaky-co");
  });

  test("a patch does not delete items it does not mention (agent-added rows survive)", async () => {
    const id = await createCompany(db.sql, owner, input({ name: "Survive Co" }));
    await applyWorkspacePatch(db.sql, id, patch({ collections: { tasks: { upsert: [task("mine")] } } }));
    const clientCopy = await loadWorkspace(db.sql, id);

    // Meanwhile the agent writes a task and a file on the server.
    await upsertCollectionItems(db.sql, id, "tasks", [task("agent-task", { owner: "Agent task" })]);
    await upsertCollectionItems(db.sql, id, "files", [
      { id: "agent-file", name: "plan.md", folder: "Company", kind: "document", updatedAt: "now", body: "x" },
    ]);

    // The browser edits its stale copy and sends the diff.
    const edited: CompanyWorkspace = {
      ...clientCopy,
      tasks: clientCopy.tasks.map((t) => (t.id === "mine" ? { ...t, status: "Done" } : t)),
      files: clientCopy.files.map((f) => ({ ...f, updatedAt: "edited" })),
    };
    const diff = diffWorkspace(clientCopy, edited)!;
    assert.deepEqual(diff.collections!.tasks!.remove, []);
    await applyWorkspacePatch(db.sql, id, patch(plain(diff)));

    const w = await loadWorkspace(db.sql, id);
    assert.deepEqual(w.tasks.map((t) => t.id).sort(), ["agent-task", "mine"]);
    assert.equal(w.tasks.find((t) => t.id === "mine")!.status, "Done");
    assert.deepEqual(w.files.map((f) => f.id).sort(), ["agent-file", "company-brief"]);
  });

  test("removing an unknown id is a no-op", async () => {
    const id = await createCompany(db.sql, owner, input({ name: "Noop Co" }));
    await applyWorkspacePatch(db.sql, id, patch({ collections: { files: { remove: ["nope"] } } }));
    assert.equal((await loadWorkspace(db.sql, id)).files.length, 1);
  });

  test("a patch only touches its own company's rows", async () => {
    const other = await createUser(db.sql);
    const mine = await createCompany(db.sql, owner, input({ name: "Mine Co" }));
    const theirs = await createCompany(db.sql, other, input({ name: "Theirs Co" }));
    await applyWorkspacePatch(db.sql, theirs, patch({ collections: { tasks: { upsert: [task("shared-id", { title: "Theirs" })] } } }));
    await applyWorkspacePatch(db.sql, mine, patch({ collections: { tasks: { upsert: [task("shared-id", { title: "Mine" })] } } }));
    await applyWorkspacePatch(db.sql, mine, patch({ collections: { files: { remove: ["company-brief"] }, tasks: { remove: ["shared-id"] } } }));
    const w = await loadWorkspace(db.sql, theirs);
    assert.deepEqual(w.tasks.map((t) => t.title), ["Theirs"]);
    assert.equal(w.files.length, 1);
    assert.equal((await loadWorkspace(db.sql, mine)).tasks.length, 0);
  });

  test("the whole patch rolls back if any part fails", async () => {
    const id = await createCompany(db.sql, owner, input({ name: "Atomic Co" }));
    await assert.rejects(
      applyWorkspacePatch(db.sql, id, {
        company: { name: "Should not stick" },
        collections: {
          files: { upsert: [], remove: ["company-brief"] },
          // Bypasses zod: the database check constraint rejects it.
          tasks: { upsert: [task("bad", { status: "Bogus" as never })], remove: [] },
        },
      })
    );
    const w = await loadWorkspace(db.sql, id);
    assert.equal(w.name, "Atomic Co");
    assert.equal(w.files.length, 1);
    assert.equal(w.tasks.length, 0);
  });

  test("duplicate ids in one upsert are merged (last wins) instead of failing", async () => {
    const id = await createCompany(db.sql, owner, input({ name: "Dupe Co" }));
    await applyWorkspacePatch(
      db.sql,
      id,
      patch({ collections: { tasks: { upsert: [task("dup", { title: "First" }), task("dup", { title: "Second" })] } } })
    );
    const w = await loadWorkspace(db.sql, id);
    assert.deepEqual(w.tasks.map((t) => t.title), ["Second"]);
  });

  test("numbers the schema accepts never fail in the database (400, not 500)", async () => {
    const { SEED_COMPANIES } = await import("../../src/lib/seed-data");
    const { COLLECTION_SCHEMAS } = await import("../../src/lib/schemas");
    const seed = SEED_COMPANIES[0];
    const id = await createCompany(db.sql, owner, input({ name: "Numbers Co" }));
    const numericFields: Record<string, string[]> = {
      contacts: ["valueCents"],
      sales: ["amountCents"],
      socialPosts: ["views", "engaged"],
      ads: ["impressions", "clicks", "conversions", "weeklyBudgetDollars", "spendDollars", "cpaDollars"],
      domains: ["pricePerYearCents"],
    };
    const candidates = [0, 1.5, 2 ** 31 - 1, 2 ** 31, 1e9, 1e12, -1, -(2 ** 31), -1e12];
    const failures: string[] = [];
    for (const [key, fields] of Object.entries(numericFields)) {
      const base = (seed as unknown as Record<string, Record<string, unknown>[]>)[key][0];
      for (const field of fields) {
        for (const value of candidates) {
          const item = { ...base, id: `n-${field}-${value}`, [field]: value };
          const ok = COLLECTION_SCHEMAS[key as keyof typeof COLLECTION_SCHEMAS].safeParse(item).success;
          if (!ok) continue;
          try {
            await applyWorkspacePatch(db.sql, id, patch({ collections: { [key]: { upsert: [item] } } }));
          } catch (error) {
            failures.push(`${key}.${field} = ${value}: ${(error as Error).message}`);
          }
        }
      }
    }
    assert.deepEqual(failures, []);
  });

  test("items with every optional field round-trip, and clearing optional fields sticks", async () => {
    const id = await createCompany(db.sql, owner, input({ name: "Optional Co" }));
    const full = task("full", { proof: "p", badges: ["a", "b"], linkedApp: "files" });
    await applyWorkspacePatch(db.sql, id, patch({ collections: { tasks: { upsert: [full] } } }));
    assert.deepEqual(plain((await loadWorkspace(db.sql, id)).tasks[0]), full);
    const bare = task("full");
    await applyWorkspacePatch(db.sql, id, patch({ collections: { tasks: { upsert: [bare] } } }));
    assert.deepEqual(plain((await loadWorkspace(db.sql, id)).tasks[0]), bare);
  });
});
