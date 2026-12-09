import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createCompanySchema } from "../../src/lib/schemas";
import { resolveApproval } from "../../src/server/approvals";
import { runTool, type ToolContext } from "../../src/server/agent/tools";
import { HttpError } from "../../src/server/errors";
import { createCompany, createDemoCompany, loadChat, loadWorkspace } from "../../src/server/workspace";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";

let db: TestDatabase;
let user: { id: string; email: string; name: string };
let companyId: string;
let ctx: ToolContext;
const NOW = new Date("2026-12-09T15:00:00Z");

before(async () => {
  db = await createTestDatabase();
  user = await createUser(db.sql, "approver@example.com", "Approver");
});
after(async () => {
  await db?.drop();
});

let turnCounter = 0;
beforeEach(async () => {
  companyId = await createCompany(
    db.sql,
    user,
    createCompanySchema.parse({ name: "Approvals Co", domain: "approvals.test", goalTitle: "First 3 customers" })
  );
  const turnId = `a-turn-${++turnCounter}`;
  await db.sql`insert into chat_turns (company_id, id, role, text) values (${companyId}, ${turnId}, 'assistant', 'Drafts ready.')`;
  ctx = {
    db: db.sql,
    companyId,
    userId: user.id,
    turnId,
    timeZone: "UTC",
    now: NOW,
    company: { name: "Approvals Co", domain: "approvals.test", founderEmail: user.email, goalTitle: "First 3 customers" },
  };
});

async function tool(name: string, input: unknown) {
  const outcome = await runTool(ctx, name, input);
  assert.ok(!outcome.isError, `${name} failed: ${JSON.stringify(outcome.result)}`);
  assert.ok(outcome.approval, `${name} made no approval`);
  return outcome;
}

const resolve = (approvalId: string, approve: boolean, cid = companyId) =>
  resolveApproval(db.sql, { companyId: cid, approvalId, approve, userId: user.id, timeZone: "UTC", now: NOW });

async function approvalRow(id: string) {
  const [row] = await db.sql`select * from approvals where id = ${id}`;
  return row;
}

async function expectHttp(promise: Promise<unknown>, status: number) {
  await assert.rejects(promise, (e: unknown) => e instanceof HttpError && e.status === status);
}

const emailInput = (over: Record<string, unknown> = {}) => ({
  to_name: "Sam Rivera",
  to_email: "sam@example.com",
  subject: "Quick intro",
  body: "Hi Sam,\n\nWould love to show you what we're building.\n\nBest",
  contact_id: null,
  ...over,
});

describe("approval cards from the agent's tools", () => {
  test("draft_email: a Drafts thread, a pending card on the turn and a tracking task; nothing sent", async () => {
    const outcome = await tool("draft_email", emailInput());
    const approvalId = outcome.approval!.id;
    assert.equal(outcome.approval!.status, "pending");
    assert.equal(outcome.card!.status, "approval_needed");

    const row = await approvalRow(approvalId);
    assert.equal(row.kind, "send_email");
    assert.equal(row.status, "pending");
    assert.equal(row.turn_id, ctx.turnId);
    assert.equal(row.app, "inbox");

    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.mail.length, 1);
    const thread = w.mail[0];
    assert.equal(thread.id, row.payload.threadId);
    assert.equal(thread.folder, "Drafts");
    assert.equal(thread.senderBadge, "Needs approval");
    assert.equal(thread.senderEmail, "sam@example.com");
    assert.equal(thread.messages[0].authorEmail, "hello@approvals.test");
    assert.equal(thread.messages[0].outgoing, true);
    assert.equal(w.mail.filter((m) => m.folder === "Sent").length, 0);

    const tracking = w.tasks.find((t) => t.id === `approval-${approvalId}`)!;
    assert.equal(tracking.owner, "Agent requires approval");
    assert.equal(tracking.status, "Open");
    assert.equal(tracking.linkedApp, "inbox");
    assert.equal(tracking.category, "Sales");

    const chat = await loadChat(db.sql, companyId);
    const turn = chat.find((t) => t.id === ctx.turnId)!;
    assert.deepEqual(turn.approvals, [outcome.approval]);
  });

  test("approving an email moves it to Sent, labelled simulated, and updates the contact", async () => {
    const contact = await runTool(ctx, "save_contact", {
      contact_id: null,
      name: "Sam Rivera",
      category: "People",
      role_or_location: "Buyer",
      email: "Sam@Example.com",
      phone: null,
      stage: "New",
      value_dollars: null,
      note: "",
      activity: null,
    });
    assert.ok(!contact.isError);
    const { approval } = await tool("draft_email", emailInput());
    await resolve(approval!.id, true);

    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.mail.length, 1);
    assert.equal(w.mail[0].folder, "Sent");
    assert.equal(w.mail[0].senderBadge, "Simulated send");
    const sam = w.contacts.find((c) => c.name === "Sam Rivera")!;
    assert.equal(sam.stage, "Contacted");
    assert.match(sam.activity[0].label, /approved \(simulated send\)/);

    const tracking = w.tasks.find((t) => t.id === `approval-${approval!.id}`)!;
    assert.equal(tracking.status, "Done");
    assert.deepEqual(tracking.badges, ["Approved"]);
    assert.match(tracking.proof!, /simulated/);

    const row = await approvalRow(approval!.id);
    assert.equal(row.status, "approved");
    assert.equal(row.resolved_by, user.id);
    assert.ok(row.resolved_at instanceof Date);

    const card = (await loadChat(db.sql, companyId)).find((t) => t.id === ctx.turnId)!.approvals![0];
    assert.equal(card.status, "approved");
  });

  test("an explicit contact_id wins over the email match", async () => {
    const saved = await runTool(ctx, "save_contact", {
      contact_id: null,
      name: "Other Person",
      category: "People",
      role_or_location: "",
      email: "",
      phone: null,
      stage: "Qualified",
      value_dollars: 100,
      note: "",
      activity: null,
    });
    const contactId = (saved.result as { created: { id: string } }).created.id;
    const { approval } = await tool("draft_email", emailInput({ contact_id: contactId }));
    await resolve(approval!.id, true);
    const other = (await loadWorkspace(db.sql, companyId)).contacts.find((c) => c.id === contactId)!;
    assert.equal(other.stage, "Qualified", "only New contacts move to Contacted");
    assert.equal(other.activity.length, 1);
  });

  test("declining an email keeps it in Drafts, marked Declined", async () => {
    const { approval } = await tool("draft_email", emailInput());
    await resolve(approval!.id, false);
    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.mail[0].folder, "Drafts");
    assert.equal(w.mail[0].senderBadge, "Declined");
    const tracking = w.tasks.find((t) => t.id === `approval-${approval!.id}`)!;
    assert.equal(tracking.status, "Done");
    assert.deepEqual(tracking.badges, ["Declined"]);
    assert.equal((await approvalRow(approval!.id)).status, "dismissed");
  });

  test("social posts: approve schedules, decline returns to Draft", async () => {
    const a = await tool("draft_social_post", { platform: "X", text: "We launch Friday.", date: "2026-12-12", time: "9:00 AM" });
    const b = await tool("draft_social_post", { platform: "TikTok", text: "Behind the scenes", date: null, time: null });
    let w = await loadWorkspace(db.sql, companyId);
    assert.deepEqual(w.socialPosts.map((p) => p.status), ["Pending approval", "Pending approval"]);
    assert.equal(w.socialPosts.find((p) => p.platform === "TikTok")!.video, true);
    assert.equal(w.socialPosts[0].handle, "@approvalsco");
    await resolve(a.approval!.id, true);
    await resolve(b.approval!.id, false);
    w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.socialPosts.find((p) => p.platform === "X")!.status, "Scheduled");
    assert.equal(w.socialPosts.find((p) => p.platform === "TikTok")!.status, "Draft");
    assert.equal(w.tasks.find((t) => t.id === `approval-${a.approval!.id}`)!.category, "Marketing");
  });

  test("ad campaigns: created paused; approve activates, decline leaves paused", async () => {
    const input = { name: "Launch", channel: "Google", weekly_budget_dollars: 149.6, ad_headline: "H", ad_copy: "C" };
    const a = await tool("propose_ad_campaign", input);
    const b = await tool("propose_ad_campaign", { ...input, name: "Other", weekly_budget_dollars: -5 });
    let w = await loadWorkspace(db.sql, companyId);
    assert.deepEqual(w.ads.map((ad) => ad.status), ["Paused", "Paused"]);
    assert.equal(w.ads.find((ad) => ad.name === "Launch")!.weeklyBudgetDollars, 150);
    assert.equal(w.ads.find((ad) => ad.name === "Other")!.weeklyBudgetDollars, 0);
    await resolve(a.approval!.id, true);
    await resolve(b.approval!.id, false);
    w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.ads.find((ad) => ad.name === "Launch")!.status, "Active");
    assert.equal(w.ads.find((ad) => ad.name === "Other")!.status, "Paused");
    assert.equal(w.ads.find((ad) => ad.name === "Launch")!.spendDollars, 0, "nothing is spent");
  });

  test("domains: approve records a simulated purchase, decline leaves it available", async () => {
    const a = await tool("propose_domain", { domain: "https://Approvals-Co.com/path" });
    const b = await tool("propose_domain", { domain: "approvals.io" });
    const dupe = await runTool(ctx, "propose_domain", { domain: "approvals-co.com" });
    assert.equal(dupe.isError, true);
    const bad = await runTool(ctx, "propose_domain", { domain: "not a domain" });
    assert.equal(bad.isError, true);
    await resolve(a.approval!.id, true);
    await resolve(b.approval!.id, false);
    const w = await loadWorkspace(db.sql, companyId);
    const bought = w.domains.find((d) => d.domain === "approvals-co.com")!;
    assert.equal(bought.status, "DNS Verifying");
    assert.equal(bought.registrar, "Simulated purchase");
    const declined = w.domains.find((d) => d.domain === "approvals.io")!;
    assert.equal(declined.status, "Available");
    assert.equal(declined.registrar, "Not purchased");
    assert.equal(w.tasks.find((t) => t.id === `approval-${a.approval!.id}`)!.category, "Operations");
  });

  test("an invalid email address is refused before anything is written", async () => {
    const outcome = await runTool(ctx, "draft_email", emailInput({ to_email: "sam at example" }));
    assert.equal(outcome.isError, true);
    assert.equal((await db.sql`select count(*)::int as n from approvals where company_id = ${companyId}`)[0].n, 0);
    assert.equal((await loadWorkspace(db.sql, companyId)).mail.length, 0);
  });

  test("the agent cannot close an approval's tracking task itself", async () => {
    const { approval } = await tool("draft_email", emailInput());
    const outcome = await runTool(ctx, "update_task", {
      task_id: `approval-${approval!.id}`,
      status: "Done",
      title: null,
      detail: null,
      proof: "I sent it",
    });
    assert.equal(outcome.isError, true);
    const t = (await loadWorkspace(db.sql, companyId)).tasks.find((x) => x.id === `approval-${approval!.id}`)!;
    assert.equal(t.status, "Open");
  });
});

describe("resolveApproval guards", () => {
  test("resolving twice is rejected with 409 and changes nothing", async () => {
    const { approval } = await tool("draft_email", emailInput());
    await resolve(approval!.id, true);
    await expectHttp(resolve(approval!.id, false), 409);
    await expectHttp(resolve(approval!.id, true), 409);
    const row = await approvalRow(approval!.id);
    assert.equal(row.status, "approved");
    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.mail[0].folder, "Sent");
    assert.equal(w.mail[0].senderBadge, "Simulated send");
  });

  test("two simultaneous decisions: exactly one wins", async () => {
    const { approval } = await tool("propose_ad_campaign", {
      name: "Race",
      channel: "TikTok",
      weekly_budget_dollars: 10,
      ad_headline: "",
      ad_copy: "",
    });
    const results = await Promise.allSettled([resolve(approval!.id, true), resolve(approval!.id, false)]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal((rejected[0].reason as HttpError).status, 409);
    const row = await approvalRow(approval!.id);
    const ad = (await loadWorkspace(db.sql, companyId)).ads[0];
    assert.equal(ad.status, row.status === "approved" ? "Active" : "Paused");
  });

  test("unknown, malformed and other companies' approvals are 404", async () => {
    const { approval } = await tool("draft_email", emailInput());
    await expectHttp(resolve("not-a-uuid", true), 404);
    await expectHttp(resolve("00000000-0000-0000-0000-000000000000", true), 404);
    const otherCompany = await createCompany(db.sql, user, createCompanySchema.parse({ name: "Other Co" }));
    await expectHttp(resolve(approval!.id, true, otherCompany), 404);
    assert.equal((await approvalRow(approval!.id)).status, "pending");
  });

  test("an approval whose draft was deleted still resolves", async () => {
    const { approval } = await tool("draft_email", emailInput());
    await db.sql`delete from mail_threads where company_id = ${companyId}`;
    await resolve(approval!.id, true);
    assert.equal((await approvalRow(approval!.id)).status, "approved");
  });

  test("the demo company's pending card approves its draft email", async () => {
    const demoId = await createDemoCompany(db.sql, user);
    const [pending] = await db.sql`select id from approvals where company_id = ${demoId} and status = 'pending'`;
    assert.ok(pending, "demo has a pending approval");
    await resolve(String(pending.id), true, demoId);
    const w = await loadWorkspace(db.sql, demoId);
    const draft = w.mail.find((m) => m.id === "draft")!;
    assert.equal(draft.folder, "Sent");
    assert.equal(draft.senderBadge, "Simulated send");
    const touched = w.contacts.filter((c) => c.activity[0]?.label.includes("simulated send"));
    assert.equal(touched.length, 1);
    assert.equal(touched[0].email, "hello@pier2skate.com");
    const card = w.chat.flatMap((t) => t.approvals ?? [])[0];
    assert.equal(card.status, "approved");
  });
});
