import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { diffWorkspace, itemId } from "../../src/lib/sync";
import { EDITABLE_COMPANY_FIELDS, workspacePatchSchema } from "../../src/lib/schemas";
import { SEED_COMPANIES } from "../../src/lib/seed-data";
import type { CompanyWorkspace } from "../../src/lib/types";

const seed = () => structuredClone(SEED_COMPANIES[0]) as CompanyWorkspace;

describe("diffWorkspace", () => {
  test("no change gives null", () => {
    const a = seed();
    assert.equal(diffWorkspace(a, a), null);
    assert.equal(diffWorkspace(a, structuredClone(a)), null);
    // A new array with equal items is still no change.
    assert.equal(diffWorkspace(a, { ...a, tasks: a.tasks.map((t) => ({ ...t })) }), null);
  });

  test("a changed company field is the only thing in the patch", () => {
    const a = seed();
    const patch = diffWorkspace(a, { ...a, tagline: "New tagline" });
    assert.deepEqual(patch, { company: { tagline: "New tagline" } });
  });

  test("nested company fields compare by value", () => {
    const a = seed();
    assert.equal(diffWorkspace(a, { ...a, autoTopUp: { ...a.autoTopUp } }), null);
    const patch = diffWorkspace(a, { ...a, autoTopUp: { ...a.autoTopUp, enabled: false } });
    assert.deepEqual(patch, { company: { autoTopUp: { ...a.autoTopUp, enabled: false } } });
  });

  test("server-owned fields never appear in a patch", () => {
    const a = seed();
    const b: CompanyWorkspace = {
      ...a,
      id: "other",
      slug: "other",
      creditsCents: 999_999,
      monthlySpend: { agentsCents: 1, toolsCents: 2, hostingCents: 3 },
      metrics: { ...a.metrics, revenuePrev7dTotal: 1 },
      chat: [],
    };
    assert.equal(diffWorkspace(a, b), null);
    const withEdit = diffWorkspace(a, { ...b, name: "Renamed" });
    assert.deepEqual(withEdit, { company: { name: "Renamed" } });
    for (const field of Object.keys(withEdit!.company!)) {
      assert.ok((EDITABLE_COMPANY_FIELDS as readonly string[]).includes(field));
    }
  });

  test("adding, updating and removing items", () => {
    const a = seed();
    const newTask = { ...a.tasks[0], id: "task-new", title: "Brand new" };
    const updated = { ...a.tasks[1], title: a.tasks[1].title + " (edited)" };
    const removed = a.tasks[2];
    const b = {
      ...a,
      tasks: [newTask, a.tasks[0], updated, ...a.tasks.slice(3)],
    };
    const patch = diffWorkspace(a, b);
    assert.deepEqual(patch, {
      collections: { tasks: { upsert: [newTask, updated], remove: [removed.id] } },
    });
  });

  test("reordering items is not a change", () => {
    const a = seed();
    assert.equal(diffWorkspace(a, { ...a, contacts: [...a.contacts].reverse() }), null);
  });

  test("roadmap items are keyed by `key`", () => {
    const a = seed();
    assert.equal(itemId("roadmap", a.roadmap[0]), a.roadmap[0].key);
    const changed = { ...a.roadmap[0], status: "pending" as const };
    const patch = diffWorkspace(a, { ...a, roadmap: [changed, ...a.roadmap.slice(2)] });
    assert.deepEqual(patch, {
      collections: { roadmap: { upsert: [changed], remove: [a.roadmap[1].key] } },
    });
  });

  test("several collections and company fields at once", () => {
    const a = seed();
    const b = {
      ...a,
      goalCurrent: 27,
      mail: a.mail.filter((m) => m.id !== "draft"),
      sales: [{ ...a.sales[0], id: "sale-new" }, ...a.sales],
    };
    const patch = diffWorkspace(a, b)!;
    assert.deepEqual(patch.company, { goalCurrent: 27 });
    assert.deepEqual(Object.keys(patch.collections!).sort(), ["mail", "sales"]);
    assert.deepEqual(patch.collections!.mail, { upsert: [], remove: ["draft"] });
    assert.equal(patch.collections!.sales!.upsert.length, 1);
  });

  test("patches it produces pass the server's patch schema", () => {
    const a = seed();
    const b: CompanyWorkspace = {
      ...a,
      name: "Hoverboard Inc",
      autoTopUp: { enabled: false, thresholdCents: 0, amountCents: 100 },
      mail: a.mail.map((m) => ({ ...m, unread: false })),
      messages: a.messages.slice(1),
      tasks: a.tasks.map((t) => ({ ...t, status: "Done" as const })),
      contacts: a.contacts.map((c) => ({ ...c, note: c.note + "!" })),
      meetings: a.meetings.map((m) => ({ ...m, status: "held" as const })),
      roadmap: a.roadmap.map((m) => ({ ...m, detail: "x" })),
      domains: a.domains.map((d) => ({ ...d, primary: !d.primary })),
      files: a.files.map((f) => ({ ...f, updatedAt: "Just now" })),
      socialPosts: a.socialPosts.map((p) => ({ ...p, text: p.text + " #ride" })),
      ads: a.ads.map((ad) => ({ ...ad, status: "Paused" as const })),
      sales: a.sales.map((s) => ({ ...s, status: "Refunded" as const })),
    };
    const patch = diffWorkspace(a, b)!;
    const parsed = workspacePatchSchema.parse(JSON.parse(JSON.stringify(patch)));
    assert.equal(Object.keys(parsed.collections!).length, 11);
    assert.equal(parsed.collections!.messages!.remove.length, 1);
  });
});
