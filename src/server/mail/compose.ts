/**
 * Sends started by a member in the Mail app: a new email, a reply, or a draft.
 * Pressing Send is the member's approval, so these go straight to the provider.
 */
import { z } from "zod";
import type { MailMessage, MailThread } from "../../lib/types";
import { clockLabel } from "../../lib/time";
import { resolveApproval } from "../approvals";
import type { Sql } from "../db";
import { HttpError } from "../errors";
import { mailConfig } from "./config";
import { ensureMailbox } from "./mailbox";
import { deliverThreadMessage, lockThread, saveThread } from "./send";
import { excerptOf, isEmail } from "./text";

const body = z.string().max(100_000);

export const sendMailSchema = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("new"),
    to: z.string().trim().max(254),
    subject: z.string().trim().max(400),
    body,
    timeZone: z.string().max(64).optional(),
  }),
  z.strictObject({
    mode: z.literal("reply"),
    threadId: z.string().min(1).max(200),
    body,
    timeZone: z.string().max(64).optional(),
  }),
  z.strictObject({
    mode: z.literal("draft"),
    threadId: z.string().min(1).max(200),
    timeZone: z.string().max(64).optional(),
  }),
]);

export type SendMailRequest = z.infer<typeof sendMailSchema>;

const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

export async function sendFromMailApp(
  sql: Sql,
  input: { companyId: string; userId: string; timeZone: string; request: SendMailRequest; now?: Date }
): Promise<{ threadId: string; simulated: boolean }> {
  const { companyId, userId, timeZone, request } = input;
  const now = input.now ?? new Date();
  const time = clockLabel(now, timeZone);

  if (request.mode === "draft") {
    // The agent's draft goes through its approval, so the card closes too.
    const [pending] = await sql`
      select id from approvals
      where company_id = ${companyId} and kind = 'send_email' and status = 'pending'
        and payload ->> 'threadId' = ${request.threadId}
      order by created_at desc
      limit 1
    `;
    if (pending) {
      await resolveApproval(sql, { companyId, approvalId: String(pending.id), approve: true, userId, timeZone, now });
      const [thread] = await sql`select messages from mail_threads where company_id = ${companyId} and id = ${request.threadId}`;
      const simulated = ((thread?.messages ?? []) as MailMessage[]).some((m) => m.status === "simulated");
      return { threadId: request.threadId, simulated };
    }
    const outcome = await deliverThreadMessage(sql, { companyId, threadId: request.threadId, userId, timeZone, now });
    return { threadId: outcome.threadId, simulated: outcome.simulated };
  }

  if (!request.body.trim()) throw new HttpError(400, "Write something before sending.");
  const [company] = await sql`select name, domain from companies where id = ${companyId}`;
  if (!company) throw new HttpError(404, "Company not found.");
  const config = mailConfig();
  const from = config
    ? await ensureMailbox(sql, companyId, config.domain)
    : company.domain
      ? `hello@${company.domain}`
      : "";

  if (request.mode === "new") {
    const to = request.to.toLowerCase();
    if (!isEmail(to)) throw new HttpError(400, `"${request.to}" is not an email address.`);
    const [contact] = await sql`
      select name from contacts where company_id = ${companyId} and lower(email) = ${to} order by sort_at desc limit 1
    `;
    const message: MailMessage = {
      id: newId("msg"),
      author: String(company.name),
      authorEmail: from,
      time,
      body: request.body.trim(),
      outgoing: true,
    };
    const thread: MailThread = {
      id: newId("mail"),
      folder: "Drafts",
      sender: contact ? String(contact.name) : to,
      senderEmail: to,
      subject: request.subject || "(no subject)",
      excerpt: excerptOf(message.body),
      time,
      unread: false,
      messages: [message],
    };
    // Saved as a draft first, so a failed send is kept and can be retried.
    await saveThread(sql, companyId, thread);
    const outcome = await deliverThreadMessage(sql, {
      companyId,
      threadId: thread.id,
      messageId: message.id,
      userId,
      timeZone,
      now,
    });
    return { threadId: thread.id, simulated: outcome.simulated };
  }

  // Reply: add the message to the thread, then send it.
  const message: MailMessage = {
    id: newId("msg"),
    author: String(company.name),
    authorEmail: from,
    time,
    body: request.body.trim(),
    outgoing: true,
  };
  await sql.begin(async (tx) => {
    const thread = await lockThread(tx, companyId, request.threadId);
    if (!thread) throw new HttpError(404, "Email not found.");
    if (thread.messages.length >= 500) throw new HttpError(409, "This thread is too long. Start a new email instead.");
    await saveThread(tx, companyId, { ...thread, messages: [...thread.messages, message] });
  });
  const outcome = await deliverThreadMessage(sql, {
    companyId,
    threadId: request.threadId,
    messageId: message.id,
    userId,
    timeZone,
    now,
  });
  return { threadId: request.threadId, simulated: outcome.simulated };
}
