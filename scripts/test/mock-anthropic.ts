/**
 * A scripted stand-in for the Anthropic Messages API, for tests and local E2E.
 *
 * It answers `POST /v1/messages` with non-streaming Message objects. The
 * SDK's `client.beta.messages.create` (SDK 1.18) sends `POST /v1/messages`
 * (other versions add `?beta=true`; the query is ignored) with the key as
 * `authorization: Bearer <ANTHROPIC_API_KEY>` (older SDKs: `x-api-key`) plus
 * `anthropic-version` and `anthropic-beta` headers; the base URL comes from
 * ANTHROPIC_BASE_URL. Requests with neither auth header get a 401. It never
 * talks to the real API.
 *
 * It also answers the Workload Identity Federation token exchange,
 * `POST /v1/oauth/token` (jwt-bearer grant): any assertion except the string
 * `reject` gets a mock access token valid for 10 minutes. Exchanges are
 * recorded in `tokenExchanges`, not in `requests`.
 *
 * Standalone (for the app or E2E tests):
 *
 *   node --import tsx scripts/test/mock-anthropic.ts --port 4010
 *   ANTHROPIC_API_KEY=test ANTHROPIC_BASE_URL=http://127.0.0.1:4010 npm run dev
 *
 * The default script is stateless, so any number of chats can use it at once:
 * - a new founder message gets one response that calls two tools:
 *   `create_task` (an Open "Agent task" titled "Follow up: <first words of the
 *   prompt>") and `draft_email` (to Sam Rivera <sam@example.com>, which
 *   creates a pending send_email approval card);
 * - a message carrying tool results gets a short text answer ("end_turn").
 * Put one of these markers in the founder's prompt to change the behaviour:
 * - `[mock:text]`  answer in text only, no tools;
 * - `[mock:slow]`  wait 1.5 s before answering (to see progress UI);
 * - `[mock:error]` reply with HTTP 500 (`x-should-retry: false`).
 * Every response reports usage of 1,000 input and 200 output tokens
 * (0.8 cents at Opus 5.5 prices).
 *
 * From tests:
 *
 *   const mock = await startMockAnthropic([
 *     reply([toolUse("create_task", {...})], "tool_use"),
 *     reply([text("Done.")]),
 *   ]);
 *   process.env.ANTHROPIC_BASE_URL = mock.url;
 *   ...
 *   mock.requests[0].body.model; // what the app sent
 *   await mock.close();
 *
 * A script is a list of steps used in order (one per request), or a function
 * of (request, index). A step is a partial Message, a function returning one,
 * or `{ status, body }` for an HTTP error. Requests past the end of a list get
 * a 500 so a test that loops too far fails loudly.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";

export interface RecordedRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: http.IncomingHttpHeaders;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

export interface MockMessage {
  id?: string;
  model?: string;
  content: unknown[];
  stop_reason?: string | null;
  usage?: Record<string, unknown>;
}

export interface MockError {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export type MockStepResult = MockMessage | MockError;
export type MockStep =
  | MockStepResult
  | ((request: RecordedRequest, index: number) => MockStepResult | Promise<MockStepResult>);
export type MockScript = MockStep[] | ((request: RecordedRequest, index: number) => MockStepResult | Promise<MockStepResult>);

export interface MockAnthropic {
  url: string;
  port: number;
  requests: RecordedRequest[];
  /** Bodies of `POST /v1/oauth/token` calls (federation token exchanges). */
  tokenExchanges: Record<string, unknown>[];
  /** Replace the script; the request counter restarts at 0. */
  setScript: (script: MockScript) => void;
  close: () => Promise<void>;
}

export const DEFAULT_USAGE = {
  input_tokens: 1000,
  output_tokens: 200,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  server_tool_use: { web_search_requests: 0 },
};

let idCounter = 0;
const nextId = (prefix: string) => `${prefix}_mock_${(++idCounter).toString(36)}_${Date.now().toString(36)}`;

export const text = (value: string) => ({ type: "text", text: value, citations: null });

export const toolUse = (name: string, input: unknown, id = nextId("toolu")) => ({
  type: "tool_use",
  id,
  name,
  input,
});

export function reply(
  content: unknown[],
  stopReason: string = content.some((b) => (b as { type?: string }).type === "tool_use") ? "tool_use" : "end_turn",
  usage: Partial<typeof DEFAULT_USAGE> = {}
): MockMessage {
  return { content, stop_reason: stopReason, usage: { ...DEFAULT_USAGE, ...usage } };
}

export const httpError = (status: number, type = "api_error", message = "Mock error"): MockError => ({
  status,
  body: { type: "error", error: { type, message } },
  headers: { "x-should-retry": "false" },
});

function isError(step: MockStepResult): step is MockError {
  return typeof (step as MockError).status === "number" && !("content" in step);
}

/** The founder's words in the last user message (after the <workspace> block). */
export function lastPrompt(request: RecordedRequest): string | null {
  const messages = (request.body?.messages ?? []) as { role: string; content: unknown }[];
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") return null;
  if (typeof last.content === "string") return last.content.replace(/^[\s\S]*<\/workspace>\s*/, "");
  if (Array.isArray(last.content)) {
    const textBlock = last.content.find((b: { type?: string }) => b.type === "text") as { text?: string } | undefined;
    return textBlock?.text ? textBlock.text.replace(/^[\s\S]*<\/workspace>\s*/, "") : null;
  }
  return null;
}

export function hasToolResults(request: RecordedRequest): boolean {
  const messages = (request.body?.messages ?? []) as { role: string; content: unknown }[];
  const last = messages[messages.length - 1];
  return Boolean(
    last && Array.isArray(last.content) && last.content.some((b: { type?: string }) => b.type === "tool_result")
  );
}

/** The stateless script used in standalone mode (see the top of this file). */
export async function defaultScript(request: RecordedRequest): Promise<MockStepResult> {
  if (hasToolResults(request)) {
    return reply([
      text("I added a follow-up task and drafted an email to Sam Rivera. It's waiting for your approval in the chat."),
    ]);
  }
  const prompt = (lastPrompt(request) ?? "").trim();
  if (prompt.includes("[mock:slow]")) await new Promise((r) => setTimeout(r, 1500));
  if (prompt.includes("[mock:error]")) return httpError(500, "api_error", "Mock server error");
  if (prompt.includes("[mock:text]")) return reply([text(`Mock reply to: ${prompt.slice(0, 120)}`)]);
  const words = prompt.replace(/\[mock:[a-z]+\]/g, "").trim().split(/\s+/).slice(0, 8).join(" ") || "your request";
  return reply([
    text("On it."),
    toolUse("create_task", {
      title: `Follow up: ${words}`,
      category: "Operations",
      status: "Open",
      owner: "Agent task",
      detail: "Created by the mock Anthropic server.",
      linked_app: "tasks",
    }),
    toolUse("draft_email", {
      to_name: "Sam Rivera",
      to_email: "sam@example.com",
      subject: `About: ${words}`,
      body: "Hi Sam,\n\nThis draft was written by the mock Anthropic server.\n\nBest",
      contact_id: null,
    }),
  ]);
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

export async function startMockAnthropic(
  script: MockScript = defaultScript,
  opts: { port?: number; host?: string; log?: boolean } = {}
): Promise<MockAnthropic> {
  const requests: RecordedRequest[] = [];
  const tokenExchanges: Record<string, unknown>[] = [];
  let current = script;
  let counter = 0;

  const server = http.createServer(async (req, res) => {
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "application/json", "request-id": nextId("req"), ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url ?? "/", "http://mock");
      if (req.method === "POST" && url.pathname === "/v1/oauth/token") {
        let grant: Record<string, unknown> = {};
        try {
          grant = JSON.parse(await readBody(req));
        } catch {
          // fall through to the 400 below
        }
        tokenExchanges.push(grant);
        if (grant.grant_type !== "urn:ietf:params:oauth:grant-type:jwt-bearer" || !grant.assertion || !grant.federation_rule_id || !grant.organization_id) {
          return send(400, { error: "invalid_request", error_description: "Missing jwt-bearer grant fields" });
        }
        if (grant.assertion === "reject") {
          return send(401, { error: "invalid_grant", error_description: "Identity token does not match the federation rule" });
        }
        return send(200, { access_token: `sk-ant-oat01-mock-${tokenExchanges.length}`, token_type: "Bearer", expires_in: 600 });
      }
      if (req.method !== "POST" || url.pathname !== "/v1/messages") {
        return send(404, { type: "error", error: { type: "not_found_error", message: `No mock for ${req.method} ${url.pathname}` } });
      }
      const raw = await readBody(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        return send(400, { type: "error", error: { type: "invalid_request_error", message: "Body is not JSON" } });
      }
      const recorded: RecordedRequest = {
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        body,
      };
      requests.push(recorded);
      const index = counter++;
      if (opts.log) console.log(`[mock-anthropic] #${index} ${req.method} ${req.url} model=${(body as { model?: string }).model}`);

      if (!req.headers["x-api-key"] && !req.headers.authorization) {
        return send(401, { type: "error", error: { type: "authentication_error", message: "Missing API key" } }, { "x-should-retry": "false" });
      }
      if ((body as { stream?: boolean }).stream) {
        return send(400, { type: "error", error: { type: "invalid_request_error", message: "The mock does not stream" } }, { "x-should-retry": "false" });
      }

      let step: MockStep | undefined;
      if (typeof current === "function") step = current;
      else step = current[index];
      if (!step) return send(500, { type: "error", error: { type: "api_error", message: `Mock script has no step ${index}` } }, { "x-should-retry": "false" });

      const result = typeof step === "function" ? await step(recorded, index) : step;
      if (isError(result)) return send(result.status, result.body ?? {}, result.headers);
      send(200, {
        id: result.id ?? nextId("msg"),
        type: "message",
        role: "assistant",
        model: result.model ?? (body as { model?: string }).model ?? "claude-opus-5-5",
        content: result.content,
        stop_reason: result.stop_reason ?? "end_turn",
        stop_sequence: null,
        usage: result.usage ?? DEFAULT_USAGE,
      });
    } catch (error) {
      send(500, { type: "error", error: { type: "api_error", message: String(error) } }, { "x-should-retry": "false" });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? 0, opts.host ?? "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://${opts.host ?? "127.0.0.1"}:${port}`,
    port,
    requests,
    tokenExchanges,
    setScript: (next) => {
      current = next;
      counter = 0;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

// Standalone: node --import tsx scripts/test/mock-anthropic.ts --port 4010
const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const port = Number(flag("--port") ?? process.env.MOCK_ANTHROPIC_PORT ?? 4010);
  const host = flag("--host") ?? "127.0.0.1";
  startMockAnthropic(defaultScript, { port, host, log: true }).then((mock) => {
    console.log(`[mock-anthropic] listening on ${mock.url} (set ANTHROPIC_BASE_URL=${mock.url} and ANTHROPIC_API_KEY=test)`);
    const stop = () => mock.close().then(() => process.exit(0));
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });
}
