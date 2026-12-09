/**
 * The demo company is the richest data set the app has: copying it into the
 * database and reading it back must give the seed data back, field for field.
 * This is what proves the row mappers in src/server/collections.ts are lossless.
 *
 * Documented differences (the server rewrites these on purpose):
 * - company id and slug are new; credit is the Starter grant; the monthly
 *   budget is the plan default; agent spend is computed from agent_runs (0);
 * - mail threads without `starred` come back with `starred: false`;
 * - approval cards get uuid ids (they are rows in the approvals table).
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { COLLECTION_KEYS, workspacePatchSchema } from "../../src/lib/schemas";
import { PLANS } from "../../src/lib/plans";
import { SEED_COMPANIES } from "../../src/lib/seed-data";
import { diffWorkspace } from "../../src/lib/sync";
import type { CompanyWorkspace } from "../../src/lib/types";
import { COLLECTIONS } from "../../src/server/collections";
import { applyWorkspacePatch, createDemoCompany, loadWorkspace } from "../../src/server/workspace";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";
import { assertValidWorkspace, plain } from "../helpers/workspace";

let db: TestDatabase;
let user: { id: string; email: string; name: string };
let companyId: string;
let w: CompanyWorkspace;
const seed = SEED_COMPANIES[0];

before(async () => {
  db = await createTestDatabase();
  user = await createUser(db.sql, "demo@example.com", "Demo User");
  companyId = await createDemoCompany(db.sql, user, new Date("2026-12-09T12:00:00Z"));
  w = await loadWorkspace(db.sql, companyId);
});
after(async () => {
  await db?.drop();
});

/** The seed as the server is documented to return it. */
function expectedCollection(key: (typeof COLLECTION_KEYS)[number]): unknown[] {
  const items = structuredClone(seed[key]) as unknown[];
  if (key === "mail") {
    return (items as CompanyWorkspace["mail"]).map((t) => ({ ...t, starred: t.starred ?? false }));
  }
  return items;
}

describe("createDemoCompany → loadWorkspace", () => {
  test("is a valid workspace owned by the user", async () => {
    assertValidWorkspace(w);
    const [member] = await db.sql`select role from company_members where company_id = ${companyId} and user_id = ${user.id}`;
    assert.equal(member.role, "owner");
    const [row] = await db.sql`select is_demo from companies where id = ${companyId}`;
    assert.equal(row.is_demo, true);
  });

  test("company fields match the seed except for the server-owned ones", () => {
    assert.notEqual(w.id, seed.id);
    assert.equal(w.slug, "hoverboard");
    for (const field of [
      "name",
      "domain",
      "tagline",
      "founderName",
      "founderEmail",
      "goalTitle",
      "goalCurrent",
      "goalTarget",
      "goalUnit",
      "goalDeadline",
      "statusSummary",
      "plan",
    ] as const) {
      assert.deepEqual(w[field], seed[field], field);
    }
    assert.deepEqual(w.autoTopUp, seed.autoTopUp);
    assert.deepEqual(w.metrics, seed.metrics);
    assert.equal(w.creditsCents, PLANS.Starter.includedCreditCents);
    assert.equal(w.monthlyBudgetCents, PLANS[seed.plan].defaultMonthlyBudgetCents);
    assert.deepEqual(w.monthlySpend, {
      agentsCents: 0,
      toolsCents: seed.monthlySpend.toolsCents,
      hostingCents: seed.monthlySpend.hostingCents,
    });
  });

  for (const key of COLLECTION_KEYS) {
    test(`${key} round-trips the seed exactly, in order`, () => {
      const expected = expectedCollection(key);
      assert.ok(expected.length > 0, `seed has no ${key}`);
      assert.deepStrictEqual(plain(w[key]), plain(expected));
    });

    test(`${key}: fromRow output has no keys the seed lacks (other than undefined)`, () => {
      const loaded = w[key] as unknown as Record<string, unknown>[];
      const original = expectedCollection(key) as Record<string, unknown>[];
      loaded.forEach((item, i) => {
        for (const [k, v] of Object.entries(item)) {
          if (v === undefined) continue;
          assert.ok(k in original[i], `${key}[${i}].${k} = ${JSON.stringify(v)} is not in the seed`);
        }
      });
    });
  }

  test("every collection has a mapper for every field of its type (toRow covers seed keys)", () => {
    for (const key of COLLECTION_KEYS) {
      const items = seed[key] as unknown as Record<string, unknown>[];
      const fields = new Set(items.flatMap((i) => Object.keys(i)));
      const loadedFields = new Set((w[key] as unknown as Record<string, unknown>[]).flatMap((i) => Object.keys(i)));
      for (const f of fields) assert.ok(loadedFields.has(f), `${key}.${f} is lost on the way through the database`);
      assert.ok(COLLECTIONS[key]);
    }
  });

  test("chat turns round-trip, with approvals rewritten as rows", () => {
    assert.equal(w.chat.length, seed.chat.length);
    seed.chat.forEach((turn, i) => {
      const loaded = w.chat[i];
      const { approvals: seedApprovals, ...rest } = structuredClone(turn);
      const { approvals: loadedApprovals, ...loadedRest } = loaded;
      assert.deepStrictEqual(plain(loadedRest), plain(rest), `chat[${i}]`);
      assert.equal(loadedApprovals?.length ?? 0, seedApprovals?.length ?? 0, `chat[${i}].approvals`);
      (seedApprovals ?? []).forEach((a, j) => {
        const got = loadedApprovals![j];
        assert.match(got.id, /^[0-9a-f-]{36}$/);
        assert.deepEqual({ ...got, id: a.id }, a);
      });
    });
  });

  test("a second demo copy is independent and gets its own slug", async () => {
    const id2 = await createDemoCompany(db.sql, user);
    const w2 = await loadWorkspace(db.sql, id2);
    assert.equal(w2.slug, "hoverboard-2");
    assert.deepEqual(plain(w2.tasks), plain(w.tasks));
    await applyWorkspacePatch(db.sql, id2, { collections: { tasks: { upsert: [], remove: [w2.tasks[0].id] } } });
    assert.equal((await loadWorkspace(db.sql, companyId)).tasks.length, seed.tasks.length);
  });

  const EDITABLE_TEXT: Record<(typeof COLLECTION_KEYS)[number], string> = {
    mail: "subject",
    messages: "preview",
    tasks: "title",
    contacts: "note",
    meetings: "title",
    roadmap: "detail",
    domains: "registrar",
    files: "name",
    socialPosts: "text",
    ads: "adCopy",
    sales: "item",
  };

  test("every collection: a patch edits one item and removes another", async () => {
    const id = await createDemoCompany(db.sql, user);
    const before = await loadWorkspace(db.sql, id);
    const after: CompanyWorkspace = { ...before };
    for (const key of COLLECTION_KEYS) {
      const items = before[key] as unknown as Record<string, unknown>[];
      assert.ok(items.length >= 2, `${key} needs two seed items`);
      // Change a string field every item type has.
      const field = EDITABLE_TEXT[key];
      const edited = { ...items[0], [field]: `${String(items[0][field])} (edited)` };
      (after as unknown as Record<string, unknown>)[key] = [edited, ...items.slice(2)];
    }
    const patch = diffWorkspace(before, after)!;
    await applyWorkspacePatch(db.sql, id, workspacePatchSchema.parse(plain(patch)));
    const reloaded = await loadWorkspace(db.sql, id);
    for (const key of COLLECTION_KEYS) {
      assert.deepStrictEqual(plain(reloaded[key]), plain(after[key]), key);
    }
  });

  test("a loaded workspace diffs to nothing against itself and survives a patch round trip", async () => {
    const reloaded = await loadWorkspace(db.sql, companyId);
    assert.equal(diffWorkspace(plain(w), plain(reloaded)), null);
    // Send every item back as an upsert; nothing should change.
    const everything = Object.fromEntries(
      COLLECTION_KEYS.map((key) => [key, { upsert: plain(reloaded[key]), remove: [] }])
    );
    await applyWorkspacePatch(db.sql, companyId, workspacePatchSchema.parse({ collections: everything }));
    const after = await loadWorkspace(db.sql, companyId);
    for (const key of COLLECTION_KEYS) assert.deepStrictEqual(plain(after[key]), plain(reloaded[key]), key);
  });
});

describe("every seed company round-trips through the mappers", () => {
  // createDemoCompany only copies the first seed; push the others through upserts.
  for (const company of SEED_COMPANIES) {
    test(company.slug, async () => {
      const { upsertCollectionItems } = await import("../../src/server/workspace");
      const id = await createDemoCompany(db.sql, user);
      await db.sql.begin(async (tx) => {
        for (const key of COLLECTION_KEYS) {
          await tx`delete from ${tx(COLLECTIONS[key].table)} where company_id = ${id}`;
          const order = COLLECTIONS[key].order;
          await upsertCollectionItems(tx, id, key, company[key] as unknown[], (i) =>
            new Date(Date.UTC(2026, 0, 1) + (order === "newest" ? -i : i) * 1000)
          );
        }
      });
      const loaded = await loadWorkspace(db.sql, id);
      for (const key of COLLECTION_KEYS) {
        const items = structuredClone(company[key]) as unknown[];
        const expected =
          key === "mail" ? (items as CompanyWorkspace["mail"]).map((t) => ({ ...t, starred: t.starred ?? false })) : items;
        assert.deepStrictEqual(plain(loaded[key]), plain(expected), `${company.slug}.${key}`);
      }
    });
  }
});
