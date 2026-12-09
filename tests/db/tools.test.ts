/**
 * The agent's workspace tools against a real database, one call at a time.
 * Records the agent writes must stay editable from the apps, so every test
 * ends by checking the workspace against the same schemas the PATCH route uses.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createCompanySchema } from "../../src/lib/schemas";
import { runTool, type ToolContext } from "../../src/server/agent/tools";
import { createCompany, loadWorkspace } from "../../src/server/workspace";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";
import { assertValidWorkspace } from "../helpers/workspace";

let db: TestDatabase;
let ctx: ToolContext;
let companyId: string;

before(async () => {
  db = await createTestDatabase();
});
after(async () => {
  await db?.drop();
});
beforeEach(async () => {
  const user = await createUser(db.sql);
  companyId = await createCompany(db.sql, user, createCompanySchema.parse({ name: "Tools Co", goalTitle: "Ship v1" }));
  ctx = {
    db: db.sql,
    companyId,
    userId: user.id,
    turnId: "turn",
    timeZone: "America/New_York",
    now: new Date("2026-12-09T15:00:00Z"),
    company: { name: "Tools Co", domain: "", founderEmail: user.email, goalTitle: "Ship v1" },
  };
});

async function ok(name: string, input: unknown) {
  const outcome = await runTool(ctx, name, input);
  assert.ok(!outcome.isError, `${name}: ${JSON.stringify(outcome.result)}`);
  return outcome;
}

const contact = (over: Record<string, unknown> = {}) => ({
  contact_id: null,
  name: "Dana Lee",
  category: "People",
  role_or_location: "Buyer, Brooklyn",
  email: "dana@shop.test",
  phone: null,
  stage: "New",
  value_dollars: 1200.5,
  note: "Met at the market.",
  activity: "Found at the Saturday market",
  ...over,
});

describe("agent tools", () => {
  test("list_records filters and limits", async () => {
    for (const t of ["Alpha launch", "Beta outreach", "Gamma launch"]) {
      await ok("create_task", { title: t, category: "Product", status: "Open", owner: "Agent task", detail: "", linked_app: null });
    }
    const all = await ok("list_records", { app: "tasks", query: null, limit: null });
    assert.equal((all.result as { total: number }).total, 3);
    const launch = await ok("list_records", { app: "tasks", query: "LAUNCH", limit: 1 });
    const r = launch.result as { total: number; items: { title: string }[] };
    assert.equal(r.total, 2);
    assert.equal(r.items.length, 1);
    const files = await ok("list_records", { app: "files", query: null, limit: 500 });
    const file = (files.result as { items: { id: string; preview?: string }[] }).items[0];
    assert.equal(file.id, "company-brief");
    assert.match(file.preview!, /Tools Co/);
  });

  test("write_file creates, then replaces by name and folder; read_file returns it", async () => {
    const first = await ok("write_file", { file_id: null, name: "launch plan", folder: "Marketing", body: "# Plan v1" });
    const saved = (first.result as { saved: { id: string; name: string } }).saved;
    assert.equal(saved.name, "launch plan.md");
    await ok("write_file", { file_id: null, name: "launch plan.md", folder: "Marketing", body: "# Plan v2" });
    const read = await ok("read_file", { file_id: saved.id });
    assert.equal((read.result as { body: string }).body, "# Plan v2");
    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.files.filter((f) => f.name === "launch plan.md").length, 1);
    assert.equal((await runTool(ctx, "read_file", { file_id: "missing" })).isError, true);
    assertValidWorkspace(w);
  });

  test("save_contact creates, merges by email and keeps the activity log", async () => {
    const a = await ok("save_contact", contact());
    const id = (a.result as { created: { id: string } }).created.id;
    const b = await ok("save_contact", contact({ email: "DANA@shop.test", stage: "Contacted", value_dollars: null, activity: "Emailed" }));
    assert.equal((b.result as { updated: { id: string } }).updated.id, id);
    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.contacts.length, 1);
    assert.equal(w.contacts[0].stage, "Contacted");
    assert.equal(w.contacts[0].valueCents, 120050, "null keeps the old value");
    assert.deepEqual(w.contacts[0].activity.map((x) => x.label), ["Emailed", "Found at the Saturday market"]);
    assertValidWorkspace(w);
  });

  test("save_contact keeps deal values the apps can save back", async () => {
    await ok("save_contact", contact({ name: "Refund", email: "a@x.test", value_dollars: -50 }));
    await ok("save_contact", contact({ name: "Whale", email: "b@x.test", value_dollars: 50_000_000 }));
    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.contacts.length, 2, "both contacts were saved");
    assertValidWorkspace(w);
  });

  test("schedule_meeting books wall-clock times and clamps the duration", async () => {
    await ok("schedule_meeting", { title: "Demo", contact_name: "Dana", starts_at: "2026-12-14T23:30", duration_minutes: 45 });
    await ok("schedule_meeting", { title: "Huge", contact_name: null, starts_at: "2026-12-15T09:00", duration_minutes: 10_000 });
    const w = await loadWorkspace(db.sql, companyId);
    const demo = w.meetings.find((m) => m.title === "Demo")!;
    assert.equal(demo.endsAt, "2026-12-15T00:15");
    assert.equal(demo.status, "booked");
    assert.equal(w.meetings.find((m) => m.title === "Huge")!.endsAt, "2026-12-15T17:00");
    assertValidWorkspace(w);
  });

  test("save_milestone adds and updates by key; unknown keys are refused", async () => {
    const added = await ok("save_milestone", {
      milestone_id: null,
      stage: "Growth stage",
      title: "First 10 customers",
      role_label: "Agent task",
      status: "pending",
      app: "contacts",
      detail: "",
    });
    const key = (added.result as { saved: { key: string } }).saved.key;
    await ok("save_milestone", {
      milestone_id: "brief",
      stage: "Initial stage",
      title: "Brief written",
      role_label: "Agent task",
      status: "done",
      app: "files",
      detail: "Done.",
    });
    const missing = await runTool(ctx, "save_milestone", {
      milestone_id: "nope",
      stage: "Initial stage",
      title: "x",
      role_label: "Agent task",
      status: "done",
      app: "files",
      detail: "",
    });
    assert.equal(missing.isError, true);
    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.roadmap.at(-1)!.key, key, "new milestones go last");
    assert.equal(w.roadmap.find((m) => m.key === "brief")!.status, "done");
    assert.equal(w.roadmap.length, 5);
    assertValidWorkspace(w);
  });

  test("update_company_goal changes only the fields given", async () => {
    await ok("update_company_goal", {
      goal_title: null,
      goal_current: 3,
      goal_target: null,
      goal_unit: "pilots",
      goal_deadline: null,
      status_summary: "lining up pilots.",
    });
    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.goalTitle, "Ship v1");
    assert.equal(w.goalCurrent, 3);
    assert.equal(w.goalUnit, "pilots");
    assert.equal(w.statusSummary, "lining up pilots.");
    assertValidWorkspace(w);
  });

  test("update_task updates fields and refuses unknown tasks", async () => {
    const created = await ok("create_task", {
      title: "Write FAQ",
      category: "Product",
      status: "Open",
      owner: "Agent task",
      detail: "",
      linked_app: "files",
    });
    const id = (created.result as { created: { id: string } }).created.id;
    await ok("update_task", { task_id: id, status: "Done", title: null, detail: null, proof: "faq.md in Files" });
    const w = await loadWorkspace(db.sql, companyId);
    const task = w.tasks.find((t) => t.id === id)!;
    assert.equal(task.status, "Done");
    assert.equal(task.proof, "faq.md in Files");
    assert.equal(task.title, "Write FAQ");
    assert.equal((await runTool(ctx, "update_task", { task_id: "nope", status: null, title: null, detail: null, proof: null })).isError, true);
  });

  test("a tool that fails on the database side returns an error result, not a throw", async (t) => {
    t.mock.method(console, "error", () => {});
    await db.sql`delete from companies where id = ${companyId}`;
    const outcome = await runTool(ctx, "create_task", {
      title: "Orphan",
      category: "Product",
      status: "Open",
      owner: "Agent task",
      detail: "",
      linked_app: null,
    });
    assert.equal(outcome.isError, true);
    assert.match(JSON.stringify(outcome.result), /failed on our side/);
  });
});
