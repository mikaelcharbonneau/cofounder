/**
 * Approving or declining a step the agent prepared.
 *
 * Phase 1 has no mail, social, ad or domain provider connected, so an approved
 * step is recorded in the app (and labelled as simulated) but not delivered.
 */
import type {
  AdCampaign,
  CompanyTask,
  CrmRecord,
  MailThread,
  ManagedDomain,
  SocialPost,
} from "../lib/types";
import type { CollectionKey } from "../lib/schemas";
import { clockLabel, todayLabel } from "../lib/time";
import { COLLECTIONS, type CollectionDef } from "./collections";
import type { Sql, Db } from "./db";
import { HttpError } from "./errors";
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
        const thread = payload.threadId ? await getItem<MailThread>(tx, companyId, "mail", payload.threadId) : null;
        if (thread && approve) {
          await upsertCollectionItems(tx, companyId, "mail", [
            { ...thread, folder: "Sent", senderBadge: "Simulated send", time: clockLabel(now, timeZone) },
          ]);
          const contactId =
            payload.contactId ??
            (thread.senderEmail
              ? (
                  await tx`
                    select id from contacts
                    where company_id = ${companyId} and lower(email) = ${thread.senderEmail.toLowerCase()}
                    order by sort_at desc, id
                    limit 1
                  `
                )[0]?.id
              : null);
          const contact = contactId ? await getItem<CrmRecord>(tx, companyId, "contacts", String(contactId)) : null;
          if (contact) {
            await upsertCollectionItems(tx, companyId, "contacts", [
              {
                ...contact,
                stage: contact.stage === "New" ? "Contacted" : contact.stage,
                activity: [{ label: `Email “${thread.subject}” approved (simulated send)`, time }, ...contact.activity],
              },
            ]);
          }
        } else if (thread) {
          await upsertCollectionItems(tx, companyId, "mail", [{ ...thread, senderBadge: "Declined" }]);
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

    const task = await getItem<CompanyTask>(tx, companyId, "tasks", `approval-${approvalId}`);
    if (task) {
      await upsertCollectionItems(tx, companyId, "tasks", [
        {
          ...task,
          status: "Done",
          badges: [approve ? "Approved" : "Declined"],
          proof: approve ? "Approved in chat (simulated: no provider connected yet)." : "Declined in chat.",
          updatedAt: time,
        },
      ]);
    }

    await tx`
      update approvals set status = ${approve ? "approved" : "dismissed"}, resolved_by = ${userId}, resolved_at = now()
      where id = ${approvalId}
    `;
  });
}
