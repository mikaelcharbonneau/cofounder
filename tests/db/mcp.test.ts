/**
 * The MCP server end to end against a real database, called the way a client
 * would over Streamable HTTP: legacy clients (initialize handshake, 2025-03-26
 * to 2025-11-25) and modern ones (2026-07-28: per-request _meta, mirrored
 * headers, server/discover).
 */
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { BRAND } from "../../src/lib/brand";
import { createCompanySchema } from "../../src/lib/schemas";
import { createApiKey, issueTokenPair } from "../../src/server/api/credentials";
import { OPERATIONS } from "../../src/server/api/operations";
import { handleMcpMethodNotAllowed, handleMcpOptions, handleMcpPost } from "../../src/server/mcp/handler";
import { createCompany, loadChat } from "../../src/server/workspace";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";

const ORIGIN = "https://cofounder.test";
const MODERN = "2026-07-28";

let db: TestDatabase;
let user: { id: string; email: string; name: string };
let companyId: string;
let writeKey: string;
let readKey: string;

before(async () => {
  db = await createTestDatabase();
  user = await createUser(db.sql, "founder@mcp.test", "Founder");
});
after(async () => {
  await db?.drop();
});
beforeEach(async () => {
  companyId = await createCompany(db.sql, user, createCompanySchema.parse({ name: "MCP Co", domain: "mcp.test", goalTitle: "Ten customers" }));
  writeKey = (await createApiKey(db.sql, { companyId, userId: user.id, name: "laptop", scopes: ["read", "write"], timeZone: "UTC" })).secret;
  readKey = (await createApiKey(db.sql, { companyId, userId: user.id, name: "reader", scopes: ["read"] })).secret;
});
afterEach(() => {
  delete process.env.COFOUNDER_API_RATE_LIMIT;
  delete process.env.COFOUNDER_MCP_ALLOWED_ORIGINS;
});

type Body = Record<string, unknown>;
let nextId = 1;

function post(body: unknown, opts: { token?: string | null; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...(opts.token === null ? {} : { authorization: `Bearer ${opts.token ?? writeKey}` }),
    ...opts.headers,
  };
  return handleMcpPost(
    new Request(`${ORIGIN}/mcp`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }),
    { sql: db.sql }
  );
}

/** A request from a legacy client after its initialize handshake. */
async function legacy(method: string, params: Body = {}, opts: { token?: string; version?: string | null } = {}) {
  const version = opts.version === undefined ? "2025-06-18" : opts.version;
  const res = await post(
    { jsonrpc: "2.0", id: nextId++, method, params },
    { token: opts.token, headers: version ? { "mcp-protocol-version": version } : {} }
  );
  return { res, body: (await res.json()) as Body };
}

/** A request from a 2026-07-28 client, with the metadata headers it must send. */
async function modern(
  method: string,
  params: Body = {},
  opts: { token?: string; version?: string; headers?: Record<string, string> } = {}
) {
  const version = opts.version ?? MODERN;
  const headers: Record<string, string> = { "mcp-protocol-version": version, "mcp-method": method };
  if (method === "tools/call" && typeof params.name === "string") headers["mcp-name"] = params.name;
  const res = await post(
    {
      jsonrpc: "2.0",
      id: nextId++,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": version,
          "io.modelcontextprotocol/clientInfo": { name: "claude-code", title: "Claude Code", version: "3.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    },
    { token: opts.token, headers: { ...headers, ...opts.headers } }
  );
  return { res, body: (await res.json()) as Body };
}

const result = (body: Body) => body.result as Body;
const error = (body: Body) => body.error as { code: number; message: string; data?: Body };

describe("transport and auth", () => {
  test("no token: 401 pointing at the OAuth metadata", async () => {
    const res = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, { token: null });
    assert.equal(res.status, 401);
    const challenge = res.headers.get("www-authenticate") ?? "";
    assert.match(challenge, /^Bearer /);
    assert.match(challenge, /resource_metadata="https:\/\/cofounder\.test\/\.well-known\/oauth-protected-resource\/mcp"/);
    assert.match(challenge, /scope="read write"/);
    assert.doesNotMatch(challenge, /error=/);
  });

  test("a bad token: 401 with invalid_token", async () => {
    const res = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { token: "cfk_nope" });
    assert.equal(res.status, 401);
    assert.match(res.headers.get("www-authenticate") ?? "", /error="invalid_token"/);
  });

  test("an OAuth token issued for another server is refused", async () => {
    await db.sql`insert into oauth_clients (client_id, kind, client_name, redirect_uris) values ('c', 'dynamic', 'X', ${["https://x.test/cb"]}) on conflict do nothing`;
    const [g] = await db.sql`
      insert into oauth_grants (client_id, company_id, user_id, scopes, resource)
      values ('c', ${companyId}, ${user.id}, ${["read"]}, 'https://elsewhere.test/mcp') returning id
    `;
    const { accessToken } = await issueTokenPair(db.sql, String(g.id));
    const res = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { token: accessToken });
    assert.equal(res.status, 401);
  });

  test("GET and DELETE are not offered", async () => {
    const res = handleMcpMethodNotAllowed();
    assert.equal(res.status, 405);
    assert.match(res.headers.get("allow") ?? "", /POST/);
  });

  test("foreign browser origins are refused; allowed ones get CORS", async () => {
    const res = await post({ jsonrpc: "2.0", id: 1, method: "ping" }, { headers: { origin: "https://evil.test" } });
    assert.equal(res.status, 403);
    const same = await post({ jsonrpc: "2.0", id: 1, method: "ping" }, { headers: { origin: ORIGIN } });
    assert.equal(same.status, 200);
    process.env.COFOUNDER_MCP_ALLOWED_ORIGINS = "http://localhost:6274";
    const inspector = await post({ jsonrpc: "2.0", id: 1, method: "ping" }, { headers: { origin: "http://localhost:6274" } });
    assert.equal(inspector.status, 200);
    assert.equal(inspector.headers.get("access-control-allow-origin"), "http://localhost:6274");
    const preflight = handleMcpOptions(new Request(`${ORIGIN}/mcp`, { method: "OPTIONS", headers: { origin: "http://localhost:6274" } }));
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /Mcp-Method/);
    const badPreflight = handleMcpOptions(new Request(`${ORIGIN}/mcp`, { method: "OPTIONS", headers: { origin: "https://evil.test" } }));
    assert.equal(badPreflight.status, 403);
  });

  test("malformed bodies and batches", async () => {
    const parse = await post("{not json");
    assert.equal(parse.status, 400);
    assert.equal(error((await parse.json()) as Body).code, -32700);
    const batch = await post([{ jsonrpc: "2.0", id: 1, method: "ping" }]);
    assert.equal(batch.status, 400);
    assert.equal(error((await batch.json()) as Body).code, -32600);
    const noVersion = await post({ id: 1, method: "ping" });
    assert.equal(noVersion.status, 400);
  });

  test("notifications and client responses are accepted with 202", async () => {
    const note = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
    assert.equal(note.status, 202);
    assert.equal(await note.text(), "");
    const response = await post({ jsonrpc: "2.0", id: 5, result: {} });
    assert.equal(response.status, 202);
  });
});

describe("legacy clients (initialize handshake)", () => {
  test("initialize answers the requested revision, without a session", async () => {
    const res = await post({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "cursor", version: "2.0" } },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("mcp-session-id"), null);
    const body = (await res.json()) as Body;
    const init = result(body);
    assert.equal(init.protocolVersion, "2025-06-18");
    assert.deepEqual(init.capabilities, { tools: { listChanged: false } });
    assert.equal((init.serverInfo as Body).name, BRAND.id);
    assert.match(String(init.instructions), /MCP Co \(mcp\.test\)/);
    assert.match(String(init.instructions), /approval/);
    assert.equal(init.resultType, undefined, "legacy results carry no resultType");
  });

  test("an unknown requested revision gets the newest legacy one", async () => {
    const res = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } });
    assert.equal(result((await res.json()) as Body).protocolVersion, "2025-11-25");
  });

  test("ping, tools/list and an unknown method", async () => {
    assert.deepEqual(result((await legacy("ping")).body), {});
    const { body } = await legacy("tools/list");
    const tools = result(body).tools as { name: string; inputSchema: Body; annotations: Body }[];
    assert.equal(tools[0].name, "get_company");
    assert.ok(tools.some((t) => t.name === "draft_email"));
    assert.equal(result(body).ttlMs, undefined);
    const createTask = tools.find((t) => t.name === "create_task")!;
    assert.deepEqual(createTask.inputSchema.required, ["title", "category", "status", "owner", "detail"]);
    assert.equal(createTask.annotations.readOnlyHint, false);
    assert.equal(tools.find((t) => t.name === "list_records")!.annotations.readOnlyHint, true);

    const unknown = await legacy("sampling/createMessage");
    assert.equal(unknown.res.status, 200);
    assert.equal(error(unknown.body).code, -32601);
  });

  test("requests from 2025-03-26 clients carry no version header", async () => {
    const { res, body } = await legacy("tools/list", {}, { version: null });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(result(body).tools));
  });

  test("an unknown version header is refused; a modern header needs _meta", async () => {
    const bad = await legacy("tools/list", {}, { version: "1999-01-01" });
    assert.equal(bad.res.status, 400);
    assert.equal(error(bad.body).code, -32022);
    assert.ok((error(bad.body).data!.supported as string[]).includes(MODERN));
    const mismatch = await legacy("tools/list", {}, { version: MODERN });
    assert.equal(mismatch.res.status, 400);
    assert.equal(error(mismatch.body).code, -32020);
  });

  test("tools/call runs an operation; nullable arguments may be left out", async () => {
    const { body } = await legacy("tools/call", {
      name: "create_task",
      arguments: { title: "Call the printer", category: "Operations", status: "Open", owner: "Agent task", detail: "Get a quote." },
    });
    const call = result(body);
    assert.equal(call.isError, undefined);
    const payload = call.structuredContent as { created: { id: string; title: string } };
    assert.equal(payload.created.title, "Call the printer");
    assert.deepEqual(JSON.parse((call.content as { text: string }[])[0].text), payload);
    const [row] = await db.sql`select title, linked_app from tasks where company_id = ${companyId} and id = ${payload.created.id}`;
    assert.equal(row.title, "Call the printer");
    assert.equal(row.linked_app, null);

    const overview = result((await legacy("tools/call", { name: "get_company", arguments: {} })).body);
    const company = (overview.structuredContent as { company: { name: string }; counts: { tasks: number } });
    assert.equal(company.company.name, "MCP Co");
    assert.ok(company.counts.tasks >= 1);
  });

  test("unknown tools and bad arguments", async () => {
    const unknown = await legacy("tools/call", { name: "launch_rocket", arguments: {} });
    assert.equal(error(unknown.body).code, -32602);
    const bad = result((await legacy("tools/call", { name: "create_task", arguments: { title: 3 } })).body);
    assert.equal(bad.isError, true);
    assert.match(JSON.stringify(bad.structuredContent), /Invalid input for create_task/);
  });
});

describe("modern clients (2026-07-28)", () => {
  test("server/discover", async () => {
    const { res, body } = await modern("server/discover");
    assert.equal(res.status, 200);
    const discover = result(body);
    assert.equal(discover.resultType, "complete");
    assert.deepEqual(discover.supportedVersions, [MODERN, "2025-11-25", "2025-06-18", "2025-03-26"]);
    assert.deepEqual(discover.capabilities, { tools: { listChanged: false } });
    assert.equal(((discover._meta as Body)["io.modelcontextprotocol/serverInfo"] as Body).name, BRAND.id);
    assert.equal(typeof discover.instructions, "string");
    assert.equal(typeof discover.ttlMs, "number");
    assert.equal(discover.cacheScope, "private");
  });

  test("tools/list is cacheable and tools/call carries resultType", async () => {
    const list = result((await modern("tools/list")).body);
    assert.equal(list.resultType, "complete");
    assert.equal(list.cacheScope, "private");
    assert.ok(Number(list.ttlMs) > 0);
    const call = result((await modern("tools/call", { name: "list_records", arguments: { app: "files" } })).body);
    assert.equal(call.resultType, "complete");
    assert.equal((call.structuredContent as { total: number }).total, 1, "the company brief");
  });

  test("headers must mirror the body", async () => {
    const wrongName = await modern("tools/call", { name: "get_company", arguments: {} }, { headers: { "mcp-name": "list_records" } });
    assert.equal(wrongName.res.status, 400);
    assert.equal(error(wrongName.body).code, -32020);
    const wrongMethod = await modern("tools/list", {}, { headers: { "mcp-method": "tools/call" } });
    assert.equal(error(wrongMethod.body).code, -32020);
    const wrongVersion = await modern("tools/list", {}, { headers: { "mcp-protocol-version": "2025-11-25" } });
    assert.equal(error(wrongVersion.body).code, -32020);
    const encoded = await modern(
      "tools/call",
      { name: "get_company", arguments: {} },
      { headers: { "mcp-name": `=?base64?${Buffer.from("get_company").toString("base64")}?=` } }
    );
    assert.equal(encoded.res.status, 200);
  });

  test("an unsupported version lists the supported ones", async () => {
    const { res, body } = await modern("tools/list", {}, { version: "2027-01-01" });
    assert.equal(res.status, 400);
    assert.equal(error(body).code, -32022);
    assert.equal(error(body).data!.requested, "2027-01-01");
    assert.ok((error(body).data!.supported as string[]).includes(MODERN));
  });

  test("unknown methods are a 404 with -32601", async () => {
    const { res, body } = await modern("subscriptions/listen");
    assert.equal(res.status, 404);
    assert.equal(error(body).code, -32601);
  });
});

describe("what a credential may do", () => {
  test("a read-only key sees only read tools and cannot write", async () => {
    const list = result((await legacy("tools/list", {}, { token: readKey })).body);
    const names = (list.tools as { name: string }[]).map((t) => t.name);
    // The lookups come first; the rest follows the agent's own tools, read ones only.
    assert.deepEqual(names.slice(0, 5), ["get_company", "get_record", "list_approvals", "list_records", "read_file"]);
    assert.deepEqual(names, OPERATIONS.filter((op) => op.scope === "read").map((op) => op.name));
    for (const write of ["create_task", "write_file", "draft_email", "propose_domain"]) assert.ok(!names.includes(write), write);
    const call = result(
      (
        await legacy(
          "tools/call",
          { name: "create_task", arguments: { title: "x", category: "Product", status: "Open", owner: "Agent task", detail: "" } },
          { token: readKey }
        )
      ).body
    );
    assert.equal(call.isError, true);
    assert.match(JSON.stringify(call.structuredContent), /read-only/);
    const [{ n }] = await db.sql`select count(*)::int as n from tasks where company_id = ${companyId} and title = 'x'`;
    assert.equal(n, 0);
    const [logged] = await db.sql`select status, ok from api_requests where company_id = ${companyId} order by id desc limit 1`;
    assert.equal(logged.status, 403);
    assert.equal(logged.ok, false);
  });

  test("a draft becomes an approval card in the chat; the API cannot approve it", async () => {
    const { body } = await modern("tools/call", {
      name: "draft_email",
      arguments: { to_name: "Dana", to_email: "dana@shop.test", subject: "Wholesale?", body: "Hi Dana, …" },
    });
    const call = result(body);
    assert.equal(call.isError, undefined);
    const approval = (call.structuredContent as { approval: { id: string; status: string; note: string } }).approval;
    assert.equal(approval.status, "pending");
    assert.match(approval.note, /dashboard/);

    const [row] = await db.sql`select status, turn_id from approvals where id = ${approval.id}`;
    assert.equal(row.status, "pending");
    const chat = await loadChat(db.sql, companyId);
    const turn = chat.find((t) => t.id === row.turn_id);
    assert.ok(turn, "an assistant turn carries the card");
    assert.equal(turn!.role, "assistant");
    assert.match(turn!.text, /^Claude Code \(API key “laptop”\) prepared this over MCP/);
    assert.equal(turn!.toolCalls?.[0].status, "approval_needed");
    assert.equal(turn!.approvals?.[0].id, approval.id);
    const [task] = await db.sql`select owner from tasks where company_id = ${companyId} and id = ${`approval-${approval.id}`}`;
    assert.equal(task.owner, "Agent requires approval");

    const tools = result((await modern("tools/list")).body).tools as { name: string }[];
    assert.ok(!tools.some((t) => /approve|resolve/.test(t.name)), "no tool resolves approvals");

    const pending = result((await modern("tools/call", { name: "list_approvals", arguments: {} })).body);
    assert.deepEqual(
      (pending.structuredContent as { items: { id: string }[] }).items.map((a) => a.id),
      [approval.id]
    );
  });

  test("tool calls are logged and rate limited; listing is not", async () => {
    process.env.COFOUNDER_API_RATE_LIMIT = "2";
    await legacy("tools/list");
    await legacy("tools/call", { name: "get_company", arguments: {} });
    await legacy("tools/call", { name: "get_record", arguments: { app: "files", id: "company-brief" } });
    const limited = result((await legacy("tools/call", { name: "get_company", arguments: {} })).body);
    assert.equal(limited.isError, true);
    assert.match(JSON.stringify(limited.structuredContent), /Too many requests/);
    const rows = await db.sql`select operation, surface, client_name from api_requests where company_id = ${companyId} order by id`;
    assert.deepEqual(rows.map((r) => r.operation), ["get_company", "get_record"]);
    assert.ok(rows.every((r) => r.surface === "mcp"));
  });
});
