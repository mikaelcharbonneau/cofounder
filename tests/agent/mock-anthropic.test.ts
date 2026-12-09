/** The mock Messages API used by the agent tests and by local E2E runs. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import {
  defaultScript,
  httpError,
  reply,
  startMockAnthropic,
  text,
  type MockAnthropic,
} from "../../scripts/test/mock-anthropic";
import { ROOT } from "../helpers/db";

let mock: MockAnthropic;
before(async () => {
  mock = await startMockAnthropic(defaultScript);
});
after(async () => {
  await mock?.close();
});

const client = () => new Anthropic({ apiKey: "test", baseURL: mock.url, maxRetries: 0 });
const ask = (content: string) =>
  client().beta.messages.create({ model: "claude-opus-5-5", max_tokens: 100, messages: [{ role: "user", content }] });

describe("mock Anthropic server", () => {
  test("default script: a new prompt calls create_task and draft_email", async () => {
    const msg = await ask("<workspace>\nCompany: X\n</workspace>\n\nPlan the launch party");
    assert.equal(msg.stop_reason, "tool_use");
    const uses = msg.content.filter((b) => b.type === "tool_use") as Anthropic.Beta.Messages.BetaToolUseBlock[];
    assert.deepEqual(uses.map((u) => u.name), ["create_task", "draft_email"]);
    assert.equal((uses[0].input as { title: string }).title, "Follow up: Plan the launch party");
    assert.equal(msg.model, "claude-opus-5-5");
    assert.equal(msg.usage.input_tokens, 1000);
  });

  test("default script: tool results get a text answer", async () => {
    const msg = await client().beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 100,
      messages: [
        { role: "user", content: "x" },
        { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "create_task", input: {} }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }] },
      ],
    });
    assert.equal(msg.stop_reason, "end_turn");
    assert.equal(msg.content[0].type, "text");
  });

  test("prompt markers: [mock:text] and [mock:error]", async () => {
    const t = await ask("hello [mock:text]");
    assert.equal(t.stop_reason, "end_turn");
    assert.match((t.content[0] as { text: string }).text, /^Mock reply to: hello/);
    await assert.rejects(ask("[mock:error] boom"), (e: unknown) => e instanceof Anthropic.InternalServerError);
  });

  test("scripted steps run in order, then fail loudly", async () => {
    const scripted = await startMockAnthropic([reply([text("one")]), httpError(429, "rate_limit_error")]);
    try {
      const c = new Anthropic({ apiKey: "k", baseURL: scripted.url, maxRetries: 0 });
      const req = { model: "m", max_tokens: 5, messages: [{ role: "user" as const, content: "x" }] };
      assert.equal(((await c.beta.messages.create(req)).content[0] as { text: string }).text, "one");
      await assert.rejects(c.beta.messages.create(req), (e: unknown) => e instanceof Anthropic.RateLimitError);
      await assert.rejects(c.beta.messages.create(req), (e: unknown) => e instanceof Anthropic.InternalServerError);
      assert.equal(scripted.requests.length, 3);
      assert.equal(scripted.requests[0].body.model, "m");
    } finally {
      await scripted.close();
    }
  });

  test("unknown routes are 404 and missing keys are 401", async () => {
    const notFound = await fetch(`${mock.url}/v1/models`);
    assert.equal(notFound.status, 404);
    const noKey = await fetch(`${mock.url}/v1/messages`, { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    assert.equal(noKey.status, 401);
  });

  test("standalone mode listens on --port and serves the default script", async () => {
    const child = spawn(process.execPath, ["--import", "tsx", path.join(ROOT, "scripts/test/mock-anthropic.ts"), "--port", "0"], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    try {
      const url = await new Promise<string>((resolve, reject) => {
        let out = "";
        const timer = setTimeout(() => reject(new Error(`no URL in output: ${out}`)), 15_000);
        child.stdout.on("data", (chunk) => {
          out += chunk;
          const m = out.match(/listening on (http:\/\/[^\s]+)/);
          if (m) {
            clearTimeout(timer);
            resolve(m[1]);
          }
        });
        child.on("exit", (code) => reject(new Error(`exited ${code}: ${out}`)));
      });
      const c = new Anthropic({ apiKey: "test", baseURL: url, maxRetries: 0 });
      const msg = await c.beta.messages.create({
        model: "claude-opus-5-5",
        max_tokens: 10,
        messages: [{ role: "user", content: "Say hi [mock:text]" }],
      });
      assert.match((msg.content[0] as { text: string }).text, /Say hi/);
    } finally {
      child.kill("SIGTERM");
    }
  });
});
