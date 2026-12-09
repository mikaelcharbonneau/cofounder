/**
 * Mail provider webhooks: received emails and delivery updates.
 *
 * A received email lands in the company whose mailbox it was addressed to. It
 * joins an existing thread when it answers one (the +token in our Reply-To,
 * its In-Reply-To/References headers, or the same sender and subject), and
 * starts a new Inbox thread otherwise. Every handler is idempotent, because
 * providers retry webhooks.
 */
import type { MailDeliveryStatus, MailMessage, MailThread } from "../../lib/types";
import { clockLabel, safeTimeZone, todayLabel } from "../../lib/time";
import type { Sql } from "../db";
import { HttpError } from "../errors";
import { findMailboxForRecipient } from "./mailbox";
import { getMailProvider, type MailProvider } from "./provider";
import { lockThread, noteEmailOnContact, saveThread, STATUS_RANK } from "./send";
import {
  attachmentKind,
  clampText,
  excerptOf,
  htmlToText,
  messageIdsIn,
  normalizeSubject,
  parseAddress,
  stripQuotedReply,
} from "./text";

export interface MailWebhookEvent {
  type?: unknown;
  created_at?: unknown;
  data?: Record<string, unknown> | null;
}

export type WebhookOutcome =
  | "received"
  | "duplicate"
  | "no_mailbox"
  | "loop"
  | "status_updated"
  | "status_unchanged"
  | "unknown_email"
  | "ignored";

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? [v] : [];

const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

/**
 * Received mail is labelled in the members' time zone as last seen when they
 * sent mail; before that, in MAIL_TIME_ZONE (default UTC).
 */
function mailTimeZone(saved: unknown) {
  return safeTimeZone(typeof saved === "string" && saved ? saved : (process.env.MAIL_TIME_ZONE ?? "UTC"));
}

function tagValue(tags: unknown, name: string): string | null {
  if (Array.isArray(tags)) {
    for (const t of tags) {
      if (t && typeof t === "object" && (t as Record<string, unknown>).name === name) return str((t as Record<string, unknown>).value);
    }
    return null;
  }
  if (tags && typeof tags === "object") return str((tags as Record<string, unknown>)[name]);
  return null;
}

const STATUS_EVENTS: Record<string, Exclude<MailDeliveryStatus, "awaiting_approval" | "sending" | "simulated">> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delayed",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
  "email.suppressed": "failed",
};

const STATUS_BADGES: Partial<Record<MailDeliveryStatus, string>> = {
  bounced: "Bounced",
  complained: "Marked as spam",
  failed: "Not delivered",
};

function statusNote(type: string, data: Record<string, unknown>): string | null {
  const nested = (key: string) => {
    const v = data[key];
    if (!v || typeof v !== "object") return null;
    const o = v as Record<string, unknown>;
    return str(o.message) ?? str(o.reason) ?? str(o.description);
  };
  switch (type) {
    case "email.bounced":
      return nested("bounce") ?? "The recipient's mail server rejected it.";
    case "email.complained":
      return "The recipient marked it as spam.";
    case "email.failed":
      return nested("failed") ?? "The mail provider could not send it.";
    case "email.suppressed":
      return nested("suppressed") ?? "Not sent: this address bounced or complained before.";
    case "email.delivery_delayed":
      return "Delivery is delayed; the provider keeps retrying.";
    default:
      return null;
  }
}

export async function handleMailWebhook(
  sql: Sql,
  event: MailWebhookEvent,
  provider: MailProvider | null = getMailProvider(),
  now: Date = new Date()
): Promise<WebhookOutcome> {
  const type = str(event.type) ?? "";
  const data = event.data && typeof event.data === "object" ? event.data : {};
  if (type === "email.received") return receive(sql, data, provider, now);
  if (type in STATUS_EVENTS) return updateStatus(sql, type, data);
  return "ignored";
}

async function updateStatus(sql: Sql, type: string, data: Record<string, unknown>): Promise<WebhookOutcome> {
  const providerId = str(data.email_id) ?? str(data.id);
  const outboundTag = tagValue(data.tags, "outbound_id");
  const next = STATUS_EVENTS[type];
  return sql.begin(async (tx) => {
    const [row] = providerId
      ? await tx`select * from outbound_emails where provider_id = ${providerId} for update`
      : [];
    const [byTag] =
      !row && outboundTag && /^[0-9a-f-]{36}$/i.test(outboundTag)
        ? await tx`select * from outbound_emails where id = ${outboundTag} for update`
        : [];
    const outbound = row ?? byTag;
    if (!outbound) return "unknown_email";

    const current = String(outbound.status);
    // The provider accepting or delivering it overrides our own "failed" (a timeout that went through).
    const overridesFailure = (current === "sending" || current === "failed") && ["sent", "delivered", "delayed"].includes(next);
    if (!overridesFailure && (STATUS_RANK[next] ?? 0) <= (STATUS_RANK[current] ?? 0)) return "status_unchanged";

    const note = statusNote(type, data);
    await tx`
      update outbound_emails
      set status = ${next}, error = ${note}, provider_id = coalesce(provider_id, ${providerId}), updated_at = now()
      where id = ${outbound.id}
    `;
    const companyId = String(outbound.company_id);
    const thread = await lockThread(tx, companyId, String(outbound.thread_id));
    if (thread) {
      const messageId = String(outbound.message_id);
      const badge = STATUS_BADGES[next];
      await saveThread(tx, companyId, {
        ...thread,
        messages: thread.messages.map((m) =>
          m.id === messageId ? { ...m, status: next, statusNote: note ? clampText(note, 500) : undefined } : m
        ),
        ...(badge ? { senderBadge: badge } : thread.senderBadge === "Send failed" ? { senderBadge: "Sent" } : {}),
      });
    }
    return "status_updated";
  });
}

async function receive(
  sql: Sql,
  data: Record<string, unknown>,
  provider: MailProvider | null,
  now: Date
): Promise<WebhookOutcome> {
  const emailId = str(data.email_id) ?? str(data.id);
  if (!emailId) return "ignored";
  const [seen] = await sql`select 1 from inbound_emails where provider_id = ${emailId}`;
  if (seen) return "duplicate";

  const recipients = [...new Set([...strings(data.to), ...strings(data.cc), ...strings(data.received_for)])].map(
    (r) => parseAddress(r).email
  );
  let target: Awaited<ReturnType<typeof findMailboxForRecipient>> = null;
  for (const recipient of recipients) {
    target = await findMailboxForRecipient(sql, recipient);
    if (target) break;
  }
  if (!target) return "no_mailbox";
  if (!provider) throw new HttpError(503, "Mail is not configured on this server.", "not_configured");

  const email = await provider.getReceivedEmail(emailId);
  const sender = parseAddress(email.from || str(data.from) || "");
  if (!sender.email || sender.email === target.address) return "loop";

  const raw = email.text ?? (email.html ? htmlToText(email.html) : "");
  let body = stripQuotedReply(raw).trim() || "(no text)";
  if (email.attachments.length > 1) {
    body += `\n\n[${email.attachments.length} attachments: ${email.attachments.map((a) => a.filename).join(", ")}]`;
  }
  body = clampText(body, 100_000);
  const subject = clampText(email.subject || str(data.subject) || "(no subject)", 400);
  const rfcId = email.messageId ?? str(data.message_id);
  const refs = [...messageIdsIn(email.headers["in-reply-to"]), ...messageIdsIn(email.headers["references"])].slice(-20);
  const [box] = await sql`select time_zone from mailboxes where address = ${target.address}`;
  const timeZone = mailTimeZone(box?.time_zone);
  const time = clockLabel(now, timeZone);
  const companyId = target.companyId;
  const tag = target.tag;

  return sql.begin(async (tx) => {
    // Webhook retries can overlap: one of them records the email.
    await tx`select pg_advisory_xact_lock(hashtext(${"inbound:" + emailId}))`;
    const [again] = await tx`select 1 from inbound_emails where provider_id = ${emailId}`;
    if (again) return "duplicate" as const;

    let threadId: string | null = null;
    if (tag) {
      const [row] = await tx`select thread_id from outbound_emails where company_id = ${companyId} and reply_token = ${tag}`;
      threadId = row ? String(row.thread_id) : null;
    }
    if (!threadId && refs.length) {
      const [row] = await tx`
        select thread_id from inbound_emails
        where company_id = ${companyId} and rfc_message_id = any(${refs})
        order by created_at desc limit 1
      `;
      threadId = row ? String(row.thread_id) : null;
    }
    if (!threadId && normalizeSubject(subject)) {
      const candidates = await tx`
        select id, subject from mail_threads
        where company_id = ${companyId} and lower(sender_email) = ${sender.email}
        order by sort_at desc limit 20
      `;
      const match = candidates.find((c) => normalizeSubject(String(c.subject)) === normalizeSubject(subject));
      threadId = match ? String(match.id) : null;
    }
    const existing = threadId ? await lockThread(tx, companyId, threadId) : null;

    const message: MailMessage = {
      id: newId("msg"),
      author: clampText(sender.name || sender.email, 200),
      authorEmail: sender.email,
      time,
      body,
    };
    const attachment = email.attachments[0]
      ? { name: clampText(email.attachments[0].filename, 200), kind: attachmentKind(email.attachments[0].filename, email.attachments[0].contentType) }
      : undefined;
    const badge = email.dmarc === "fail" ? "Unverified sender" : undefined;
    const thread: MailThread = existing
      ? {
          ...existing,
          folder: "Inbox",
          senderBadge: badge,
          excerpt: excerptOf(body),
          time,
          unread: true,
          messages: [...existing.messages, message].slice(-500),
          attachment: attachment ?? existing.attachment,
        }
      : {
          id: newId("mail"),
          folder: "Inbox",
          sender: clampText(sender.name || sender.email, 200),
          senderEmail: sender.email,
          senderBadge: badge,
          subject,
          excerpt: excerptOf(body),
          time,
          unread: true,
          messages: [message],
          attachment,
        };
    await saveThread(tx, companyId, thread, true);
    await tx`
      insert into inbound_emails
        (company_id, provider_id, thread_id, message_id, rfc_message_id, from_address, to_address, subject)
      values
        (${companyId}, ${emailId}, ${thread.id}, ${message.id}, ${rfcId}, ${sender.email}, ${target!.address}, ${subject})
    `;
    await noteEmailOnContact(tx, {
      companyId,
      email: sender.email,
      label: `Email received: “${clampText(subject, 120)}”`,
      time: todayLabel(now, timeZone),
      stage: "Replied",
    });
    return "received" as const;
  });
}
