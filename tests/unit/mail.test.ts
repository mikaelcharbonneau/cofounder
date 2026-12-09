import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { mailConfig } from "../../src/server/mail/config";
import { mergeMailThread } from "../../src/server/mail/merge";
import { MailProviderError, resendProvider } from "../../src/server/mail/provider";
import {
  formatAddress,
  htmlToText,
  isEmail,
  messageIdsIn,
  normalizeSubject,
  parseAddress,
  splitPlusAddress,
  stripQuotedReply,
} from "../../src/server/mail/text";
import { signPayload, verifyWebhookSignature } from "../../src/server/mail/webhook-signature";
import type { MailThread } from "../../src/lib/types";

const SECRET = `whsec_${Buffer.from("a-test-signing-secret-32-bytes!!").toString("base64")}`;

describe("webhook signatures", () => {
  const body = JSON.stringify({ type: "email.received", data: { email_id: "x" } });
  const now = new Date("2026-12-09T12:00:00Z");
  const ts = String(Math.floor(now.getTime() / 1000));
  const sig = signPayload(SECRET, "msg_1", ts, body);

  test("a correct signature passes, also among several", () => {
    assert.ok(verifyWebhookSignature(SECRET, { id: "msg_1", timestamp: ts, signature: `v1,${sig}` }, body, now));
    assert.ok(
      verifyWebhookSignature(SECRET, { id: "msg_1", timestamp: ts, signature: `v1,bm9wZQ== v1,${sig}` }, body, now)
    );
  });

  test("a changed body, id or secret fails", () => {
    assert.ok(!verifyWebhookSignature(SECRET, { id: "msg_1", timestamp: ts, signature: `v1,${sig}` }, body + " ", now));
    assert.ok(!verifyWebhookSignature(SECRET, { id: "msg_2", timestamp: ts, signature: `v1,${sig}` }, body, now));
    const other = `whsec_${Buffer.from("another-secret").toString("base64")}`;
    assert.ok(!verifyWebhookSignature(other, { id: "msg_1", timestamp: ts, signature: `v1,${sig}` }, body, now));
  });

  test("old or future timestamps and missing headers fail", () => {
    const late = new Date(now.getTime() + 6 * 60 * 1000);
    assert.ok(!verifyWebhookSignature(SECRET, { id: "msg_1", timestamp: ts, signature: `v1,${sig}` }, body, late));
    assert.ok(!verifyWebhookSignature(SECRET, { id: "msg_1", timestamp: null, signature: `v1,${sig}` }, body, now));
    assert.ok(!verifyWebhookSignature(SECRET, { id: "msg_1", timestamp: ts, signature: sig }, body, now));
  });
});

describe("addresses and text", () => {
  test("parse and format addresses", () => {
    assert.deepEqual(parseAddress('"Doe, Jane" <Jane@X.com>'), { name: "Doe, Jane", email: "jane@x.com" });
    assert.deepEqual(parseAddress("sam@example.com"), { name: "", email: "sam@example.com" });
    assert.equal(formatAddress('Acme "Co"\r\nBcc: x', "a@b.co"), '"Acme Co Bcc: x" <a@b.co>');
    assert.equal(formatAddress("", "a@b.co"), "a@b.co");
    assert.ok(isEmail("a.b+c@d.co"));
    assert.ok(!isEmail("a b@c.co"));
    assert.ok(!isEmail("nope"));
  });

  test("plus addresses split into mailbox and tag", () => {
    assert.deepEqual(splitPlusAddress("Acme+r1a2b@Mail.Test"), {
      base: "acme@mail.test",
      tag: "r1a2b",
      local: "acme",
      domain: "mail.test",
    });
    assert.equal(splitPlusAddress("acme@mail.test").tag, null);
  });

  test("quoted history is dropped from replies", () => {
    const gmail = "Sounds great, Tuesday works.\n\nOn Mon, Dec 8, 2026 at 3:00 PM Acme <acme@mail.test> wrote:\n> Hi Sam,\n> Want to meet?";
    assert.equal(stripQuotedReply(gmail), "Sounds great, Tuesday works.");
    const outlook = "Yes please.\r\n\r\nFrom: Acme <acme@mail.test>\r\nSent: Monday\r\nTo: Sam\r\nSubject: Hi";
    assert.equal(stripQuotedReply(outlook), "Yes please.");
    assert.equal(stripQuotedReply("Only quoted?\n> old"), "Only quoted?");
    assert.equal(stripQuotedReply("Just a message."), "Just a message.");
  });

  test("html becomes readable text", () => {
    const html = "<html><head><style>p{}</style></head><body><p>Hi&nbsp;Sam &amp; team,</p><p>Line<br>two &#8212; ok</p></body></html>";
    assert.equal(htmlToText(html), "Hi Sam & team,\nLine\ntwo — ok");
  });

  test("subjects and message ids normalize", () => {
    assert.equal(normalizeSubject("RE: Fwd: Re:  Quick   intro"), "quick intro");
    assert.deepEqual(messageIdsIn("<a@x> <b@y>\r\n <c@z>"), ["<a@x>", "<b@y>", "<c@z>"]);
    assert.deepEqual(messageIdsIn(undefined), []);
  });

  test("mail is connected only with a key and a domain", () => {
    assert.equal(mailConfig({}), null);
    assert.equal(mailConfig({ RESEND_API_KEY: "re_x" }), null);
    const config = mailConfig({ RESEND_API_KEY: "re_x", MAIL_DOMAIN: "@Mail.Example.com", MAIL_DAILY_LIMIT: "5" })!;
    assert.equal(config.domain, "mail.example.com");
    assert.equal(config.dailyLimit, 5);
    assert.equal(config.webhookSecret, null);
  });
});

describe("merging a member's stale copy of a thread", () => {
  const base: MailThread = {
    id: "t1",
    folder: "Sent",
    sender: "Sam",
    senderEmail: "sam@example.com",
    subject: "Intro",
    excerpt: "Hi",
    time: "9:00 AM",
    unread: false,
    messages: [{ id: "m1", author: "Acme", authorEmail: "acme@mail.test", time: "9:00 AM", body: "Hi", outgoing: true, status: "sent" }],
  };

  test("a reply that arrived meanwhile is kept, and stays unread", () => {
    const server: MailThread = {
      ...base,
      folder: "Inbox",
      unread: true,
      excerpt: "Sounds good",
      messages: [
        { ...base.messages[0], status: "delivered" },
        { id: "m2", author: "Sam", authorEmail: "sam@example.com", time: "9:05 AM", body: "Sounds good" },
      ],
    };
    const client: MailThread = { ...base, starred: true, unread: false };
    const merged = mergeMailThread(server, client);
    assert.deepEqual(merged.messages.map((m) => m.id), ["m1", "m2"]);
    assert.equal(merged.messages[0].status, "delivered");
    assert.equal(merged.folder, "Inbox");
    assert.equal(merged.unread, true);
    assert.equal(merged.starred, true);
  });

  test("with nothing new, the member's edits win but delivery states stay the server's", () => {
    const server: MailThread = { ...base, messages: [{ ...base.messages[0], status: "bounced", statusNote: "No such user" }] };
    const client: MailThread = {
      ...base,
      folder: "Inbox",
      messages: [{ ...base.messages[0], status: "delivered" }, { id: "local", author: "Acme", authorEmail: "", time: "", body: "note", outgoing: true, status: "sent" }],
    };
    const merged = mergeMailThread(server, client);
    assert.equal(merged.folder, "Inbox");
    assert.equal(merged.messages[0].status, "bounced");
    assert.equal(merged.messages[0].statusNote, "No such user");
    assert.equal(merged.messages[1].status, undefined, "the browser cannot mark its own message sent");
  });
});

describe("Resend client", () => {
  const config = mailConfig({ RESEND_API_KEY: "re_key", MAIL_DOMAIN: "mail.test", RESEND_API_BASE: "https://resend.test/" })!;

  test("send posts the email with the idempotency key", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const provider = resendProvider(config, (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Response.json({ id: "re_123" });
    }) as typeof fetch);
    const result = await provider.send(
      { from: '"Acme" <acme@mail.test>', to: "sam@example.com", subject: "Hi", text: "Hello", replyTo: "acme+r1@mail.test", headers: { "In-Reply-To": "<a@x>" }, tags: [{ name: "company_id", value: "c" }] },
      "key-1"
    );
    assert.deepEqual(result, { id: "re_123" });
    assert.equal(calls[0].url, "https://resend.test/emails");
    const headers = calls[0].init.headers as Record<string, string>;
    assert.equal(headers.authorization, "Bearer re_key");
    assert.equal(headers["idempotency-key"], "key-1");
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
      from: '"Acme" <acme@mail.test>',
      to: ["sam@example.com"],
      subject: "Hi",
      text: "Hello",
      reply_to: "acme+r1@mail.test",
      headers: { "In-Reply-To": "<a@x>" },
      tags: [{ name: "company_id", value: "c" }],
    });
  });

  test("refusals and outages become MailProviderError", async () => {
    const refusing = resendProvider(config, (async () =>
      Response.json({ name: "validation_error", message: "Domain not verified" }, { status: 422 })) as unknown as typeof fetch);
    await assert.rejects(refusing.send({ from: "a@mail.test", to: "b@x.co", subject: "", text: "x" }, "k"), (e: unknown) =>
      e instanceof MailProviderError && e.status === 422 && !e.retryable && /Domain not verified/.test(e.message)
    );
    const down = resendProvider(config, (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch);
    await assert.rejects(down.send({ from: "a@mail.test", to: "b@x.co", subject: "", text: "x" }, "k"), (e: unknown) =>
      e instanceof MailProviderError && e.retryable
    );
    const busy = resendProvider(config, (async () => Response.json({ message: "slow down" }, { status: 429 })) as unknown as typeof fetch);
    await assert.rejects(busy.send({ from: "a@mail.test", to: "b@x.co", subject: "", text: "x" }, "k"), (e: unknown) =>
      e instanceof MailProviderError && e.retryable
    );
  });

  test("webhook secrets come from the enabled webhooks on our path", async () => {
    const provider = resendProvider(config, (async (url: string) => {
      if (url.endsWith("/webhooks?limit=100")) {
        return Response.json({
          object: "list",
          data: [
            { id: "wh_1", status: "enabled", endpoint: "https://app.test/api/mail/webhooks/resend" },
            { id: "wh_2", status: "enabled", endpoint: "https://other.test/hooks" },
            { id: "wh_3", status: "disabled", endpoint: "https://app.test/api/mail/webhooks/resend" },
          ],
        });
      }
      assert.equal(url, "https://resend.test/webhooks/wh_1");
      return Response.json({ object: "webhook", id: "wh_1", signing_secret: "whsec_abc" });
    }) as unknown as typeof fetch);
    assert.deepEqual(await provider.webhookSecrets!("/api/mail/webhooks/resend"), ["whsec_abc"]);
  });

  test("a received email is read with its headers and attachments", async () => {
    const provider = resendProvider(config, (async (url: string) => {
      assert.equal(url, "https://resend.test/emails/receiving/em_1");
      return Response.json({
        object: "email",
        id: "em_1",
        from: "sam@example.com",
        to: ["acme+r1@mail.test"],
        cc: [],
        subject: "Re: Hi",
        text: "Sure!",
        html: null,
        message_id: "<abc@example.com>",
        headers: { From: "Sam Rivera <sam@example.com>", "In-Reply-To": "<x@y>" },
        attachments: [{ filename: "deck.pdf", content_type: "application/pdf" }],
        dmarc: "pass",
      });
    }) as unknown as typeof fetch);
    const email = await provider.getReceivedEmail("em_1");
    assert.equal(email.from, "Sam Rivera <sam@example.com>");
    assert.equal(email.messageId, "<abc@example.com>");
    assert.equal(email.headers["in-reply-to"], "<x@y>");
    assert.deepEqual(email.attachments, [{ filename: "deck.pdf", contentType: "application/pdf" }]);
    assert.equal(email.dmarc, "pass");
  });
});
