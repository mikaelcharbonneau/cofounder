/**
 * HTTP pieces shared by the MCP server and the REST API: bearer
 * authentication and the RFC 6750 / RFC 9728 challenge that points clients at
 * the OAuth metadata when they have no valid token.
 */
import type { Sql } from "../db";
import { acceptedResources } from "./origin";
import { AuthError, authenticateBearer, bearerToken, type ApiPrincipal } from "./credentials";

/** Scopes a client should ask for when it signs in. */
export const CHALLENGE_SCOPE = "read write";

const quoted = (value: string) => value.replace(/["\\\r\n]/g, " ").trim();

export function wwwAuthenticate(opts: {
  resourceMetadataUrl: string;
  scope?: string;
  error?: "invalid_token" | "insufficient_scope" | null;
  description?: string;
}): string {
  const parts = [`resource_metadata="${quoted(opts.resourceMetadataUrl)}"`];
  if (opts.scope) parts.push(`scope="${quoted(opts.scope)}"`);
  if (opts.error) parts.push(`error="${opts.error}"`);
  if (opts.error && opts.description) parts.push(`error_description="${quoted(opts.description)}"`);
  return `Bearer ${parts.join(", ")}`;
}

/** Resolve the request's bearer token, or throw an AuthError (401). */
export async function authenticateRequest(sql: Sql, request: Request, origin: string): Promise<ApiPrincipal> {
  return authenticateBearer(sql, bearerToken(request.headers), { resources: acceptedResources(origin) });
}

/** A 401 whose WWW-Authenticate header starts the OAuth flow (or explains the bad key). */
export function unauthorizedHeaders(error: AuthError, resourceMetadataUrl: string): Record<string, string> {
  return {
    "www-authenticate": wwwAuthenticate({
      resourceMetadataUrl,
      scope: CHALLENGE_SCOPE,
      error: error.oauthError,
      description: error.message,
    }),
    "cache-control": "no-store",
  };
}

export function clientNameFromUserAgent(request: Request): string | null {
  const ua = request.headers.get("user-agent")?.trim();
  if (!ua) return null;
  // "claude-code/2.1.3 (…)" → "claude-code/2.1.3"
  return ua.split(/\s+/)[0].slice(0, 120) || null;
}
