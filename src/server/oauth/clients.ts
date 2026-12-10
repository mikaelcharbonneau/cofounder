/**
 * OAuth clients: Dynamic Client Registration (RFC 7591, kept for older MCP
 * clients) and Client ID Metadata Documents (the MCP default: the client_id is
 * an https URL serving the client's metadata, fetched and cached here).
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Db } from "../db";
import { CLIENT_SECRET_PREFIX, generateSecret, hashSecret, safeEqualHex } from "../api/credentials";
import { OAuthError } from "./http";
import { BRAND } from "../../lib/brand";

export type TokenEndpointAuthMethod = "none" | "client_secret_post" | "client_secret_basic";
export const TOKEN_ENDPOINT_AUTH_METHODS: TokenEndpointAuthMethod[] = ["none", "client_secret_post", "client_secret_basic"];

export interface OAuthClient {
  clientId: string;
  kind: "dynamic" | "metadata_document";
  clientName: string;
  clientUri: string | null;
  logoUri: string | null;
  redirectUris: string[];
  tokenEndpointAuthMethod: TokenEndpointAuthMethod;
  /** The hash of a client secret (confidential dynamic clients only). */
  clientSecretHash: string | null;
  fetchedAt: Date | null;
}

export const MAX_REDIRECT_URIS = 20;
export const MAX_URI_LENGTH = 2000;
export const MAX_CLIENT_ID_LENGTH = 2000;
export const MAX_NAME_LENGTH = 200;
export const DYNAMIC_CLIENT_ID_PREFIX = "cfc_";

/** Metadata documents are refetched after an hour; a stale copy covers a day of the client's site being down. */
export const METADATA_DOCUMENT_TTL_MS = 60 * 60 * 1000;
export const METADATA_DOCUMENT_STALE_MS = 24 * 60 * 60 * 1000;
export const METADATA_DOCUMENT_MAX_BYTES = 64 * 1024;
export const METADATA_DOCUMENT_TIMEOUT_MS = 5000;

// ---------------------------------------------------------------------------
// Redirect URIs
// ---------------------------------------------------------------------------

/** Schemes a browser would run or read locally instead of handing to an app. */
const BLOCKED_SCHEMES = new Set([
  "javascript",
  "data",
  "file",
  "vbscript",
  "blob",
  "about",
  "filesystem",
  "view-source",
  "ftp",
  "ws",
  "wss",
]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Why a redirect URI is unacceptable, or null when it is fine: https on any
 * host, http only on loopback, or a private-use scheme such as cursor:// or
 * vscode://. Never javascript:, data:, file: and friends; never a fragment or
 * credentials.
 */
export function redirectUriProblem(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return "Each redirect URI must be a non-empty string.";
  if (raw.length > MAX_URI_LENGTH) return `Redirect URIs can be at most ${MAX_URI_LENGTH} characters.`;
  if (/[\s<>"`\\]/.test(raw) || /[\u0000-\u001f\u007f]/.test(raw)) return `${raw.slice(0, 100)} contains characters a URI can't have.`;
  if (raw.includes("#")) return "Redirect URIs must not contain a fragment (#).";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return `${raw.slice(0, 100)} is not an absolute URI.`;
  }
  const scheme = url.protocol.slice(0, -1).toLowerCase();
  if (BLOCKED_SCHEMES.has(scheme)) return `The ${scheme}: scheme can't be used for redirects.`;
  if (url.username || url.password) return "Redirect URIs must not contain a user name or password.";
  if (scheme === "https") {
    if (!url.hostname) return "https redirect URIs need a host.";
    return null;
  }
  if (scheme === "http") {
    if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
      return "http redirect URIs are only allowed for localhost, 127.0.0.1 or [::1]; use https.";
    }
    return null;
  }
  // A private-use scheme for a native app (RFC 8252 §7.1).
  if (!/^[a-z][a-z0-9+.-]*$/.test(scheme)) return `${scheme}: is not a valid URI scheme.`;
  return null;
}

export function isLoopbackRedirect(uri: string): boolean {
  try {
    const url = new URL(uri);
    return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Exact string match against the registered URIs, except that a loopback http
 * URI may use any port (RFC 8252 §7.3, OAuth 2.1 §8.4.2): native apps pick a
 * free port each time they sign in.
 */
export function redirectUriAllowed(registered: readonly string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  if (redirectUriProblem(requested) || !isLoopbackRedirect(requested)) return false;
  const want = new URL(requested);
  return registered.some((r) => {
    if (!isLoopbackRedirect(r)) return false;
    const have = new URL(r);
    return (
      have.hostname.toLowerCase() === want.hostname.toLowerCase() &&
      have.pathname === want.pathname &&
      have.search === want.search
    );
  });
}

/** What the consent screen shows for "you'll be sent back to …". */
export function redirectLabel(uri: string): string {
  try {
    const url = new URL(uri);
    if (url.protocol === "http:" || url.protocol === "https:") return url.host;
    return url.host ? `${url.protocol}//${url.host}` : url.protocol.slice(0, -1);
  } catch {
    return uri.slice(0, 80);
  }
}

// ---------------------------------------------------------------------------
// Client metadata (shared by registration and metadata documents)
// ---------------------------------------------------------------------------

interface ParsedMetadata {
  clientName: string;
  clientUri: string | null;
  logoUri: string | null;
  redirectUris: string[];
  tokenEndpointAuthMethod: TokenEndpointAuthMethod;
  metadata: Record<string, unknown>;
}

/** Strip control and bidi-override characters so a name can't disguise itself. */
function cleanName(value: string) {
  return value
    .replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function optionalString(doc: Record<string, unknown>, key: string, max = MAX_NAME_LENGTH): string | null {
  const value = doc[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new OAuthError("invalid_client_metadata", `${key} must be a string.`);
  if (value.length > max) throw new OAuthError("invalid_client_metadata", `${key} can be at most ${max} characters.`);
  return value;
}

function optionalWebUrl(doc: Record<string, unknown>, key: string): string | null {
  const value = optionalString(doc, key, MAX_URI_LENGTH);
  if (!value) return null;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return value;
  } catch {
    // fall through
  }
  throw new OAuthError("invalid_client_metadata", `${key} must be an http or https URL.`);
}

function parseClientMetadata(doc: Record<string, unknown>, kind: OAuthClient["kind"]): ParsedMetadata {
  const uris = doc.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0) {
    throw new OAuthError("invalid_redirect_uri", "redirect_uris must be a non-empty array.");
  }
  if (uris.length > MAX_REDIRECT_URIS) {
    throw new OAuthError("invalid_redirect_uri", `Register at most ${MAX_REDIRECT_URIS} redirect URIs.`);
  }
  for (const uri of uris) {
    const problem = redirectUriProblem(uri);
    if (problem) throw new OAuthError("invalid_redirect_uri", problem);
  }
  const redirectUris = [...new Set(uris as string[])];

  const method = doc.token_endpoint_auth_method ?? "none";
  let tokenEndpointAuthMethod: TokenEndpointAuthMethod;
  if (kind === "metadata_document") {
    if (method === "private_key_jwt") {
      throw new OAuthError(
        "invalid_client_metadata",
        `This client authenticates with private_key_jwt, which ${BRAND.name} doesn't support yet. Publish the metadata document with token_endpoint_auth_method "none" (PKCE protects the code).`
      );
    }
    if (method !== "none") {
      throw new OAuthError(
        "invalid_client_metadata",
        `Client ID Metadata Documents can't use token_endpoint_auth_method ${JSON.stringify(method).slice(0, 60)}; use "none".`
      );
    }
    tokenEndpointAuthMethod = "none";
  } else {
    if (typeof method !== "string" || !TOKEN_ENDPOINT_AUTH_METHODS.includes(method as TokenEndpointAuthMethod)) {
      throw new OAuthError(
        "invalid_client_metadata",
        `token_endpoint_auth_method must be one of ${TOKEN_ENDPOINT_AUTH_METHODS.join(", ")}.`
      );
    }
    tokenEndpointAuthMethod = method as TokenEndpointAuthMethod;
  }

  const grantTypes = doc.grant_types;
  if (grantTypes !== undefined && grantTypes !== null) {
    if (!Array.isArray(grantTypes) || !grantTypes.every((g) => typeof g === "string")) {
      throw new OAuthError("invalid_client_metadata", "grant_types must be an array of strings.");
    }
    if (!grantTypes.includes("authorization_code")) {
      throw new OAuthError("invalid_client_metadata", "grant_types must include authorization_code.");
    }
  }
  const responseTypes = doc.response_types;
  if (responseTypes !== undefined && responseTypes !== null) {
    if (!Array.isArray(responseTypes) || !responseTypes.includes("code")) {
      throw new OAuthError("invalid_client_metadata", "response_types must include code.");
    }
  }

  const name = optionalString(doc, "client_name");
  const metadata: Record<string, unknown> = {};
  for (const key of ["scope", "software_id", "software_version", "application_type"]) {
    const value = optionalString(doc, key);
    if (value) metadata[key] = value;
  }
  return {
    clientName: name ? cleanName(name) : "",
    clientUri: optionalWebUrl(doc, "client_uri"),
    logoUri: optionalWebUrl(doc, "logo_uri"),
    redirectUris,
    tokenEndpointAuthMethod,
    metadata,
  };
}

type Row = Record<string, unknown>;

function toClient(r: Row): OAuthClient {
  return {
    clientId: String(r.client_id),
    kind: r.kind as OAuthClient["kind"],
    clientName: String(r.client_name ?? ""),
    clientUri: (r.client_uri as string | null) ?? null,
    logoUri: (r.logo_uri as string | null) ?? null,
    redirectUris: (r.redirect_uris as string[]) ?? [],
    tokenEndpointAuthMethod: r.token_endpoint_auth_method as TokenEndpointAuthMethod,
    clientSecretHash: (r.client_secret_hash as string | null) ?? null,
    fetchedAt: r.fetched_at ? new Date(r.fetched_at as string) : null,
  };
}

/** The name to show for a client: its client_name, else its host. */
export function clientDisplayName(client: Pick<OAuthClient, "clientName" | "clientId" | "clientUri" | "kind">): string {
  if (client.clientName) return client.clientName;
  const source = client.kind === "metadata_document" ? client.clientId : client.clientUri;
  if (source) {
    try {
      return new URL(source).host;
    } catch {
      // fall through
    }
  }
  return "An unnamed app";
}

// ---------------------------------------------------------------------------
// Dynamic Client Registration (RFC 7591)
// ---------------------------------------------------------------------------

/** Register a client; returns the RFC 7591 §3.2.1 response body (sent with 201). */
export async function registerClient(db: Db, body: Record<string, unknown>, now = new Date()) {
  const parsed = parseClientMetadata(body, "dynamic");
  const clientId = generateSecret(DYNAMIC_CLIENT_ID_PREFIX);
  const secret = parsed.tokenEndpointAuthMethod === "none" ? null : generateSecret(CLIENT_SECRET_PREFIX);
  await db`
    insert into oauth_clients (
      client_id, kind, client_name, client_uri, logo_uri, redirect_uris,
      token_endpoint_auth_method, client_secret_hash, metadata, created_at
    ) values (
      ${clientId}, 'dynamic', ${parsed.clientName}, ${parsed.clientUri}, ${parsed.logoUri}, ${parsed.redirectUris},
      ${parsed.tokenEndpointAuthMethod}, ${secret ? hashSecret(secret) : null}, ${db.json(parsed.metadata as never)}, ${now}
    )
  `;
  // Registration is open, so forget clients nobody ever authorized.
  if (Math.random() < 0.02) {
    await db`
      delete from oauth_clients c
      where c.kind = 'dynamic' and c.created_at < now() - interval '30 days'
        and not exists (select 1 from oauth_grants g where g.client_id = c.client_id)
    `;
  }
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(now.getTime() / 1000),
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    client_name: parsed.clientName || undefined,
    client_uri: parsed.clientUri ?? undefined,
    logo_uri: parsed.logoUri ?? undefined,
    redirect_uris: parsed.redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: parsed.tokenEndpointAuthMethod,
    ...parsed.metadata,
  };
}

// ---------------------------------------------------------------------------
// Client ID Metadata Documents
// ---------------------------------------------------------------------------

export type MetadataFetch = (url: string, init: RequestInit) => Promise<Response>;

/** True for an IP address (no brackets) that is not on the public internet. */
export function isPrivateIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    // IPv4-mapped (::ffff:a.b.c.d or ::ffff:7f00:1): judge the IPv4 address.
    const mapped = /^::ffff:(.+)$/.exec(lower);
    if (mapped) {
      const rest = mapped[1];
      if (isIP(rest) === 4) return isPrivateIp(rest);
      const groups = rest.split(":");
      if (groups.length === 2) {
        const hi = parseInt(groups[0], 16);
        const lo = parseInt(groups[1], 16);
        return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
      }
      return true;
    }
    // Only global unicast (2000::/3) is public; refuse 6to4, Teredo and documentation ranges too.
    const first = lower.startsWith("::") ? 0 : parseInt(lower.split(":")[0], 16);
    if (!(first >= 0x2000 && first <= 0x3fff)) return true;
    if (first === 0x2002) return true;
    if (/^2001:(0?db8|0{0,4}):/.test(lower)) return true;
    return false;
  }
  return false;
}

/** localhost names and private, loopback or link-local IP literals. */
export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (isIP(bare)) return isPrivateIp(bare);
  // A dotless name only resolves inside a private network.
  return !host.includes(".");
}

/** A client_id that names a metadata document: https, a host, and a path. */
export function isMetadataDocumentClientId(clientId: string): boolean {
  if (!clientId.startsWith("https://")) return false;
  try {
    const url = new URL(clientId);
    return url.protocol === "https:" && url.pathname.length > 1;
  } catch {
    return false;
  }
}

/** Why a metadata document URL is unacceptable (draft-ietf-oauth-client-id-metadata-document §3), or null. */
export function metadataDocumentUrlProblem(clientId: string): string | null {
  if (clientId.length > MAX_CLIENT_ID_LENGTH) return "The client_id URL is too long.";
  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    return "The client_id is not a valid URL.";
  }
  if (url.protocol !== "https:") return "A client_id URL must use https.";
  if (url.username || url.password) return "A client_id URL must not contain a user name or password.";
  if (clientId.includes("#")) return "A client_id URL must not contain a fragment.";
  if (url.pathname.length <= 1) return "A client_id URL must have a path, such as https://example.com/client.json.";
  const rawPath = clientId.slice(clientId.indexOf("/", "https://".length)).split(/[?#]/)[0];
  if (rawPath.split("/").some((segment) => segment === "." || segment === ".." || /^%2e%2e?$/i.test(segment) || /^\.?%2e$/i.test(segment))) {
    return "A client_id URL must not contain . or .. path segments.";
  }
  if (isBlockedHost(url.hostname)) return "A client_id URL can't point at localhost or a private network address.";
  return null;
}

/** The real fetch, refusing hosts that resolve to private addresses. */
const defaultMetadataFetch: MetadataFetch = async (url, init) => {
  const { hostname } = new URL(url);
  const bare = hostname.startsWith("[") ? hostname.slice(1, -1) : hostname;
  if (!isIP(bare)) {
    const addresses = await lookup(bare, { all: true, verbatim: true });
    if (addresses.length === 0 || addresses.some((a) => isPrivateIp(a.address))) {
      throw new Error("The client_id host resolves to a private network address.");
    }
  }
  return fetch(url, init);
};

async function readCapped(response: Response, limit: number): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > limit) throw new Error("too large");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      throw new Error("too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Fetch and validate a Client ID Metadata Document. Throws OAuthError(invalid_client) with a readable reason. */
export async function fetchClientMetadataDocument(clientId: string, fetchImpl: MetadataFetch = defaultMetadataFetch) {
  const problem = metadataDocumentUrlProblem(clientId);
  if (problem) throw new OAuthError("invalid_client", problem);
  const where = `the client's metadata document (${clientId.slice(0, 200)})`;
  let response: Response;
  try {
    response = await fetchImpl(clientId, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(METADATA_DOCUMENT_TIMEOUT_MS),
      headers: { accept: "application/json" },
      cache: "no-store",
    });
  } catch {
    throw new OAuthError("invalid_client", `Couldn't fetch ${where}.`);
  }
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    throw new OAuthError("invalid_client", `Fetching ${where} returned HTTP ${response.status}.`);
  }
  let text: string;
  try {
    text = await readCapped(response, METADATA_DOCUMENT_MAX_BYTES);
  } catch {
    throw new OAuthError("invalid_client", `${where} is larger than ${METADATA_DOCUMENT_MAX_BYTES / 1024} KB or could not be read.`);
  }
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new OAuthError("invalid_client", `${where} is not valid JSON.`);
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    throw new OAuthError("invalid_client", `${where} must be a JSON object.`);
  }
  const record = doc as Record<string, unknown>;
  if (record.client_id !== clientId) {
    throw new OAuthError("invalid_client", `The client_id inside ${where} doesn't match its URL.`);
  }
  try {
    return parseClientMetadata(record, "metadata_document");
  } catch (error) {
    if (error instanceof OAuthError) throw new OAuthError("invalid_client", `${where} is invalid: ${error.message}`);
    throw error;
  }
}

/** A registered client, without fetching anything (token and revocation endpoints). */
export async function getClient(db: Db, clientId: string): Promise<OAuthClient | null> {
  if (!clientId || clientId.length > MAX_CLIENT_ID_LENGTH) return null;
  const [row] = await db`select * from oauth_clients where client_id = ${clientId}`;
  return row ? toClient(row) : null;
}

/**
 * The client named in an authorization request: a registered dynamic client,
 * or a metadata document fetched (or taken from the hour-long cache).
 */
export async function resolveClient(
  db: Db,
  clientId: string,
  opts: { fetch?: MetadataFetch; now?: Date } = {}
): Promise<OAuthClient> {
  const now = opts.now ?? new Date();
  if (!clientId) throw new OAuthError("invalid_client", "The request is missing client_id.");
  if (clientId.length > MAX_CLIENT_ID_LENGTH) throw new OAuthError("invalid_client", "The client_id is too long.");

  if (!isMetadataDocumentClientId(clientId)) {
    const client = await getClient(db, clientId);
    if (!client || client.kind !== "dynamic") {
      throw new OAuthError(
        "invalid_client",
        clientId.startsWith("http")
          ? "This client_id isn't a usable metadata document URL: it must be https with a path."
          : `This app isn't registered with ${BRAND.name} (unknown client_id). Remove the connector and add it again.`
      );
    }
    return client;
  }

  const cached = await getClient(db, clientId);
  const age = cached?.fetchedAt ? now.getTime() - cached.fetchedAt.getTime() : Infinity;
  if (cached?.kind === "metadata_document" && age < METADATA_DOCUMENT_TTL_MS) return cached;

  let parsed: ParsedMetadata;
  try {
    parsed = await fetchClientMetadataDocument(clientId, opts.fetch);
  } catch (error) {
    if (cached?.kind === "metadata_document" && age < METADATA_DOCUMENT_STALE_MS) return cached;
    throw error;
  }
  const [row] = await db`
    insert into oauth_clients (
      client_id, kind, client_name, client_uri, logo_uri, redirect_uris,
      token_endpoint_auth_method, client_secret_hash, metadata, fetched_at
    ) values (
      ${clientId}, 'metadata_document', ${parsed.clientName}, ${parsed.clientUri}, ${parsed.logoUri}, ${parsed.redirectUris},
      'none', null, ${db.json(parsed.metadata as never)}, ${now}
    )
    on conflict (client_id) do update set
      kind = 'metadata_document',
      client_name = excluded.client_name,
      client_uri = excluded.client_uri,
      logo_uri = excluded.logo_uri,
      redirect_uris = excluded.redirect_uris,
      token_endpoint_auth_method = 'none',
      client_secret_hash = null,
      metadata = excluded.metadata,
      fetched_at = excluded.fetched_at
    returning *
  `;
  return toClient(row);
}

/**
 * Authenticate the client at the token or revocation endpoint: none (public
 * clients, PKCE), client_secret_post or client_secret_basic.
 */
export async function authenticateClient(
  db: Db,
  input: {
    clientId?: string | null;
    clientSecret?: string | null;
    basic?: { clientId: string; clientSecret: string } | null;
  }
): Promise<OAuthClient> {
  let clientId = input.clientId ?? "";
  let secret = input.clientSecret ?? "";
  if (input.basic) {
    if (clientId && clientId !== input.basic.clientId) {
      throw new OAuthError("invalid_request", "client_id in the body doesn't match the Authorization header.");
    }
    if (secret) throw new OAuthError("invalid_request", "Send the client secret in one place only.");
    clientId = input.basic.clientId;
    secret = input.basic.clientSecret;
  }
  if (!clientId) throw new OAuthError("invalid_client", "Send client_id (or authenticate with HTTP Basic).", 401);
  const client = await getClient(db, clientId);
  if (!client) throw new OAuthError("invalid_client", "Unknown client_id. Register the client again.", 401);
  if (client.tokenEndpointAuthMethod !== "none") {
    if (!secret || !client.clientSecretHash || !safeEqualHex(client.clientSecretHash, hashSecret(secret))) {
      throw new OAuthError("invalid_client", "Client authentication failed.", 401);
    }
  }
  return client;
}
