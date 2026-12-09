/**
 * One agent run: the founder's message in, tool calls against the company's
 * records, one assistant turn out.
 *
 * This is a manual tool-use loop on the Messages API rather than the SDK's
 * tool runner, because each tool call is checked, logged as a card and may
 * create an approval card that a person resolves later.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { AgentToolCall, AppViewId, ApprovalCard, ChatTurn, CompanyWorkspace } from "../../lib/types";
import { clockLabel } from "../../lib/time";
import type { Sql } from "../db";
import { loadWorkspace } from "../workspace";
import { billingBlocker } from "../billing/accounts";
import { afterAgentUsage } from "../billing/auto-top-up";
import { SYSTEM_PROMPT, workspaceContext } from "./prompt";
import { emptyUsage, usageCostCents, type UsageTotals } from "./pricing";
import { newId, runTool, toolActivity, toolDefinitions, type ToolContext } from "./tools";
import { WorkloadIdentityError } from "@anthropic-ai/sdk/lib/credentials/types";
import { agentAuthMode, agentClient } from "./client";

type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type BetaContentBlock = Anthropic.Beta.Messages.BetaContentBlock;

export type AgentEvent =
  | { type: "activity"; text: string }
  | { type: "done"; company: CompanyWorkspace; openApp: AppViewId | null; error?: string };

export interface RunAgentOptions {
  sql: Sql;
  companyId: string;
  user: { id: string; name: string };
  prompt: string;
  timeZone: string;
  client?: Anthropic;
  model?: string;
  now?: () => Date;
}

const MAX_ITERATIONS = 12;
const DEADLINE_MS = 240_000;
const HISTORY_TURNS = 16;

export function agentModel() {
  return process.env.COFOUNDER_AGENT_MODEL || "claude-opus-5-5";
}

function agentEffort(): "low" | "medium" | "high" | "xhigh" | "max" {
  const value = process.env.COFOUNDER_AGENT_EFFORT;
  return value === "low" || value === "high" || value === "xhigh" || value === "max" ? value : "medium";
}

/** True when the server has a way to sign in to Claude (API key or federation). */
export function agentConfigured() {
  return agentAuthMode() !== "none";
}

/** Earlier chat as plain text; tool cards become a one-line summary. */
export function historyMessages(chat: ChatTurn[]): BetaMessageParam[] {
  const recent = chat.slice(-HISTORY_TURNS);
  while (recent.length && recent[0].role !== "user") recent.shift();
  return recent
    .map((turn): BetaMessageParam | null => {
      let text = turn.text.trim();
      if (turn.role === "assistant" && turn.toolCalls?.length) {
        text += `\n[Actions: ${turn.toolCalls.map((c) => `${c.title} (${c.subtitle})`).join("; ")}]`;
      }
      if (turn.role === "assistant" && turn.approvals?.length) {
        text += `\n[Approval cards: ${turn.approvals.map((a) => `${a.title} → ${a.status}`).join("; ")}]`;
      }
      return text ? { role: turn.role, content: text } : null;
    })
    .filter((m): m is BetaMessageParam => m !== null);
}

function addUsage(total: UsageTotals, usage: Anthropic.Beta.Messages.BetaUsage | undefined) {
  if (!usage) return;
  total.inputTokens += usage.input_tokens ?? 0;
  total.outputTokens += usage.output_tokens ?? 0;
  total.cacheReadTokens += usage.cache_read_input_tokens ?? 0;
  total.cacheWriteTokens += usage.cache_creation_input_tokens ?? 0;
  total.webSearches += usage.server_tool_use?.web_search_requests ?? 0;
}

function textOf(content: BetaContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

/** The identity-token exchange failed, or Vercel gave the function no token. */
function isSignInError(error: unknown) {
  return (
    error instanceof WorkloadIdentityError ||
    error instanceof Anthropic.CredentialsError ||
    (error instanceof Error && error.name === "VercelOidcTokenError")
  );
}

function describeError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) {
    return agentAuthMode() === "federation"
      ? "Claude didn't accept this deployment's sign-in. Check the federation rule in Claude Console › Workload identity."
      : "The agent's Anthropic API key was rejected. Check ANTHROPIC_API_KEY in the deployment settings.";
  }
  if (isSignInError(error)) {
    console.error("[agent] Claude sign-in failed:", (error as Error).message);
    return "I couldn't sign in to Claude with this deployment's identity. Check the federation settings (rule, organization and service account IDs) and Claude Console › Workload identity › history.";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Claude is rate-limiting requests right now. Try again in a minute.";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "I couldn't reach Claude. Try again in a moment.";
  }
  if (error instanceof Anthropic.APIError) {
    return `Claude returned an error (${error.status ?? "unknown"}). Try again, and tell me if it keeps happening.`;
  }
  return "Something went wrong while I was working. Try again.";
}

async function insertTurn(
  sql: Sql,
  companyId: string,
  turn: { id: string; role: "user" | "assistant"; text: string; timestamp: string; toolCalls?: AgentToolCall[]; userId?: string }
) {
  await sql`
    insert into chat_turns (company_id, id, role, timestamp_label, text, tool_calls, user_id)
    values (
      ${companyId}, ${turn.id}, ${turn.role}, ${turn.timestamp}, ${turn.text},
      ${turn.toolCalls?.length ? sql.json(turn.toolCalls as unknown as Parameters<Sql["json"]>[0]) : null},
      ${turn.userId ?? null}
    )
  `;
}

export async function* runAgent(opts: RunAgentOptions): AsyncGenerator<AgentEvent> {
  const { sql, companyId, user, timeZone } = opts;
  const now = opts.now ?? (() => new Date());
  const started = Date.now();
  const model = opts.model ?? agentModel();

  // A lease stamped with our own time, so finishing only ever clears our lease.
  const leaseAt = new Date();
  const leased = await sql`
    update companies set agent_run_started_at = ${leaseAt}
    where id = ${companyId}
      and (agent_run_started_at is null or agent_run_started_at < now() - interval '10 minutes')
    returning id
  `;
  if (leased.length === 0) {
    yield {
      type: "done",
      company: await loadWorkspace(sql, companyId),
      openApp: null,
      error: "I'm still working on the previous message. Give me a moment.",
    };
    return;
  }

  try {
    const before = await loadWorkspace(sql, companyId);
    const startedAt = now();
    await insertTurn(sql, companyId, {
      id: newId("u"),
      role: "user",
      text: opts.prompt,
      timestamp: clockLabel(startedAt, timeZone),
      userId: user.id,
    });

    const turnId = newId("a");
    const reply = async (text: string, toolCalls: AgentToolCall[] = []) =>
      insertTurn(sql, companyId, { id: turnId, role: "assistant", text, timestamp: clockLabel(now(), timeZone), toolCalls });

    const spent = before.monthlySpend.agentsCents + before.monthlySpend.toolsCents + before.monthlySpend.hostingCents;
    const planBlocker = await billingBlocker(sql, companyId);
    const blocker = !opts.client && !agentConfigured()
      ? "I'm not connected to Claude yet. Connect the deployment with Workload Identity Federation (or add ANTHROPIC_API_KEY), then send this again."
      : planBlocker
        ? planBlocker
        : before.creditsCents <= 0
        ? "You're out of agent credit. Add funds in Wallet and I'll pick this up."
        : spent >= before.monthlyBudgetCents
          ? "This month's spending budget is used up. Raise it in Wallet if you want me to keep going."
          : null;
    if (blocker) {
      await reply(blocker);
      yield { type: "done", company: await loadWorkspace(sql, companyId), openApp: null, error: blocker };
      return;
    }

    const client = opts.client ?? agentClient();
    const ctx: ToolContext = {
      db: sql,
      companyId,
      userId: user.id,
      turnId,
      timeZone,
      now: startedAt,
      company: {
        name: before.name,
        domain: before.domain,
        founderEmail: before.founderEmail,
        goalTitle: before.goalTitle,
      },
    };

    const messages: BetaMessageParam[] = [
      ...historyMessages(before.chat),
      {
        role: "user",
        content: `${workspaceContext(before, timeZone, startedAt)}\n\n${opts.prompt}`,
      },
    ];
    const tools: Anthropic.Beta.Messages.BetaToolUnion[] = [
      ...toolDefinitions(),
      { type: "web_search_20260318", name: "web_search", max_uses: 5 },
    ];

    const usage = emptyUsage();
    const cards: AgentToolCall[] = [];
    const approvals: ApprovalCard[] = [];
    let openApp: AppViewId | null = null;
    let finalText = "";
    let lastText = "";
    let stopReason: string | null = null;
    let iterations = 0;
    let runError: string | undefined;
    let servedBy = model;

    yield { type: "activity", text: "Reading the workspace…" };

    try {
      while (iterations < MAX_ITERATIONS) {
        iterations++;
        const response = await client.beta.messages.create({
          model,
          max_tokens: 16000,
          system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
          tools,
          messages,
          cache_control: { type: "ephemeral" },
          output_config: { effort: agentEffort() },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        });
        addUsage(usage, response.usage);
        servedBy = response.model || model;
        stopReason = response.stop_reason;
        const text = textOf(response.content);
        if (text) lastText = text;

        for (const block of response.content) {
          if (block.type === "server_tool_use" && block.name === "web_search") {
            const query = (block.input as { query?: string })?.query;
            yield { type: "activity", text: query ? `Searched the web for “${query}”` : "Searching the web…" };
          }
        }

        if (response.stop_reason === "pause_turn") {
          messages.push({ role: "assistant", content: response.content as unknown as Anthropic.Beta.Messages.BetaContentBlockParam[] });
          continue;
        }
        if (response.stop_reason === "refusal") {
          finalText = text || "I can't help with that request.";
          break;
        }
        const toolUses = response.content.filter(
          (b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use"
        );
        if (response.stop_reason !== "tool_use" || toolUses.length === 0) {
          finalText = text;
          break;
        }
        if (usageCostCents(servedBy, usage) >= before.creditsCents) {
          finalText = `${lastText ? `${lastText}\n\n` : ""}I stopped here because this message used up the company's agent credit. Add funds in Wallet and ask me to continue.`;
          break;
        }
        if (Date.now() - started > DEADLINE_MS) {
          finalText = `${lastText ? `${lastText}\n\n` : ""}I ran out of time for this message. Ask me to continue and I'll pick up where I stopped.`;
          break;
        }

        messages.push({ role: "assistant", content: response.content as unknown as Anthropic.Beta.Messages.BetaContentBlockParam[] });
        const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
        for (const call of toolUses) {
          yield { type: "activity", text: toolActivity(call.name, call.input) };
          const outcome = await runTool(ctx, call.name, call.input);
          if (outcome.card) cards.push(outcome.card);
          if (outcome.approval) approvals.push(outcome.approval);
          if (outcome.openApp) openApp = outcome.openApp;
          results.push({
            type: "tool_result",
            tool_use_id: call.id,
            content: JSON.stringify(outcome.result),
            ...(outcome.isError ? { is_error: true } : {}),
          });
        }
        messages.push({ role: "user", content: results });
      }
      if (iterations >= MAX_ITERATIONS && !finalText) {
        finalText = `${lastText ? `${lastText}\n\n` : ""}That took more steps than I allow in one go. Ask me to continue and I'll pick up where I stopped.`;
      }
    } catch (error) {
      console.error("[agent] run failed", error);
      runError = describeError(error);
      finalText = cards.length
        ? `I got partway through (see the cards above), then hit a problem: ${runError}`
        : runError;
    }

    if (!finalText) {
      finalText = cards.length ? "Done." : lastText || "I didn't have anything to add there.";
    }
    await reply(finalText, cards);

    const costCents = usageCostCents(servedBy, usage);
    await sql.begin(async (tx) => {
      await tx`
        insert into agent_runs (
          company_id, user_id, model, iterations, input_tokens, output_tokens,
          cache_read_tokens, cache_write_tokens, web_searches, cost_cents, stop_reason, error
        ) values (
          ${companyId}, ${user.id}, ${servedBy}, ${iterations}, ${usage.inputTokens}, ${usage.outputTokens},
          ${usage.cacheReadTokens}, ${usage.cacheWriteTokens}, ${usage.webSearches}, ${costCents},
          ${stopReason}, ${runError ?? null}
        )
      `;
      if (costCents > 0) {
        await tx`update companies set credits_cents = credits_cents - ${costCents} where id = ${companyId}`;
        await tx`
          insert into wallet_transactions (company_id, kind, amount_cents, note, created_by)
          values (${companyId}, 'agent_usage', ${-costCents}, ${`Agent message (${servedBy})`}, ${user.id})
        `;
      }
    });
    if (costCents > 0) await afterAgentUsage(sql, companyId);

    yield {
      type: "done",
      company: await loadWorkspace(sql, companyId),
      openApp: approvals.length ? approvals[approvals.length - 1].app : openApp,
      error: runError,
    };
  } finally {
    await sql`
      update companies set agent_run_started_at = null
      where id = ${companyId} and agent_run_started_at = ${leaseAt}
    `;
  }
}
