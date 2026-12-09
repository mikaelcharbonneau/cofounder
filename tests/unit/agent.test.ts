import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { agentConfigured, agentModel, historyMessages } from "../../src/server/agent/run";
import { SYSTEM_PROMPT, workspaceContext } from "../../src/server/agent/prompt";
import { AGENT_TOOLS, STRICT_UNION_LIMIT, countUnionParams, toolActivity, toolDefinitions } from "../../src/server/agent/tools";
import { SEED_COMPANIES } from "../../src/lib/seed-data";
import type { ChatTurn } from "../../src/lib/types";

const UNSUPPORTED_IN_STRICT = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "pattern", "format", "$schema"];

function walk(node: unknown, visit: (n: Record<string, unknown>, path: string) => void, path = "$") {
  if (Array.isArray(node)) return node.forEach((n, i) => walk(n, visit, `${path}[${i}]`));
  if (!node || typeof node !== "object") return;
  visit(node as Record<string, unknown>, path);
  for (const [k, v] of Object.entries(node)) walk(v, visit, `${path}.${k}`);
}

describe("tool definitions", () => {
  test("strict tools stay within the API's union budget; every schema is closed and strict-safe", () => {
    const defs = toolDefinitions();
    assert.equal(defs.length, AGENT_TOOLS.length);
    assert.equal(new Set(defs.map((d) => d.name)).size, defs.length, "names are unique");
    const strictUnions = defs.filter((d) => d.strict).reduce((n, d) => n + countUnionParams(d.input_schema), 0);
    assert.ok(strictUnions <= STRICT_UNION_LIMIT, `strict tools hold ${strictUnions} union params (limit ${STRICT_UNION_LIMIT})`);
    assert.ok(defs.filter((d) => d.strict).length >= defs.length / 2, "most tools stay strict");
    for (const def of defs.filter((d) => !d.strict)) assert.equal("strict" in def, false, `${def.name} omits strict`);
    for (const def of defs) {
      assert.ok(def.description && def.description.length > 20, `${def.name} has a description`);
      walk(def.input_schema, (node, path) => {
        for (const key of UNSUPPORTED_IN_STRICT) assert.ok(!(key in node), `${def.name} ${path} has ${key}`);
        if (node.type === "object") {
          assert.equal(node.additionalProperties, false, `${def.name} ${path} is closed`);
          const props = Object.keys((node.properties ?? {}) as object);
          assert.deepEqual([...((node.required as string[]) ?? [])].sort(), props.sort(), `${def.name} ${path}: all fields required`);
        }
        assert.ok(!Array.isArray(node.type), `${def.name} ${path}: type unions become anyOf`);
      });
    }
  });

  test("activity labels fall back for unknown tools and bad input", () => {
    assert.equal(toolActivity("nope", {}), "Working…");
    assert.equal(toolActivity("create_task", { title: 1 }), "Working…");
    assert.equal(toolActivity("propose_domain", { domain: "a.com" }), "Adding a.com to Domains…");
  });
});

describe("historyMessages", () => {
  const turn = (role: ChatTurn["role"], text: string, extra: Partial<ChatTurn> = {}): ChatTurn => ({
    id: `${role}-${text}`,
    role,
    text,
    timestamp: "",
    ...extra,
  });

  test("starts at a user turn, skips empty turns and summarises cards", () => {
    const chat: ChatTurn[] = [
      turn("assistant", "Welcome"),
      turn("user", "Do it"),
      turn("assistant", "Done", {
        toolCalls: [{ id: "c", app: "tasks", appLabel: "Tasks", icon: "", title: "Added task", subtitle: "Call Sam", status: "completed" }],
        approvals: [{ id: "a", kind: "send_email", title: "Send it?", description: "", status: "pending", app: "inbox" }],
      }),
      turn("user", "   "),
      turn("assistant", "Anything else?"),
    ];
    assert.deepEqual(historyMessages(chat), [
      { role: "user", content: "Do it" },
      { role: "assistant", content: "Done\n[Actions: Added task (Call Sam)]\n[Approval cards: Send it? → pending]" },
      { role: "assistant", content: "Anything else?" },
    ]);
  });

  test("keeps only the last 16 turns", () => {
    const chat = Array.from({ length: 40 }, (_, i) => turn(i % 2 === 0 ? "user" : "assistant", `t${i}`));
    const history = historyMessages(chat);
    assert.equal(history.length, 16);
    assert.equal(history[0].content, "t24");
  });
});

describe("prompt", () => {
  test("the system prompt is stable (no dates or company data, so it caches)", () => {
    assert.doesNotMatch(SYSTEM_PROMPT, /\b20\d\d\b/);
    assert.doesNotMatch(SYSTEM_PROMPT, /Hoverboard/);
  });

  test("workspaceContext summarises the company", () => {
    const w = structuredClone(SEED_COMPANIES[0]);
    const ctx = workspaceContext(w, "UTC", new Date("2026-12-09T15:00:00Z"));
    assert.match(ctx, /^<workspace>\n/);
    assert.match(ctx, /<\/workspace>$/);
    assert.match(ctx, /Company: Hoverboard \(hoverboard\.co\), Scale plan/);
    assert.match(ctx, /Credit left: \$100\.00\. Spent this month: \$32\.40 of a \$500\.00 budget\./);
    assert.match(ctx, /Pending approvals \(1\):\n {2}- Send wholesale deck/);
    assert.ok(ctx.includes(`Contacts (${w.contacts.length}):`));
    assert.ok(ctx.includes(`Open tasks (${w.tasks.filter((t) => t.status !== "Done").length}):`));
    assert.match(ctx, /Goal: 40 preorders by Dec 7 \(26\/40 preorders, by Dec 7\)/);
  });

  test("agentModel defaults to Opus 5.5; agentConfigured follows the env", () => {
    const saved = {
      model: process.env.COFOUNDER_AGENT_MODEL,
      key: process.env.ANTHROPIC_API_KEY,
      token: process.env.ANTHROPIC_AUTH_TOKEN,
      rule: process.env.ANTHROPIC_FEDERATION_RULE_ID,
      org: process.env.ANTHROPIC_ORGANIZATION_ID,
    };
    try {
      delete process.env.COFOUNDER_AGENT_MODEL;
      assert.equal(agentModel(), "claude-opus-5-5");
      delete process.env.ANTHROPIC_API_KEY;
      delete process.env.ANTHROPIC_AUTH_TOKEN;
      assert.equal(agentConfigured(), false);
      process.env.ANTHROPIC_API_KEY = "x";
      assert.equal(agentConfigured(), true);
      delete process.env.ANTHROPIC_API_KEY;
      process.env.ANTHROPIC_FEDERATION_RULE_ID = "fdrl_x";
      process.env.ANTHROPIC_ORGANIZATION_ID = "org-x";
      assert.equal(agentConfigured(), true, "federation settings count as configured");
    } finally {
      for (const [k, v] of [
        ["COFOUNDER_AGENT_MODEL", saved.model],
        ["ANTHROPIC_API_KEY", saved.key],
        ["ANTHROPIC_AUTH_TOKEN", saved.token],
        ["ANTHROPIC_FEDERATION_RULE_ID", saved.rule],
        ["ANTHROPIC_ORGANIZATION_ID", saved.org],
      ] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
