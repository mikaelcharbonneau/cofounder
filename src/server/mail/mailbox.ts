/**
 * Each company's mailbox: <slug>@MAIL_DOMAIN, created the first time it's needed.
 */
import type { CompanyMailbox } from "../../lib/types";
import type { Db } from "../db";
import { mailConfig } from "./config";
import { splitPlusAddress } from "./text";

/** Role addresses a company must not take over. */
const RESERVED = new Set([
  "abuse", "admin", "administrator", "billing", "help", "hostmaster", "info", "mailer-daemon", "no-reply",
  "noreply", "postmaster", "root", "security", "support", "webmaster",
]);

function localPartFor(slug: string) {
  const local = slug.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "") || "company";
  return RESERVED.has(local) ? `${local}-co` : local;
}

/** The company's mailbox address on `domain`, creating it if needed. */
export async function ensureMailbox(db: Db, companyId: string, domain: string): Promise<string> {
  const [existing] = await db`
    select address from mailboxes where company_id = ${companyId} and is_primary
  `;
  if (existing) return String(existing.address);
  const [company] = await db`select slug from companies where id = ${companyId}`;
  if (!company) throw new Error(`Company ${companyId} not found`);
  const base = localPartFor(String(company.slug));
  for (let n = 1; n < 20; n++) {
    const address = `${n === 1 ? base : `${base}-${n}`}@${domain}`;
    const inserted = await db`
      insert into mailboxes (address, company_id) values (${address}, ${companyId})
      on conflict do nothing
      returning address
    `;
    if (inserted.length) return address;
    const [mine] = await db`select address from mailboxes where company_id = ${companyId} and is_primary`;
    if (mine) return String(mine.address);
  }
  throw new Error("Could not pick a mailbox address");
}

/** What the apps show about the mailbox. */
export async function mailboxInfo(db: Db, companyId: string): Promise<CompanyMailbox> {
  const config = mailConfig();
  if (!config) return { address: null, connected: false };
  const [company] = await db`select is_demo from companies where id = ${companyId}`;
  // The demo company's mail is never really sent (its contacts are sample data).
  if (!company || company.is_demo) return { address: null, connected: false };
  return { address: await ensureMailbox(db, companyId, config.domain), connected: true };
}

/**
 * The company a received email was addressed to, and the +tag if any.
 * Only addresses on our mail domain (or in the mailboxes table) count.
 */
export async function findMailboxForRecipient(
  db: Db,
  recipient: string
): Promise<{ companyId: string; address: string; tag: string | null } | null> {
  const { base, tag, local, domain } = splitPlusAddress(recipient.toLowerCase());
  const [row] = await db`select address, company_id from mailboxes where address = ${base}`;
  if (row) return { companyId: String(row.company_id), address: String(row.address), tag };
  // A company whose mailbox was never shown yet still owns <slug>@MAIL_DOMAIN.
  const config = mailConfig();
  if (!config || domain !== config.domain) return null;
  const [company] = await db`select id from companies where slug = ${local} and not is_demo`;
  if (!company) return null;
  const address = await ensureMailbox(db, String(company.id), config.domain);
  return address === base ? { companyId: String(company.id), address, tag } : null;
}

/** Reply-To that routes answers back to one thread: <local>+<token>@<domain>. */
export function replyAddress(mailbox: string, token: string) {
  const { local, domain } = splitPlusAddress(mailbox);
  const tagged = `${local}+${token}`;
  return tagged.length <= 64 ? `${tagged}@${domain}` : mailbox;
}
