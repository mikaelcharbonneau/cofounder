/**
 * The MCP server (Streamable HTTP, stateless), so a founder's own
 * agent (Claude, ChatGPT, Codex, Cursor…) can run the company.
 *
 * It is dual-era:
 *   - Modern clients (protocol 2026-07-28) send their version and capabilities
 *     in every request's `_meta`, mirror the method and tool name into the
 *     Mcp-Method / Mcp-Name headers and may call `server/discover`.
 *   - Legacy clients (2025-03-26 to 2025-11-25) open with `initialize`. No
 *     session is minted: every request stands alone, which those revisions
 *     allow.
 * Every request needs a bearer token (an API key or an OAuth access token);
 * without one the 401 points at the OAuth metadata so connectors can sign in.
 * The server never sends requests of its own, so GET (the old standalone SSE
 * stream) and DELETE (the old session teardown) answer 405.
 */
import { getSql, type Sql } from "../db";
import { HttpError } from "../errors";
import { AuthError, enforceRateLimit, logApiRequest, type ApiPrincipal } from "../api/credentials";
import { clientNameFromUserAgent, authenticateRequest, unauthorizedHeaders } from "../api/http";
import {
  callOperation,
  externalInputSchema,
  getOperation,
  operationsFor,
  resultPayload,
  type Operation,
} from "../api/operations";
import { protectedResourceMetadataUrl, publicOrigin } from "../api/origin";
import { BRAND } from "../../lib/brand";

export const MODERN_VERSIONS = ["2026-07-28"] as const;
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
export const SUPPORTED_VERSIONS: string[] = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];

export const SERVER_INFO = { name: BRAND.id, title: BRAND.name, version: "0.4.0" };

const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_CLIENT_INFO = "io.modelcontextprotocol/clientInfo";
const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

/** JSON-RPC and MCP error codes. */
export const ERR = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  unauthorized: -32000,
  headerMismatch: -32020,
  unsupportedVersion: -32022,
} as const;

const TOOLS_LIST_TTL_MS = 5 * 60 * 1000;
const DISCOVER_TTL_MS = 60 * 60 * 1000;

type JsonRpcId = string | number | null;
type Params = Record<string, unknown> & { _meta?: Record<string, unknown> };

interface Era {
  modern: boolean;
  version: string;
}

export interface McpHandlerOptions {
  sql?: Sql;
  now?: () => Date;
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

function rpcError(id: JsonRpcId, code: number, message: string, data?: unknown) {
  return { jsonrpc: "2.0", id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

function rpcResult(id: JsonRpcId, result: Record<string, unknown>, era: Era) {
  const body = era.modern
    ? {
        resultType: "complete",
        ...result,
        _meta: { ...((result._meta as Record<string, unknown>) ?? {}), [META_SERVER_INFO]: SERVER_INFO },
      }
    : result;
  return { jsonrpc: "2.0", id, result: body };
}

// ---------------------------------------------------------------------------
// Origin checks (DNS-rebinding protection) and CORS for allowed browser clients
// ---------------------------------------------------------------------------

function allowedOrigins(origin: string): Set<string> {
  const extra = (process.env.COFOUNDER_MCP_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return new Set([origin, ...extra]);
}

function corsHeaders(requestOrigin: string | null, allowed: Set<string>): Record<string, string> {
  if (!requestOrigin || !allowed.has(requestOrigin)) return {};
  return {
    "access-control-allow-origin": requestOrigin,
    "access-control-expose-headers": "WWW-Authenticate, MCP-Protocol-Version",
    vary: "Origin",
  };
}

/** Answer CORS preflight for allowed browser-based clients. */
export function handleMcpOptions(request: Request): Response {
  const origin = publicOrigin(request);
  const requestOrigin = request.headers.get("origin");
  const allowed = allowedOrigins(origin);
  if (requestOrigin && !allowed.has(requestOrigin)) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      ...corsHeaders(requestOrigin, allowed),
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers":
        "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID",
      "access-control-max-age": "600",
    },
  });
}

export function handleMcpMethodNotAllowed(): Response {
  return new Response(JSON.stringify(rpcError(null, ERR.invalidRequest, "Method not allowed: send JSON-RPC messages with POST.")), {
    status: 405,
    headers: { allow: "POST, OPTIONS", "content-type": "application/json" },
  });
}

// ---------------------------------------------------------------------------
// Header validation (2026-07-28)
// ---------------------------------------------------------------------------

/** Decode the `=?base64?…?=` sentinel used for non-ASCII header values. */
export function decodeHeaderValue(value: string): string {
  const match = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(value);
  return match ? Buffer.from(match[1], "base64").toString("utf8") : value;
}

const NAME_HEADER_METHODS: Record<string, "name" | "uri"> = {
  "tools/call": "name",
  "resources/read": "uri",
  "prompts/get": "name",
};

function headerMismatch(request: Request, method: string, params: Params, version: string): string | null {
  const headerVersion = request.headers.get("mcp-protocol-version");
  if (!headerVersion) return "Missing MCP-Protocol-Version header.";
  if (headerVersion !== version) {
    return `Header mismatch: MCP-Protocol-Version header value '${headerVersion}' does not match body value '${version}'.`;
  }
  const headerMethod = request.headers.get("mcp-method");
  if (!headerMethod) return "Missing Mcp-Method header.";
  if (headerMethod !== method) {
    return `Header mismatch: Mcp-Method header value '${headerMethod}' does not match body value '${method}'.`;
  }
  const nameField = NAME_HEADER_METHODS[method];
  if (nameField) {
    const raw = request.headers.get("mcp-name");
    if (raw === null) return "Missing Mcp-Name header.";
    const headerName = decodeHeaderValue(raw);
    const bodyName = params[nameField];
    if (typeof bodyName !== "string" || headerName !== bodyName) {
      return `Header mismatch: Mcp-Name header value '${headerName}' does not match body value '${String(bodyName)}'.`;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Methods
// ---------------------------------------------------------------------------

function toolDefinition(op: Operation) {
  return {
    name: op.name,
    title: op.title,
    description: op.needsApproval
      ? `${op.description}\n\nThis only prepares a draft: the founder approves or declines it in the ${BRAND.name} dashboard.`
      : op.description,
    inputSchema: externalInputSchema(op),
    annotations: op.annotations,
  };
}

async function instructionsFor(sql: Sql, principal: ApiPrincipal): Promise<string> {
  const [company] = await sql`select name, domain, tagline from companies where id = ${principal.companyId}`;
  const name = company ? String(company.name) : "this company";
  const access = principal.scopes.includes("write") ? "read and change" : "read (but not change)";
  return [
    `This server runs ${name}${company?.domain ? ` (${company.domain})` : ""} in ${BRAND.name}, an operating system for a small company: Mail, Messages, Tasks, Contacts, Calendar, Roadmap, Domains, Wallet, Files, Social and Ads.`,
    `You act as ${principal.userName || principal.userEmail} and may ${access} the company's records.`,
    "Call get_company first for the goal, status, credit and pending approvals; then list_records and get_record to look things up.",
    `Tools that would reach the outside world (draft_email, draft_social_post, propose_ad_campaign, propose_domain) only prepare a draft and an approval card. A person approves or declines it in the ${BRAND.name} dashboard; you cannot approve it. Check with list_approvals.`,
    "Only save contacts and facts you were given or found in a source you can cite; never invent people or email addresses.",
  ].join("\n");
}

interface DispatchContext {
  request: Request;
  sql: Sql;
  principal: ApiPrincipal;
  era: Era;
  now: () => Date;
}

async function callTool(ctx: DispatchContext, id: JsonRpcId, params: Params) {
  const name = params.name;
  if (typeof name !== "string" || !name) return rpcError(id, ERR.invalidParams, "tools/call needs params.name.");
  if (!getOperation(name)) return rpcError(id, ERR.invalidParams, `Unknown tool: ${name}`);
  const args = params.arguments;
  const meta = params._meta;
  const clientInfo = (meta?.[META_CLIENT_INFO] ?? null) as { name?: unknown; title?: unknown } | null;
  const clientName =
    (typeof clientInfo?.title === "string" && clientInfo.title) ||
    (typeof clientInfo?.name === "string" && clientInfo.name) ||
    clientNameFromUserAgent(ctx.request);

  const started = Date.now();
  const toolResult = (payload: Record<string, unknown>, isError: boolean) =>
    rpcResult(
      id,
      {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
        ...(isError ? { isError: true } : {}),
      },
      ctx.era
    );

  try {
    await enforceRateLimit(ctx.sql, ctx.principal);
  } catch (error) {
    if (error instanceof HttpError && error.status === 429) return toolResult({ error: error.message }, true);
    throw error;
  }

  const outcome = await callOperation(ctx.sql, ctx.principal, name, args, {
    surface: "mcp",
    clientName,
    now: ctx.now(),
  });
  const status = outcome.ok
    ? 200
    : outcome.code === "insufficient_scope"
      ? 403
      : outcome.code === "invalid_arguments"
        ? 400
        : 422;
  await logApiRequest(ctx.sql, ctx.principal, {
    surface: "mcp",
    operation: name,
    status,
    ok: outcome.ok,
    durationMs: Date.now() - started,
    error: outcome.ok ? null : outcome.error,
    clientName,
  });
  if (!outcome.ok) return toolResult({ error: outcome.error }, true);
  return toolResult(resultPayload(outcome), false);
}

async function dispatch(ctx: DispatchContext, id: JsonRpcId, method: string, params: Params) {
  const { era } = ctx;
  switch (method) {
    case "server/discover":
      return rpcResult(
        id,
        {
          supportedVersions: SUPPORTED_VERSIONS,
          capabilities: { tools: { listChanged: false } },
          instructions: await instructionsFor(ctx.sql, ctx.principal),
          ttlMs: DISCOVER_TTL_MS,
          cacheScope: "private",
        },
        era
      );
    case "ping":
      return rpcResult(id, {}, era);
    case "tools/list": {
      const tools = operationsFor(ctx.principal.scopes).map(toolDefinition);
      return rpcResult(id, era.modern ? { tools, ttlMs: TOOLS_LIST_TTL_MS, cacheScope: "private" } : { tools }, era);
    }
    case "tools/call":
      return callTool(ctx, id, params);
    // No resources or prompts yet; empty lists keep clients that ask anyway happy.
    case "resources/list":
      return rpcResult(id, era.modern ? { resources: [], ttlMs: TOOLS_LIST_TTL_MS, cacheScope: "private" } : { resources: [] }, era);
    case "resources/templates/list":
      return rpcResult(
        id,
        era.modern ? { resourceTemplates: [], ttlMs: TOOLS_LIST_TTL_MS, cacheScope: "private" } : { resourceTemplates: [] },
        era
      );
    case "prompts/list":
      return rpcResult(id, era.modern ? { prompts: [], ttlMs: TOOLS_LIST_TTL_MS, cacheScope: "private" } : { prompts: [] }, era);
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export async function handleMcpPost(request: Request, opts: McpHandlerOptions = {}): Promise<Response> {
  const origin = publicOrigin(request);
  const requestOrigin = request.headers.get("origin");
  const allowed = allowedOrigins(origin);
  if (requestOrigin && !allowed.has(requestOrigin)) {
    return json(rpcError(null, ERR.invalidRequest, `Origin ${requestOrigin} is not allowed.`), 403);
  }
  const cors = corsHeaders(requestOrigin, allowed);
  const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    json(body, status, { ...cors, ...headers });

  const sql = opts.sql ?? getSql();
  let principal: ApiPrincipal;
  try {
    principal = await authenticateRequest(sql, request, origin);
  } catch (error) {
    if (error instanceof AuthError) {
      return reply(
        rpcError(null, ERR.unauthorized, error.message),
        401,
        unauthorizedHeaders(error, protectedResourceMetadataUrl(origin))
      );
    }
    throw error;
  }

  let message: unknown;
  try {
    message = JSON.parse(await request.text());
  } catch {
    return reply(rpcError(null, ERR.parse, "Parse error: the body must be one JSON-RPC message."), 400);
  }
  if (Array.isArray(message)) {
    return reply(rpcError(null, ERR.invalidRequest, "Batches are not supported: send one JSON-RPC message per request."), 400);
  }
  if (!message || typeof message !== "object" || (message as { jsonrpc?: unknown }).jsonrpc !== "2.0") {
    return reply(rpcError(null, ERR.invalidRequest, "Invalid request: expected a JSON-RPC 2.0 message."), 400);
  }
  const msg = message as { id?: unknown; method?: unknown; params?: unknown };

  // A response or a notification: nothing to answer.
  if (typeof msg.method !== "string") {
    return "result" in msg || "error" in msg
      ? new Response(null, { status: 202, headers: cors })
      : reply(rpcError(null, ERR.invalidRequest, "Invalid request: missing method."), 400);
  }
  if (msg.id === undefined) return new Response(null, { status: 202, headers: cors });

  const id = msg.id as JsonRpcId;
  if (typeof id !== "string" && typeof id !== "number") {
    return reply(rpcError(null, ERR.invalidRequest, "Invalid request: id must be a string or a number."), 400);
  }
  const method = msg.method;
  if (msg.params !== undefined && (typeof msg.params !== "object" || msg.params === null || Array.isArray(msg.params))) {
    return reply(rpcError(id, ERR.invalidParams, "params must be an object."), 400);
  }
  const params = (msg.params ?? {}) as Params;
  const metaVersion = params._meta?.[META_VERSION];
  const headerVersion = request.headers.get("mcp-protocol-version");

  let era: Era;
  if (method === "initialize") {
    // Legacy handshake: answer with the requested revision when we speak it.
    const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    const version = (LEGACY_VERSIONS as readonly string[]).includes(requested) ? requested : LEGACY_VERSIONS[0];
    return reply(
      rpcResult(
        id,
        {
          protocolVersion: version,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: await instructionsFor(sql, principal),
        },
        { modern: false, version }
      )
    );
  } else if (metaVersion !== undefined) {
    const version = String(metaVersion);
    if (!(MODERN_VERSIONS as readonly string[]).includes(version)) {
      return reply(
        rpcError(id, ERR.unsupportedVersion, "Unsupported protocol version", { supported: SUPPORTED_VERSIONS, requested: version }),
        400
      );
    }
    const mismatch = headerMismatch(request, method, params, version);
    if (mismatch) return reply(rpcError(id, ERR.headerMismatch, mismatch), 400);
    era = { modern: true, version };
  } else {
    // Legacy request after the handshake. Before 2025-06-18 there was no header.
    if (headerVersion && (MODERN_VERSIONS as readonly string[]).includes(headerVersion)) {
      return reply(
        rpcError(id, ERR.headerMismatch, `Header mismatch: MCP-Protocol-Version is ${headerVersion} but the request has no _meta protocol version.`),
        400
      );
    }
    if (headerVersion && !(LEGACY_VERSIONS as readonly string[]).includes(headerVersion)) {
      return reply(
        rpcError(id, ERR.unsupportedVersion, "Unsupported protocol version", { supported: SUPPORTED_VERSIONS, requested: headerVersion }),
        400
      );
    }
    era = { modern: false, version: headerVersion ?? "2025-03-26" };
  }

  const ctx: DispatchContext = { request, sql, principal, era, now: opts.now ?? (() => new Date()) };
  try {
    const result = await dispatch(ctx, id, method, params);
    if (result === null) {
      const error = rpcError(id, ERR.methodNotFound, `Method not found: ${method}`);
      return reply(error, era.modern ? 404 : 200);
    }
    return reply(result);
  } catch (error) {
    console.error("[mcp] request failed", error);
    return reply(rpcError(id, ERR.internal, "Internal error on our side. Try again."), 500);
  }
}
