/**
 * Keeps a member's mail edits from undoing what the server wrote meanwhile.
 *
 * The browser saves whole threads. Since mail now arrives by webhook and
 * delivery states change on the server, a browser holding an older copy (say,
 * marking a thread read) must not drop a message that arrived after it loaded,
 * or put a delivery state back. Server messages missing from the browser's copy
 * are kept, delivery states are the server's, and when new mail arrived the
 * thread's summary fields are the server's too.
 */
import type { MailMessage, MailThread } from "../../lib/types";
import { COLLECTIONS, type CollectionDef } from "../collections";
import type { Db } from "../db";

const mailDef = COLLECTIONS.mail as unknown as CollectionDef<MailThread>;

export function mergeMailThread(server: MailThread, client: MailThread): MailThread {
  const clientById = new Map(client.messages.map((m) => [m.id, m]));
  const serverIds = new Set(server.messages.map((m) => m.id));
  const unseen = server.messages.filter((m) => !clientById.has(m.id));

  const strip = (m: MailMessage): MailMessage => {
    const { status: _status, statusNote: _note, ...rest } = m;
    void _status;
    void _note;
    return rest;
  };
  const messages: MailMessage[] = [
    ...server.messages.map((m) => {
      const mine = clientById.get(m.id);
      if (!mine) return m;
      return { ...strip(mine), ...(m.status ? { status: m.status } : {}), ...(m.statusNote ? { statusNote: m.statusNote } : {}) };
    }),
    // New messages the browser wrote; the server alone sets delivery states.
    ...client.messages.filter((m) => !serverIds.has(m.id)).map(strip),
  ].slice(-500);

  if (unseen.length === 0) return { ...client, messages };
  return {
    ...client,
    messages,
    folder: server.folder,
    senderBadge: server.senderBadge,
    excerpt: server.excerpt,
    time: server.time,
    unread: server.unread || client.unread,
    attachment: server.attachment ?? client.attachment,
  };
}

/** Merges incoming thread edits with the stored threads; locks those rows for the transaction. */
export async function mergeMailUpserts(db: Db, companyId: string, items: MailThread[]): Promise<MailThread[]> {
  if (items.length === 0) return items;
  const ids = items.map((t) => t.id);
  const rows = await db`
    select * from mail_threads where company_id = ${companyId} and id = any(${ids}) for update
  `;
  const stored = new Map(rows.map((r) => [String(r.id), mailDef.fromRow(r)]));
  return items.map((t) => {
    const server = stored.get(t.id);
    return server ? mergeMailThread(server, t) : t;
  });
}
