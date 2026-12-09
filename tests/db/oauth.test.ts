/**
 * The OAuth 2.1 authorization server against a real database: registration
 * (DCR and Client ID Metadata Documents), the authorization request, consent,
 * the code exchange with PKCE, refresh-token rotation with reuse detection,
 * revocation, and the audience check on issued access tokens.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { createCompanySchema } from "../../src/lib/schemas";
import { AuthError, authenticateBearer, hashSecret } from "../../src/server/api/credentials";
import { acceptedResources } from "../../src/server/api/origin";
import { HttpError } from "../../src/server/errors";
import { registerClient, type MetadataFetch } from "../../src/server/oauth/clients";
import {
  approveAuthorization,
  checkAuthorizeRequest,
  denyAuthorization,
  exchangeToken,
  pkceChallenge,
  revokeToken,
  type AuthorizeRequest,
} from "../../src/server/oauth/flow";
import { OAuthError } from "../../src/server/oauth/http";
import { createCompany } from "../../src/server/workspace";
import { POST as registerRoute } from "../../src/app/api/oauth/register/route";
import { POST as tokenRoute } from "../../src/app/api/oauth/token/route";
import { POST as revokeRoute } from "../../src/app/api/oauth/revoke/route";
import { GET as authorizeRoute } from "../../src/app/api/oauth/authorize/route";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";

const ORIGIN = "https://cofounder.test";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

let db: TestDatabase;
let user: { id: string; email: string; name: string };
let companyId: string;
let savedPublicUrl: string | undefined;

before(async () => {
  db = await createTestDatabase();
  savedPublicUrl = process.env.COFOUNDER_PUBLIC_URL;
  process.env.COFOUNDER_PUBLIC_URL = ORIGIN;
});
after(async () => {
  if (savedPublicUrl === undefined) delete process.env.COFOUNDER_PUBLIC_URL;
  else process.env.COFOUNDER_PUBLIC_URL = savedPublicUrl;
  await db?.drop();
});
beforeEach(async () => {
  user = await createUser(db.sql);
  companyId = await createCompany(db.sql, user, createCompanySchema.parse({ name: "OAuth Co", goalTitle: "Ship v1" }));
});

const oauthError = (code: string, status?: number) => (e: unknown) => {
  assert.ok(e instanceof OAuthError, `expected OAuthError, got ${String(e)}`);
  assert.equal(e.error, code, e.message);
  if (status) assert.equal(e.status, status);
  return true;
};

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: pkceChallenge(verifier) };
}

async function publicClient(redirectUris = [REDIRECT]) {
  const reg = await registerClient(db.sql, { client_name: "Claude", redirect_uris: redirectUris, token_endpoint_auth_method: "none" });
  return reg.client_id;
}

function authParams(clientId: string, challenge: string, over: Record<string, string | undefined> = {}) {
  const params: Record<string, string> = {
    client_id: clientId,
    redirect_uri: REDIRECT,
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "state-123",
    resource: `${ORIGIN}/mcp`,
  };
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) delete params[k];
    else params[k] = v;
  }
  return params;
}

async function okRequest(params: Record<string, string>, fetchImpl?: MetadataFetch): Promise<AuthorizeRequest> {
  const check = await checkAuthorizeRequest(db.sql, params, { origin: ORIGIN, fetch: fetchImpl });
  assert.equal(check.status, "ok", JSON.stringify(check));
  return (check as { request: AuthorizeRequest }).request;
}

/** Authorize and approve; returns the code and verifier. */
async function getCode(clientId: string, opts: { access?: string; timeZone?: string; now?: Date; over?: Record<string, string | undefined> } = {}) {
  const { verifier, challenge } = pkce();
  const request = await okRequest(authParams(clientId, challenge, opts.over));
  const approved = await approveAuthorization(db.sql, {
    request,
    userId: user.id,
    companyId,
    access: opts.access ?? "write",
    timeZone: opts.timeZone ?? "America/New_York",
    origin: ORIGIN,
    now: opts.now,
  });
  const url = new URL(approved.location);
  return { code: url.searchParams.get("code")!, verifier, url, grantId: approved.grantId };
}

async function redeem(clientId: string, code: string, verifier: string, extra: Record<string, string> = {}) {
  return exchangeToken(
    db.sql,
    { grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: REDIRECT, resource: `${ORIGIN}/mcp`, ...extra },
    { origin: ORIGIN }
  );
}

const grantRevoked = async (grantId: string) => {
  const [row] = await db.sql`select revoked_at from oauth_grants where id = ${grantId}`;
  return Boolean(row.revoked_at);
};

describe("dynamic client registration", () => {
  test("a public client gets a client_id and no secret", async () => {
    const reg = await registerClient(db.sql, {
      client_name: "Claude",
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    });
    assert.match(reg.client_id, /^cfc_[0-9A-Za-z]{43}$/);
    assert.equal(typeof reg.client_id_issued_at, "number");
    assert.equal("client_secret" in reg, false);
    assert.deepEqual(reg.redirect_uris, [REDIRECT]);
    assert.equal(reg.token_endpoint_auth_method, "none");
    const [row] = await db.sql`select kind, client_name, client_secret_hash from oauth_clients where client_id = ${reg.client_id}`;
    assert.equal(row.kind, "dynamic");
    assert.equal(row.client_name, "Claude");
    assert.equal(row.client_secret_hash, null);
  });

  test("a confidential client gets a cfcs_ secret, stored only as a hash", async () => {
    const reg = await registerClient(db.sql, { redirect_uris: [REDIRECT], token_endpoint_auth_method: "client_secret_basic" });
    assert.ok(reg.client_secret?.startsWith("cfcs_"));
    assert.equal(reg.client_secret_expires_at, 0);
    const [row] = await db.sql`select client_secret_hash from oauth_clients where client_id = ${reg.client_id}`;
    assert.equal(row.client_secret_hash, hashSecret(reg.client_secret!));
  });

  test("an omitted auth method means a public client", async () => {
    const reg = await registerClient(db.sql, { redirect_uris: ["http://localhost:33418/callback"] });
    assert.equal(reg.token_endpoint_auth_method, "none");
  });

  test("bad redirect URIs are invalid_redirect_uri", async () => {
    for (const redirect_uris of [
      ["javascript:alert(1)"],
      ["data:text/html,x"],
      ["file:///tmp/x"],
      ["vbscript:x"],
      ["http://evil.example/cb"],
      ["https://claude.ai/cb#x"],
      [],
      Array.from({ length: 21 }, (_, i) => `https://claude.ai/cb/${i}`),
      "https://claude.ai/cb",
      undefined,
    ]) {
      await assert.rejects(registerClient(db.sql, { redirect_uris }), oauthError("invalid_redirect_uri"), JSON.stringify(redirect_uris));
    }
  });

  test("private-use schemes and loopback http are accepted", async () => {
    const reg = await registerClient(db.sql, {
      redirect_uris: ["cursor://anysphere.cursor-retrieval/oauth/callback", "vscode://x.y/cb", "http://127.0.0.1:8976/cb", "http://[::1]/cb"],
    });
    assert.equal(reg.redirect_uris.length, 4);
  });

  test("bad metadata is invalid_client_metadata", async () => {
    for (const body of [
      { redirect_uris: [REDIRECT], token_endpoint_auth_method: "private_key_jwt" },
      { redirect_uris: [REDIRECT], client_name: "x".repeat(201) },
      { redirect_uris: [REDIRECT], client_uri: "javascript:alert(1)" },
      { redirect_uris: [REDIRECT], logo_uri: 7 },
      { redirect_uris: [REDIRECT], grant_types: ["client_credentials"] },
      { redirect_uris: [REDIRECT], response_types: ["token"] },
    ]) {
      await assert.rejects(registerClient(db.sql, body), oauthError("invalid_client_metadata"), JSON.stringify(body).slice(0, 80));
    }
  });

  test("the route answers 201 with CORS, and RFC 7591 errors as 400", async () => {
    const ok = await registerRoute(
      new Request(`${ORIGIN}/api/oauth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_name: "ChatGPT", redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"] }),
      })
    );
    assert.equal(ok.status, 201);
    assert.equal(ok.headers.get("access-control-allow-origin"), "*");
    assert.equal(ok.headers.get("cache-control"), "no-store");
    const body = await ok.json();
    assert.match(body.client_id, /^cfc_/);
    assert.equal(body.client_name, "ChatGPT");

    const bad = await registerRoute(
      new Request(`${ORIGIN}/api/oauth/register`, { method: "POST", body: "not json", headers: { "content-type": "application/json" } })
    );
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error, "invalid_client_metadata");
  });
});

describe("client ID metadata documents", () => {
  const DOC_URL = "https://client.example/oauth/metadata.json";
  const doc = (over: Record<string, unknown> = {}) => ({
    client_id: DOC_URL,
    client_name: "Example MCP Client",
    client_uri: "https://client.example",
    redirect_uris: [REDIRECT, "http://127.0.0.1:3000/callback"],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    ...over,
  });
  function fakeFetch(body: unknown, init: ResponseInit = {}) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fn: MetadataFetch = async (url, reqInit) => {
      calls.push({ url, init: reqInit });
      return new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
        ...init,
      });
    };
    return Object.assign(fn, { calls });
  }
  beforeEach(async () => {
    await db.sql`delete from oauth_clients where kind = 'metadata_document'`;
  });

  test("a valid document is fetched safely, cached for an hour, then refetched", async () => {
    const fetchImpl = fakeFetch(doc());
    const { challenge } = pkce();
    const request = await okRequest(authParams(DOC_URL, challenge), fetchImpl);
    assert.equal(request.client.kind, "metadata_document");
    assert.equal(request.client.clientName, "Example MCP Client");
    assert.equal(fetchImpl.calls.length, 1);
    assert.equal(fetchImpl.calls[0].url, DOC_URL);
    assert.equal(fetchImpl.calls[0].init.redirect, "error");
    assert.ok(fetchImpl.calls[0].init.signal);

    await okRequest(authParams(DOC_URL, challenge), fetchImpl);
    assert.equal(fetchImpl.calls.length, 1, "served from the cache");

    const later = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const check = await checkAuthorizeRequest(db.sql, authParams(DOC_URL, challenge), { origin: ORIGIN, fetch: fetchImpl, now: later });
    assert.equal(check.status, "ok");
    assert.equal(fetchImpl.calls.length, 2, "refetched after an hour");

    // Loopback redirect URIs in the document may use any port.
    await okRequest(authParams(DOC_URL, challenge, { redirect_uri: "http://127.0.0.1:51234/callback" }), fetchImpl);
  });

  test("a stale copy is used if the client's site is down, for up to a day", async () => {
    const { challenge } = pkce();
    await okRequest(authParams(DOC_URL, challenge), fakeFetch(doc()));
    const down: MetadataFetch = async () => {
      throw new Error("ECONNREFUSED");
    };
    const twoHours = new Date(Date.now() + 2 * 3600e3);
    assert.equal((await checkAuthorizeRequest(db.sql, authParams(DOC_URL, challenge), { origin: ORIGIN, fetch: down, now: twoHours })).status, "ok");
    const twoDays = new Date(Date.now() + 48 * 3600e3);
    const check = await checkAuthorizeRequest(db.sql, authParams(DOC_URL, challenge), { origin: ORIGIN, fetch: down, now: twoDays });
    assert.equal(check.status, "invalid");
  });

  test("invalid documents are refused with a readable reason and no redirect", async () => {
    const { challenge } = pkce();
    const cases: [unknown, RegExp, ResponseInit?][] = [
      [doc({ client_id: "https://client.example/other.json" }), /doesn't match/],
      [doc({ redirect_uris: "https://claude.ai/cb" }), /redirect_uris/],
      [doc({ redirect_uris: ["javascript:alert(1)"] }), /javascript/],
      [doc({ token_endpoint_auth_method: "private_key_jwt" }), /private_key_jwt/],
      [doc({ token_endpoint_auth_method: "client_secret_basic" }), /"none"/],
      ["{not json", /not valid JSON/],
      [[1, 2], /JSON object/],
      [doc({ padding: "x".repeat(70 * 1024) }), /64 KB/],
      [doc(), /HTTP 404/, { status: 404 }],
    ];
    for (const [body, reason, init] of cases) {
      await db.sql`delete from oauth_clients where kind = 'metadata_document'`;
      const check = await checkAuthorizeRequest(db.sql, authParams(DOC_URL, challenge), { origin: ORIGIN, fetch: fakeFetch(body, init) });
      assert.equal(check.status, "invalid", String(reason));
      assert.match((check as { message: string }).message, reason);
    }
  });

  test("a redirect URI the document doesn't list is refused without redirecting", async () => {
    const { challenge } = pkce();
    const check = await checkAuthorizeRequest(db.sql, authParams(DOC_URL, challenge, { redirect_uri: "https://evil.example/cb" }), {
      origin: ORIGIN,
      fetch: fakeFetch(doc()),
    });
    assert.equal(check.status, "invalid");
  });

  test("localhost and private addresses are never fetched", async () => {
    const { challenge } = pkce();
    for (const url of [
      "https://localhost/client.json",
      "https://127.0.0.1/client.json",
      "https://10.0.0.5/client.json",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/client.json",
      "https://[fd00::1]/client.json",
      "https://intranet/client.json",
    ]) {
      const fetchImpl = fakeFetch(doc({ client_id: url }));
      const check = await checkAuthorizeRequest(db.sql, authParams(url, challenge), { origin: ORIGIN, fetch: fetchImpl });
      assert.equal(check.status, "invalid", url);
      assert.equal(fetchImpl.calls.length, 0, url);
    }
  });

  test("the full flow works with a metadata-document client", async () => {
    const fetchImpl = fakeFetch(doc());
    const { verifier, challenge } = pkce();
    const request = await okRequest(authParams(DOC_URL, challenge), fetchImpl);
    const { location } = await approveAuthorization(db.sql, { request, userId: user.id, companyId, access: "write", origin: ORIGIN });
    const code = new URL(location).searchParams.get("code")!;
    const tokens = await redeem(DOC_URL, code, verifier);
    const principal = await authenticateBearer(db.sql, tokens.access_token, { resources: acceptedResources(ORIGIN) });
    assert.equal(principal.credential.name, "Example MCP Client");
  });
});

describe("authorization request", () => {
  test("client_id and redirect_uri problems render an error page, never a redirect", async () => {
    const clientId = await publicClient();
    const { challenge } = pkce();
    for (const params of [
      authParams("cfc_unknown", challenge),
      authParams(clientId, challenge, { client_id: undefined }),
      authParams(clientId, challenge, { redirect_uri: "https://evil.example/cb" }),
      authParams(clientId, challenge, { redirect_uri: "http://claude.ai/api/mcp/auth_callback" }),
    ]) {
      const check = await checkAuthorizeRequest(db.sql, params, { origin: ORIGIN });
      assert.equal(check.status, "invalid", JSON.stringify(params));
      assert.equal("location" in check, false);
    }
  });

  test("other problems go back to the client with error, state and iss", async () => {
    const clientId = await publicClient();
    const { challenge } = pkce();
    const cases: [Record<string, string | undefined>, string][] = [
      [{ response_type: "token" }, "unsupported_response_type"],
      [{ response_type: undefined }, "invalid_request"],
      [{ code_challenge: undefined }, "invalid_request"],
      [{ code_challenge_method: "plain" }, "invalid_request"],
      [{ code_challenge_method: undefined }, "invalid_request"],
      [{ code_challenge: "short" }, "invalid_request"],
      [{ resource: "https://other.test/mcp" }, "invalid_target"],
      [{ resource: `${ORIGIN}/admin` }, "invalid_target"],
      [{ scope: "admin" }, "invalid_scope"],
    ];
    for (const [over, error] of cases) {
      const check = await checkAuthorizeRequest(db.sql, authParams(clientId, challenge, over), { origin: ORIGIN });
      assert.equal(check.status, "redirect", JSON.stringify(over));
      const url = new URL((check as { location: string }).location);
      assert.equal(url.origin + url.pathname, REDIRECT);
      assert.equal(url.searchParams.get("error"), error, JSON.stringify(over));
      assert.equal(url.searchParams.get("state"), "state-123");
      assert.equal(url.searchParams.get("iss"), ORIGIN);
    }
  });

  test("defaults: resource is the MCP server, scope is read and write, the only redirect URI", async () => {
    const clientId = await publicClient();
    const { challenge } = pkce();
    const request = await okRequest(authParams(clientId, challenge, { resource: undefined, scope: undefined, redirect_uri: undefined }));
    assert.equal(request.resource, `${ORIGIN}/mcp`);
    assert.deepEqual(request.scopes, ["read", "write"]);
    assert.equal(request.redirectUri, REDIRECT);
  });

  test("resource and scope are normalized", async () => {
    const clientId = await publicClient();
    const { challenge } = pkce();
    const a = await okRequest(authParams(clientId, challenge, { resource: "https://COFOUNDER.test/mcp/", scope: "read offline_access" }));
    assert.equal(a.resource, `${ORIGIN}/mcp`);
    assert.deepEqual(a.scopes, ["read"]);
    const b = await okRequest(authParams(clientId, challenge, { resource: `${ORIGIN}/api/v1`, scope: "write" }));
    assert.equal(b.resource, `${ORIGIN}/api/v1`);
    assert.deepEqual(b.scopes, ["read", "write"]);
  });

  test("redirect_uri is required when several are registered", async () => {
    const clientId = await publicClient([REDIRECT, "https://claude.com/api/mcp/auth_callback"]);
    const { challenge } = pkce();
    const check = await checkAuthorizeRequest(db.sql, authParams(clientId, challenge, { redirect_uri: undefined }), { origin: ORIGIN });
    assert.equal(check.status, "invalid");
  });

  test("the authorization endpoint answers with real 302s: to the client on errors, else to the consent page", async () => {
    const clientId = await publicClient();
    const { challenge } = pkce();
    const call = (params: Record<string, string>) =>
      authorizeRoute(new Request(`${ORIGIN}/api/oauth/authorize?${new URLSearchParams(params)}`));

    const ok = await call(authParams(clientId, challenge));
    assert.equal(ok.status, 302);
    const consent = new URL(ok.headers.get("location")!, ORIGIN);
    assert.equal(consent.pathname, "/os/oauth/authorize");
    assert.equal(consent.searchParams.get("client_id"), clientId);
    assert.equal(consent.searchParams.get("code_challenge"), challenge);

    const bad = await call(authParams(clientId, challenge, { code_challenge_method: "plain" }));
    assert.equal(bad.status, 302);
    const back = new URL(bad.headers.get("location")!);
    assert.equal(back.origin + back.pathname, REDIRECT);
    assert.equal(back.searchParams.get("error"), "invalid_request");
    assert.equal(back.searchParams.get("iss"), ORIGIN);

    // An untrusted redirect URI is never followed: the consent page shows the error instead.
    const evil = await call(authParams(clientId, challenge, { redirect_uri: "https://evil.example/cb" }));
    assert.equal(evil.status, 302);
    assert.equal(new URL(evil.headers.get("location")!, ORIGIN).pathname, "/os/oauth/authorize");
  });

  test("Cancel sends access_denied with state and iss", async () => {
    const clientId = await publicClient();
    const { challenge } = pkce();
    const url = new URL(denyAuthorization(await okRequest(authParams(clientId, challenge)), ORIGIN));
    assert.equal(url.searchParams.get("error"), "access_denied");
    assert.equal(url.searchParams.get("state"), "state-123");
    assert.equal(url.searchParams.get("iss"), ORIGIN);
    assert.equal(url.searchParams.get("code"), null);
  });
});

describe("consent", () => {
  test("approval redirects with a cfac_ code, state and iss", async () => {
    const clientId = await publicClient();
    const { url, code, grantId } = await getCode(clientId);
    assert.equal(url.origin + url.pathname, REDIRECT);
    assert.match(code, /^cfac_/);
    assert.equal(url.searchParams.get("state"), "state-123");
    assert.equal(url.searchParams.get("iss"), ORIGIN);
    const [stored] = await db.sql`select * from oauth_codes where grant_id = ${grantId}`;
    assert.equal(stored.code_hash, hashSecret(code));
    const ttl = new Date(stored.expires_at).getTime() - Date.now();
    assert.ok(ttl > 9 * 60e3 && ttl <= 10 * 60e3, String(ttl));
    const [grant] = await db.sql`select * from oauth_grants where id = ${grantId}`;
    assert.equal(grant.company_id, companyId);
    assert.equal(grant.user_id, user.id);
    assert.equal(grant.resource, `${ORIGIN}/mcp`);
    assert.equal(grant.time_zone, "America/New_York");
    assert.deepEqual(grant.scopes, ["read", "write"]);
  });

  test("a company the user isn't in is refused", async () => {
    const clientId = await publicClient();
    const other = await createUser(db.sql);
    const otherCompany = await createCompany(db.sql, other, createCompanySchema.parse({ name: "Not Yours", goalTitle: "x" }));
    const { challenge } = pkce();
    const request = await okRequest(authParams(clientId, challenge));
    await assert.rejects(
      approveAuthorization(db.sql, { request, userId: user.id, companyId: otherCompany, access: "write", origin: ORIGIN }),
      (e: unknown) => e instanceof HttpError && e.status === 404
    );
    await assert.rejects(
      approveAuthorization(db.sql, { request, userId: user.id, companyId: "not-a-uuid", access: "write", origin: ORIGIN }),
      (e: unknown) => e instanceof HttpError && e.status === 404
    );
    const [{ n }] = await db.sql`select count(*)::int as n from oauth_grants where company_id = ${otherCompany}`;
    assert.equal(n, 0);
  });

  test("consent can narrow to read, never widen, and re-consent reuses the grant", async () => {
    const clientId = await publicClient();
    const first = await getCode(clientId, { access: "write" });
    const second = await getCode(clientId, { access: "read", timeZone: "Europe/Paris" });
    assert.equal(second.grantId, first.grantId);
    const [grant] = await db.sql`select scopes, time_zone from oauth_grants where id = ${first.grantId}`;
    assert.deepEqual(grant.scopes, ["read"]);
    assert.equal(grant.time_zone, "Europe/Paris");

    const readOnly = await getCode(clientId, { access: "write", over: { scope: "read" } });
    const [narrow] = await db.sql`select scopes from oauth_grants where id = ${readOnly.grantId}`;
    assert.deepEqual(narrow.scopes, ["read"]);

    const { challenge } = pkce();
    const request = await okRequest(authParams(clientId, challenge));
    await assert.rejects(
      approveAuthorization(db.sql, { request, userId: user.id, companyId, access: "admin", origin: ORIGIN }),
      (e: unknown) => e instanceof HttpError && e.status === 400
    );
  });
});

describe("token endpoint", () => {
  test("the code flow with PKCE issues an audience-bound token pair", async () => {
    const clientId = await publicClient();
    const { code, verifier } = await getCode(clientId);
    const tokens = await redeem(clientId, code, verifier);
    assert.match(tokens.access_token, /^cfat_/);
    assert.match(tokens.refresh_token, /^cfrt_/);
    assert.equal(tokens.token_type, "Bearer");
    assert.equal(tokens.expires_in, 3600);
    assert.equal(tokens.scope, "read write");

    const principal = await authenticateBearer(db.sql, tokens.access_token, { resources: acceptedResources(ORIGIN) });
    assert.equal(principal.companyId, companyId);
    assert.equal(principal.userId, user.id);
    assert.deepEqual(principal.scopes, ["read", "write"]);
    assert.equal(principal.timeZone, "America/New_York");
    assert.equal(principal.credential.kind, "oauth");
    assert.equal(principal.credential.name, "Claude");

    await assert.rejects(
      authenticateBearer(db.sql, tokens.access_token, { resources: acceptedResources("https://other.test") }),
      AuthError
    );
  });

  test("a wrong or missing verifier is refused", async () => {
    const clientId = await publicClient();
    const { code, verifier } = await getCode(clientId);
    await assert.rejects(redeem(clientId, code, pkce().verifier), oauthError("invalid_grant"));
    await assert.rejects(redeem(clientId, code, "too-short"), oauthError("invalid_grant"));
    await assert.rejects(redeem(clientId, code, ""), oauthError("invalid_request"));
    // A failed attempt doesn't burn the code for the real client.
    assert.ok((await redeem(clientId, code, verifier)).access_token);
  });

  test("redeeming a code twice revokes the grant", async () => {
    const clientId = await publicClient();
    const { code, verifier, grantId } = await getCode(clientId);
    const tokens = await redeem(clientId, code, verifier);
    await assert.rejects(redeem(clientId, code, verifier), oauthError("invalid_grant"));
    assert.equal(await grantRevoked(grantId), true);
    await assert.rejects(authenticateBearer(db.sql, tokens.access_token, { resources: acceptedResources(ORIGIN) }), AuthError);
    await assert.rejects(
      exchangeToken(db.sql, { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }, { origin: ORIGIN }),
      oauthError("invalid_grant")
    );
  });

  test("expired codes, other clients, other redirect URIs and other resources are refused", async () => {
    const clientId = await publicClient();
    const expired = await getCode(clientId, { now: new Date(Date.now() - 11 * 60e3) });
    await assert.rejects(redeem(clientId, expired.code, expired.verifier), oauthError("invalid_grant"));

    const { code, verifier } = await getCode(clientId);
    const otherClient = await publicClient();
    await assert.rejects(redeem(otherClient, code, verifier), oauthError("invalid_grant"));
    await assert.rejects(redeem(clientId, code, verifier, { redirect_uri: "https://claude.ai/other" }), oauthError("invalid_grant"));
    await assert.rejects(redeem(clientId, code, verifier, { resource: `${ORIGIN}/api/v1` }), oauthError("invalid_target"));
    await assert.rejects(redeem(clientId, code, verifier, { resource: "https://other.test/mcp" }), oauthError("invalid_target"));
    await assert.rejects(redeem(clientId, "cfac_nope", verifier), oauthError("invalid_grant"));
    await assert.rejects(redeem("cfc_unknown", code, verifier), oauthError("invalid_client", 401));
    // None of the refusals used the code up.
    assert.ok((await redeem(clientId, code, verifier, { redirect_uri: "" })).access_token);
  });

  test("a member who left can't redeem", async () => {
    const clientId = await publicClient();
    const { code, verifier } = await getCode(clientId);
    await db.sql`delete from company_members where company_id = ${companyId} and user_id = ${user.id}`;
    await assert.rejects(redeem(clientId, code, verifier), oauthError("invalid_grant"));
  });

  test("grant types and missing parameters", async () => {
    const clientId = await publicClient();
    await assert.rejects(exchangeToken(db.sql, { client_id: clientId }, { origin: ORIGIN }), oauthError("invalid_request"));
    await assert.rejects(
      exchangeToken(db.sql, { grant_type: "client_credentials", client_id: clientId }, { origin: ORIGIN }),
      oauthError("unsupported_grant_type")
    );
    await assert.rejects(
      exchangeToken(db.sql, { grant_type: "authorization_code" }, { origin: ORIGIN }),
      oauthError("invalid_client", 401)
    );
    await assert.rejects(
      exchangeToken(db.sql, { grant_type: "authorization_code", client_id: clientId }, { origin: ORIGIN }),
      oauthError("invalid_request")
    );
  });

  test("confidential clients authenticate with client_secret_basic or client_secret_post", async () => {
    const reg = await registerClient(db.sql, { client_name: "Server app", redirect_uris: [REDIRECT], token_endpoint_auth_method: "client_secret_post" });
    const secret = reg.client_secret!;
    const first = await getCode(reg.client_id);
    const params = { grant_type: "authorization_code", code: first.code, code_verifier: first.verifier, redirect_uri: REDIRECT };
    await assert.rejects(exchangeToken(db.sql, { ...params, client_id: reg.client_id }, { origin: ORIGIN }), oauthError("invalid_client", 401));
    await assert.rejects(
      exchangeToken(db.sql, { ...params, client_id: reg.client_id, client_secret: "cfcs_wrong" }, { origin: ORIGIN }),
      oauthError("invalid_client", 401)
    );
    assert.ok((await exchangeToken(db.sql, { ...params, client_id: reg.client_id, client_secret: secret }, { origin: ORIGIN })).access_token);

    const second = await getCode(reg.client_id);
    const tokens = await exchangeToken(
      db.sql,
      { grant_type: "authorization_code", code: second.code, code_verifier: second.verifier },
      { origin: ORIGIN, basic: { clientId: reg.client_id, clientSecret: secret } }
    );
    assert.ok(tokens.access_token);
  });

  test("refresh tokens rotate, and a reused one revokes the grant", async () => {
    const clientId = await publicClient();
    const { code, verifier, grantId } = await getCode(clientId);
    const first = await redeem(clientId, code, verifier);
    const refresh = (token: string, extra: Record<string, string> = {}, now?: Date) =>
      exchangeToken(db.sql, { grant_type: "refresh_token", refresh_token: token, client_id: clientId, ...extra }, { origin: ORIGIN, now });

    const second = await refresh(first.refresh_token, { resource: `${ORIGIN}/mcp` });
    assert.notEqual(second.refresh_token, first.refresh_token);
    assert.notEqual(second.access_token, first.access_token);
    assert.equal(second.scope, "read write");
    await authenticateBearer(db.sql, second.access_token, { resources: acceptedResources(ORIGIN) });

    await assert.rejects(refresh(second.refresh_token, { resource: `${ORIGIN}/api/v1` }), oauthError("invalid_target"));
    await assert.rejects(refresh(second.refresh_token, { scope: "admin" }), oauthError("invalid_scope"));
    await assert.rejects(refresh(second.refresh_token, {}, new Date(Date.now() + 31 * 24 * 3600e3)), oauthError("invalid_grant"));
    await assert.rejects(
      exchangeToken(db.sql, { grant_type: "refresh_token", refresh_token: second.refresh_token, client_id: await publicClient() }, { origin: ORIGIN }),
      oauthError("invalid_grant")
    );
    const third = await refresh(second.refresh_token);

    // The first refresh token comes back: someone has a copy. Everything goes.
    await assert.rejects(refresh(first.refresh_token), oauthError("invalid_grant"));
    assert.equal(await grantRevoked(grantId), true);
    await assert.rejects(authenticateBearer(db.sql, third.access_token, { resources: acceptedResources(ORIGIN) }), AuthError);
    await assert.rejects(refresh(third.refresh_token), oauthError("invalid_grant"));
  });

  test("a refresh may narrow the scope but not widen it", async () => {
    const clientId = await publicClient();
    const { code, verifier, grantId } = await getCode(clientId);
    const first = await redeem(clientId, code, verifier);
    const narrowed = await exchangeToken(
      db.sql,
      { grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: clientId, scope: "read" },
      { origin: ORIGIN }
    );
    assert.equal(narrowed.scope, "read");
    const principal = await authenticateBearer(db.sql, narrowed.access_token, { resources: acceptedResources(ORIGIN) });
    assert.deepEqual(principal.scopes, ["read"]);
    await assert.rejects(
      exchangeToken(
        db.sql,
        { grant_type: "refresh_token", refresh_token: narrowed.refresh_token, client_id: clientId, scope: "read write" },
        { origin: ORIGIN }
      ),
      oauthError("invalid_scope")
    );
    assert.equal(await grantRevoked(grantId), false);
  });

  test("the route takes form bodies and answers with no-store and CORS", async () => {
    const clientId = await publicClient();
    const { code, verifier } = await getCode(clientId);
    const response = await tokenRoute(
      new Request(`${ORIGIN}/api/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          code_verifier: verifier,
          client_id: clientId,
          redirect_uri: REDIRECT,
          resource: `${ORIGIN}/mcp`,
        }).toString(),
      })
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    const body = await response.json();
    assert.equal(body.token_type, "Bearer");
    assert.equal(body.scope, "read write");

    const again = await tokenRoute(
      new Request(`${ORIGIN}/api/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId }),
      })
    );
    assert.equal(again.status, 400);
    assert.equal((await again.json()).error, "invalid_grant");

    const unauthenticated = await tokenRoute(
      new Request(`${ORIGIN}/api/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${Buffer.from("cfc_nobody:x").toString("base64")}` },
        body: "grant_type=refresh_token&refresh_token=cfrt_x",
      })
    );
    assert.equal(unauthenticated.status, 401);
    assert.equal((await unauthenticated.json()).error, "invalid_client");
  });
});

describe("revocation", () => {
  test("revoking an access token removes just that token", async () => {
    const clientId = await publicClient();
    const { code, verifier, grantId } = await getCode(clientId);
    const tokens = await redeem(clientId, code, verifier);
    await revokeToken(db.sql, { token: tokens.access_token, token_type_hint: "access_token", client_id: clientId });
    await assert.rejects(authenticateBearer(db.sql, tokens.access_token, { resources: acceptedResources(ORIGIN) }), AuthError);
    assert.equal(await grantRevoked(grantId), false);
    const refreshed = await exchangeToken(
      db.sql,
      { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId },
      { origin: ORIGIN }
    );
    assert.ok(refreshed.access_token);
  });

  test("revoking a refresh token ends the connection", async () => {
    const clientId = await publicClient();
    const { code, verifier, grantId } = await getCode(clientId);
    const tokens = await redeem(clientId, code, verifier);
    await revokeToken(db.sql, { token: tokens.refresh_token });
    assert.equal(await grantRevoked(grantId), true);
    await assert.rejects(authenticateBearer(db.sql, tokens.access_token, { resources: acceptedResources(ORIGIN) }), AuthError);
  });

  test("unknown tokens and other clients' tokens are ignored with 200", async () => {
    const clientId = await publicClient();
    const { code, verifier, grantId } = await getCode(clientId);
    const tokens = await redeem(clientId, code, verifier);
    await revokeToken(db.sql, { token: "cfrt_unknown" });
    await revokeToken(db.sql, { token: "something-else" });
    await revokeToken(db.sql, { token: tokens.refresh_token, client_id: await publicClient() });
    assert.equal(await grantRevoked(grantId), false);
    await assert.rejects(revokeToken(db.sql, {}), oauthError("invalid_request"));

    const response = await revokeRoute(
      new Request(`${ORIGIN}/api/oauth/revoke`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: tokens.refresh_token, client_id: clientId }).toString(),
      })
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.equal(await grantRevoked(grantId), true);
  });
});
