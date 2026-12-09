/**
 * Credentials that let a founder's own agent reach one company from outside
 * the dashboard: API keys (pasted into Claude Code, Codex, Cursor or a script)
 * and OAuth access tokens (issued to connectors such as Claude.ai or ChatGPT).
 *
 * Every credential belongs to one company and acts as the member who made it.
 * Membership (and the sign-in allowlist) is checked again on every request, so
 * removing someone from a company also cuts off their keys and connectors.
 * Only SHA-256 hashes of secrets are stored.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isEmailAllowed } from "../auth";
import type { Db } from "../db";
import { HttpError } from "../errors";
import { isUuid } from "../workspace";
import { safeTimeZone } from "../../lib/time";

export const SCOPES = ["read", "write"] as const;
export type Scope = (typeof SCOPES)[number];

/** Secret prefixes. They make leaked secrets easy to spot and route lookups. */
export const API_KEY_PREFIX = "cfk_";
export const ACCESS_TOKEN_PREFIX = "cfat_";
export const REFRESH_TOKEN_PREFIX = "cfrt_";
export const AUTH_CODE_PREFIX = "cfac_";
export const CLIENT_SECRET_PREFIX = "cfcs_";

export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;

export type CredentialRef =
  | { kind: "api_key"; id: string; name: string }
  | { kind: "oauth"; id: string; name: string; clientId: string };

/** Who is calling, resolved from a bearer token. */
export interface ApiPrincipal {
  companyId: string;
  userId: string;
  userEmail: string;
  userName: string;
  scopes: Scope[];
  timeZone: string;
  credential: CredentialRef;
}

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** `prefix` + 43 random base62 characters (about 256 bits). */
export function generateSecret(prefix: string): string {
  const bytes = randomBytes(43);
  let out = "";
  // 248 is the largest multiple of 62 below 256; re-draw above it to stay unbiased.
  for (let i = 0; out.length < 43; i++) {
    const b = i < bytes.length ? bytes[i] : randomBytes(1)[0];
    if (b < 248) out += BASE62[b % 62];
  }
  return prefix + out;
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** "read" → ["read"]; "read write" or "write" → ["read", "write"] (write implies read). */
export function normalizeScopes(input: string | readonly string[] | null | undefined): Scope[] {
  const list = (typeof input === "string" ? input.split(/[\s,]+/) : [...(input ?? [])])
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const set = new Set<Scope>();
  for (const s of list) {
    if (s === "write") {
      set.add("read");
      set.add("write");
    } else if (s === "read") {
      set.add("read");
    }
  }
  return SCOPES.filter((s) => set.has(s));
}

export function hasScope(principal: Pick<ApiPrincipal, "scopes">, scope: Scope) {
  return principal.scopes.includes(scope);
}

// ---------------------------------------------------------------------------
// API keys
// ---------------------------------------------------------------------------

export interface ApiKeySummary {
  id: string;
  name: string;
  prefix: string;
  scopes: Scope[];
  createdBy: { id: string; name: string; email: string };
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
}

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

function keySummary(r: Row): ApiKeySummary {
  return {
    id: String(r.id),
    name: String(r.name),
    prefix: String(r.prefix),
    scopes: normalizeScopes(r.scopes as string[]),
    createdBy: {
      id: String(r.created_by),
      name: String(r.creator_name ?? ""),
      email: String(r.creator_email ?? ""),
    },
    createdAt: iso(r.created_at)!,
    lastUsedAt: iso(r.last_used_at),
    expiresAt: iso(r.expires_at),
    revokedAt: iso(r.revoked_at),
  };
}

export const MAX_ACTIVE_KEYS_PER_COMPANY = 25;

export async function createApiKey(
  db: Db,
  input: { companyId: string; userId: string; name: string; scopes: Scope[]; timeZone?: string; expiresAt?: Date | null }
): Promise<{ key: ApiKeySummary; secret: string }> {
  const scopes = normalizeScopes(input.scopes);
  if (scopes.length === 0) throw new HttpError(400, "Pick read or read-and-write access.", "invalid");
  const name = input.name.trim().slice(0, 80) || "API key";
  const [{ active }] = await db`
    select count(*)::int as active from api_keys
    where company_id = ${input.companyId} and revoked_at is null and (expires_at is null or expires_at > now())
  `;
  if (active >= MAX_ACTIVE_KEYS_PER_COMPANY) {
    throw new HttpError(409, `This company already has ${MAX_ACTIVE_KEYS_PER_COMPANY} active keys. Revoke one first.`, "too_many_keys");
  }
  const secret = generateSecret(API_KEY_PREFIX);
  const [row] = await db`
    insert into api_keys (company_id, created_by, name, prefix, token_hash, scopes, time_zone, expires_at)
    values (
      ${input.companyId}, ${input.userId}, ${name}, ${secret.slice(0, API_KEY_PREFIX.length + 6)},
      ${hashSecret(secret)}, ${scopes}, ${safeTimeZone(input.timeZone)}, ${input.expiresAt ?? null}
    )
    returning *
  `;
  const [creator] = await db`select name, email from profiles where id = ${input.userId}`;
  return { key: keySummary({ ...row, creator_name: creator?.name, creator_email: creator?.email }), secret };
}

export async function listApiKeys(db: Db, companyId: string): Promise<ApiKeySummary[]> {
  const rows = await db`
    select k.*, p.name as creator_name, p.email as creator_email
    from api_keys k left join profiles p on p.id = k.created_by
    where k.company_id = ${companyId}
    order by (k.revoked_at is null) desc, k.created_at desc
    limit 100
  `;
  return rows.map(keySummary);
}

/** Members may revoke their own keys; owners and admins may revoke any. */
export async function revokeApiKey(
  db: Db,
  input: { companyId: string; keyId: string; actor: { id: string; role: "owner" | "admin" | "member" } }
) {
  if (!isUuid(input.keyId)) throw new HttpError(404, "Key not found.");
  const [key] = await db`select created_by, revoked_at from api_keys where id = ${input.keyId} and company_id = ${input.companyId}`;
  if (!key) throw new HttpError(404, "Key not found.");
  if (input.actor.role === "member" && String(key.created_by) !== input.actor.id) {
    throw new HttpError(403, "Only the person who made this key, or an owner, can revoke it.", "forbidden");
  }
  if (!key.revoked_at) {
    await db`update api_keys set revoked_at = now() where id = ${input.keyId}`;
  }
}

// ---------------------------------------------------------------------------
// OAuth tokens (issued by src/server/oauth)
// ---------------------------------------------------------------------------

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/** Mint an access token and a refresh token for a grant. */
export async function issueTokenPair(db: Db, grantId: string, now = new Date()): Promise<TokenPair> {
  const accessToken = generateSecret(ACCESS_TOKEN_PREFIX);
  const refreshToken = generateSecret(REFRESH_TOKEN_PREFIX);
  const accessExpires = new Date(now.getTime() + ACCESS_TOKEN_TTL_SECONDS * 1000);
  const refreshExpires = new Date(now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000);
  await db`
    insert into oauth_tokens (token_hash, grant_id, kind, expires_at) values
      (${hashSecret(accessToken)}, ${grantId}, 'access', ${accessExpires}),
      (${hashSecret(refreshToken)}, ${grantId}, 'refresh', ${refreshExpires})
  `;
  return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS };
}

/** Revoke a grant and every token it issued. */
export async function revokeGrant(db: Db, grantId: string) {
  await db`update oauth_grants set revoked_at = coalesce(revoked_at, now()) where id = ${grantId}`;
  await db`delete from oauth_tokens where grant_id = ${grantId}`;
}

// ---------------------------------------------------------------------------
// Authenticating a request
// ---------------------------------------------------------------------------

export function bearerToken(headers: Headers): string | null {
  const value = headers.get("authorization");
  if (!value) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(value);
  return match ? match[1] : null;
}

export class AuthError extends HttpError {
  constructor(
    message: string,
    /** RFC 6750 error code for the WWW-Authenticate header. */
    public oauthError: "invalid_token" | "insufficient_scope" | null = "invalid_token",
    status = 401
  ) {
    super(status, message, oauthError ?? "unauthenticated");
  }
}

async function memberIdentity(db: Db, companyId: string, userId: string) {
  const [row] = await db`
    select p.email, p.name from company_members m
    join profiles p on p.id = m.user_id
    where m.company_id = ${companyId} and m.user_id = ${userId}
  `;
  if (!row) return null;
  const email = String(row.email ?? "");
  if (!isEmailAllowed(email)) return null;
  return { email, name: String(row.name ?? "") };
}

/**
 * Resolve a bearer token to the company and member it acts for, or throw an
 * AuthError (401). `resources` lists the URIs this server answers to; an OAuth
 * token issued for any other resource is refused (RFC 8707 audience check).
 */
export async function authenticateBearer(
  db: Db,
  token: string | null,
  opts: { resources: string[]; now?: Date }
): Promise<ApiPrincipal> {
  if (!token) throw new AuthError("Missing bearer token. Send `Authorization: Bearer <API key or access token>`.", null);
  if (token.length > 200) throw new AuthError("That token is not valid.");
  const hash = hashSecret(token);

  if (token.startsWith(API_KEY_PREFIX)) {
    const [key] = await db`select * from api_keys where token_hash = ${hash}`;
    if (!key || !safeEqualHex(String(key.token_hash), hash)) throw new AuthError("That API key is not valid.");
    if (key.revoked_at) throw new AuthError("That API key was revoked.");
    if (key.expires_at && new Date(key.expires_at) <= (opts.now ?? new Date())) throw new AuthError("That API key has expired.");
    const who = await memberIdentity(db, String(key.company_id), String(key.created_by));
    if (!who) throw new AuthError("The person who made this key no longer has access to the company.");
    await db`
      update api_keys set last_used_at = now()
      where id = ${key.id} and (last_used_at is null or last_used_at < now() - interval '1 minute')
    `;
    return {
      companyId: String(key.company_id),
      userId: String(key.created_by),
      userEmail: who.email,
      userName: who.name,
      scopes: normalizeScopes(key.scopes as string[]),
      timeZone: safeTimeZone(String(key.time_zone)),
      credential: { kind: "api_key", id: String(key.id), name: String(key.name) },
    };
  }

  if (token.startsWith(ACCESS_TOKEN_PREFIX)) {
    const [row] = await db`
      select t.expires_at as token_expires_at, g.*, c.client_name
      from oauth_tokens t
      join oauth_grants g on g.id = t.grant_id
      join oauth_clients c on c.client_id = g.client_id
      where t.token_hash = ${hash} and t.kind = 'access'
    `;
    if (!row) throw new AuthError("That access token is not valid.");
    if (row.revoked_at) throw new AuthError("Access for this connector was revoked.");
    if (new Date(row.token_expires_at) <= (opts.now ?? new Date())) throw new AuthError("That access token has expired.");
    if (!opts.resources.includes(String(row.resource))) {
      throw new AuthError("That access token was issued for a different server.");
    }
    const who = await memberIdentity(db, String(row.company_id), String(row.user_id));
    if (!who) throw new AuthError("The person who connected this app no longer has access to the company.");
    await db`
      update oauth_grants set last_used_at = now()
      where id = ${row.id} and (last_used_at is null or last_used_at < now() - interval '1 minute')
    `;
    return {
      companyId: String(row.company_id),
      userId: String(row.user_id),
      userEmail: who.email,
      userName: who.name,
      scopes: normalizeScopes(row.scopes as string[]),
      timeZone: safeTimeZone(String(row.time_zone)),
      credential: {
        kind: "oauth",
        id: String(row.id),
        name: String(row.client_name || "Connected app"),
        clientId: String(row.client_id),
      },
    };
  }

  throw new AuthError("That token is not valid.");
}

// ---------------------------------------------------------------------------
// Rate limits and the request log
// ---------------------------------------------------------------------------

export function rateLimitPerMinute() {
  const n = Number(process.env.COFOUNDER_API_RATE_LIMIT ?? 120);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 120;
}

/** Throws 429 when this credential made too many logged requests in the last minute. */
export async function enforceRateLimit(db: Db, principal: ApiPrincipal) {
  const limit = rateLimitPerMinute();
  const column = principal.credential.kind === "api_key" ? "api_key_id" : "grant_id";
  const [{ n }] = await db`
    select count(*)::int as n from api_requests
    where ${db(column)} = ${principal.credential.id} and created_at > now() - interval '1 minute'
  `;
  if (n >= limit) {
    throw new HttpError(429, `Too many requests: the limit is ${limit} a minute per key. Wait a moment and retry.`, "rate_limited");
  }
}

export interface ApiRequestLog {
  surface: "mcp" | "rest";
  operation: string;
  status: number;
  ok: boolean;
  durationMs: number;
  error?: string | null;
  clientName?: string | null;
}

export async function logApiRequest(db: Db, principal: ApiPrincipal, entry: ApiRequestLog) {
  const isKey = principal.credential.kind === "api_key";
  await db`
    insert into api_requests (company_id, api_key_id, grant_id, surface, operation, status, ok, duration_ms, error, client_name)
    values (
      ${principal.companyId}, ${isKey ? principal.credential.id : null}, ${isKey ? null : principal.credential.id},
      ${entry.surface}, ${entry.operation.slice(0, 200)}, ${entry.status}, ${entry.ok},
      ${Math.max(0, Math.round(entry.durationMs))}, ${entry.error ? entry.error.slice(0, 500) : null},
      ${entry.clientName ? entry.clientName.slice(0, 120) : null}
    )
  `;
  // Keep the log to 30 days without a scheduled job.
  if (Math.random() < 0.02) {
    await db`delete from api_requests where company_id = ${principal.companyId} and created_at < now() - interval '30 days'`;
  }
}

export interface ApiRequestSummary {
  id: string;
  surface: "mcp" | "rest";
  operation: string;
  status: number;
  ok: boolean;
  durationMs: number;
  error: string | null;
  credential: string;
  clientName: string | null;
  createdAt: string;
}

export async function listApiRequests(db: Db, companyId: string, limit = 50): Promise<ApiRequestSummary[]> {
  const rows = await db`
    select r.*, k.name as key_name, c.client_name as grant_client
    from api_requests r
    left join api_keys k on k.id = r.api_key_id
    left join oauth_grants g on g.id = r.grant_id
    left join oauth_clients c on c.client_id = g.client_id
    where r.company_id = ${companyId}
    order by r.created_at desc, r.id desc
    limit ${Math.min(Math.max(limit, 1), 200)}
  `;
  return rows.map((r) => ({
    id: String(r.id),
    surface: r.surface as "mcp" | "rest",
    operation: String(r.operation),
    status: Number(r.status),
    ok: Boolean(r.ok),
    durationMs: Number(r.duration_ms),
    error: (r.error as string | null) ?? null,
    credential: String(r.key_name ?? r.grant_client ?? "Revoked credential"),
    clientName: (r.client_name as string | null) ?? null,
    createdAt: iso(r.created_at)!,
  }));
}

// ---------------------------------------------------------------------------
// Connected apps (OAuth grants), for the Developer page
// ---------------------------------------------------------------------------

export interface ConnectedApp {
  id: string;
  clientId: string;
  clientName: string;
  clientUri: string | null;
  scopes: Scope[];
  user: { id: string; name: string; email: string };
  createdAt: string;
  lastUsedAt: string | null;
}

export async function listConnectedApps(db: Db, companyId: string): Promise<ConnectedApp[]> {
  const rows = await db`
    select g.*, c.client_name, c.client_uri, p.name as user_name, p.email as user_email
    from oauth_grants g
    join oauth_clients c on c.client_id = g.client_id
    left join profiles p on p.id = g.user_id
    where g.company_id = ${companyId} and g.revoked_at is null
    order by g.created_at desc
    limit 100
  `;
  return rows.map((r) => ({
    id: String(r.id),
    clientId: String(r.client_id),
    clientName: String(r.client_name || "Unnamed app"),
    clientUri: (r.client_uri as string | null) ?? null,
    scopes: normalizeScopes(r.scopes as string[]),
    user: { id: String(r.user_id), name: String(r.user_name ?? ""), email: String(r.user_email ?? "") },
    createdAt: iso(r.created_at)!,
    lastUsedAt: iso(r.last_used_at),
  }));
}

export async function revokeConnectedApp(
  db: Db,
  input: { companyId: string; grantId: string; actor: { id: string; role: "owner" | "admin" | "member" } }
) {
  if (!isUuid(input.grantId)) throw new HttpError(404, "Connection not found.");
  const [grant] = await db`select user_id from oauth_grants where id = ${input.grantId} and company_id = ${input.companyId}`;
  if (!grant) throw new HttpError(404, "Connection not found.");
  if (input.actor.role === "member" && String(grant.user_id) !== input.actor.id) {
    throw new HttpError(403, "Only the person who connected this app, or an owner, can disconnect it.", "forbidden");
  }
  await revokeGrant(db, input.grantId);
}
