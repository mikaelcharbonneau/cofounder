/**
 * HTTP plumbing shared by the OAuth endpoints: RFC 6749 error bodies, CORS for
 * browser-based MCP clients, request parsing with a size cap, and client
 * credentials from an `Authorization: Basic` header.
 */
import { HttpError } from "../errors";
import { BRAND } from "../../lib/brand";

/** An OAuth error (RFC 6749 §5.2, RFC 7591 §3.2.2, RFC 8707 §2). */
export class OAuthError extends HttpError {
  constructor(
    public error: string,
    description: string,
    status = 400
  ) {
    super(status, description, error);
  }
}

/** Metadata, registration, token and revocation answer any origin; none of them use cookies. */
export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function oauthJson(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, {
    status,
    headers: { ...CORS_HEADERS, "Cache-Control": "no-store", Pragma: "no-cache", ...headers },
  });
}

export function oauthErrorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    const headers: Record<string, string> = {};
    if (error.status === 401) headers["WWW-Authenticate"] = `Basic realm="${BRAND.name}", charset="UTF-8"`;
    return oauthJson({ error: error.code ?? "invalid_request", error_description: error.message }, error.status, headers);
  }
  console.error(error);
  return oauthJson({ error: "server_error", error_description: "Something went wrong on our side." }, 500);
}

/** Like `route()`, but errors come back in the OAuth format with CORS headers. */
export function oauthRoute<Args extends unknown[]>(fn: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (error) {
      return oauthErrorResponse(error);
    }
  };
}

export const MAX_BODY_BYTES = 64 * 1024;

async function readText(request: Request, limit = MAX_BODY_BYTES): Promise<string> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > limit) throw new OAuthError("invalid_request", "The request body is too large.", 413);
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      throw new OAuthError("invalid_request", "The request body is too large.", 413);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** A JSON object body (registration). */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  const text = await readText(request);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new OAuthError("invalid_client_metadata", "The request body must be a JSON object.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new OAuthError("invalid_client_metadata", "The request body must be a JSON object.");
  }
  return value as Record<string, unknown>;
}

/**
 * Parameters of a token or revocation request: form-urlencoded as RFC 6749
 * requires, or a flat JSON object for lenient clients. Repeated form fields
 * are refused (RFC 6749 §3.2: parameters MUST NOT be included more than once).
 */
export async function readParams(request: Request): Promise<Record<string, string>> {
  const type = (request.headers.get("content-type") ?? "").toLowerCase();
  const text = await readText(request);
  const out: Record<string, string> = {};
  if (type.includes("application/json")) {
    let value: unknown;
    try {
      value = JSON.parse(text || "{}");
    } catch {
      throw new OAuthError("invalid_request", "The request body is not valid JSON.");
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new OAuthError("invalid_request", "The request body must be a JSON object.");
    }
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === "string") out[key] = v;
      else if (typeof v === "number" || typeof v === "boolean") out[key] = String(v);
    }
    return out;
  }
  const form = new URLSearchParams(text);
  for (const key of new Set(form.keys())) {
    const values = form.getAll(key);
    if (values.length > 1 && key !== "resource") {
      throw new OAuthError("invalid_request", `The ${key} parameter was sent more than once.`);
    }
    if (key === "resource" && new Set(values).size > 1) {
      throw new OAuthError("invalid_target", "Request a token for one resource at a time.");
    }
    out[key] = values[0];
  }
  return out;
}

/** Client credentials from `Authorization: Basic` (RFC 6749 §2.3.1), or null. */
export function basicCredentials(headers: Headers): { clientId: string; clientSecret: string } | null {
  const value = headers.get("authorization");
  if (!value) return null;
  const match = /^Basic\s+([A-Za-z0-9+/=._~-]+)\s*$/i.exec(value);
  if (!match) {
    if (/^Basic\b/i.test(value)) throw new OAuthError("invalid_client", "The Basic authorization header is malformed.", 401);
    return null;
  }
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  if (colon < 0) throw new OAuthError("invalid_client", "The Basic authorization header is malformed.", 401);
  const formDecode = (s: string) => {
    try {
      return decodeURIComponent(s.replace(/\+/g, " "));
    } catch {
      throw new OAuthError("invalid_client", "The Basic authorization header is malformed.", 401);
    }
  };
  return { clientId: formDecode(decoded.slice(0, colon)), clientSecret: formDecode(decoded.slice(colon + 1)) };
}

/**
 * The public origin as seen from a server component, where there is no
 * Request. Mirrors publicOrigin(): COFOUNDER_PUBLIC_URL wins; otherwise the
 * forwarded host and protocol.
 */
export function originFromHeaders(headers: Headers): string {
  const configured = process.env.COFOUNDER_PUBLIC_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const host = (headers.get("x-forwarded-host") ?? headers.get("host") ?? "localhost").split(",")[0].trim();
  const proto = (headers.get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
  return `${proto === "https" ? "https" : "http"}://${host}`;
}
