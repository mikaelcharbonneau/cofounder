/**
 * What a founder's own agent can do through the MCP server and the REST API.
 *
 * The operations are the built-in agent's tools (src/server/agent/tools.ts),
 * unchanged, plus three read-only lookups an outside agent needs because it
 * does not get the workspace summary in its prompt. Anything that would leave
 * the workspace (send an email, publish a post, launch ads, buy a domain) still
 * only prepares a draft and an approval card; approvals are resolved by a
 * person in the dashboard and never through the API.
 */
import { z } from "zod";
import type { AgentToolCall, ApprovalCard } from "../../lib/types";
import { clockLabel } from "../../lib/time";
import { COLLECTIONS } from "../collections";
import type { Sql } from "../db";
import { companyFields, monthAgentSpendCents } from "../workspace";
import {
  AGENT_TOOLS,
  LISTABLE,
  getItem,
  newId,
  runTool,
  toToolSchema,
  type ToolContext,
  type ToolOutcome,
} from "../agent/tools";
import { hasScope, type ApiPrincipal, type Scope } from "./credentials";
import { BRAND } from "../../lib/brand";

export interface OperationAnnotations {
  title: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface Operation {
  name: string;
  title: string;
  description: string;
  scope: Scope;
  /** True when the operation prepares something a person must approve. */
  needsApproval: boolean;
  input: z.ZodType;
  annotations: OperationAnnotations;
  run: (ctx: ToolContext, input: unknown, principal: ApiPrincipal) => Promise<ToolOutcome>;
}

type JsonSchema = Record<string, unknown> & { properties?: Record<string, unknown>; required?: string[] };

// ---------------------------------------------------------------------------
// The agent's own tools
// ---------------------------------------------------------------------------

interface AgentToolMeta {
  title: string;
  scope: Scope;
  needsApproval?: boolean;
  destructive?: boolean;
  idempotent?: boolean;
}

const AGENT_TOOL_META: Record<string, AgentToolMeta> = {
  list_records: { title: "List records", scope: "read", idempotent: true },
  read_file: { title: "Read a file", scope: "read", idempotent: true },
  create_task: { title: "Create a task", scope: "write" },
  update_task: { title: "Update a task", scope: "write", destructive: true, idempotent: true },
  save_contact: { title: "Save a contact", scope: "write", destructive: true },
  write_file: { title: "Write a document", scope: "write", destructive: true },
  schedule_meeting: { title: "Schedule a meeting", scope: "write" },
  save_milestone: { title: "Save a roadmap milestone", scope: "write", destructive: true },
  update_company_goal: { title: "Update the company goal", scope: "write", destructive: true, idempotent: true },
  draft_email: { title: "Draft an email for approval", scope: "write", needsApproval: true },
  draft_social_post: { title: "Draft a social post for approval", scope: "write", needsApproval: true },
  propose_ad_campaign: { title: "Propose an ad campaign for approval", scope: "write", needsApproval: true },
  propose_domain: { title: "Propose a domain purchase for approval", scope: "write", needsApproval: true },
  // Mail tools (phase 2); listed here so they are described well once they exist.
  read_mail_thread: { title: "Read an email thread", scope: "read", idempotent: true },
  draft_reply: { title: "Draft an email reply for approval", scope: "write", needsApproval: true },
};

/**
 * A tool added to the agent without an entry above still works from outside:
 * it is treated as a write (so read-only credentials can't call it) that may
 * overwrite records, and it shows an approval badge when it prepares one.
 */
function defaultMeta(name: string): AgentToolMeta {
  const words = name.replace(/_/g, " ").trim();
  return {
    title: words.charAt(0).toUpperCase() + words.slice(1),
    scope: "write",
    destructive: true,
    needsApproval: /^(draft|propose)_/.test(name),
  };
}

function annotations(meta: AgentToolMeta): OperationAnnotations {
  return {
    title: meta.title,
    readOnlyHint: meta.scope === "read",
    destructiveHint: Boolean(meta.destructive),
    idempotentHint: Boolean(meta.idempotent || meta.scope === "read"),
    // Nothing reaches the outside world without a person's approval.
    openWorldHint: false,
  };
}

const agentOperations: Operation[] = AGENT_TOOLS.map((tool) => {
  const meta = AGENT_TOOL_META[tool.name] ?? defaultMeta(tool.name);
  return {
    name: tool.name,
    title: meta.title,
    description: tool.description,
    scope: meta.scope,
    needsApproval: Boolean(meta.needsApproval),
    input: tool.input as z.ZodType,
    annotations: annotations(meta),
    run: (ctx, input) => runTool(ctx, tool.name, input),
  };
});

// ---------------------------------------------------------------------------
// Lookups for outside agents
// ---------------------------------------------------------------------------

function fail(message: string): ToolOutcome {
  return { result: { error: message }, isError: true };
}

function validated<S extends z.ZodType>(
  schema: S,
  name: string,
  run: (ctx: ToolContext, input: z.infer<S>, principal: ApiPrincipal) => Promise<ToolOutcome>
) {
  return async (ctx: ToolContext, input: unknown, principal: ApiPrincipal): Promise<ToolOutcome> => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return fail(`Invalid input for ${name}: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
    }
    return run(ctx, parsed.data, principal);
  };
}

type ApprovalRow = Record<string, unknown>;
function approvalSummary(r: ApprovalRow) {
  return {
    id: String(r.id),
    kind: String(r.kind),
    title: String(r.title),
    description: String(r.description ?? ""),
    app: String(r.app),
    status: String(r.status),
    createdAt: new Date(r.created_at as string).toISOString(),
    resolvedAt: r.resolved_at ? new Date(r.resolved_at as string).toISOString() : null,
  };
}

const LISTABLE_APPS = Object.keys(LISTABLE) as [keyof typeof LISTABLE, ...(keyof typeof LISTABLE)[]];

export async function countRecords(db: Sql, companyId: string): Promise<Record<keyof typeof LISTABLE, number>> {
  const counts = await Promise.all(
    LISTABLE_APPS.map(async (app) => {
      const { table } = COLLECTIONS[LISTABLE[app]];
      const [row] = await db`select count(*)::int as n from ${db(table)} where company_id = ${companyId}`;
      return [app, Number(row.n)] as const;
    })
  );
  return Object.fromEntries(counts) as Record<keyof typeof LISTABLE, number>;
}

const getCompanyInput = z.strictObject({});
const getCompany: Operation = {
  name: "get_company",
  title: "Get the company overview",
  description:
    "Start here. Returns the company (name, domain, what it does, goal and progress, the one-line status on Home), its plan, credit and this month's spending, how many records each app holds, and the steps waiting for the founder's approval. Also says who this connection acts as and what it may do.",
  scope: "read",
  needsApproval: false,
  input: getCompanyInput,
  annotations: { title: "Get the company overview", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  run: validated(getCompanyInput, "get_company", async (ctx, _input, principal) => {
    const [row] = await ctx.db`select * from companies where id = ${ctx.companyId}`;
    if (!row) return fail("The company no longer exists.");
    const agentSpend = await monthAgentSpendCents(ctx.db, ctx.companyId);
    const c = companyFields(row, agentSpend);
    const [counts, pending] = await Promise.all([
      countRecords(ctx.db, ctx.companyId),
      ctx.db`
        select * from approvals where company_id = ${ctx.companyId} and status = 'pending'
        order by created_at desc limit 20
      `,
    ]);
    const spent = c.monthlySpend.agentsCents + c.monthlySpend.toolsCents + c.monthlySpend.hostingCents;
    return {
      result: {
        company: {
          id: c.id,
          slug: c.slug,
          name: c.name,
          domain: c.domain,
          tagline: c.tagline,
          founder: { name: c.founderName, email: c.founderEmail },
          goal: { title: c.goalTitle, current: c.goalCurrent, target: c.goalTarget, unit: c.goalUnit, deadline: c.goalDeadline },
          statusSummary: c.statusSummary,
          plan: c.plan,
        },
        wallet: {
          creditsCents: c.creditsCents,
          monthlyBudgetCents: c.monthlyBudgetCents,
          spentThisMonthCents: { ...c.monthlySpend, total: Math.round(spent * 100) / 100 },
        },
        counts,
        pendingApprovals: pending.map(approvalSummary),
        connection: {
          actsAs: { name: principal.userName, email: principal.userEmail },
          via: principal.credential.kind === "api_key" ? `API key “${principal.credential.name}”` : principal.credential.name,
          access: principal.scopes,
          timeZone: principal.timeZone,
          note: `Sending, publishing, launching ads and buying domains only create approval cards; the founder approves them in the ${BRAND.name} dashboard.`,
        },
      },
    };
  }),
};

const getRecordInput = z.strictObject({
  app: z.enum(LISTABLE_APPS),
  id: z.string().describe("The record's id, as list_records returns it (for the roadmap, the milestone key)."),
});
const getRecord: Operation = {
  name: "get_record",
  title: "Get one record",
  description:
    "Fetch one record in full by app and id: a whole mail thread or conversation, a contact with its activity, a task, a meeting, a file with its contents, and so on.",
  scope: "read",
  needsApproval: false,
  input: getRecordInput,
  annotations: { title: "Get one record", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  run: validated(getRecordInput, "get_record", async (ctx, input) => {
    const item = await getItem<Record<string, unknown>>(ctx.db, ctx.companyId, LISTABLE[input.app], input.id);
    if (!item) return fail(`No ${input.app} record with id ${input.id}. Use list_records to find it.`);
    return { result: { app: input.app, item } };
  }),
};

const listApprovalsInput = z.strictObject({
  status: z
    .enum(["pending", "approved", "dismissed", "all"])
    .nullable()
    .describe("Which approvals to list. Null means pending."),
  limit: z.number().nullable().describe("How many to return, 1-100. Null means 25."),
});
const listApprovals: Operation = {
  name: "list_approvals",
  title: "List approval cards",
  description:
    `List the steps waiting for (or decided by) the founder: emails to send, posts to publish, ad campaigns to launch and domains to buy. Only a person can approve or decline them, in the ${BRAND.name} dashboard; use this to check whether something you drafted went out.`,
  scope: "read",
  needsApproval: false,
  input: listApprovalsInput,
  annotations: { title: "List approval cards", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  run: validated(listApprovalsInput, "list_approvals", async (ctx, input) => {
    const status = input.status ?? "pending";
    const limit = Math.min(Math.max(Math.round(input.limit ?? 25), 1), 100);
    const rows =
      status === "all"
        ? await ctx.db`select * from approvals where company_id = ${ctx.companyId} order by created_at desc limit ${limit}`
        : await ctx.db`
            select * from approvals where company_id = ${ctx.companyId} and status = ${status}
            order by created_at desc limit ${limit}
          `;
    return { result: { status, items: rows.map(approvalSummary) } };
  }),
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

/** Every operation, in a fixed order (lookups first), so clients can cache the list. */
export const OPERATIONS: Operation[] = [getCompany, getRecord, listApprovals, ...agentOperations];
const BY_NAME = new Map(OPERATIONS.map((op) => [op.name, op]));

export function getOperation(name: string): Operation | undefined {
  return BY_NAME.get(name);
}

export function operationsFor(scopes: readonly Scope[]): Operation[] {
  return OPERATIONS.filter((op) => scopes.includes(op.scope));
}

/** For the Developer page. */
export function operationCatalog() {
  return OPERATIONS.map((op) => ({
    name: op.name,
    title: op.title,
    description: op.description,
    scope: op.scope,
    needsApproval: op.needsApproval,
  }));
}

function objectShape(schema: z.ZodType): Record<string, z.ZodType> | null {
  const shape = (schema as unknown as { shape?: Record<string, z.ZodType> }).shape;
  return shape && typeof shape === "object" ? shape : null;
}

const acceptsNull = (schema: z.ZodType) => schema.safeParse(null).success;

/**
 * JSON Schema for outside callers: the agent's strict schema, except that
 * fields which accept null may be left out (they default to null).
 */
export function externalInputSchema(op: Operation): JsonSchema {
  const schema = toToolSchema(op.input) as JsonSchema;
  const shape = objectShape(op.input);
  if (shape && Array.isArray(schema.required)) {
    const required = schema.required.filter((key) => !(shape[key] && acceptsNull(shape[key])));
    if (required.length) schema.required = required;
    else delete schema.required;
  }
  return schema;
}

/** Missing nullable fields become null, so callers can leave out what they don't need. */
export function withNullDefaults(op: Operation, args: Record<string, unknown>): Record<string, unknown> {
  const shape = objectShape(op.input);
  if (!shape) return args;
  const out = { ...args };
  for (const [key, field] of Object.entries(shape)) {
    if (!(key in out) && acceptsNull(field)) out[key] = null;
  }
  return out;
}

export type OperationResult =
  | { ok: true; result: unknown; card?: AgentToolCall; approval?: ApprovalCard }
  | {
      ok: false;
      code: "unknown_operation" | "insufficient_scope" | "invalid_arguments" | "tool_error";
      error: string;
      result?: unknown;
    };

/** How the founder sees who did something: "Claude Code (API key “laptop”)", "ChatGPT"… */
export function actorLabel(principal: ApiPrincipal, clientName?: string | null) {
  const via =
    principal.credential.kind === "api_key" ? `API key “${principal.credential.name}”` : principal.credential.name;
  const client = clientName?.trim();
  return client && client.toLowerCase() !== via.toLowerCase() ? `${client} (${via})` : via;
}

/**
 * Run one operation for a credential. Write operations need the "write" scope.
 * When the operation prepares an approval, an assistant chat turn carrying the
 * card is added so the founder can approve or decline it in the chat.
 */
export async function callOperation(
  sql: Sql,
  principal: ApiPrincipal,
  name: string,
  args: unknown,
  opts: { surface: "mcp" | "rest"; clientName?: string | null; now?: Date }
): Promise<OperationResult> {
  const op = getOperation(name);
  if (!op) return { ok: false, code: "unknown_operation", error: `There is no tool called ${name}.` };
  if (!hasScope(principal, op.scope)) {
    return {
      ok: false,
      code: "insufficient_scope",
      error: `${name} changes the workspace, and this ${principal.credential.kind === "api_key" ? "API key" : "connection"} is read-only. Ask the founder for a read-and-write key or to reconnect with write access.`,
    };
  }
  if (args !== undefined && args !== null && (typeof args !== "object" || Array.isArray(args))) {
    return { ok: false, code: "invalid_arguments", error: "Arguments must be a JSON object." };
  }
  const input = withNullDefaults(op, (args ?? {}) as Record<string, unknown>);

  const [company] = await sql`
    select name, domain, founder_email, goal_title from companies where id = ${principal.companyId}
  `;
  if (!company) return { ok: false, code: "tool_error", error: "The company no longer exists." };
  const now = opts.now ?? new Date();
  const ctx: ToolContext = {
    db: sql,
    companyId: principal.companyId,
    userId: principal.userId,
    turnId: newId("a"),
    timeZone: principal.timeZone,
    now,
    company: {
      name: String(company.name),
      domain: String(company.domain ?? ""),
      founderEmail: String(company.founder_email ?? ""),
      goalTitle: String(company.goal_title ?? ""),
    },
  };

  let outcome: ToolOutcome;
  try {
    outcome = await op.run(ctx, input, principal);
  } catch (error) {
    console.error(`[api] operation ${name} failed`, error);
    return { ok: false, code: "tool_error", error: `${name} failed on our side. Nothing was changed by the failed step.` };
  }
  if (outcome.isError) {
    const message =
      outcome.result && typeof outcome.result === "object" && "error" in outcome.result
        ? String((outcome.result as { error: unknown }).error)
        : `${name} failed.`;
    return {
      ok: false,
      code: message.startsWith(`Invalid input for ${name}`) ? "invalid_arguments" : "tool_error",
      error: message,
      result: outcome.result,
    };
  }

  if (outcome.approval) {
    const who = actorLabel(principal, opts.clientName);
    const text = `${who} prepared this ${opts.surface === "mcp" ? "over MCP" : "through the API"}. Nothing goes out until you approve it.`;
    const cards = outcome.card ? [outcome.card] : [];
    await sql`
      insert into chat_turns (company_id, id, role, timestamp_label, text, tool_calls, user_id)
      values (
        ${principal.companyId}, ${ctx.turnId}, 'assistant', ${clockLabel(now, principal.timeZone)}, ${text},
        ${cards.length ? sql.json(cards as unknown as Parameters<Sql["json"]>[0]) : null}, ${principal.userId}
      )
    `;
  }

  return { ok: true, result: outcome.result, card: outcome.card, approval: outcome.approval };
}

/** The payload an outside caller gets back: the tool's result, plus where an approval stands. */
export function resultPayload(outcome: Extract<OperationResult, { ok: true }>): Record<string, unknown> {
  const base: Record<string, unknown> =
    outcome.result && typeof outcome.result === "object" && !Array.isArray(outcome.result)
      ? { ...(outcome.result as Record<string, unknown>) }
      : { result: outcome.result };
  if (outcome.approval) {
    base.approval = {
      id: outcome.approval.id,
      title: outcome.approval.title,
      status: outcome.approval.status,
      note: `Waiting for the founder to approve it in the ${BRAND.name} dashboard. Check with list_approvals.`,
    };
  }
  return base;
}
