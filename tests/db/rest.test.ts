/**
 * The REST API (/api/v1) against a real database, through the same handlers
 * the route files call.
 */
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { createCompanySchema } from "../../src/lib/schemas";
import { createApiKey } from "../../src/server/api/credentials";
import {
  getApprovals,
  getCompany,
  getIndex,
  getRecord,
  getTools,
  listRecords,
  postTool,
} from "../../src/server/api/rest";
import { createCompany, upsertCollectionItems } from "../../src/server/workspace";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";

const ORIGIN = "https://cofounder.test";

let db: TestDatabase;
let user: { id: string; email: string; name: string };
let companyId: string;
let writeKey: string;
let readKey: string;

before(async () => {
  db = await createTestDatabase();
  user = await createUser(db.sql, "founder@rest.test", "Founder");
});
after(async () => {
  await db?.drop();
});
beforeEach(async () => {
  companyId = await createCompany(db.sql, user, createCompanySchema.parse({ name: "REST Co", goalTitle: "Launch" }));
  writeKey = (await createApiKey(db.sql, { companyId, userId: user.id, name: "script", scopes: ["read", "write"] })).secret;
  readKey = (await createApiKey(db.sql, { companyId, userId: user.id, name: "dashboard", scopes: ["read"] })).secret;
});
afterEach(() => {
  delete process.env.COFOUNDER_API_RATE_LIMIT;
});

const opts = () => ({ sql: db.sql });

function req(path: string, init: { method?: string; token?: string | null; body?: unknown } = {}) {
  const headers: Record<string, string> = { "user-agent": "curl/8.9.0" };
  if (init.token !== null) headers.authorization = `Bearer ${init.token ?? writeKey}`;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body),
  });
}

async function body(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

const task = (id: string, title: string) => ({
  id,
  title,
  status: "Open",
  category: "Sales",
  goal: "Grow",
  owner: "Agent task",
  detail: "",
  updatedAt: "Today",
});

describe("REST API", () => {
  test("401 without a key points at the OAuth metadata", async () => {
    const res = await getIndex(req("/api/v1", { token: null }), opts());
    assert.equal(res.status, 401);
    assert.match(res.headers.get("www-authenticate") ?? "", /resource_metadata="https:\/\/cofounder\.test\/\.well-known\/oauth-protected-resource"/);
    assert.equal((await body(res)).code, "unauthenticated");
    const bad = await getIndex(req("/api/v1", { token: "cfk_nope" }), opts());
    assert.equal(bad.status, 401);
    assert.equal((await body(bad)).code, "invalid_token");
  });

  test("the index says which company and access the key has", async () => {
    const res = await getIndex(req("/api/v1", { token: readKey }), opts());
    assert.equal(res.status, 200);
    const b = await body(res);
    assert.equal((b.company as { name: string }).name, "REST Co");
    assert.deepEqual((b.access as { scopes: string[] }).scopes, ["read"]);
    assert.equal((b.endpoints as { mcp: string }).mcp, `${ORIGIN}/mcp`);
  });

  test("company overview", async () => {
    const b = await body(await getCompany(req("/api/v1/company"), opts()));
    assert.equal((b.company as { name: string }).name, "REST Co");
    assert.equal((b.counts as { files: number }).files, 1);
    assert.deepEqual(b.pendingApprovals, []);
    assert.equal((b.connection as { via: string }).via, "API key “script”");
  });

  test("records: list with query and paging, get one, unknown app", async () => {
    await upsertCollectionItems(db.sql, companyId, "tasks", [task("t1", "Alpha launch"), task("t2", "Beta outreach"), task("t3", "Gamma launch")]);
    const all = await body(await listRecords(req("/api/v1/tasks"), "tasks", opts()));
    assert.equal(all.total, 3);
    const page = await body(await listRecords(req("/api/v1/tasks?query=launch&limit=1&offset=1"), "tasks", opts()));
    assert.equal(page.total, 2);
    assert.equal((page.items as unknown[]).length, 1);
    assert.equal(page.limit, 1);
    assert.equal(page.offset, 1);

    const one = await body(await getRecord(req("/api/v1/tasks/t2"), "tasks", "t2", opts()));
    assert.equal((one.item as { title: string }).title, "Beta outreach");
    const missing = await getRecord(req("/api/v1/tasks/nope"), "tasks", "nope", opts());
    assert.equal(missing.status, 404);
    const unknown = await listRecords(req("/api/v1/rockets"), "rockets", opts());
    assert.equal(unknown.status, 404);
    const nan = await listRecords(req("/api/v1/tasks?limit=lots"), "tasks", opts());
    assert.equal(nan.status, 400);
    // Inherited object keys are not apps.
    assert.equal((await listRecords(req("/api/v1/constructor"), "constructor", opts())).status, 404);
  });

  test("the tool catalog says what this key may call", async () => {
    const b = await body(await getTools(req("/api/v1/tools", { token: readKey }), opts()));
    const tools = b.tools as { name: string; allowed: boolean; needsApproval: boolean; inputSchema: Record<string, unknown> }[];
    assert.equal(tools.find((t) => t.name === "get_company")!.allowed, true);
    assert.equal(tools.find((t) => t.name === "create_task")!.allowed, false);
    assert.equal(tools.find((t) => t.name === "draft_email")!.needsApproval, true);
    assert.equal(tools.find((t) => t.name === "create_task")!.inputSchema.type, "object");
  });

  test("POST /tools/{name} runs an operation", async () => {
    const res = await postTool(
      req("/api/v1/tools/create_task", {
        method: "POST",
        body: { title: "Write the FAQ", category: "Product", status: "Open", owner: "Agent task", detail: "Ten questions." },
      }),
      "create_task",
      opts()
    );
    assert.equal(res.status, 200);
    const b = await body(res);
    assert.equal(b.ok, true);
    const id = ((b.result as { created: { id: string } }).created).id;
    const [row] = await db.sql`select title from tasks where company_id = ${companyId} and id = ${id}`;
    assert.equal(row.title, "Write the FAQ");
  });

  test("tool errors map to HTTP statuses", async () => {
    const readOnly = await postTool(
      req("/api/v1/tools/create_task", { method: "POST", token: readKey, body: { title: "x" } }),
      "create_task",
      opts()
    );
    assert.equal(readOnly.status, 403);
    assert.match(readOnly.headers.get("www-authenticate") ?? "", /error="insufficient_scope"/);

    const invalid = await postTool(req("/api/v1/tools/create_task", { method: "POST", body: { title: 1 } }), "create_task", opts());
    assert.equal(invalid.status, 400);
    const unknown = await postTool(req("/api/v1/tools/launch", { method: "POST", body: {} }), "launch", opts());
    assert.equal(unknown.status, 404);
    const badJson = await postTool(req("/api/v1/tools/get_company", { method: "POST", body: "{" }), "get_company", opts());
    assert.equal(badJson.status, 400);
    const notArgs = await postTool(req("/api/v1/tools/get_company", { method: "POST", body: [1] }), "get_company", opts());
    assert.equal(notArgs.status, 400);
    const failed = await postTool(
      req("/api/v1/tools/update_task", { method: "POST", body: { task_id: "missing", status: "Done" } }),
      "update_task",
      opts()
    );
    assert.equal(failed.status, 422);
    assert.match(String((await body(failed)).error), /No task with id missing/);
    // An empty body is no arguments.
    const empty = await postTool(req("/api/v1/tools/get_company", { method: "POST" }), "get_company", opts());
    assert.equal(empty.status, 200);
  });

  test("drafts wait for approval and show up in /approvals", async () => {
    const res = await postTool(
      req("/api/v1/tools/draft_social_post", { method: "POST", body: { platform: "X", text: "We launch Friday." } }),
      "draft_social_post",
      opts()
    );
    const approval = ((await body(res)).result as { approval: { id: string; status: string } }).approval;
    assert.equal(approval.status, "pending");
    const pending = await body(await getApprovals(req("/api/v1/approvals"), opts()));
    assert.deepEqual((pending.items as { id: string }[]).map((a) => a.id), [approval.id]);
    const approved = await body(await getApprovals(req("/api/v1/approvals?status=approved"), opts()));
    assert.deepEqual(approved.items, []);
    assert.equal((await getApprovals(req("/api/v1/approvals?status=yes"), opts())).status, 400);
    const [turn] = await db.sql`select text from chat_turns c join approvals a on a.turn_id = c.id and a.company_id = c.company_id where a.id = ${approval.id}`;
    assert.match(String(turn.text), /^curl\/8\.9\.0 \(API key “script”\) prepared this through the API/);
  });

  test("requests are logged; too many get 429", async () => {
    process.env.COFOUNDER_API_RATE_LIMIT = "2";
    await getIndex(req("/api/v1"), opts());
    await listRecords(req("/api/v1/tasks"), "tasks", opts());
    const limited = await getCompany(req("/api/v1/company"), opts());
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get("retry-after"), "60");
    const rows = await db.sql`select operation, surface, status, client_name from api_requests where company_id = ${companyId} order by id`;
    assert.deepEqual(rows.map((r) => r.operation), ["GET /api/v1", "GET /api/v1/tasks"]);
    assert.ok(rows.every((r) => r.surface === "rest" && r.status === 200 && r.client_name === "curl/8.9.0"));
  });
});
