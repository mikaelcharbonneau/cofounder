import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  COLLECTION_KEYS,
  COLLECTION_SCHEMAS,
  companyFieldsSchema,
  createCompanySchema,
  workspacePatchSchema,
} from "../../src/lib/schemas";
import { SEED_COMPANIES } from "../../src/lib/seed-data";

describe("workspacePatchSchema", () => {
  test("accepts an empty patch and editable company fields", () => {
    assert.deepEqual(workspacePatchSchema.parse({}), {});
    const parsed = workspacePatchSchema.parse({ company: { name: "  Acme  ", goalCurrent: 3, monthlyBudgetCents: 500 } });
    assert.deepEqual(parsed.company, { name: "Acme", goalCurrent: 3, monthlyBudgetCents: 500 });
  });

  test("rejects unknown company fields", () => {
    assert.throws(() => workspacePatchSchema.parse({ company: { nickname: "x" } }));
  });

  // The plan changes only through billing.
  for (const field of ["creditsCents", "monthlySpend", "metrics", "id", "slug", "chat", "isDemo", "plan"]) {
    test(`rejects server-owned company field ${field}`, () => {
      const value =
        field === "monthlySpend" ? { agentsCents: 0, toolsCents: 0, hostingCents: 0 } : field === "plan" ? "Scale" : 1;
      assert.throws(() => workspacePatchSchema.parse({ company: { [field]: value } }));
    });
  }

  test("rejects unknown top-level keys and unknown collections (chat is agent-only)", () => {
    assert.throws(() => workspacePatchSchema.parse({ creditsCents: 1 }));
    assert.throws(() => workspacePatchSchema.parse({ collections: { chat: { upsert: [], remove: [] } } }));
    assert.throws(() => workspacePatchSchema.parse({ collections: { approvals: { upsert: [] } } }));
    assert.throws(() => workspacePatchSchema.parse({ collections: { tasks: { upsert: [], remove: [], wipe: true } } }));
  });

  test("defaults upsert and remove to empty lists", () => {
    const parsed = workspacePatchSchema.parse({ collections: { tasks: { remove: ["a"] } } });
    assert.deepEqual(parsed.collections!.tasks, { upsert: [], remove: ["a"] });
  });

  test("rejects malformed items", () => {
    const task = SEED_COMPANIES[0].tasks[0];
    assert.throws(() =>
      workspacePatchSchema.parse({ collections: { tasks: { upsert: [{ ...task, status: "Nope" }] } } })
    );
    assert.throws(() => workspacePatchSchema.parse({ collections: { tasks: { upsert: [{ ...task, id: "" }] } } }));
    const meeting = SEED_COMPANIES[0].meetings[0];
    assert.throws(() =>
      workspacePatchSchema.parse({ collections: { meetings: { upsert: [{ ...meeting, startsAt: "tomorrow" }] } } })
    );
    assert.throws(() => companyFieldsSchema.parse({ name: "   " }));
    assert.throws(() => companyFieldsSchema.parse({ monthlyBudgetCents: -1 }));
    assert.throws(() => companyFieldsSchema.parse({ monthlyBudgetCents: 1.5 }));
  });

  test("every seed record passes its collection schema", () => {
    for (const company of SEED_COMPANIES) {
      for (const key of COLLECTION_KEYS) {
        for (const item of company[key] as unknown[]) {
          const result = COLLECTION_SCHEMAS[key].safeParse(item);
          assert.ok(result.success, `${company.slug}.${key}: ${JSON.stringify(result.error?.issues)}`);
        }
      }
    }
  });
});

describe("createCompanySchema", () => {
  test("fills defaults and normalises the domain", () => {
    assert.deepEqual(createCompanySchema.parse({ name: " Acme ", domain: " Acme.COM " }), {
      name: "Acme",
      tagline: "",
      domain: "acme.com",
      goalTitle: "",
      goalTarget: 0,
      plan: "Starter",
    });
  });

  test("rejects bad domains, unknown plans and extra keys", () => {
    assert.throws(() => createCompanySchema.parse({ name: "Acme", domain: "not a domain" }));
    assert.throws(() => createCompanySchema.parse({ name: "Acme", plan: "Enterprise" }));
    assert.throws(() => createCompanySchema.parse({ name: "Acme", creditsCents: 1 }));
    assert.throws(() => createCompanySchema.parse({ name: "" }));
  });
});
