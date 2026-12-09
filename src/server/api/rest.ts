/**
 * The REST API (/api/v1), for scripts and agents that don't speak MCP.
 *
 * Reads are plain resources; everything that changes the workspace goes
 * through the same operations as MCP (POST /api/v1/tools/{name}), so the
 * rules are identical: write operations need a read-and-write credential, and
 * sending, publishing, launching or buying only prepares an approval card.
 */
import { getSql, type Sql } from "../db";
import { errorResponse, HttpError } from "../errors";
import { loadCollection } from "../workspace";
import { LISTABLE, getItem } from "../agent/tools";
import {
  AuthError,
  enforceRateLimit,
  hasScope,
  logApiRequest,
  type ApiPrincipal,
  type Scope,
} from "./credentials";
import { authenticateRequest, CHALLENGE_SCOPE, clientNameFromUserAgent, unauthorizedHeaders, wwwAuthenticate } from "./http";
import {
  callOperation,
  externalInputSchema,
  OPERATIONS,
  operationsFor,
  resultPayload,
} from "./operations";
import { mcpResource, publicOrigin, restBase } from "./origin";

export interface RestOptions {
  sql?: Sql;
  now?: () => Date;
}

interface RestContext {
  request: Request;
  sql: Sql;
  principal: ApiPrincipal;
  origin: string;
  now: () => Date;
}

const NO_STORE = { "cache-control": "no-store" };

function restMetadataUrl(origin: string) {
  return `${origin}/.well-known/oauth-protected-resource`;
}

function forbidden(origin: string, message: string): Response {
  return Response.json(
    { error: message, code: "insufficient_scope" },
    {
      status: 403,
      headers: {
        ...NO_STORE,
        "www-authenticate": wwwAuthenticate({
          resourceMetadataUrl: restMetadataUrl(origin),
          scope: CHALLENGE_SCOPE,
          error: "insufficient_scope",
          description: message,
        }),
      },
    }
  );
}

/**
 * Authenticate, check scope and rate limit, run, and log the request.
 * `operation` names the request in the Developer page's log.
 */
export async function withApi(
  request: Request,
  opts: RestOptions & { operation: string; scope: Scope },
  fn: (ctx: RestContext) => Promise<Response>
): Promise<Response> {
  const origin = publicOrigin(request);
  const sql = opts.sql ?? getSql();
  const started = Date.now();
  let principal: ApiPrincipal;
  try {
    principal = await authenticateRequest(sql, request, origin);
  } catch (error) {
    if (error instanceof AuthError) {
      return Response.json(
        { error: error.message, code: error.oauthError ?? "unauthenticated" },
        { status: 401, headers: unauthorizedHeaders(error, restMetadataUrl(origin)) }
      );
    }
    return errorResponse(error);
  }

  let response: Response;
  let errorText: string | null = null;
  try {
    if (!hasScope(principal, opts.scope)) {
      response = forbidden(origin, "This credential is read-only.");
    } else {
      try {
        await enforceRateLimit(sql, principal);
      } catch (error) {
        if (error instanceof HttpError && error.status === 429) {
          return Response.json(
            { error: error.message, code: "rate_limited" },
            { status: 429, headers: { ...NO_STORE, "retry-after": "60" } }
          );
        }
        throw error;
      }
      response = await fn({ request, sql, principal, origin, now: opts.now ?? (() => new Date()) });
    }
  } catch (error) {
    response = errorResponse(error);
  }
  if (!response.ok) {
    errorText = await response
      .clone()
      .json()
      .then((b: { error?: unknown }) => (typeof b?.error === "string" ? b.error : null))
      .catch(() => null);
  }
  await logApiRequest(sql, principal, {
    surface: "rest",
    operation: opts.operation,
    status: response.status,
    ok: response.ok,
    durationMs: Date.now() - started,
    error: errorText,
    clientName: clientNameFromUserAgent(request),
  }).catch((error) => console.error("[api] could not log request", error));
  return response;
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

type AppName = keyof typeof LISTABLE;
const isApp = (app: string): app is AppName => Object.prototype.hasOwnProperty.call(LISTABLE, app);

function unknownApp(app: string) {
  return json(
    { error: `Unknown app "${app}". Use one of: ${Object.keys(LISTABLE).join(", ")}.`, code: "not_found" },
    404
  );
}

function intParam(url: URL, name: string, fallback: number, min: number, max: number) {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new HttpError(400, `${name} must be a number.`, "invalid");
  return Math.min(Math.max(Math.trunc(n), min), max);
}

/** Run an operation and turn its outcome into an HTTP response. */
async function operationResponse(ctx: RestContext, name: string, args: unknown) {
  const outcome = await callOperation(ctx.sql, ctx.principal, name, args, {
    surface: "rest",
    clientName: clientNameFromUserAgent(ctx.request),
    now: ctx.now(),
  });
  if (outcome.ok) return json({ ok: true, result: resultPayload(outcome) });
  switch (outcome.code) {
    case "unknown_operation":
      return json({ error: outcome.error, code: "not_found" }, 404);
    case "insufficient_scope":
      return forbidden(ctx.origin, outcome.error);
    case "invalid_arguments":
      return json({ error: outcome.error, code: "invalid" }, 400);
    default:
      return json({ error: outcome.error, code: "tool_error" }, 422);
  }
}

// ---------------------------------------------------------------------------
// Handlers (the route files under src/app/api/v1 call these)
// ---------------------------------------------------------------------------

export function getIndex(request: Request, opts: RestOptions = {}) {
  return withApi(request, { ...opts, operation: "GET /api/v1", scope: "read" }, async (ctx) => {
    const [company] = await ctx.sql`select id, slug, name, domain from companies where id = ${ctx.principal.companyId}`;
    const base = restBase(ctx.origin);
    return json({
      company: company ? { id: String(company.id), slug: String(company.slug), name: String(company.name), domain: String(company.domain ?? "") } : null,
      access: {
        actsAs: { name: ctx.principal.userName, email: ctx.principal.userEmail },
        credential: ctx.principal.credential.kind === "api_key" ? `API key “${ctx.principal.credential.name}”` : ctx.principal.credential.name,
        scopes: ctx.principal.scopes,
      },
      endpoints: {
        company: `GET ${base}/company`,
        approvals: `GET ${base}/approvals?status=pending|approved|dismissed|all`,
        records: `GET ${base}/{app}?query=&limit=&offset=  (app: ${Object.keys(LISTABLE).join(", ")})`,
        record: `GET ${base}/{app}/{id}`,
        tools: `GET ${base}/tools`,
        callTool: `POST ${base}/tools/{name}  (JSON body: the tool's arguments)`,
        mcp: mcpResource(ctx.origin),
      },
      notes: [
        "Sending email, publishing posts, launching ads and buying domains only create approval cards; a person approves them in the dashboard.",
        "Fields that accept null may be left out of tool arguments.",
      ],
    });
  });
}

export function getCompany(request: Request, opts: RestOptions = {}) {
  return withApi(request, { ...opts, operation: "GET /api/v1/company", scope: "read" }, (ctx) =>
    operationResponse(ctx, "get_company", {}).then(async (res) => {
      if (!res.ok) return res;
      const body = (await res.json()) as { result: unknown };
      return json(body.result);
    })
  );
}

export function getApprovals(request: Request, opts: RestOptions = {}) {
  return withApi(request, { ...opts, operation: "GET /api/v1/approvals", scope: "read" }, async (ctx) => {
    const url = new URL(request.url);
    const status = url.searchParams.get("status") ?? "pending";
    if (!["pending", "approved", "dismissed", "all"].includes(status)) {
      return json({ error: "status must be pending, approved, dismissed or all.", code: "invalid" }, 400);
    }
    const res = await operationResponse(ctx, "list_approvals", { status, limit: intParam(url, "limit", 25, 1, 100) });
    if (!res.ok) return res;
    const body = (await res.json()) as { result: unknown };
    return json(body.result);
  });
}

export function getTools(request: Request, opts: RestOptions = {}) {
  return withApi(request, { ...opts, operation: "GET /api/v1/tools", scope: "read" }, async (ctx) => {
    const allowed = new Set(operationsFor(ctx.principal.scopes).map((op) => op.name));
    return json({
      tools: OPERATIONS.map((op) => ({
        name: op.name,
        title: op.title,
        description: op.description,
        scope: op.scope,
        needsApproval: op.needsApproval,
        allowed: allowed.has(op.name),
        endpoint: `POST ${restBase(ctx.origin)}/tools/${op.name}`,
        inputSchema: externalInputSchema(op),
      })),
    });
  });
}

export function postTool(request: Request, name: string, opts: RestOptions = {}) {
  return withApi(request, { ...opts, operation: `POST /api/v1/tools/${name.slice(0, 64)}`, scope: "read" }, async (ctx) => {
    const text = await request.text();
    let args: unknown = {};
    if (text.trim()) {
      try {
        args = JSON.parse(text);
      } catch {
        return json({ error: "Invalid JSON body.", code: "invalid" }, 400);
      }
    }
    return operationResponse(ctx, name, args);
  });
}

export function listRecords(request: Request, app: string, opts: RestOptions = {}) {
  return withApi(request, { ...opts, operation: `GET /api/v1/${app.slice(0, 40)}`, scope: "read" }, async (ctx) => {
    if (!isApp(app)) return unknownApp(app);
    const url = new URL(request.url);
    const limit = intParam(url, "limit", 50, 1, 200);
    const offset = intParam(url, "offset", 0, 0, 1_000_000);
    const q = url.searchParams.get("query")?.trim().toLowerCase();
    const items = await loadCollection<Record<string, unknown>>(ctx.sql, ctx.principal.companyId, LISTABLE[app]);
    const matched = q ? items.filter((it) => JSON.stringify(it).toLowerCase().includes(q)) : items;
    return json({ app, total: matched.length, limit, offset, items: matched.slice(offset, offset + limit) });
  });
}

export function getRecord(request: Request, app: string, id: string, opts: RestOptions = {}) {
  return withApi(request, { ...opts, operation: `GET /api/v1/${app.slice(0, 40)}/{id}`, scope: "read" }, async (ctx) => {
    if (!isApp(app)) return unknownApp(app);
    const item = await getItem<Record<string, unknown>>(ctx.sql, ctx.principal.companyId, LISTABLE[app], id);
    if (!item) return json({ error: `No ${app} record with id ${id}.`, code: "not_found" }, 404);
    return json({ app, item });
  });
}
