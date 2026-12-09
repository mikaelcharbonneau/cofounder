/**
 * Real mail: sending through the provider behind approvals and from the Mail
 * app, and receiving by webhook. The provider is a fake that behaves like
 * Resend (idempotency keys included).
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createCompanySchema } from "../../src/lib/schemas";
import type { MailThread } from "../../src/lib/types";
import { resolveApproval } from "../../src/server/approvals";
import { runTool, type ToolContext } from "../../src/server/agent/tools";
import { HttpError } from "../../src/server/errors";
import { sendFromMailApp, type SendMailRequest } from "../../src/server/mail/compose";
import { handleMailWebhook } from "../../src/server/mail/inbound";
import {
  MailProviderError,
  setMailProviderForTests,
  type MailProvider,
  type OutgoingEmail,
  type ReceivedEmail,
} from "../../src/server/mail/provider";
import { resetWebhookSecretsForTests } from "../../src/server/mail/webhook-secrets";
import { signPayload } from "../../src/server/mail/webhook-signature";
import { applyWorkspacePatch, createCompany, createDemoCompany, loadWorkspace } from "../../src/server/workspace";
import { POST as webhookRoute } from "../../src/app/api/mail/webhooks/resend/route";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";
import { assertValidWorkspace, plain } from "../helpers/workspace";

const SECRET = `whsec_${Buffer.from("mail-tests-signing-secret-000000").toString("base64")}`;
process.env.RESEND_API_KEY = "re_test";
process.env.MAIL_DOMAIN = "mail.test";
process.env.RESEND_WEBHOOK_SECRET = SECRET;
process.env.MAIL_DAILY_LIMIT = "5";

let providerIds = 0;

class FakeResend implements MailProvider {
  readonly name = "fake";
  sent: { email: OutgoingEmail; key: string; id: string }[] = [];
  byKey = new Map<string, string>();
  failures: MailProviderError[] = [];
  received = new Map<string, ReceivedEmail>();
  gate: Promise<void> | null = null;
  webhookSecrets?: (path: string) => Promise<string[]>;

  async send(email: OutgoingEmail, key: string) {
    if (this.gate) await this.gate;
    const failure = this.failures.shift();
    if (failure) throw failure;
    const known = this.byKey.get(key);
    if (known) return { id: known };
    const id = `re_${++providerIds}`;
    this.byKey.set(key, id);
    this.sent.push({ email, key, id });
    return { id };
  }

  async getReceivedEmail(id: string) {
    const email = this.received.get(id);
    if (!email) throw new MailProviderError("not found", 404, false);
    return email;
  }
}

let db: TestDatabase;
let user: { id: string; email: string; name: string };
let companyId: string;
let ctx: ToolContext;
let fake: FakeResend;
const NOW = new Date("2026-12-09T15:00:00Z");
let counter = 0;

before(async () => {
  db = await createTestDatabase();
  user = await createUser(db.sql, "founder@example.com", "Founder");
});
after(async () => {
  setMailProviderForTests(undefined);
  await db?.drop();
});

beforeEach(async () => {
  fake = new FakeResend();
  setMailProviderForTests(fake);
  counter++;
  companyId = await createCompany(
    db.sql,
    user,
    createCompanySchema.parse({ name: `Acme ${counter}`, domain: "acme.test", goalTitle: "First customers" })
  );
  const turnId = `mail-turn-${counter}`;
  await db.sql`insert into chat_turns (company_id, id, role, text) values (${companyId}, ${turnId}, 'assistant', 'Ready.')`;
  ctx = {
    db: db.sql,
    companyId,
    userId: user.id,
    turnId,
    timeZone: "UTC",
    now: NOW,
    company: { name: `Acme ${counter}`, domain: "acme.test", founderEmail: user.email, goalTitle: "First customers" },
  };
});

const mailbox = () => `acme-${counter}@mail.test`;

async function draftEmail(over: Record<string, unknown> = {}) {
  const outcome = await runTool(ctx, "draft_email", {
    to_name: "Sam Rivera",
    to_email: "sam@example.com",
    subject: "Quick intro",
    body: "Hi Sam,\n\nWould love to show you what we're building.",
    contact_id: null,
    ...over,
  });
  assert.ok(!outcome.isError, JSON.stringify(outcome.result));
  return outcome;
}

const approve = (approvalId: string, approveIt = true) =>
  resolveApproval(db.sql, { companyId, approvalId, approve: approveIt, userId: user.id, timeZone: "UTC", now: NOW });

const send = (request: SendMailRequest) =>
  sendFromMailApp(db.sql, { companyId, userId: user.id, timeZone: "UTC", request, now: NOW });

async function thread(id: string): Promise<MailThread> {
  const w = await loadWorkspace(db.sql, companyId);
  const t = w.mail.find((m) => m.id === id);
  assert.ok(t, `thread ${id}`);
  return t;
}

async function outbound() {
  return db.sql`select * from outbound_emails where company_id = ${companyId} order by created_at`;
}

async function expectHttp(promise: Promise<unknown>, status: number) {
  await assert.rejects(promise, (e: unknown) => e instanceof HttpError && e.status === status);
}

function received(id: string, over: Partial<ReceivedEmail> = {}): ReceivedEmail {
  return {
    id,
    from: "Sam Rivera <sam@example.com>",
    to: [mailbox()],
    cc: [],
    subject: "Hello",
    text: "Hi there",
    html: null,
    messageId: `<${id}@example.com>`,
    headers: {},
    attachments: [],
    dmarc: "pass",
    ...over,
  };
}

async function deliverInbound(email: ReceivedEmail) {
  fake.received.set(email.id, email);
  return handleMailWebhook(db.sql, { type: "email.received", data: { email_id: email.id, to: email.to, from: email.from } }, fake, NOW);
}

describe("mailbox", () => {
  test("each company gets <slug>@MAIL_DOMAIN and the workspace says it is connected", async () => {
    const w = await loadWorkspace(db.sql, companyId);
    assert.deepEqual(w.mailbox, { address: mailbox(), connected: true });
    assertValidWorkspace(w);
    // Loading again keeps the same address.
    assert.equal((await loadWorkspace(db.sql, companyId)).mailbox?.address, mailbox());
  });

  test("the demo company is never connected", async () => {
    const demoId = await createDemoCompany(db.sql, user);
    assert.deepEqual((await loadWorkspace(db.sql, demoId)).mailbox, { address: null, connected: false });
  });
});

describe("approved emails are really sent", () => {
  test("draft → approve sends once from the mailbox, with a reply token", async () => {
    await runTool(ctx, "save_contact", {
      contact_id: null,
      name: "Sam Rivera",
      category: "People",
      role_or_location: "",
      email: "sam@example.com",
      phone: null,
      stage: "New",
      value_dollars: null,
      note: "",
      activity: null,
    });
    const { approval } = await draftEmail();
    assert.doesNotMatch(approval!.description, /simulated/);
    const drafted = (await loadWorkspace(db.sql, companyId)).mail[0];
    assert.equal(drafted.messages[0].status, "awaiting_approval");
    assert.equal(drafted.messages[0].authorEmail, mailbox());

    await approve(approval!.id);
    assert.equal(fake.sent.length, 1);
    const { email, key } = fake.sent[0];
    assert.equal(email.from, `"Acme ${counter}" <${mailbox()}>`);
    assert.equal(email.to, "sam@example.com");
    assert.equal(email.subject, "Quick intro");
    assert.match(email.replyTo!, new RegExp(`^acme-${counter}\\+r[0-9a-f]{12}@mail\\.test$`));
    const [row] = await outbound();
    assert.equal(key, `${row.id}:1`);
    assert.equal(row.status, "sent");
    assert.equal(row.provider_id, fake.sent[0].id);
    assert.equal(row.approval_id, approval!.id);

    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.mail[0].folder, "Sent");
    assert.equal(w.mail[0].senderBadge, "Sent");
    assert.equal(w.mail[0].messages[0].status, "sent");
    const sam = w.contacts.find((c) => c.email === "sam@example.com")!;
    assert.equal(sam.stage, "Contacted");
    assert.match(sam.activity[0].label, /sent \(approved in chat\)/);
    const task = w.tasks.find((t) => t.id === `approval-${approval!.id}`)!;
    assert.equal(task.status, "Done");
    assert.match(task.proof!, /sent from/);
    assert.equal((await db.sql`select status from approvals where id = ${approval!.id}`)[0].status, "approved");
    await expectHttp(approve(approval!.id), 409);
    assert.equal(fake.sent.length, 1);
  });

  test("a refusal keeps the approval pending; approving again uses a fresh key", async () => {
    const { approval } = await draftEmail();
    fake.failures.push(new MailProviderError("The mail provider refused: Domain not verified", 422, false));
    await expectHttp(approve(approval!.id), 502);
    assert.equal((await db.sql`select status from approvals where id = ${approval!.id}`)[0].status, "pending");
    let t = (await loadWorkspace(db.sql, companyId)).mail[0];
    assert.equal(t.folder, "Drafts");
    assert.equal(t.senderBadge, "Send failed");
    assert.equal(t.messages[0].status, "failed");
    assert.match(t.messages[0].statusNote!, /Domain not verified/);

    await approve(approval!.id);
    const [row] = await outbound();
    assert.equal(fake.sent.length, 1);
    assert.equal(fake.sent[0].key, `${row.id}:2`);
    t = (await loadWorkspace(db.sql, companyId)).mail[0];
    assert.equal(t.folder, "Sent");
    assert.equal(t.messages[0].status, "sent");
  });

  test("a timeout retried later reuses the key, so the provider never sends twice", async () => {
    const { approval } = await draftEmail();
    // The provider accepted it but the answer was lost.
    fake.failures.push(new MailProviderError("The mail provider took too long to answer.", 504, true));
    const [{ id: outboundIdBefore }] = await (async () => {
      await expectHttp(approve(approval!.id), 502);
      return outbound();
    })();
    await approve(approval!.id);
    assert.equal(fake.sent.length, 1);
    assert.equal(fake.sent[0].key, `${outboundIdBefore}:1`);
  });

  test("approving twice at once sends once", async () => {
    const { approval } = await draftEmail();
    let open!: () => void;
    fake.gate = new Promise((r) => (open = r));
    const first = approve(approval!.id);
    await new Promise((r) => setTimeout(r, 50));
    await expectHttp(approve(approval!.id), 409);
    await expectHttp(approve(approval!.id, false), 409);
    open();
    await first;
    assert.equal(fake.sent.length, 1);
  });

  test("the demo company's draft is never really sent", async () => {
    const demoId = await createDemoCompany(db.sql, user);
    const [pending] = await db.sql`select id from approvals where company_id = ${demoId} and status = 'pending'`;
    await resolveApproval(db.sql, { companyId: demoId, approvalId: String(pending.id), approve: true, userId: user.id, timeZone: "UTC", now: NOW });
    assert.equal(fake.sent.length, 0);
    const draft = (await loadWorkspace(db.sql, demoId)).mail.find((m) => m.id === "draft")!;
    assert.equal(draft.senderBadge, "Simulated send");
  });
});

describe("sending from the Mail app", () => {
  test("a new email is sent and filed in Sent", async () => {
    const result = await send({ mode: "new", to: "Lee@Example.com", subject: "Hello", body: "Hi Lee" });
    assert.equal(result.simulated, false);
    const t = await thread(result.threadId);
    assert.equal(t.folder, "Sent");
    assert.equal(t.senderEmail, "lee@example.com");
    assert.equal(t.messages[0].status, "sent");
    assert.equal(fake.sent[0].email.to, "lee@example.com");
  });

  test("bad input is refused before anything is sent", async () => {
    await expectHttp(send({ mode: "new", to: "not an email", subject: "x", body: "x" }), 400);
    await expectHttp(send({ mode: "new", to: "a@b.co", subject: "x", body: "   " }), 400);
    await expectHttp(send({ mode: "reply", threadId: "missing", body: "x" }), 404);
    assert.equal(fake.sent.length, 0);
  });

  test("a failed new email stays in Drafts and 'send draft' retries it", async () => {
    fake.failures.push(new MailProviderError("The mail provider refused: invalid to", 422, false));
    await expectHttp(send({ mode: "new", to: "lee@example.com", subject: "Hello", body: "Hi" }), 502);
    const [failed] = (await loadWorkspace(db.sql, companyId)).mail;
    assert.equal(failed.folder, "Drafts");
    assert.equal(failed.messages[0].status, "failed");
    await send({ mode: "draft", threadId: failed.id });
    assert.equal((await thread(failed.id)).folder, "Sent");
    assert.equal(fake.sent.length, 1);
  });

  test("'send draft' on the agent's draft approves its card", async () => {
    const { approval } = await draftEmail();
    const threadId = (await loadWorkspace(db.sql, companyId)).mail[0].id;
    await send({ mode: "draft", threadId });
    assert.equal(fake.sent.length, 1);
    assert.equal((await db.sql`select status from approvals where id = ${approval!.id}`)[0].status, "approved");
  });

  test("a draft without a valid recipient is refused", async () => {
    await applyWorkspacePatch(db.sql, companyId, {
      collections: {
        mail: {
          upsert: [
            { id: "local-draft", folder: "Drafts", sender: "Untitled", senderEmail: "", subject: "x", excerpt: "", time: "", unread: false,
              messages: [{ id: "d1", author: "Acme", authorEmail: "", time: "", body: "Hi", outgoing: true }] },
          ],
          remove: [],
        },
      },
    });
    await expectHttp(send({ mode: "draft", threadId: "local-draft" }), 400);
  });

  test("the daily limit stops sending", async () => {
    for (let i = 0; i < 5; i++) await send({ mode: "new", to: `p${i}@example.com`, subject: "Hi", body: "Hi" });
    await assert.rejects(send({ mode: "new", to: "p6@example.com", subject: "Hi", body: "Hi" }), (e: unknown) =>
      e instanceof HttpError && e.status === 429
    );
    assert.equal(fake.sent.length, 5);
  });
});

describe("receiving mail", () => {
  test("a reply to our email joins its thread through the reply token", async () => {
    const { threadId } = await send({ mode: "new", to: "sam@example.com", subject: "Quick intro", body: "Hi Sam" });
    const replyTo = fake.sent[0].email.replyTo!;
    const outcome = await deliverInbound(
      received("em_1", { to: [replyTo], subject: "Totally different subject", text: "Sounds good!\n\nOn Tue, Dec 9, 2026 Acme wrote:\n> Hi Sam" })
    );
    assert.equal(outcome, "received");
    const t = await thread(threadId);
    assert.equal(t.folder, "Inbox");
    assert.equal(t.unread, true);
    assert.equal(t.messages.length, 2);
    assert.equal(t.messages[1].body, "Sounds good!");
    assert.equal(t.messages[1].author, "Sam Rivera");
    assert.equal(t.messages[1].outgoing, undefined);
    assert.equal(t.excerpt, "Sounds good!");
    assertValidWorkspace(await loadWorkspace(db.sql, companyId));

    // A retry of the same webhook adds nothing.
    assert.equal(await deliverInbound(received("em_1", { to: [replyTo] })), "duplicate");
    assert.equal((await thread(threadId)).messages.length, 2);
  });

  test("our reply threads with In-Reply-To, and their next reply finds the thread by References", async () => {
    await deliverInbound(received("em_2", { subject: "Wholesale?", text: "Do you sell wholesale?", messageId: "<first@example.com>" }));
    const [inbound] = (await loadWorkspace(db.sql, companyId)).mail;
    assert.equal(inbound.folder, "Inbox");
    assert.equal(inbound.sender, "Sam Rivera");

    await send({ mode: "reply", threadId: inbound.id, body: "We do!" });
    const { email } = fake.sent[0];
    assert.equal(email.subject, "Re: Wholesale?");
    assert.equal(email.headers!["In-Reply-To"], "<first@example.com>");
    let t = await thread(inbound.id);
    assert.equal(t.senderBadge, "Replied");
    assert.equal(t.messages[1].status, "sent");

    await deliverInbound(
      received("em_3", { subject: "Another subject", headers: { references: "<first@example.com> <ours@mail.test>" }, text: "Great" })
    );
    t = await thread(inbound.id);
    assert.equal(t.messages.length, 3);
  });

  test("a new conversation starts an Inbox thread and marks the contact Replied", async () => {
    await runTool(ctx, "save_contact", {
      contact_id: null,
      name: "Jo",
      category: "People",
      role_or_location: "",
      email: "jo@example.com",
      phone: null,
      stage: "Contacted",
      value_dollars: null,
      note: "",
      activity: null,
    });
    await deliverInbound(
      received("em_4", {
        from: "jo@example.com",
        html: "<p>Hello &amp; welcome</p>",
        text: null,
        attachments: [{ filename: "deck.pdf", contentType: "application/pdf" }],
        dmarc: "fail",
      })
    );
    const w = await loadWorkspace(db.sql, companyId);
    const t = w.mail.find((m) => m.senderEmail === "jo@example.com")!;
    assert.equal(t.messages[0].body, "Hello & welcome");
    assert.deepEqual(t.attachment, { name: "deck.pdf", kind: "PDF" });
    assert.equal(t.senderBadge, "Unverified sender");
    const jo = w.contacts.find((c) => c.email === "jo@example.com")!;
    assert.equal(jo.stage, "Replied");
    assert.match(jo.activity[0].label, /Email received/);
  });

  test("received mail is labelled in the time zone the members send from", async () => {
    const { threadId } = await sendFromMailApp(db.sql, {
      companyId,
      userId: user.id,
      timeZone: "America/Toronto",
      request: { mode: "new", to: "sam@example.com", subject: "Intro", body: "Hi" },
      now: NOW,
    });
    await deliverInbound(received("em_tz", { to: [fake.sent[0].email.replyTo!], text: "Hello back" }));
    const t = await thread(threadId);
    assert.equal(t.messages[1].time, t.messages[0].time);
    assert.match(t.messages[1].time, /^10:00/);
  });

  test("mail for unknown addresses is ignored", async () => {
    assert.equal(await deliverInbound(received("em_5", { to: ["nobody@mail.test"] })), "no_mailbox");
    assert.equal(await deliverInbound(received("em_6", { to: ["someone@elsewhere.test"] })), "no_mailbox");
  });

  test("a stale edit from the browser does not drop mail that arrived meanwhile", async () => {
    const { threadId } = await send({ mode: "new", to: "sam@example.com", subject: "Intro", body: "Hi" });
    const stale = await thread(threadId);
    await deliverInbound(received("em_7", { to: [fake.sent[0].email.replyTo!], text: "Reply!" }));
    // The browser, still holding the old copy, stars the thread.
    await applyWorkspacePatch(db.sql, companyId, {
      collections: { mail: { upsert: [plain({ ...stale, starred: true })], remove: [] } },
    });
    const t = await thread(threadId);
    assert.equal(t.messages.length, 2);
    assert.equal(t.starred, true);
    assert.equal(t.unread, true);
  });
});

describe("delivery updates", () => {
  test("delivered, then bounced; an older event never moves it back", async () => {
    const { threadId } = await send({ mode: "new", to: "sam@example.com", subject: "Intro", body: "Hi" });
    const status = (type: string, data: Record<string, unknown> = {}) =>
      handleMailWebhook(db.sql, { type, data: { email_id: fake.sent[0].id, ...data } }, fake, NOW);

    assert.equal(await status("email.delivered"), "status_updated");
    assert.equal((await thread(threadId)).messages[0].status, "delivered");
    assert.equal(await status("email.sent"), "status_unchanged");
    assert.equal(await status("email.bounced", { bounce: { message: "Mailbox does not exist" } }), "status_updated");
    const t = await thread(threadId);
    assert.equal(t.messages[0].status, "bounced");
    assert.equal(t.messages[0].statusNote, "Mailbox does not exist");
    assert.equal(t.senderBadge, "Bounced");
    assert.equal((await outbound())[0].status, "bounced");
    assert.equal(await handleMailWebhook(db.sql, { type: "email.delivered", data: { email_id: "re_unknown" } }, fake, NOW), "unknown_email");
    assert.equal(await handleMailWebhook(db.sql, { type: "email.opened", data: {} }, fake, NOW), "ignored");
  });

  test("an event that beats our own bookkeeping is matched by its tag", async () => {
    const { threadId } = await send({ mode: "new", to: "sam@example.com", subject: "Intro", body: "Hi" });
    const [row] = await outbound();
    await db.sql`update outbound_emails set provider_id = null, status = 'sending' where id = ${row.id}`;
    const outcome = await handleMailWebhook(
      db.sql,
      { type: "email.delivered", data: { email_id: "re_other", tags: { outbound_id: row.id } } },
      fake,
      NOW
    );
    assert.equal(outcome, "status_updated");
    assert.equal((await outbound())[0].provider_id, "re_other");
    assert.equal((await thread(threadId)).messages[0].status, "delivered");
  });
});

describe("agent replies", () => {
  test("draft_reply waits for approval; declining takes it out of the thread", async () => {
    await deliverInbound(received("em_8", { subject: "Pricing?", text: "How much?" }));
    const [inbound] = (await loadWorkspace(db.sql, companyId)).mail;
    const read = await runTool(ctx, "read_mail_thread", { thread_id: inbound.id });
    assert.ok(!read.isError);
    assert.equal((read.result as { messages: { body: string }[] }).messages[0].body, "How much?");

    const first = await runTool(ctx, "draft_reply", { thread_id: inbound.id, body: "It's $20." });
    assert.ok(first.approval);
    let t = await thread(inbound.id);
    assert.equal(t.messages[1].status, "awaiting_approval");
    assert.equal(t.senderBadge, "Reply needs approval");
    const second = await runTool(ctx, "draft_reply", { thread_id: inbound.id, body: "Again" });
    assert.equal(second.isError, true, "one pending reply at a time");

    await approve(first.approval!.id, false);
    t = await thread(inbound.id);
    assert.equal(t.messages.length, 1);
    assert.equal(fake.sent.length, 0);
  });

  test("an approved reply is sent in the thread", async () => {
    await deliverInbound(received("em_9", { subject: "Pricing?", text: "How much?", messageId: "<q@example.com>" }));
    const [inbound] = (await loadWorkspace(db.sql, companyId)).mail;
    const { approval } = await runTool(ctx, "draft_reply", { thread_id: inbound.id, body: "It's $20." });
    await approve(approval!.id);
    assert.equal(fake.sent.length, 1);
    assert.equal(fake.sent[0].email.text, "It's $20.");
    assert.equal(fake.sent[0].email.headers!["In-Reply-To"], "<q@example.com>");
    const t = await thread(inbound.id);
    assert.equal(t.folder, "Inbox");
    assert.equal(t.messages[1].status, "sent");
  });
});

describe("webhook route", () => {
  async function post(body: string, signature?: string) {
    const ts = String(Math.floor(Date.now() / 1000));
    return webhookRoute(
      new Request("http://localhost/api/mail/webhooks/resend", {
        method: "POST",
        body,
        headers: {
          "svix-id": "msg_test",
          "svix-timestamp": ts,
          "svix-signature": signature ?? `v1,${signPayload(SECRET, "msg_test", ts, body)}`,
        },
      })
    );
  }

  test("without a stored secret, the webhook's secret is read from the provider and cached", async () => {
    const { threadId } = await send({ mode: "new", to: "sam@example.com", subject: "Intro", body: "Hi" });
    const body = JSON.stringify({ type: "email.delivered", data: { email_id: fake.sent[0].id } });
    const saved = process.env.RESEND_WEBHOOK_SECRET;
    delete process.env.RESEND_WEBHOOK_SECRET;
    resetWebhookSecretsForTests();
    let reads = 0;
    fake.webhookSecrets = async (path: string) => {
      reads++;
      assert.equal(path, "/api/mail/webhooks/resend");
      return [SECRET];
    };
    try {
      assert.equal((await post(body, "v1,AAAA")).status, 401);
      assert.equal((await post(body)).status, 200);
      assert.equal(reads, 1, "one read serves both requests");
      assert.equal((await thread(threadId)).messages[0].status, "delivered");
      resetWebhookSecretsForTests();
      fake.webhookSecrets = async () => [];
      assert.equal((await post(body)).status, 503);
    } finally {
      process.env.RESEND_WEBHOOK_SECRET = saved;
      resetWebhookSecretsForTests();
    }
  });

  test("signed events are handled; unsigned ones are refused", async () => {
    const { threadId } = await send({ mode: "new", to: "sam@example.com", subject: "Intro", body: "Hi" });
    const body = JSON.stringify({ type: "email.delivered", data: { email_id: fake.sent[0].id } });
    const bad = await post(body, "v1,AAAA");
    assert.equal(bad.status, 401);
    assert.equal((await thread(threadId)).messages[0].status, "sent");
    const ok = await post(body);
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true, outcome: "status_updated" });
    assert.equal((await thread(threadId)).messages[0].status, "delivered");
  });
});
