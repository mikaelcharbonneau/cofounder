/**
 * The OAuth 2.1 authorization code flow for remote MCP connectors (Claude.ai,
 * ChatGPT, Codex, Claude Code, Cursor): validating the authorization request,
 * the founder's consent, the authorization code, and the token endpoint with
 * PKCE (S256 only), resource indicators (RFC 8707), and refresh-token rotation
 * with reuse detection. Route files stay thin; everything here takes a Db so
 * tests can drive it directly.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { requireMember } from "../access";
import {
  ACCESS_TOKEN_PREFIX,
  AUTH_CODE_PREFIX,
  REFRESH_TOKEN_PREFIX,
  SCOPES,
  generateSecret,
  hashSecret,
  issueTokenPair,
  normalizeScopes,
  revokeGrant,
  type Scope,
} from "../api/credentials";
import { acceptedResources, mcpResource } from "../api/origin";
import type { Db } from "../db";
import { HttpError } from "../errors";
import { safeTimeZone } from "../../lib/time";
import {
  authenticateClient,
  clientDisplayName,
  redirectLabel,
  redirectUriAllowed,
  resolveClient,
  type MetadataFetch,
  type OAuthClient,
} from "./clients";
import { OAuthError } from "./http";
import { BRAND } from "../../lib/brand";

export const AUTH_CODE_TTL_SECONDS = 10 * 60;
export const MAX_STATE_LENGTH = 2000;
/** Scopes clients may ask for that need no consent of their own. */
const IGNORED_SCOPES = new Set(["offline_access"]);

// ---------------------------------------------------------------------------
// Resource indicators (RFC 8707)
// ---------------------------------------------------------------------------

/** Lower-case scheme and host (URL does that), no trailing slash, no fragment. */
export function canonicalResource(raw: string): string | null {
  if (!raw || raw.length > 2000 || raw.includes("#")) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return null;
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}${url.search}`;
}

/** The accepted resource (exactly as acceptedResources() spells it) that `raw` names, or null. */
export function matchResource(raw: string, origin: string): string | null {
  const want = canonicalResource(raw);
  if (!want) return null;
  return acceptedResources(origin).find((r) => canonicalResource(r) === want) ?? null;
}

// ---------------------------------------------------------------------------
// PKCE (RFC 7636, S256 only)
// ---------------------------------------------------------------------------

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

const VERIFIER_RE = /^[A-Za-z0-9\-._~]{43,128}$/;
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

function pkceMatches(verifier: string, challenge: string): boolean {
  if (!VERIFIER_RE.test(verifier)) return false;
  const a = Buffer.from(pkceChallenge(verifier));
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------
// Authorization request
// ---------------------------------------------------------------------------

export type RawParams = URLSearchParams | Record<string, string | string[] | undefined>;

function allValues(params: RawParams, key: string): string[] {
  let values: string[];
  if (params instanceof URLSearchParams) values = params.getAll(key);
  else {
    const v = params[key];
    values = v === undefined ? [] : Array.isArray(v) ? v : [v];
  }
  // RFC 6749 §3.1: a parameter sent without a value is treated as omitted.
  return values.filter((v) => typeof v === "string" && v !== "");
}

/** A single-valued parameter; `repeated` when it was sent more than once with different values. */
function single(params: RawParams, key: string) {
  const values = allValues(params, key);
  return { value: values[0] ?? null, repeated: new Set(values).size > 1 };
}

/** The redirect_uri with response parameters added (RFC 6749 §4.1.2, RFC 9207 iss). */
export function authorizationResponseUrl(redirectUri: string, params: Record<string, string | null | undefined>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined) url.searchParams.set(key, value);
  }
  return url.toString();
}

export interface AuthorizeRequest {
  client: OAuthClient;
  /** The redirect URI to answer to (the one sent, or the only one registered). */
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  /** One of acceptedResources(origin). */
  resource: string;
  /** What the client asked for; consent may narrow it to read. */
  scopes: Scope[];
}

export type AuthorizeCheck =
  | { status: "ok"; request: AuthorizeRequest }
  /** client_id or redirect_uri can't be trusted: show an error page, never redirect. */
  | { status: "invalid"; title: string; message: string }
  /** Anything else: send the error back to the client's redirect URI. */
  | { status: "redirect"; location: string; error: string; description: string };

/**
 * Validate an authorization request (OAuth 2.1 §4.1.1). client_id and
 * redirect_uri are checked first; until both are known good, nothing is
 * redirected anywhere.
 */
export async function checkAuthorizeRequest(
  db: Db,
  params: RawParams,
  opts: { origin: string; fetch?: MetadataFetch; now?: Date }
): Promise<AuthorizeCheck> {
  const invalid = (message: string, title = "This sign-in link doesn't work"): AuthorizeCheck => ({
    status: "invalid",
    title,
    message,
  });

  const clientId = single(params, "client_id");
  if (clientId.repeated) return invalid("client_id was sent more than once.");
  if (!clientId.value) return invalid("The request is missing client_id. Start the connection again from your app.");
  let client: OAuthClient;
  try {
    client = await resolveClient(db, clientId.value, { fetch: opts.fetch, now: opts.now });
  } catch (error) {
    if (error instanceof OAuthError) return invalid(error.message, "This app can't connect");
    throw error;
  }

  const redirect = single(params, "redirect_uri");
  if (redirect.repeated) return invalid("redirect_uri was sent more than once.");
  let redirectUri = redirect.value;
  if (!redirectUri) {
    // OAuth 2.1 §4.1.1: optional only when exactly one URI is registered.
    if (client.redirectUris.length !== 1) return invalid("The request is missing redirect_uri.");
    redirectUri = client.redirectUris[0];
  }
  if (!redirectUriAllowed(client.redirectUris, redirectUri)) {
    return invalid(
      `${redirectLabel(redirectUri)} isn't one of the addresses ${clientDisplayName(client)} registered, so ${BRAND.name} won't send you there.`
    );
  }

  const state = single(params, "state");
  const stateValue = state.value && state.value.length <= MAX_STATE_LENGTH && !state.repeated ? state.value : null;
  const fail = (error: string, description: string): AuthorizeCheck => ({
    status: "redirect",
    location: authorizationResponseUrl(redirectUri, {
      error,
      error_description: description,
      state: stateValue,
      iss: opts.origin,
    }),
    error,
    description,
  });

  for (const key of ["state", "response_type", "code_challenge", "code_challenge_method", "scope"]) {
    if (single(params, key).repeated) return fail("invalid_request", `${key} was sent more than once.`);
  }
  if (state.value && state.value.length > MAX_STATE_LENGTH) {
    return fail("invalid_request", `state can be at most ${MAX_STATE_LENGTH} characters.`);
  }

  const responseType = single(params, "response_type").value;
  if (!responseType) return fail("invalid_request", "response_type is required (use \"code\").");
  if (responseType !== "code") return fail("unsupported_response_type", "Only response_type \"code\" is supported.");

  const challenge = single(params, "code_challenge").value;
  const method = single(params, "code_challenge_method").value;
  if (!challenge) {
    return fail("invalid_request", "PKCE is required: send code_challenge with code_challenge_method S256.");
  }
  if (method !== "S256") return fail("invalid_request", "Only the S256 code_challenge_method is supported.");
  if (!CHALLENGE_RE.test(challenge)) {
    return fail("invalid_request", "code_challenge must be the base64url SHA-256 of the verifier (43 characters).");
  }

  const resources = [...new Set(allValues(params, "resource"))];
  if (resources.length > 1) return fail("invalid_target", "Request access to one resource at a time.");
  const resource = resources.length ? matchResource(resources[0], opts.origin) : mcpResource(opts.origin);
  if (!resource) {
    return fail("invalid_target", `This server issues tokens for ${acceptedResources(opts.origin).join(", ")}.`);
  }

  const scopeParam = single(params, "scope").value;
  let scopes: Scope[] = [...SCOPES];
  if (scopeParam) {
    const tokens = scopeParam.split(" ").filter(Boolean);
    const unknown = tokens.find((t) => !(SCOPES as readonly string[]).includes(t) && !IGNORED_SCOPES.has(t));
    if (unknown) return fail("invalid_scope", `Unknown scope "${unknown.slice(0, 60)}". ${BRAND.name} offers read and write.`);
    const asked = normalizeScopes(tokens);
    if (asked.length) scopes = asked;
  }

  return {
    status: "ok",
    request: { client, redirectUri, state: stateValue, codeChallenge: challenge, resource, scopes },
  };
}

/** Hidden fields the consent form carries back to POST /api/oauth/authorize. */
export function consentFields(request: AuthorizeRequest): Record<string, string> {
  return {
    client_id: request.client.clientId,
    redirect_uri: request.redirectUri,
    response_type: "code",
    code_challenge: request.codeChallenge,
    code_challenge_method: "S256",
    resource: request.resource,
    scope: request.scopes.join(" "),
    ...(request.state !== null ? { state: request.state } : {}),
  };
}

/** The founder clicked Cancel. */
export function denyAuthorization(request: AuthorizeRequest, origin: string): string {
  return authorizationResponseUrl(request.redirectUri, {
    error: "access_denied",
    error_description: "The request was declined.",
    state: request.state,
    iss: origin,
  });
}

/**
 * The founder clicked Allow: record (or refresh) the grant for this client,
 * company, user and resource, and mint a single-use code for the redirect.
 */
export async function approveAuthorization(
  db: Db,
  input: {
    request: AuthorizeRequest;
    userId: string;
    companyId: string;
    /** "read" or "write" (read and write); never more than the client asked for. */
    access: string | readonly string[];
    timeZone?: string | null;
    origin: string;
    now?: Date;
  }
): Promise<{ location: string; grantId: string; code: string; scopes: Scope[] }> {
  await requireMember(db, input.userId, input.companyId);
  const chosen = normalizeScopes(input.access);
  if (chosen.length === 0) throw new HttpError(400, "Pick read only, or read and write.", "invalid");
  const scopes = chosen.filter((s) => input.request.scopes.includes(s));
  if (scopes.length === 0) throw new HttpError(400, "Pick read only, or read and write.", "invalid");
  const timeZone = safeTimeZone(input.timeZone);
  const { request } = input;

  const [existing] = await db`
    select id from oauth_grants
    where client_id = ${request.client.clientId} and company_id = ${input.companyId}
      and user_id = ${input.userId} and resource = ${request.resource} and revoked_at is null
    order by created_at desc
    limit 1
  `;
  let grantId: string;
  if (existing) {
    grantId = String(existing.id);
    await db`update oauth_grants set scopes = ${scopes}, time_zone = ${timeZone} where id = ${grantId}`;
  } else {
    const [row] = await db`
      insert into oauth_grants (client_id, company_id, user_id, scopes, resource, time_zone)
      values (${request.client.clientId}, ${input.companyId}, ${input.userId}, ${scopes}, ${request.resource}, ${timeZone})
      returning id
    `;
    grantId = String(row.id);
  }

  const code = generateSecret(AUTH_CODE_PREFIX);
  const now = input.now ?? new Date();
  await db`
    insert into oauth_codes (code_hash, grant_id, redirect_uri, code_challenge, expires_at)
    values (
      ${hashSecret(code)}, ${grantId}, ${request.redirectUri}, ${request.codeChallenge},
      ${new Date(now.getTime() + AUTH_CODE_TTL_SECONDS * 1000)}
    )
  `;
  const location = authorizationResponseUrl(request.redirectUri, { code, state: request.state, iss: input.origin });
  return { location, grantId, code, scopes };
}

// ---------------------------------------------------------------------------
// Token endpoint
// ---------------------------------------------------------------------------

export interface TokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

type BasicCredentials = { clientId: string; clientSecret: string } | null;

async function stillMember(db: Db, companyId: string, userId: string) {
  const [row] = await db`select 1 from company_members where company_id = ${companyId} and user_id = ${userId}`;
  return Boolean(row);
}

const isExpired = (value: unknown, now: Date) => new Date(value as string).getTime() <= now.getTime();

/** Delete codes and tokens that can no longer be used, now and then. */
export async function pruneExpired(db: Db, probability = 0.05) {
  if (Math.random() >= probability) return;
  // Codes linger an hour past expiry so a late replay still revokes the grant.
  await db`delete from oauth_codes where expires_at < now() - interval '1 hour'`;
  await db`delete from oauth_tokens where expires_at < now()`;
}

/** POST /api/oauth/token: authorization_code and refresh_token grants. */
export async function exchangeToken(
  db: Db,
  params: Record<string, string>,
  opts: { origin: string; basic?: BasicCredentials; now?: Date }
): Promise<TokenResponse> {
  const now = opts.now ?? new Date();
  const grantType = params.grant_type;
  if (!grantType) throw new OAuthError("invalid_request", "grant_type is required.");
  if (grantType !== "authorization_code" && grantType !== "refresh_token") {
    throw new OAuthError("unsupported_grant_type", "Use grant_type authorization_code or refresh_token.");
  }
  const client = await authenticateClient(db, {
    clientId: params.client_id,
    clientSecret: params.client_secret,
    basic: opts.basic ?? null,
  });

  let resource: string | null = null;
  if (params.resource) {
    resource = matchResource(params.resource, opts.origin);
    if (!resource) {
      throw new OAuthError("invalid_target", `This server issues tokens for ${acceptedResources(opts.origin).join(", ")}.`);
    }
  }

  const result =
    grantType === "authorization_code"
      ? await redeemCode(db, client, params, resource, now)
      : await rotateRefreshToken(db, client, params, resource, now);
  await pruneExpired(db);
  return result;
}

async function redeemCode(
  db: Db,
  client: OAuthClient,
  params: Record<string, string>,
  resource: string | null,
  now: Date
): Promise<TokenResponse> {
  const code = params.code;
  if (!code) throw new OAuthError("invalid_request", "code is required.");
  const bad = () => new OAuthError("invalid_grant", "The authorization code is invalid or has expired.");
  if (!code.startsWith(AUTH_CODE_PREFIX) || code.length > 200) throw bad();
  const hash = hashSecret(code);
  const [row] = await db`
    select c.grant_id, c.redirect_uri, c.code_challenge, c.expires_at, c.used_at,
           g.client_id, g.company_id, g.user_id, g.scopes, g.resource, g.revoked_at
    from oauth_codes c join oauth_grants g on g.id = c.grant_id
    where c.code_hash = ${hash}
  `;
  if (!row) throw bad();
  const grantId = String(row.grant_id);
  if (row.used_at) {
    // A replayed code means it leaked: everything issued from this grant goes.
    await revokeGrant(db, grantId);
    throw new OAuthError("invalid_grant", "This authorization code was already used, so the connection was revoked. Connect again.");
  }
  if (row.revoked_at || isExpired(row.expires_at, now)) throw bad();
  if (String(row.client_id) !== client.clientId) {
    throw new OAuthError("invalid_grant", "This authorization code was issued to a different client.");
  }
  if (params.redirect_uri && params.redirect_uri !== String(row.redirect_uri)) {
    throw new OAuthError("invalid_grant", "redirect_uri doesn't match the one in the authorization request.");
  }
  if (!params.code_verifier) throw new OAuthError("invalid_request", "code_verifier is required (PKCE).");
  if (!pkceMatches(params.code_verifier, String(row.code_challenge))) {
    throw new OAuthError("invalid_grant", "The PKCE code_verifier doesn't match the code_challenge.");
  }
  if (resource && resource !== String(row.resource)) {
    throw new OAuthError("invalid_target", "resource doesn't match the one that was authorized.");
  }
  if (!(await stillMember(db, String(row.company_id), String(row.user_id)))) {
    throw new OAuthError("invalid_grant", "The person who approved this connection no longer has access to the company.");
  }
  const claimed = await db`
    update oauth_codes set used_at = now() where code_hash = ${hash} and used_at is null returning grant_id
  `;
  if (claimed.length === 0) {
    await revokeGrant(db, grantId);
    throw new OAuthError("invalid_grant", "This authorization code was already used, so the connection was revoked. Connect again.");
  }
  const pair = await issueTokenPair(db, grantId, now);
  return tokenResponse(pair, normalizeScopes(row.scopes as string[]));
}

async function rotateRefreshToken(
  db: Db,
  client: OAuthClient,
  params: Record<string, string>,
  resource: string | null,
  now: Date
): Promise<TokenResponse> {
  const token = params.refresh_token;
  if (!token) throw new OAuthError("invalid_request", "refresh_token is required.");
  const bad = () => new OAuthError("invalid_grant", "The refresh token is invalid, expired or revoked.");
  if (!token.startsWith(REFRESH_TOKEN_PREFIX) || token.length > 200) throw bad();
  const hash = hashSecret(token);
  const [row] = await db`
    select t.grant_id, t.expires_at, t.used_at,
           g.client_id, g.company_id, g.user_id, g.scopes, g.resource, g.revoked_at
    from oauth_tokens t join oauth_grants g on g.id = t.grant_id
    where t.token_hash = ${hash} and t.kind = 'refresh'
  `;
  if (!row) throw bad();
  const grantId = String(row.grant_id);
  if (String(row.client_id) !== client.clientId) {
    throw new OAuthError("invalid_grant", "This refresh token was issued to a different client.");
  }
  if (row.used_at) {
    // Rotation means a used refresh token should never come back; if it does, one copy was stolen.
    await revokeGrant(db, grantId);
    throw new OAuthError("invalid_grant", "This refresh token was already used, so the connection was revoked. Connect again.");
  }
  if (row.revoked_at || isExpired(row.expires_at, now)) throw bad();
  if (resource && resource !== String(row.resource)) {
    throw new OAuthError("invalid_target", "resource doesn't match the one that was authorized.");
  }

  const granted = normalizeScopes(row.scopes as string[]);
  let scopes = granted;
  if (params.scope) {
    const tokens = params.scope.split(" ").filter(Boolean);
    const unknown = tokens.find((t) => !(SCOPES as readonly string[]).includes(t) && !IGNORED_SCOPES.has(t));
    if (unknown) throw new OAuthError("invalid_scope", `Unknown scope "${unknown.slice(0, 60)}".`);
    const asked = normalizeScopes(tokens);
    if (asked.some((s) => !granted.includes(s))) {
      throw new OAuthError("invalid_scope", "A refresh can't add scopes that weren't granted.");
    }
    if (asked.length) scopes = asked;
  }
  if (!(await stillMember(db, String(row.company_id), String(row.user_id)))) {
    throw new OAuthError("invalid_grant", "The person who approved this connection no longer has access to the company.");
  }

  const claimed = await db`
    update oauth_tokens set used_at = now() where token_hash = ${hash} and used_at is null returning grant_id
  `;
  if (claimed.length === 0) {
    await revokeGrant(db, grantId);
    throw new OAuthError("invalid_grant", "This refresh token was already used, so the connection was revoked. Connect again.");
  }
  if (scopes.length < granted.length) {
    // Tokens take their scopes from the grant, so narrowing applies to the whole connection.
    await db`update oauth_grants set scopes = ${scopes} where id = ${grantId}`;
  }
  const pair = await issueTokenPair(db, grantId, now);
  return tokenResponse(pair, scopes);
}

function tokenResponse(pair: { accessToken: string; refreshToken: string; expiresIn: number }, scopes: Scope[]): TokenResponse {
  return {
    access_token: pair.accessToken,
    token_type: "Bearer",
    expires_in: pair.expiresIn,
    refresh_token: pair.refreshToken,
    scope: scopes.join(" "),
  };
}

// ---------------------------------------------------------------------------
// Revocation (RFC 7009)
// ---------------------------------------------------------------------------

/**
 * Revoke a refresh token (and with it the whole grant) or a single access
 * token. Unknown tokens, and tokens of another client, are ignored: the
 * endpoint answers 200 either way.
 */
export async function revokeToken(
  db: Db,
  params: Record<string, string>,
  opts: { basic?: BasicCredentials } = {}
): Promise<void> {
  const token = params.token;
  if (!token) throw new OAuthError("invalid_request", "token is required.");
  const client =
    opts.basic || params.client_id
      ? await authenticateClient(db, { clientId: params.client_id, clientSecret: params.client_secret, basic: opts.basic ?? null })
      : null;
  if (token.length > 200 || !(token.startsWith(REFRESH_TOKEN_PREFIX) || token.startsWith(ACCESS_TOKEN_PREFIX))) return;
  const hash = hashSecret(token);
  const [row] = await db`
    select t.kind, t.grant_id, g.client_id
    from oauth_tokens t join oauth_grants g on g.id = t.grant_id
    where t.token_hash = ${hash}
  `;
  if (!row) return;
  if (client && String(row.client_id) !== client.clientId) return;
  if (row.kind === "refresh") await revokeGrant(db, String(row.grant_id));
  else await db`delete from oauth_tokens where token_hash = ${hash}`;
}
