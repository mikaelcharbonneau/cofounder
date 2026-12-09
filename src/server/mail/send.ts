/**
 * Sending one message of a mail thread.
 *
 * Three steps, so no database lock is held while the provider is called:
 *  1. reserve: check the thread and approval, mark the message "sending" and
 *     record an outbound_emails row (its id and attempt make the idempotency key);
 *  2. call the provider;
 *  3. record the outcome: "sent" (moved out of Drafts) or "failed" with the
 *     provider's reason. A failed send can be tried again; a retry after a
 *     timeout reuses the idempotency key, so the provider never sends twice.
 * Without a configured provider the message is recorded as "simulated".
 */
import { randomBytes } from "node:crypto";
import type { CrmRecord, MailDeliveryStatus, MailMessage, MailThread } from "../../lib/types";
import { clockLabel, todayLabel } from "../../lib/time";
import { COLLECTIONS, type CollectionDef } from "../collections";
import type { Db, Sql, TransactionSql } from "../db";
import { HttpError } from "../errors";
import { upsertCollectionItems } from "../workspace";
import { mailConfig } from "./config";
import { ensureMailbox, replyAddress } from "./mailbox";
import { getMailProvider, MailProviderError, type MailProvider, type OutgoingEmail } from "./provider";
import { excerptOf, formatAddress, isEmail, normalizeSubject } from "./text";

const mailDef = COLLECTIONS.mail as unknown as CollectionDef<MailThread>;
const contactsDef = COLLECTIONS.contacts as unknown as CollectionDef<CrmRecord>;

/** Later states win over earlier ones when provider events arrive out of order. */
export const STATUS_RANK: Record<string, number> = {
  sending: 0,
  sent: 1,
  delayed: 2,
  delivered: 3,
  bounced: 4,
  complained: 4,
  failed: 4,
};

const ALREADY_SENT: MailDeliveryStatus[] = ["sent", "delivered", "delayed", "bounced", "complained"];
/** A "sending" reservation older than this is assumed abandoned and may be retried. */
const STALE_SENDING_MS = 2 * 60 * 1000;

export async function lockThread(db: Db, companyId: string, threadId: string): Promise<MailThread | null> {
  const [row] = await db`
    select * from mail_threads where company_id = ${companyId} and id = ${threadId} for update
  `;
  return row ? mailDef.fromRow(row) : null;
}

/** Saves a thread; `bump` moves it to the top of its folder. */
export async function saveThread(db: Db, companyId: string, thread: MailThread, bump = false) {
  await upsertCollectionItems(db, companyId, "mail", [thread]);
  if (bump) await db`update mail_threads set sort_at = now() where company_id = ${companyId} and id = ${thread.id}`;
}

function withMessage(thread: MailThread, messageId: string, change: Partial<MailMessage>): MailThread {
  return { ...thread, messages: thread.messages.map((m) => (m.id === messageId ? { ...m, ...change } : m)) };
}

/** The message a "send this thread" request means: the last outgoing one not sent yet. */
export function unsentMessage(thread: MailThread): MailMessage | undefined {
  return [...thread.messages]
    .reverse()
    .find((m) => m.outgoing && !ALREADY_SENT.includes(m.status as MailDeliveryStatus) && m.status !== "sending");
}

/** Adds a line to the matching contact's activity; a New contact becomes Contacted. */
export async function noteEmailOnContact(
  db: Db,
  input: { companyId: string; email: string; contactId?: string | null; label: string; time: string; stage?: "Contacted" | "Replied" }
) {
  const { companyId } = input;
  const [row] = input.contactId
    ? await db`select * from contacts where company_id = ${companyId} and id = ${input.contactId}`
    : input.email
      ? await db`
          select * from contacts where company_id = ${companyId} and lower(email) = ${input.email.toLowerCase()}
          order by sort_at desc, id limit 1
        `
      : [];
  if (!row) return;
  const contact = contactsDef.fromRow(row);
  const stage =
    input.stage === "Replied"
      ? contact.stage === "New" || contact.stage === "Contacted"
        ? "Replied"
        : contact.stage
      : contact.stage === "New"
        ? "Contacted"
        : contact.stage;
  await upsertCollectionItems(db, companyId, "contacts", [
    { ...contact, stage, activity: [{ label: input.label, time: input.time }, ...contact.activity] },
  ]);
}

export interface SentResult {
  thread: MailThread;
  message: MailMessage;
  simulated: boolean;
  from: string | null;
  to: string;
}

export interface DeliverInput {
  companyId: string;
  threadId: string;
  /** Which outgoing message to send; default: the last one not sent yet. */
  messageId?: string;
  userId: string | null;
  timeZone: string;
  now?: Date;
  /** The pending approval this send carries out; it must still be pending. */
  approvalId?: string;
  contactId?: string | null;
  /** Activity line for the contact, given the subject and whether it was simulated. */
  contactLabel?: (subject: string, simulated: boolean) => string;
  /** Runs inside the transaction that records the send (real or simulated). */
  onSent?: (tx: TransactionSql, result: SentResult) => Promise<void>;
}

export interface DeliverOutcome {
  threadId: string;
  messageId: string;
  simulated: boolean;
}

type Reserved =
  | { kind: "simulated"; outcome: DeliverOutcome }
  | {
      kind: "send";
      outboundId: string;
      idempotencyKey: string;
      email: OutgoingEmail;
      messageId: string;
      from: string;
      to: string;
      snapshot: MailThread;
    };

export async function deliverThreadMessage(
  sql: Sql,
  input: DeliverInput,
  provider: MailProvider | null = getMailProvider()
): Promise<DeliverOutcome> {
  const now = input.now ?? new Date();
  const { companyId, threadId, timeZone } = input;
  const config = mailConfig();
  const connected = Boolean(provider && config);
  const contactLabel =
    input.contactLabel ?? ((subject: string, simulated: boolean) => (simulated ? `Email “${subject}” saved (simulated send)` : `Email “${subject}” sent`));

  // 1. Reserve.
  const reserved: Reserved = await sql.begin(async (tx) => {
    if (input.approvalId) {
      const [approval] = await tx`
        select status from approvals where id = ${input.approvalId} and company_id = ${companyId} for update
      `;
      if (!approval) throw new HttpError(404, "Approval not found.");
      if (approval.status !== "pending") throw new HttpError(409, "This step was already decided.");
    }
    const thread = await lockThread(tx, companyId, threadId);
    if (!thread) throw new HttpError(404, "Email not found.");
    const message = input.messageId ? thread.messages.find((m) => m.id === input.messageId) : unsentMessage(thread);
    if (!message || !message.outgoing) throw new HttpError(409, "There is nothing to send in this email.");
    if (ALREADY_SENT.includes(message.status as MailDeliveryStatus)) throw new HttpError(409, "This email was already sent.");
    const to = thread.senderEmail.trim().toLowerCase();
    if (!isEmail(to)) throw new HttpError(400, "Add a valid recipient address before sending.");
    if (!message.body.trim()) throw new HttpError(400, "This email is empty.");

    const time = clockLabel(now, timeZone);
    const wasDraft = thread.folder === "Drafts";
    const [company] = await tx`select name, is_demo from companies where id = ${companyId}`;
    // Remember the members' time zone, so received mail is labelled in it too.
    await tx`
      update mailboxes set time_zone = ${timeZone}
      where company_id = ${companyId} and is_primary and time_zone is distinct from ${timeZone}
    `;

    // The demo company's contacts are sample data: its mail is never really sent.
    if (!connected || !provider || !config || company?.is_demo) {
      const sent: MailThread = {
        ...withMessage(thread, message.id, { status: "simulated", statusNote: undefined, time }),
        folder: wasDraft ? "Sent" : thread.folder,
        senderBadge: "Simulated send",
        time,
        unread: false,
        excerpt: wasDraft ? thread.excerpt : excerptOf(message.body),
      };
      await saveThread(tx, companyId, sent, true);
      await noteEmailOnContact(tx, {
        companyId,
        email: to,
        contactId: input.contactId,
        label: contactLabel(thread.subject, true),
        time: todayLabel(now, timeZone),
      });
      await input.onSent?.(tx, { thread: sent, message, simulated: true, from: null, to });
      return { kind: "simulated", outcome: { threadId, messageId: message.id, simulated: true } };
    }

    const [existing] = await tx`
      select * from outbound_emails
      where company_id = ${companyId} and thread_id = ${threadId} and message_id = ${message.id}
      for update
    `;
    let outboundId: string;
    let attempts: number;
    let token: string;
    const mailbox = await ensureMailbox(tx, companyId, config.domain);
    if (existing) {
      if (existing.status === "sending" && now.getTime() - new Date(existing.updated_at).getTime() < STALE_SENDING_MS) {
        throw new HttpError(409, "This email is already being sent.");
      }
      if (existing.status !== "sending" && existing.status !== "failed") {
        throw new HttpError(409, "This email was already sent.");
      }
      outboundId = String(existing.id);
      attempts = Number(existing.attempts);
      token = String(existing.reply_token);
      await tx`
        update outbound_emails
        set status = 'sending', error = null, to_address = ${to}, subject = ${thread.subject}, sent_by = ${input.userId},
            approval_id = coalesce(${input.approvalId ?? null}, approval_id), updated_at = ${now}
        where id = ${outboundId}
      `;
    } else {
      const [{ n }] = await tx`
        select count(*)::int as n from outbound_emails
        where company_id = ${companyId} and created_at > ${new Date(now.getTime() - 24 * 3600 * 1000)}
      `;
      if (n >= config.dailyLimit) {
        throw new HttpError(429, `This company has sent ${config.dailyLimit} emails in the last 24 hours, the most allowed. Try again later.`, "mail_daily_limit");
      }
      token = `r${randomBytes(6).toString("hex")}`;
      const [row] = await tx`
        insert into outbound_emails
          (company_id, thread_id, message_id, approval_id, reply_token, from_address, to_address, subject, sent_by, created_at, updated_at)
        values
          (${companyId}, ${threadId}, ${message.id}, ${input.approvalId ?? null}, ${token}, ${mailbox}, ${to},
           ${thread.subject}, ${input.userId}, ${now}, ${now})
        returning id, attempts
      `;
      outboundId = String(row.id);
      attempts = Number(row.attempts);
    }

    // Thread the reply for the recipient's mail app.
    const refs = await tx`
      select rfc_message_id from inbound_emails
      where company_id = ${companyId} and thread_id = ${threadId} and rfc_message_id is not null
      order by created_at
    `;
    const ids = refs.map((r) => String(r.rfc_message_id)).slice(-10);
    const headers: Record<string, string> = {};
    if (ids.length) {
      headers["In-Reply-To"] = ids[ids.length - 1];
      headers["References"] = ids.join(" ");
    }
    const isReply = thread.messages.some((m) => !m.outgoing);
    const subject =
      isReply && !/^\s*re\s*:/i.test(thread.subject) && normalizeSubject(thread.subject)
        ? `Re: ${thread.subject}`
        : thread.subject || "(no subject)";

    const sending = withMessage(thread, message.id, { status: "sending", statusNote: undefined, authorEmail: mailbox });
    await saveThread(tx, companyId, sending);

    return {
      kind: "send",
      outboundId,
      idempotencyKey: `${outboundId}:${attempts}`,
      messageId: message.id,
      from: mailbox,
      to,
      snapshot: sending,
      email: {
        from: formatAddress(String(company?.name ?? ""), mailbox),
        to,
        subject,
        text: message.body,
        replyTo: replyAddress(mailbox, token),
        headers,
        tags: [
          { name: "company_id", value: companyId },
          { name: "outbound_id", value: outboundId },
        ],
      },
    };
  });

  if (reserved.kind === "simulated") return reserved.outcome;

  // 2. Send.
  let providerId: string | null = null;
  let failure: MailProviderError | null = null;
  try {
    providerId = (await provider!.send(reserved.email, reserved.idempotencyKey)).id;
  } catch (error) {
    failure =
      error instanceof MailProviderError
        ? error
        : new MailProviderError("Could not reach the mail provider.", 502, true);
    if (!(error instanceof MailProviderError)) console.error("[mail] send failed", error);
  }

  // 3. Record the outcome.
  const time = clockLabel(now, timeZone);
  if (failure) {
    await sql.begin(async (tx) => {
      await tx`
        update outbound_emails
        set status = 'failed', error = ${failure.message},
            attempts = attempts + ${failure.retryable ? 0 : 1}, updated_at = now()
        where id = ${reserved.outboundId} and status = 'sending'
      `;
      const thread = await lockThread(tx, companyId, threadId);
      if (thread) {
        await saveThread(tx, companyId, {
          ...withMessage(thread, reserved.messageId, { status: "failed", statusNote: failure.message.slice(0, 500) }),
          senderBadge: "Send failed",
        });
      }
    });
    throw new HttpError(502, `${failure.message} The email was not sent; you can try again.`, "mail_send_failed");
  }

  await sql.begin(async (tx) => {
    await tx`
      update outbound_emails
      set status = case when status in ('sending', 'failed') then 'sent' else status end,
          provider_id = coalesce(provider_id, ${providerId}), error = null, updated_at = now()
      where id = ${reserved.outboundId}
    `;
    const current = (await lockThread(tx, companyId, threadId)) ?? reserved.snapshot;
    const message = current.messages.find((m) => m.id === reserved.messageId) ?? reserved.snapshot.messages.find((m) => m.id === reserved.messageId)!;
    // A delivery webhook may already have moved it past "sent".
    const status: MailDeliveryStatus =
      (STATUS_RANK[message.status ?? ""] ?? -1) > STATUS_RANK.sent ? (message.status as MailDeliveryStatus) : "sent";
    const wasDraft = current.folder === "Drafts";
    const sent: MailThread = {
      ...withMessage(current, reserved.messageId, { status, time }),
      folder: wasDraft ? "Sent" : current.folder,
      senderBadge: wasDraft ? "Sent" : "Replied",
      time,
      unread: false,
      excerpt: wasDraft ? current.excerpt : excerptOf(message.body),
    };
    await saveThread(tx, companyId, sent, true);
    await noteEmailOnContact(tx, {
      companyId,
      email: reserved.to,
      contactId: input.contactId,
      label: contactLabel(current.subject, false),
      time: todayLabel(now, timeZone),
    });
    await input.onSent?.(tx, { thread: sent, message, simulated: false, from: reserved.from, to: reserved.to });
  });
  return { threadId, messageId: reserved.messageId, simulated: false };
}
