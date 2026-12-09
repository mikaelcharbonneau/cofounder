/**
 * Approving or declining a step the agent prepared.
 *
 * An approved email is sent through the mail provider (see mail/send.ts), or
 * recorded as a simulated send when none is configured. Social, ad and domain
 * providers are not connected yet, so those steps are recorded in the app
 * (and labelled as simulated) but not delivered.
 */
import type { AdCampaign, CompanyTask, ManagedDomain, SocialPost } from "../lib/types";
import type { CollectionKey } from "../lib/schemas";
import { todayLabel } from "../lib/time";
import { COLLECTIONS, type CollectionDef } from "./collections";
import type { Sql, Db } from "./db";
import { HttpError } from "./errors";
import { deliverThreadMessage, lockThread, saveThread } from "./mail/send";
import { isUuid, upsertCollectionItems } from "./workspace";

async function getItem<T>(db: Db, companyId: string, key: CollectionKey, id: string): Promise<T | null> {
  const { table, fromRow } = COLLECTIONS[key] as unknown as CollectionDef<T>;
  const [row] = await db`select * from ${db(table)} where company_id = ${companyId} and id = ${id}`;
  return row ? fromRow(row) : null;
}

export async function resolveApproval(
  sql: Sql,
  input: { companyId: string; approvalId: string; approve: boolean; userId: string; timeZone: string; now?: Date }
) {
  const { companyId, approvalId, approve, userId, timeZone } = input;
  const now = input.now ?? new Date();
  if (!isUuid(approvalId)) throw new HttpError(404, "Approval not found.");

  const [peek] = await sql`select kind, status, payload from approvals where id = ${approvalId} and company_id = ${companyId}`;
  if (!peek) throw new HttpError(404, "Approval not found.");
  if (peek.status !== "pending") throw new HttpError(409, "This step was already decided.");
  if (peek.kind === "send_email" && approve) {
    const payload = (peek.payload ?? {}) as Record<string, string | null | undefined>;
    const [thread] = payload.threadId
      ? await sql`select id from mail_threads where company_id = ${companyId} and id = ${payload.threadId}`
      : [];
    // A draft that was deleted has nothing left to send: the approval just closes.
    if (thread) {
      await deliverThreadMessage(sql, {
        companyId,
        threadId: String(payload.threadId),
        messageId: payload.messageId ?? undefined,
        approvalId,
        userId,
        timeZone,
        now,
        contactId: payload.contactId ?? null,
        contactLabel: (subject, simulated) =>
          simulated ? `Email “${subject}” approved (simulated send)` : `Email “${subject}” sent (approved in chat)`,
        onSent: async (tx, sent) => {
          await closeApproval(tx, {
            companyId,
            approvalId,
            approve: true,
            userId,
            time: todayLabel(now, timeZone),
            proof: sent.simulated
              ? "Approved in chat (simulated: no mail provider connected yet)."
              : `Approved in chat and sent from ${sent.from} to ${sent.to}.`,
          });
        },
      });
      return;
    }
  }

  await sql.begin(async (tx) => {
    const [approval] = await tx`
      select * from approvals where id = ${approvalId} and company_id = ${companyId} for update
    `;
    if (!approval) throw new HttpError(404, "Approval not found.");
    if (approval.status !== "pending") throw new HttpError(409, "This step was already decided.");

    const payload = (approval.payload ?? {}) as Record<string, string | null | undefined>;
    const time = todayLabel(now, timeZone);

    switch (approval.kind) {
      case "send_email": {
        if (approve) break; // only when the draft was deleted: nothing to send
        const [sending] = await tx`
          select 1 from outbound_emails
          where approval_id = ${approvalId} and status = 'sending' and updated_at > now() - interval '2 minutes'
        `;
        if (sending) throw new HttpError(409, "This email is being sent right now.");
        const thread = payload.threadId ? await lockThread(tx, companyId, payload.threadId) : null;
        if (thread) {
          const draftId = payload.messageId;
          // A declined reply is taken out of its thread; a declined new email stays in Drafts.
          const messages =
            draftId && thread.folder !== "Drafts"
              ? thread.messages.filter((m) => m.id !== draftId)
              : thread.messages.map((m) =>
                  m.status === "awaiting_approval" && (!draftId || m.id === draftId) ? { ...m, status: undefined } : m
                );
          await saveThread(tx, companyId, { ...thread, messages, senderBadge: "Declined" });
        }
        break;
      }
      case "publish_social_post": {
        const post = payload.postId ? await getItem<SocialPost>(tx, companyId, "socialPosts", payload.postId) : null;
        if (post) {
          await upsertCollectionItems(tx, companyId, "socialPosts", [
            { ...post, status: approve ? "Scheduled" : "Draft" },
          ]);
        }
        break;
      }
      case "launch_ad_campaign": {
        const ad = payload.campaignId ? await getItem<AdCampaign>(tx, companyId, "ads", payload.campaignId) : null;
        if (ad && approve) await upsertCollectionItems(tx, companyId, "ads", [{ ...ad, status: "Active" }]);
        break;
      }
      case "register_domain": {
        const domain = payload.domainId ? await getItem<ManagedDomain>(tx, companyId, "domains", payload.domainId) : null;
        if (domain && approve) {
          await upsertCollectionItems(tx, companyId, "domains", [
            { ...domain, status: "DNS Verifying", registrar: "Simulated purchase" },
          ]);
        }
        break;
      }
    }

    await closeApproval(tx, {
      companyId,
      approvalId,
      approve,
      userId,
      time,
      proof: approve ? "Approved in chat (simulated: no provider connected yet)." : "Declined in chat.",
    });
  });
}

/** Marks the approval decided and its tracking task done. */
async function closeApproval(
  tx: Db,
  input: { companyId: string; approvalId: string; approve: boolean; userId: string; time: string; proof: string }
) {
  const { companyId, approvalId, approve, userId, time, proof } = input;
  const task = await getItem<CompanyTask>(tx, companyId, "tasks", `approval-${approvalId}`);
  if (task) {
    await upsertCollectionItems(tx, companyId, "tasks", [
      { ...task, status: "Done", badges: [approve ? "Approved" : "Declined"], proof, updatedAt: time },
    ]);
  }
  await tx`
    update approvals set status = ${approve ? "approved" : "dismissed"}, resolved_by = ${userId}, resolved_at = now()
    where id = ${approvalId}
  `;
}
