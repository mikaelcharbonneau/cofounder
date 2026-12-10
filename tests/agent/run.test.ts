/**
 * The agent loop (src/server/agent/run.ts) against a scripted mock of the
 * Anthropic Messages API (scripts/test/mock-anthropic.ts). No request leaves
 * the machine: ANTHROPIC_BASE_URL points at the mock for the whole file.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createCompanySchema } from "../../src/lib/schemas";
import { PLANS } from "../../src/lib/plans";
import { runAgent, type AgentEvent } from "../../src/server/agent/run";
import { usageCostCents } from "../../src/server/agent/pricing";
import { resetAgentClient } from "../../src/server/agent/client";
import { resolveApproval } from "../../src/server/approvals";
import { createCompany, loadChat, loadWorkspace } from "../../src/server/workspace";
import {
  DEFAULT_USAGE,
  defaultScript,
  httpError,
  reply,
  startMockAnthropic,
  text,
  toolUse,
  type MockAnthropic,
  type RecordedRequest,
} from "../../scripts/test/mock-anthropic";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";

let db: TestDatabase;
let mock: MockAnthropic;
let user: { id: string; email: string; name: string };
let companyId: string;
const savedEnv: Record<string, string | undefined> = {};
const FEDERATION_KEYS = [
  "ANTHROPIC_FEDERATION_RULE_ID",
  "ANTHROPIC_ORGANIZATION_ID",
  "ANTHROPIC_SERVICE_ACCOUNT_ID",
  "ANTHROPIC_WORKSPACE_ID",
  "ANTHROPIC_IDENTITY_TOKEN",
  "ANTHROPIC_IDENTITY_TOKEN_FILE",
  "VERCEL_OIDC_TOKEN",
  "VERCEL_OIDC_TOKEN_FILE",
];
const ENV_KEYS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "COFOUNDER_AGENT_MODEL",
  "COFOUNDER_AGENT_EFFORT",
  ...FEDERATION_KEYS,
];

before(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  db = await createTestDatabase();
  mock = await startMockAnthropic([]);
  user = await createUser(db.sql, "agent-user@example.com", "Agent User");
});
after(async () => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  await mock?.close();
  await db?.drop();
});

beforeEach(async () => {
  process.env.ANTHROPIC_API_KEY = "test";
  process.env.ANTHROPIC_BASE_URL = mock.url;
  delete process.env.ANTHROPIC_AUTH_TOKEN;
  delete process.env.COFOUNDER_AGENT_MODEL;
  delete process.env.COFOUNDER_AGENT_EFFORT;
  for (const k of FEDERATION_KEYS) delete process.env[k];
  resetAgentClient();
  mock.requests.length = 0;
  mock.tokenExchanges.length = 0;
  mock.setScript([]);
  companyId = await createCompany(
    db.sql,
    user,
    createCompanySchema.parse({ name: "Agent Co", domain: "agentco.test", goalTitle: "First 5 customers", goalTarget: 5 })
  );
});

const NOW = new Date("2026-12-09T15:00:00Z");

async function run(prompt: string, extra: { timeZone?: string } = {}) {
  const events: AgentEvent[] = [];
  for await (const event of runAgent({
    sql: db.sql,
    companyId,
    user: { id: user.id, name: user.name },
    prompt,
    timeZone: extra.timeZone ?? "UTC",
    now: () => NOW,
  })) {
    events.push(event);
  }
  const done = events.at(-1);
  assert.equal(done?.type, "done", "the last event is done");
  return { events, done: done as Extract<AgentEvent, { type: "done" }> };
}

const TASK_INPUT = {
  title: "Call the first five prospects",
  category: "Sales",
  status: "Open",
  owner: "Agent task",
  detail: "Five calls logged in Contacts.",
  linked_app: "contacts",
};
const EMAIL_INPUT = {
  to_name: "Sam Rivera",
  to_email: "sam@example.com",
  subject: "Intro from Agent Co",
  body: "Hi Sam, quick intro.",
  contact_id: null,
};

async function companyRow() {
  const [row] = await db.sql`select * from companies where id = ${companyId}`;
  return row;
}
const runs = () => db.sql`select * from agent_runs where company_id = ${companyId} order by created_at`;
const usageTxns = () =>
  db.sql`select * from wallet_transactions where company_id = ${companyId} and kind = 'agent_usage' order by created_at`;

function toolResults(request: RecordedRequest) {
  const last = request.body.messages.at(-1);
  assert.equal(last.role, "user");
  return last.content as { type: string; tool_use_id: string; content: string; is_error?: boolean }[];
}

describe("runAgent tool loop", () => {
  test("a tool_use round trip writes the rows, saves both turns and charges the run", async () => {
    const taskCall = toolUse("create_task", TASK_INPUT);
    const emailCall = toolUse("draft_email", EMAIL_INPUT);
    mock.setScript([
      reply([text("On it."), taskCall, emailCall], "tool_use", { cache_read_input_tokens: 5000, cache_creation_input_tokens: 1000 }),
      reply([text("Added the task and drafted the intro for your approval.")]),
    ]);

    const { events, done } = await run("Plan outreach to Sam");
    assert.equal(done.error, undefined);
    assert.equal(done.openApp, "inbox", "the approval's app opens");
    const activity = events.filter((e) => e.type === "activity").map((e) => (e as { text: string }).text);
    assert.equal(activity[0], "Reading the workspace…");
    assert.ok(activity.some((a) => a.startsWith("Adding task")), activity.join(" | "));
    assert.ok(activity.some((a) => a.startsWith("Drafting email to Sam Rivera")), activity.join(" | "));

    // Two calls; the second carries both tool results, in order, without errors.
    assert.equal(mock.requests.length, 2);
    const results = toolResults(mock.requests[1]);
    assert.deepEqual(results.map((r) => r.tool_use_id), [taskCall.id, emailCall.id]);
    assert.ok(results.every((r) => r.type === "tool_result" && !r.is_error));
    assert.ok(JSON.parse(results[1].content).approval === "pending");
    const echoed = mock.requests[1].body.messages.at(-2);
    assert.equal(echoed.role, "assistant");
    assert.deepEqual(echoed.content.map((b: { type: string }) => b.type), ["text", "tool_use", "tool_use"]);

    // Records written by the tools.
    const w = await loadWorkspace(db.sql, companyId);
    const created = w.tasks.find((t) => t.title === TASK_INPUT.title)!;
    assert.ok(created, "task created");
    assert.equal(created.owner, "Agent task");
    assert.equal(created.goal, "First 5 customers");
    assert.equal(created.linkedApp, "contacts");
    assert.equal(w.mail.length, 1);
    assert.equal(w.mail[0].folder, "Drafts", "nothing is sent");
    assert.equal(w.mail.filter((m) => m.folder === "Sent").length, 0);
    const approvals = await db.sql`select * from approvals where company_id = ${companyId}`;
    assert.equal(approvals.length, 1);
    assert.equal(approvals[0].kind, "send_email");
    assert.equal(approvals[0].status, "pending");

    // Chat: welcome, the founder's turn, then the reply with cards and the approval.
    const chat = await loadChat(db.sql, companyId);
    assert.deepEqual(chat.map((t) => t.role), ["assistant", "user", "assistant"]);
    const [, userTurn, assistantTurn] = chat;
    assert.equal(userTurn.text, "Plan outreach to Sam");
    assert.equal(userTurn.timestamp, "3:00 PM");
    const [userRow] = await db.sql`select user_id from chat_turns where company_id = ${companyId} and id = ${userTurn.id}`;
    assert.equal(userRow.user_id, user.id);
    assert.equal(assistantTurn.text, "Added the task and drafted the intro for your approval.");
    assert.equal(assistantTurn.toolCalls!.length, 2);
    assert.deepEqual(assistantTurn.toolCalls!.map((c) => c.status), ["completed", "approval_needed"]);
    assert.equal(assistantTurn.approvals!.length, 1);
    assert.equal(assistantTurn.approvals![0].id, String(approvals[0].id));
    assert.equal(approvals[0].turn_id, assistantTurn.id);

    // Usage, cost and credit.
    const usage = {
      inputTokens: 2 * DEFAULT_USAGE.input_tokens,
      outputTokens: 2 * DEFAULT_USAGE.output_tokens,
      cacheReadTokens: 5000,
      cacheWriteTokens: 1000,
      webSearches: 0,
    };
    const cost = usageCostCents("claude-opus-5-5", usage);
    const [runRow] = await runs();
    assert.equal(runRow.model, "claude-opus-5-5");
    assert.equal(runRow.user_id, user.id);
    assert.equal(runRow.iterations, 2);
    assert.equal(runRow.input_tokens, usage.inputTokens);
    assert.equal(runRow.output_tokens, usage.outputTokens);
    assert.equal(runRow.cache_read_tokens, 5000);
    assert.equal(runRow.cache_write_tokens, 1000);
    assert.equal(runRow.stop_reason, "end_turn");
    assert.equal(runRow.error, null);
    assert.ok(Math.abs(Number(runRow.cost_cents) - cost) < 1e-4);
    const [txn] = await usageTxns();
    assert.ok(Math.abs(Number(txn.amount_cents) + cost) < 1e-4);
    assert.equal(txn.created_by, user.id);
    assert.match(txn.note, /claude-opus-5-5/);
    const row = await companyRow();
    assert.ok(Math.abs(Number(row.credits_cents) - (PLANS.Starter.includedCreditCents - cost)) < 1e-4);
    assert.equal(row.agent_run_started_at, null, "the lease is released");
    assert.ok(Math.abs(done.company.creditsCents - (PLANS.Starter.includedCreditCents - cost)) < 1e-4);
    assert.equal(done.company.monthlySpend.agentsCents, Math.round(cost * 100) / 100);
    assert.equal(done.company.chat.length, 3);
  });

  test("approving the drafted email afterwards records a simulated send", async () => {
    mock.setScript([reply([toolUse("draft_email", EMAIL_INPUT)]), reply([text("Ready for approval.")])]);
    await run("Email Sam");
    const [approval] = await db.sql`select id from approvals where company_id = ${companyId}`;
    await resolveApproval(db.sql, { companyId, approvalId: String(approval.id), approve: true, userId: user.id, timeZone: "UTC" });
    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.mail[0].folder, "Sent");
    assert.equal(w.mail[0].senderBadge, "Simulated send");
    assert.equal(w.chat.at(-1)!.approvals![0].status, "approved");
  });

  test("the request: default model, prompt caching, tools, no forced tool_choice", async () => {
    mock.setScript([reply([text("Hello.")])]);
    await run("Say hello", { timeZone: "America/New_York" });
    assert.equal(mock.requests.length, 1);
    const req = mock.requests[0];
    assert.equal(req.path, "/v1/messages");
    // SDK 1.18 sends no `?beta=true` qualifier on the URL; the beta is the header below.
    assert.ok(req.query.beta === undefined || req.query.beta === "true");
    // SDK 1.18 sends ANTHROPIC_API_KEY as a bearer token (older ones used x-api-key).
    assert.ok(req.headers.authorization === "Bearer test" || req.headers["x-api-key"] === "test");
    assert.ok(req.headers["anthropic-version"]);
    assert.match(String(req.headers["anthropic-beta"]), /server-side-fallback-2026-07-01/);

    const body = req.body;
    assert.equal(body.model, "claude-opus-5-5");
    assert.equal(body.max_tokens, 16000);
    assert.equal(body.stream, undefined);
    assert.equal(body.tool_choice, undefined, "tool_choice is not forced");
    assert.equal(body.betas, undefined, "betas travel as a header");
    assert.deepEqual(body.cache_control, { type: "ephemeral" });
    assert.equal(body.system.length, 1);
    assert.deepEqual(body.system[0].cache_control, { type: "ephemeral" });
    assert.match(body.system[0].text, /You are the AI agent/);
    assert.deepEqual(body.output_config, { effort: "medium" });

    const names = body.tools.map((t: { name: string }) => t.name);
    for (const name of [
      "list_records",
      "read_file",
      "create_task",
      "update_task",
      "save_contact",
      "write_file",
      "schedule_meeting",
      "save_milestone",
      "update_company_goal",
      "draft_email",
      "draft_social_post",
      "propose_ad_campaign",
      "propose_domain",
      "web_search",
    ]) {
      assert.ok(names.includes(name), `tool ${name} is offered`);
    }
    const search = body.tools.find((t: { name: string }) => t.name === "web_search");
    assert.equal(search.type, "web_search_20260318");
    const custom = body.tools.filter((x: { name: string }) => x.name !== "web_search");
    for (const t of custom) {
      assert.equal(t.input_schema.type, "object");
      assert.equal(t.input_schema.additionalProperties, false);
    }
    // The API allows at most 16 union-typed parameters across strict tools.
    const strictUnions = custom
      .filter((t: { strict?: boolean }) => t.strict)
      .reduce((n: number, t: { input_schema: unknown }) => n + (JSON.stringify(t.input_schema).match(/"anyOf"/g)?.length ?? 0), 0);
    assert.ok(strictUnions <= 16, `strict tools send ${strictUnions} union params`);
    assert.ok(custom.filter((t: { strict?: boolean }) => t.strict).length >= 10, "most tools are strict");

    // No history yet (the welcome turn is the assistant's), so one user message.
    assert.equal(body.messages.length, 1);
    const content = body.messages[0].content as string;
    assert.match(content, /^<workspace>/);
    assert.match(content, /Company: Agent Co \(agentco\.test\), Starter plan/);
    assert.match(content, /Today: Wednesday, December 9, 2026, local time 10:00 \(America\/New_York\)/);
    assert.match(content, /Credit left: \$12\.00/);
    assert.ok(content.endsWith("</workspace>\n\nSay hello"));
  });

  test("COFOUNDER_AGENT_MODEL and COFOUNDER_AGENT_EFFORT are honoured", async () => {
    process.env.COFOUNDER_AGENT_MODEL = "claude-sonnet-5-5";
    process.env.COFOUNDER_AGENT_EFFORT = "high";
    mock.setScript([reply([text("Hi.")])]);
    await run("Hi");
    assert.equal(mock.requests[0].body.model, "claude-sonnet-5-5");
    assert.deepEqual(mock.requests[0].body.output_config, { effort: "high" });
    const [runRow] = await runs();
    assert.equal(runRow.model, "claude-sonnet-5-5");
    const cost = usageCostCents("claude-sonnet-5-5", {
      inputTokens: 1000,
      outputTokens: 200,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      webSearches: 0,
    });
    assert.ok(Math.abs(Number(runRow.cost_cents) - cost) < 1e-4);

    process.env.COFOUNDER_AGENT_EFFORT = "turbo";
    mock.requests.length = 0;
    mock.setScript([reply([text("Hi.")])]);
    await run("Hi again");
    assert.deepEqual(mock.requests[0].body.output_config, { effort: "medium" }, "unknown effort falls back to medium");
  });

  test("a fallback model that served the request is recorded and priced", async () => {
    mock.setScript([{ ...reply([text("Served by fallback.")]), model: "claude-opus-5" }]);
    await run("Hi");
    const [runRow] = await runs();
    assert.equal(runRow.model, "claude-opus-5");
    const cost = usageCostCents("claude-opus-5", { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0 });
    assert.ok(Math.abs(Number(runRow.cost_cents) - cost) < 1e-4);
  });

  test("earlier turns are sent as history", async () => {
    mock.setScript([reply([toolUse("create_task", TASK_INPUT)]), reply([text("Task added.")])]);
    await run("First request");
    mock.requests.length = 0;
    mock.setScript([reply([text("Second answer.")])]);
    await run("Second request");
    const messages = mock.requests[0].body.messages;
    assert.deepEqual(messages.map((m: { role: string }) => m.role), ["user", "assistant", "user"]);
    assert.equal(messages[0].content, "First request");
    assert.match(messages[1].content, /^Task added\.\n\[Actions: Added task \(Call the first five prospects\)\]$/);
    assert.match(messages[2].content, /Second request$/);
  });

  test("pause_turn continues with the paused content and no new user message", async () => {
    const paused = [
      { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "skate shops brooklyn" } },
      { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [] },
    ];
    mock.setScript([
      reply(paused, "pause_turn", { server_tool_use: { web_search_requests: 1 } }),
      reply([text("Found three shops.")]),
    ]);
    const { events } = await run("Research skate shops");
    assert.equal(mock.requests.length, 2);
    const second = mock.requests[1].body.messages;
    assert.equal(second.at(-1).role, "assistant");
    assert.deepEqual(second.at(-1).content, paused);
    assert.ok(events.some((e) => e.type === "activity" && e.text === "Searched the web for “skate shops brooklyn”"));
    const chat = await loadChat(db.sql, companyId);
    assert.equal(chat.at(-1)!.text, "Found three shops.");
    const [runRow] = await runs();
    assert.equal(runRow.iterations, 2);
    assert.equal(runRow.web_searches, 1);
    const cost = usageCostCents("claude-opus-5-5", { inputTokens: 2000, outputTokens: 400, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 1 });
    assert.ok(Math.abs(Number(runRow.cost_cents) - cost) < 1e-4);
  });

  test("invalid tool input and unknown tools become error tool_results, not crashes", async () => {
    const bad = toolUse("create_task", { title: "Missing fields" });
    const wrongEnum = toolUse("create_task", { ...TASK_INPUT, status: "Someday" });
    const unknown = toolUse("launch_rocket", {});
    const badTime = toolUse("schedule_meeting", { title: "Call", contact_name: null, starts_at: "tomorrow 3pm", duration_minutes: 30 });
    mock.setScript([reply([bad, wrongEnum, unknown, badTime]), reply([text("Sorry, let me fix that.")])]);
    const { done } = await run("Do things");
    assert.equal(done.error, undefined);
    const results = toolResults(mock.requests[1]);
    assert.equal(results.length, 4);
    assert.ok(results.every((r) => r.is_error === true), JSON.stringify(results));
    assert.match(JSON.parse(results[0].content).error, /Invalid input for create_task/);
    assert.match(JSON.parse(results[1].content).error, /status/);
    assert.match(JSON.parse(results[2].content).error, /Unknown tool launch_rocket/);
    assert.match(JSON.parse(results[3].content).error, /starts_at/);
    const w = await loadWorkspace(db.sql, companyId);
    assert.equal(w.tasks.length, 0);
    assert.equal(w.meetings.length, 0);
    assert.equal(w.chat.at(-1)!.text, "Sorry, let me fix that.");
    assert.equal(w.chat.at(-1)!.toolCalls, undefined, "failed calls make no cards");
  });

  test("a refusal ends the run with the model's text", async () => {
    mock.setScript([reply([text("I can't help with that.")], "refusal")]);
    const { done } = await run("Something bad");
    assert.equal(done.error, undefined);
    assert.equal((await loadChat(db.sql, companyId)).at(-1)!.text, "I can't help with that.");
    assert.equal((await runs())[0].stop_reason, "refusal");
  });

  test("the loop stops after 12 iterations", async () => {
    mock.setScript(() => reply([text("Still looking."), toolUse("list_records", { app: "tasks", query: null, limit: null })]));
    const { done } = await run("Loop forever");
    assert.equal(done.error, undefined);
    assert.equal(mock.requests.length, 12);
    const last = (await loadChat(db.sql, companyId)).at(-1)!;
    assert.match(last.text, /^Still looking\.\n\nThat took more steps than I allow/);
    assert.equal((await runs())[0].iterations, 12);
    assert.equal((await companyRow()).agent_run_started_at, null);
  });

  test("the standalone default script drives a full run", async () => {
    mock.setScript(defaultScript);
    const { done } = await run("Launch the waitlist page");
    assert.equal(done.error, undefined);
    assert.equal(mock.requests.length, 2);
    const w = await loadWorkspace(db.sql, companyId);
    assert.ok(w.tasks.some((t) => t.title === "Follow up: Launch the waitlist page"));
    assert.equal(w.mail[0].folder, "Drafts");
    assert.equal(w.chat.at(-1)!.approvals![0].status, "pending");
  });
});

describe("runAgent refusals and failures", () => {
  test("an out-of-credit company is refused without calling the API", async () => {
    await db.sql`update companies set credits_cents = 0 where id = ${companyId}`;
    const { done } = await run("Do work");
    assert.match(done.error!, /out of agent credit/);
    assert.equal(mock.requests.length, 0);
    const chat = await loadChat(db.sql, companyId);
    assert.deepEqual(chat.slice(1).map((t) => t.role), ["user", "assistant"]);
    assert.match(chat.at(-1)!.text, /out of agent credit/);
    assert.equal((await runs()).length, 0);
    assert.equal((await usageTxns()).length, 0);
    assert.equal((await companyRow()).agent_run_started_at, null);
  });

  test("a negative balance is refused too", async () => {
    await db.sql`update companies set credits_cents = -0.5 where id = ${companyId}`;
    const { done } = await run("Do work");
    assert.match(done.error!, /out of agent credit/);
    assert.equal(mock.requests.length, 0);
  });

  test("an over-budget company is refused without calling the API", async () => {
    await db.sql`update companies set monthly_budget_cents = 100 where id = ${companyId}`;
    await db.sql`insert into agent_runs (company_id, model, cost_cents) values (${companyId}, 'claude-opus-5-5', 100)`;
    const { done } = await run("Do work");
    assert.match(done.error!, /budget is used up/);
    assert.equal(mock.requests.length, 0);
  });

  test("tool and hosting spend count toward the budget", async () => {
    await db.sql`
      update companies set monthly_budget_cents = 500,
        monthly_spend = ${db.sql.json({ agentsCents: 0, toolsCents: 300, hostingCents: 200 })}
      where id = ${companyId}
    `;
    const { done } = await run("Do work");
    assert.match(done.error!, /budget is used up/);
    assert.equal(mock.requests.length, 0);
  });

  test("last month's runs do not count toward this month's budget", async () => {
    await db.sql`update companies set monthly_budget_cents = 100 where id = ${companyId}`;
    await db.sql`
      insert into agent_runs (company_id, model, cost_cents, created_at)
      values (${companyId}, 'claude-opus-5-5', 500, date_trunc('month', now()) - interval '1 day')
    `;
    mock.setScript([reply([text("OK.")])]);
    const { done } = await run("Do work");
    assert.equal(done.error, undefined);
    assert.equal(mock.requests.length, 1);
  });

  test("without an API key the run is refused without calling the API", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const { done } = await run("Do work");
    assert.match(done.error!, /not connected to Claude/);
    assert.equal(mock.requests.length, 0);
  });

  test("a second run while one is in flight is refused (the lease)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    mock.setScript([
      async () => {
        await gate;
        return reply([text("First run done.")]);
      },
    ]);
    const first = run("First");
    for (let i = 0; i < 200 && mock.requests.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(mock.requests.length, 1, "the first run reached the API");
    assert.notEqual((await companyRow()).agent_run_started_at, null, "the first run holds the lease");

    const second = await run("Second");
    assert.match(second.done.error!, /still working on the previous message/);
    assert.equal(mock.requests.length, 1, "the second run never called the API");

    release();
    const { done } = await first;
    assert.equal(done.error, undefined);
    const chat = await loadChat(db.sql, companyId);
    assert.deepEqual(
      chat.slice(1).map((t) => t.text),
      ["First", "First run done."],
      "the refused run wrote no turns"
    );
    assert.equal((await companyRow()).agent_run_started_at, null);
  });

  test("two runs started at the same moment: exactly one proceeds", async () => {
    mock.setScript(() => reply([text("Done.")]));
    const results = await Promise.all([run("A"), run("B")]);
    const refused = results.filter((r) => r.done.error);
    assert.equal(refused.length, 1);
    assert.equal(mock.requests.length, 1);
  });

  test("a stale lease (over 10 minutes old) is taken over", async () => {
    await db.sql`update companies set agent_run_started_at = now() - interval '11 minutes' where id = ${companyId}`;
    mock.setScript([reply([text("Recovered.")])]);
    const { done } = await run("Hello?");
    assert.equal(done.error, undefined);
    assert.equal(mock.requests.length, 1);
    assert.equal((await companyRow()).agent_run_started_at, null);
  });

  test("an API error is reported, recorded, not charged, and releases the lease", async (t) => {
    t.mock.method(console, "error", () => {});
    mock.setScript([httpError(400, "invalid_request_error", "bad request")]);
    const { done } = await run("Break");
    assert.match(done.error!, /Claude returned an error \(400\)/);
    assert.equal((await loadChat(db.sql, companyId)).at(-1)!.text, done.error);
    const [runRow] = await runs();
    assert.equal(runRow.error, done.error);
    assert.equal(Number(runRow.cost_cents), 0);
    assert.equal((await usageTxns()).length, 0);
    assert.equal(Number((await companyRow()).credits_cents), PLANS.Starter.includedCreditCents);
    assert.equal((await companyRow()).agent_run_started_at, null);
  });

  test("a rejected API key gets its own message", async (t) => {
    t.mock.method(console, "error", () => {});
    mock.setScript([httpError(401, "authentication_error", "invalid x-api-key")]);
    const { done } = await run("Hi");
    assert.match(done.error!, /API key was rejected/);
  });

  test("an error mid-run keeps the finished work and charges for the calls made", async (t) => {
    t.mock.method(console, "error", () => {});
    mock.setScript([reply([toolUse("create_task", TASK_INPUT)]), httpError(529, "overloaded_error", "overloaded")]);
    const { done } = await run("Partial");
    assert.ok(done.error);
    const last = (await loadChat(db.sql, companyId)).at(-1)!;
    assert.match(last.text, /^I got partway through/);
    assert.equal(last.toolCalls!.length, 1);
    assert.ok((await loadWorkspace(db.sql, companyId)).tasks.some((t) => t.title === TASK_INPUT.title));
    const cost = usageCostCents("claude-opus-5-5", { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0 });
    const [txn] = await usageTxns();
    assert.ok(Math.abs(Number(txn.amount_cents) + cost) < 1e-4);
    assert.equal((await companyRow()).agent_run_started_at, null);
  });
});

describe("runAgent with Workload Identity Federation", () => {
  // A fake JWT: the mock only checks that an assertion is present.
  const JWT = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.sig";

  function useFederation(extra: Record<string, string> = {}) {
    delete process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_FEDERATION_RULE_ID = "fdrl_test";
    process.env.ANTHROPIC_ORGANIZATION_ID = "00000000-0000-0000-0000-000000000001";
    process.env.ANTHROPIC_SERVICE_ACCOUNT_ID = "svac_test";
    Object.assign(process.env, extra);
  }

  test("exchanges the identity token once and reuses the access token across runs", async () => {
    useFederation({ ANTHROPIC_IDENTITY_TOKEN: JWT });
    mock.setScript(() => reply([text("Signed in.")]));

    const first = await run("Hello");
    assert.equal(first.done.error, undefined);
    const second = await run("Again");
    assert.equal(second.done.error, undefined);

    assert.equal(mock.tokenExchanges.length, 1, "one exchange serves both runs");
    assert.deepEqual(mock.tokenExchanges[0], {
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: JWT,
      federation_rule_id: "fdrl_test",
      organization_id: "00000000-0000-0000-0000-000000000001",
      service_account_id: "svac_test",
    });
    assert.equal(mock.requests.length, 2);
    for (const request of mock.requests) {
      assert.equal(request.headers.authorization, "Bearer sk-ant-oat01-mock-1");
      assert.equal(request.headers["x-api-key"], undefined);
      assert.match(String(request.headers["anthropic-beta"]), /oauth-2025-04-20/);
    }
  });

  test("on Vercel the deployment's OIDC token, re-minted for Anthropic, is the identity token", async () => {
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const vercelJwt = `${part({ alg: "RS256" })}.${part({ exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
    useFederation({ VERCEL_OIDC_TOKEN: vercelJwt, ANTHROPIC_WORKSPACE_ID: "wrkspc_test" });
    const realFetch = globalThis.fetch;
    const vercelCalls: { token: string; aud: string }[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url) !== "https://oidc.vercel.com/~token") return realFetch(url, init);
      vercelCalls.push(JSON.parse(String(init!.body)));
      return Response.json({ token: "vercel-jwt-for-anthropic", expiry: Math.floor(Date.now() / 1000) + 3600 });
    }) as typeof fetch;
    try {
      mock.setScript([reply([text("Hi from Vercel.")])]);
      const { done } = await run("Hello");
      assert.equal(done.error, undefined);
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.deepEqual(vercelCalls, [{ token: vercelJwt, aud: "https://api.anthropic.com" }]);
    assert.equal(mock.tokenExchanges.length, 1);
    assert.equal(mock.tokenExchanges[0].assertion, "vercel-jwt-for-anthropic");
    assert.equal(mock.tokenExchanges[0].workspace_id, "wrkspc_test");
  });

  test("a rejected identity token is explained and nothing is charged", async (t) => {
    t.mock.method(console, "error", () => {});
    useFederation({ ANTHROPIC_IDENTITY_TOKEN: "reject" });
    mock.setScript([reply([text("Should not be reached.")])]);
    const { done } = await run("Hello");
    assert.match(done.error!, /couldn't sign in to Claude/);
    assert.equal(mock.requests.length, 0, "no Messages request without a token");
    assert.equal((await usageTxns()).length, 0);
    assert.equal((await companyRow()).agent_run_started_at, null, "the lease is released");
  });

  test("an API key left in the environment wins over federation", async () => {
    useFederation({ ANTHROPIC_IDENTITY_TOKEN: JWT, ANTHROPIC_API_KEY: "test" });
    mock.setScript([reply([text("Key path.")])]);
    const { done } = await run("Hello");
    assert.equal(done.error, undefined);
    assert.equal(mock.tokenExchanges.length, 0);
    assert.equal(mock.requests[0].headers.authorization, "Bearer test");
  });
});
