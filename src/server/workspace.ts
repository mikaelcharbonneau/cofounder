/**
 * Reading and writing company workspaces in Postgres.
 *
 * Every exported function that takes a companyId expects the caller to have
 * checked membership first (see requireMember in access.ts).
 */
import type {
  ApprovalCard,
  AppViewId,
  ChatTurn,
  CompanyWorkspace,
  MailThread,
  RoadmapMilestone,
} from "../lib/types";
import {
  COLLECTION_KEYS,
  type CollectionKey,
  type CreateCompanyInput,
  type WorkspacePatch,
} from "../lib/schemas";
import { SEED_COMPANIES } from "../lib/seed-data";
import { PLANS } from "../lib/plans";
import { COLLECTIONS, JSON_COLUMNS, type CollectionDef } from "./collections";
import type { Db, Sql } from "./db";
import { HttpError } from "./errors";
import { billingMode } from "./billing/config";
import { mailboxInfo } from "./mail/mailbox";
import { mergeMailUpserts } from "./mail/merge";

type Row = Record<string, unknown>;

export interface SessionUserLike {
  id: string;
  email: string;
  name: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string) => UUID_RE.test(value);

function def(key: CollectionKey) {
  return COLLECTIONS[key] as unknown as CollectionDef<unknown>;
}

function withJson(db: Db, row: Row): Row {
  const out: Row = {};
  for (const [col, value] of Object.entries(row)) {
    out[col] =
      JSON_COLUMNS.has(col) && value !== null && value !== undefined
        ? db.json(value as Parameters<Db["json"]>[0])
        : value;
  }
  return out;
}

/**
 * Insert or update items of one collection. New rows get `sortAt` (or now());
 * existing rows keep their position.
 */
export async function upsertCollectionItems(
  db: Db,
  companyId: string,
  key: CollectionKey,
  items: unknown[],
  sortAt?: (index: number) => Date
) {
  if (items.length === 0) return;
  const { table, toRow } = def(key);
  const mapped = items.map((item, i) => ({
    company_id: companyId,
    ...withJson(db, toRow(item)),
    sort_at: sortAt ? sortAt(i) : new Date(),
  }));
  // One statement cannot update the same row twice: the last copy of an id wins.
  const rows = [...new Map(mapped.map((row) => [String((row as Row).id), row])).values()];
  const columns = Object.keys(rows[0]);
  const updatable = columns.filter((c) => c !== "company_id" && c !== "id" && c !== "sort_at");
  const setClause = updatable.map((c) => `"${c}" = excluded."${c}"`).join(", ");
  await db`
    insert into ${db(table)} ${db(rows, columns)}
    on conflict (company_id, id) do update
    set ${db.unsafe(setClause)}, updated_at = now()
  `;
}

export async function removeCollectionItems(
  db: Db,
  companyId: string,
  key: CollectionKey,
  ids: string[]
) {
  if (ids.length === 0) return;
  await db`delete from ${db(def(key).table)} where company_id = ${companyId} and id = any(${ids})`;
}

export async function loadCollection<T>(db: Db, companyId: string, key: CollectionKey): Promise<T[]> {
  const { table, order, fromRow } = def(key);
  const rows =
    order === "newest"
      ? await db`select * from ${db(table)} where company_id = ${companyId} order by sort_at desc, created_at desc`
      : await db`select * from ${db(table)} where company_id = ${companyId} order by sort_at asc, created_at asc`;
  return rows.map((r) => fromRow(r) as T);
}

function approvalFromRow(r: Row): ApprovalCard {
  return {
    id: String(r.id),
    kind: r.kind as ApprovalCard["kind"],
    title: String(r.title),
    description: String(r.description ?? ""),
    status: r.status as ApprovalCard["status"],
    app: r.app as AppViewId,
  };
}

const CHAT_HISTORY_LIMIT = 120;

export async function loadChat(db: Db, companyId: string, limit = CHAT_HISTORY_LIMIT): Promise<ChatTurn[]> {
  const rows = await db`
    select * from (
      select * from chat_turns where company_id = ${companyId}
      order by sort_at desc limit ${limit}
    ) recent order by sort_at asc
  `;
  const turnIds = rows.map((r) => String(r.id));
  const approvals = turnIds.length
    ? await db`select * from approvals where company_id = ${companyId} and turn_id = any(${turnIds}) order by created_at`
    : [];
  const byTurn = new Map<string, ApprovalCard[]>();
  for (const a of approvals) {
    const list = byTurn.get(String(a.turn_id)) ?? [];
    list.push(approvalFromRow(a));
    byTurn.set(String(a.turn_id), list);
  }
  return rows.map((r) => {
    const turn: ChatTurn = {
      id: String(r.id),
      role: r.role as ChatTurn["role"],
      timestamp: String(r.timestamp_label ?? ""),
      text: String(r.text ?? ""),
    };
    if (r.explanation) turn.explanation = String(r.explanation);
    if (r.tool_calls) turn.toolCalls = r.tool_calls as ChatTurn["toolCalls"];
    if (r.proof_summary) turn.proofSummary = String(r.proof_summary);
    const turnApprovals = byTurn.get(turn.id);
    if (turnApprovals) turn.approvals = turnApprovals;
    return turn;
  });
}

export async function monthAgentSpendCents(db: Db, companyId: string): Promise<number> {
  const [row] = await db`
    select coalesce(sum(cost_cents), 0) as total from agent_runs
    where company_id = ${companyId} and created_at >= date_trunc('month', now())
  `;
  return Number(row.total);
}

export function companyFields(r: Row, agentSpendCents: number) {
  const spend = (r.monthly_spend ?? {}) as Partial<CompanyWorkspace["monthlySpend"]>;
  return {
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name),
    domain: String(r.domain ?? ""),
    tagline: String(r.tagline ?? ""),
    founderName: String(r.founder_name ?? ""),
    founderEmail: String(r.founder_email ?? ""),
    goalTitle: String(r.goal_title ?? ""),
    goalCurrent: Number(r.goal_current ?? 0),
    goalTarget: Number(r.goal_target ?? 0),
    goalUnit: String(r.goal_unit ?? ""),
    goalDeadline: String(r.goal_deadline ?? ""),
    statusSummary: String(r.status_summary ?? ""),
    plan: r.plan as CompanyWorkspace["plan"],
    creditsCents: Number(r.credits_cents ?? 0),
    monthlyBudgetCents: Number(r.monthly_budget_cents ?? 0),
    monthlySpend: {
      agentsCents: Math.round(agentSpendCents * 100) / 100,
      toolsCents: Number(spend.toolsCents ?? 0),
      hostingCents: Number(spend.hostingCents ?? 0),
    },
    autoTopUp: (r.auto_top_up ?? {
      enabled: false,
      thresholdCents: 1000,
      amountCents: 2500,
    }) as CompanyWorkspace["autoTopUp"],
    metrics: { ...EMPTY_METRICS, ...((r.metrics ?? {}) as Partial<CompanyWorkspace["metrics"]>) },
  };
}

export const EMPTY_METRICS: CompanyWorkspace["metrics"] = {
  revenue7d: [0, 0, 0, 0, 0, 0, 0],
  revenuePrev7dTotal: 0,
  visitors7d: Array.from({ length: 7 }, () => [0, 0, 0]),
  visitorsPrev7dTotal: 0,
  units30d: Array.from({ length: 30 }, () => 0),
  unitsPrev30dTotal: 0,
  sources: [],
};

export async function loadWorkspace(db: Db, companyId: string): Promise<CompanyWorkspace> {
  const [row] = await db`select * from companies where id = ${companyId}`;
  if (!row) throw new HttpError(404, "Company not found.");
  const [spend, chat, mailbox, ...lists] = await Promise.all([
    monthAgentSpendCents(db, companyId),
    loadChat(db, companyId),
    mailboxInfo(db, companyId),
    ...COLLECTION_KEYS.map((key) => loadCollection(db, companyId, key)),
  ]);
  const collections = Object.fromEntries(COLLECTION_KEYS.map((key, i) => [key, lists[i]]));
  return {
    ...companyFields(row, spend as number),
    ...(collections as Pick<CompanyWorkspace, CollectionKey>),
    chat: chat as ChatTurn[],
    mailbox: mailbox as CompanyWorkspace["mailbox"],
  };
}

export async function listCompanyIdsForUser(db: Db, userId: string): Promise<string[]> {
  const rows = await db`
    select c.id from companies c
    join company_members m on m.company_id = c.id
    where m.user_id = ${userId}
    order by c.created_at desc
  `;
  return rows.map((r) => String(r.id));
}

export async function loadWorkspacesForUser(db: Db, userId: string): Promise<CompanyWorkspace[]> {
  const ids = await listCompanyIdsForUser(db, userId);
  return Promise.all(ids.map((id) => loadWorkspace(db, id)));
}

const COMPANY_COLUMNS: Record<string, string> = {
  name: "name",
  domain: "domain",
  tagline: "tagline",
  founderName: "founder_name",
  founderEmail: "founder_email",
  goalTitle: "goal_title",
  goalCurrent: "goal_current",
  goalTarget: "goal_target",
  goalUnit: "goal_unit",
  goalDeadline: "goal_deadline",
  statusSummary: "status_summary",
  monthlyBudgetCents: "monthly_budget_cents",
  autoTopUp: "auto_top_up",
};

export async function updateCompanyFields(
  db: Db,
  companyId: string,
  fields: NonNullable<WorkspacePatch["company"]>
) {
  const row: Row = {};
  for (const [field, value] of Object.entries(fields)) {
    const column = COMPANY_COLUMNS[field];
    if (column && value !== undefined) row[column] = value;
  }
  if (Object.keys(row).length === 0) return;
  const values = withJson(db, row);
  await db`update companies set ${db(values, Object.keys(values))}, updated_at = now() where id = ${companyId}`;
}

/** Apply a member's edit. Runs in one transaction. */
export async function applyWorkspacePatch(db: Db, companyId: string, patch: WorkspacePatch) {
  const run = async (tx: Db) => {
    if (patch.company) await updateCompanyFields(tx, companyId, patch.company);
    for (const key of COLLECTION_KEYS) {
      const change = patch.collections?.[key];
      if (!change) continue;
      await removeCollectionItems(tx, companyId, key, change.remove);
      // Mail can change on the server meanwhile (received mail, delivery states).
      const upsert = key === "mail" ? await mergeMailUpserts(tx, companyId, change.upsert as MailThread[]) : change.upsert;
      await upsertCollectionItems(tx, companyId, key, upsert);
    }
  };
  if ("begin" in db) await (db as Sql).begin((tx) => run(tx));
  else await run(db);
}

// ---------------------------------------------------------------------------
// Creating companies
// ---------------------------------------------------------------------------

export function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return base || "company";
}

async function uniqueSlug(db: Db, name: string): Promise<string> {
  const base = slugify(name);
  const rows = await db`select slug from companies where slug = ${base} or slug like ${base + "-%"}`;
  const taken = new Set(rows.map((r) => String(r.slug)));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

async function insertCompanyRow(
  db: Db,
  user: SessionUserLike,
  values: Row
): Promise<string> {
  // Creators of same-named companies take turns (until their transaction
  // ends), so each one sees the slugs the others took.
  await db`select pg_advisory_xact_lock(hashtext(${"company-slug:" + slugify(String(values.name))}))`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const slug = await uniqueSlug(db, String(values.name));
    const row = withJson(db, { ...values, slug, created_by: user.id });
    const inserted = await db`
      insert into companies ${db(row, Object.keys(row))}
      on conflict (slug) do nothing
      returning id
    `;
    if (inserted.length > 0) {
      const id = String(inserted[0].id);
      await db`insert into company_members (company_id, user_id, role) values (${id}, ${user.id}, 'owner')`;
      return id;
    }
  }
  throw new HttpError(409, "Could not pick a unique address for this company. Try another name.");
}

/** Free starting credit exists only with simulated billing; with Stripe the plan's credit comes from its paid invoice. */
async function grantCredit(db: Db, companyId: string, cents: number, note: string, userId: string) {
  if (billingMode() !== "simulated") return;
  await db`update companies set credits_cents = credits_cents + ${cents} where id = ${companyId}`;
  await db`
    insert into wallet_transactions (company_id, kind, amount_cents, note, created_by)
    values (${companyId}, 'plan_credit', ${cents}, ${note}, ${userId})
  `;
}

export function starterRoadmap(input: CreateCompanyInput): RoadmapMilestone[] {
  return [
    {
      key: "idea",
      stage: "Idea stage",
      title: "Idea and goal defined",
      roleLabel: "User task",
      status: "done",
      app: "files",
      detail: input.tagline || input.name,
    },
    {
      key: "brief",
      stage: "Initial stage",
      title: "Company brief and first-week plan",
      roleLabel: "Agent task",
      status: "active",
      app: "files",
      detail: "Write the brief in Files and turn it into tasks.",
    },
    {
      key: "identity",
      stage: "Identity stage",
      title: input.domain ? `Connect ${input.domain} and a mailbox` : "Pick a domain and set up a mailbox",
      roleLabel: "Agent requires approval",
      status: "pending",
      app: "domains",
      detail: "Domain purchases and DNS changes wait for your approval.",
    },
    {
      key: "customers",
      stage: "Growth stage",
      title: input.goalTitle || "Find the first customers",
      roleLabel: "Agent task",
      status: "pending",
      app: "contacts",
      detail: "Build a prospect list in Contacts and draft outreach for approval.",
    },
  ];
}

export async function createCompany(
  db: Db,
  user: SessionUserLike,
  input: CreateCompanyInput,
  now = new Date()
): Promise<string> {
  const plan = PLANS[input.plan];
  const run = async (tx: Db) => {
    const id = await insertCompanyRow(tx, user, {
      name: input.name,
      domain: input.domain,
      tagline: input.tagline,
      founder_name: user.name,
      founder_email: user.email,
      goal_title: input.goalTitle,
      goal_current: 0,
      goal_target: input.goalTarget,
      goal_unit: "customers",
      goal_deadline: "",
      status_summary: "getting set up: writing the company brief and the first-week plan.",
      plan: input.plan,
      monthly_budget_cents: plan.defaultMonthlyBudgetCents,
      monthly_spend: { agentsCents: 0, toolsCents: 0, hostingCents: 0 },
      auto_top_up: { enabled: false, thresholdCents: 500, amountCents: 2500 },
      metrics: EMPTY_METRICS,
    });
    await grantCredit(tx, id, plan.includedCreditCents, `${input.plan} plan credit (simulated billing)`, user.id);

    const oldest = (i: number) => new Date(now.getTime() + i);
    await upsertCollectionItems(tx, id, "roadmap", starterRoadmap(input), oldest);
    await upsertCollectionItems(tx, id, "files", [
      {
        id: "company-brief",
        name: "company-brief.md",
        folder: "Company",
        kind: "document",
        updatedAt: "Just now",
        body: [
          `# ${input.name}`,
          "",
          input.tagline || "_What the company does goes here._",
          "",
          "## Goal",
          input.goalTitle || "_Not set yet._",
          "",
          "## Domain",
          input.domain || "_None yet._",
        ].join("\n"),
      },
    ]);
    await tx`
      insert into chat_turns (company_id, id, role, timestamp_label, text)
      values (${id}, ${"welcome"}, 'assistant', 'Just now', ${welcomeText(input)})
    `;
    return id;
  };
  return "begin" in db ? (db as Sql).begin((tx) => run(tx)) : run(db);
}

function welcomeText(input: CreateCompanyInput) {
  return [
    `${input.name} is set up. I saved what you told me in Files › company-brief.md and laid out a starter roadmap.`,
    "Ask me to write documents, plan tasks, build a contact list, draft emails and social posts, or book meetings.",
    "Anything that sends, publishes or spends money waits for your approval first.",
  ].join(" ");
}

/** Copy the Hoverboard demo into a new company owned by this user. */
export async function createDemoCompany(db: Db, user: SessionUserLike, now = new Date()): Promise<string> {
  const seed = structuredClone(SEED_COMPANIES[0]);
  const run = async (tx: Db) => {
    const id = await insertCompanyRow(tx, user, {
      name: seed.name,
      domain: seed.domain,
      tagline: seed.tagline,
      founder_name: seed.founderName,
      founder_email: seed.founderEmail,
      goal_title: seed.goalTitle,
      goal_current: seed.goalCurrent,
      goal_target: seed.goalTarget,
      goal_unit: seed.goalUnit,
      goal_deadline: seed.goalDeadline,
      status_summary: seed.statusSummary,
      plan: seed.plan,
      monthly_budget_cents: PLANS[seed.plan].defaultMonthlyBudgetCents,
      monthly_spend: { agentsCents: 0, toolsCents: seed.monthlySpend.toolsCents, hostingCents: seed.monthlySpend.hostingCents },
      auto_top_up: seed.autoTopUp,
      metrics: seed.metrics,
      is_demo: true,
    });
    await grantCredit(tx, id, PLANS.Starter.includedCreditCents, "Demo company credit (simulated billing)", user.id);

    for (const key of COLLECTION_KEYS) {
      const items = seed[key] as unknown[];
      const order = def(key).order;
      const sortAt =
        order === "newest"
          ? (i: number) => new Date(now.getTime() - i * 1000)
          : (i: number) => new Date(now.getTime() + i * 1000);
      await upsertCollectionItems(tx, id, key, items, sortAt);
    }

    let i = 0;
    for (const turn of seed.chat) {
      const sortAt = new Date(now.getTime() - (seed.chat.length - i) * 1000);
      i++;
      await tx`
        insert into chat_turns (company_id, id, role, timestamp_label, text, explanation, tool_calls, proof_summary, sort_at)
        values (
          ${id}, ${turn.id}, ${turn.role}, ${turn.timestamp}, ${turn.text}, ${turn.explanation ?? null},
          ${turn.toolCalls ? tx.json(turn.toolCalls as unknown as Parameters<Db["json"]>[0]) : null},
          ${turn.proofSummary ?? null}, ${sortAt}
        )
      `;
      for (const approval of turn.approvals ?? []) {
        await tx`
          insert into approvals (company_id, turn_id, kind, title, description, app, payload, status)
          values (
            ${id}, ${turn.id}, ${approval.kind}, ${approval.title}, ${approval.description}, ${approval.app},
            ${tx.json({ threadId: "draft" })}, ${approval.status}
          )
        `;
      }
    }
    return id;
  };
  return "begin" in db ? (db as Sql).begin((tx) => run(tx)) : run(db);
}
