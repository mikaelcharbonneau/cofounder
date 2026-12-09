/**
 * API keys and bearer authentication against a real database: creating,
 * listing and revoking keys, who a key acts as, when it stops working, rate
 * limits, the request log, OAuth access tokens' audience check, and what the
 * Data API may see of these tables.
 */
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { createCompanySchema } from "../../src/lib/schemas";
import {
  API_KEY_PREFIX,
  AuthError,
  MAX_ACTIVE_KEYS_PER_COMPANY,
  authenticateBearer,
  bearerToken,
  createApiKey,
  enforceRateLimit,
  generateSecret,
  hashSecret,
  issueTokenPair,
  listApiKeys,
  listApiRequests,
  logApiRequest,
  normalizeScopes,
  revokeApiKey,
  revokeGrant,
} from "../../src/server/api/credentials";
import { acceptedResources } from "../../src/server/api/origin";
import type { Sql, TransactionSql } from "../../src/server/db";
import { HttpError } from "../../src/server/errors";
import { createCompany } from "../../src/server/workspace";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";

const ORIGIN = "https://cofounder.test";
const RESOURCES = acceptedResources(ORIGIN);

let db: TestDatabase;
let owner: { id: string; email: string; name: string };
let member: { id: string; email: string; name: string };
let companyId: string;

before(async () => {
  db = await createTestDatabase();
  owner = await createUser(db.sql, "owner@keys.test", "Owner");
  member = await createUser(db.sql, "member@keys.test", "Member");
});
after(async () => {
  await db?.drop();
});
beforeEach(async () => {
  companyId = await createCompany(db.sql, owner, createCompanySchema.parse({ name: "Keys Co" }));
  await db.sql`insert into company_members (company_id, user_id, role) values (${companyId}, ${member.id}, 'member')`;
});
afterEach(() => {
  delete process.env.COFOUNDER_ALLOWED_EMAILS;
  delete process.env.COFOUNDER_API_RATE_LIMIT;
});

async function rejects(token: string | null, pattern: RegExp, resources = RESOURCES) {
  await assert.rejects(authenticateBearer(db.sql, token, { resources }), (error: unknown) => {
    assert.ok(error instanceof AuthError, `expected AuthError, got ${String(error)}`);
    assert.equal(error.status, 401);
    assert.match(error.message, pattern);
    return true;
  });
}

describe("secrets and scopes", () => {
  test("generateSecret is prefixed base62 with 43 random characters", () => {
    const a = generateSecret(API_KEY_PREFIX);
    const b = generateSecret(API_KEY_PREFIX);
    assert.match(a, /^cfk_[0-9A-Za-z]{43}$/);
    assert.notEqual(a, b);
    assert.match(hashSecret(a), /^[0-9a-f]{64}$/);
  });

  test("write implies read; unknown scopes are dropped", () => {
    assert.deepEqual(normalizeScopes("write"), ["read", "write"]);
    assert.deepEqual(normalizeScopes("read write admin"), ["read", "write"]);
    assert.deepEqual(normalizeScopes(["read"]), ["read"]);
    assert.deepEqual(normalizeScopes("admin"), []);
    assert.deepEqual(normalizeScopes(undefined), []);
  });

  test("bearerToken reads the Authorization header", () => {
    assert.equal(bearerToken(new Headers({ authorization: "Bearer abc" })), "abc");
    assert.equal(bearerToken(new Headers({ authorization: "bearer  abc " })), "abc");
    assert.equal(bearerToken(new Headers({ authorization: "Basic abc" })), null);
    assert.equal(bearerToken(new Headers()), null);
  });
});

describe("API keys", () => {
  test("a new key is shown once and stored only as a hash", async () => {
    const { key, secret } = await createApiKey(db.sql, {
      companyId,
      userId: owner.id,
      name: "  Laptop  ",
      scopes: ["read", "write"],
      timeZone: "America/Toronto",
    });
    assert.match(secret, /^cfk_[0-9A-Za-z]{43}$/);
    assert.equal(key.name, "Laptop");
    assert.equal(key.prefix, secret.slice(0, 10));
    assert.deepEqual(key.scopes, ["read", "write"]);
    assert.equal(key.createdBy.email, owner.email);
    assert.equal(key.revokedAt, null);
    assert.ok(!JSON.stringify(key).includes(secret));

    const [row] = await db.sql`select token_hash, time_zone from api_keys where id = ${key.id}`;
    assert.equal(row.token_hash, hashSecret(secret));
    assert.equal(row.time_zone, "America/Toronto");

    const listed = await listApiKeys(db.sql, companyId);
    assert.deepEqual(listed.map((k) => k.id), [key.id]);
    assert.ok(!JSON.stringify(listed).includes(String(row.token_hash)));
  });

  test("an invalid time zone falls back to UTC; no scopes is refused", async () => {
    const { key } = await createApiKey(db.sql, { companyId, userId: owner.id, name: "x", scopes: ["read"], timeZone: "Mars/Base" });
    const [row] = await db.sql`select time_zone from api_keys where id = ${key.id}`;
    assert.equal(row.time_zone, "UTC");
    await assert.rejects(
      createApiKey(db.sql, { companyId, userId: owner.id, name: "x", scopes: [] }),
      (e: unknown) => e instanceof HttpError && e.status === 400
    );
  });

  test("a key acts as its maker on its company, with its scopes", async () => {
    const { key, secret } = await createApiKey(db.sql, { companyId, userId: member.id, name: "CI", scopes: ["read"], timeZone: "Europe/Paris" });
    const principal = await authenticateBearer(db.sql, secret, { resources: RESOURCES });
    assert.equal(principal.companyId, companyId);
    assert.equal(principal.userId, member.id);
    assert.equal(principal.userEmail, member.email);
    assert.deepEqual(principal.scopes, ["read"]);
    assert.equal(principal.timeZone, "Europe/Paris");
    assert.deepEqual(principal.credential, { kind: "api_key", id: key.id, name: "CI" });
    const [row] = await db.sql`select last_used_at from api_keys where id = ${key.id}`;
    assert.ok(row.last_used_at, "last_used_at is stamped");
  });

  test("bad, missing and malformed tokens are refused", async () => {
    await createApiKey(db.sql, { companyId, userId: owner.id, name: "k", scopes: ["read"] });
    await rejects(null, /Missing bearer token/);
    await rejects(generateSecret(API_KEY_PREFIX), /not valid/);
    await rejects("sk-something-else", /not valid/);
    await rejects(`cfk_${"a".repeat(300)}`, /not valid/);
    await assert.rejects(authenticateBearer(db.sql, null, { resources: RESOURCES }), (e: unknown) => {
      assert.ok(e instanceof AuthError);
      assert.equal(e.oauthError, null, "no token means no error code in the challenge");
      return true;
    });
  });

  test("members revoke their own keys; owners revoke anyone's", async () => {
    const ownerKey = await createApiKey(db.sql, { companyId, userId: owner.id, name: "owner", scopes: ["read"] });
    const memberKey = await createApiKey(db.sql, { companyId, userId: member.id, name: "member", scopes: ["read"] });
    await assert.rejects(
      revokeApiKey(db.sql, { companyId, keyId: ownerKey.key.id, actor: { id: member.id, role: "member" } }),
      (e: unknown) => e instanceof HttpError && e.status === 403
    );
    await revokeApiKey(db.sql, { companyId, keyId: memberKey.key.id, actor: { id: member.id, role: "member" } });
    await revokeApiKey(db.sql, { companyId, keyId: ownerKey.key.id, actor: { id: owner.id, role: "owner" } });
    await rejects(memberKey.secret, /revoked/);
    await rejects(ownerKey.secret, /revoked/);
    // Revoked keys stay listed, after the active ones.
    const listed = await listApiKeys(db.sql, companyId);
    assert.ok(listed.every((k) => k.revokedAt));
  });

  test("revoking a key of another company is a 404", async () => {
    const other = await createCompany(db.sql, owner, createCompanySchema.parse({ name: "Other Co" }));
    const { key } = await createApiKey(db.sql, { companyId: other, userId: owner.id, name: "k", scopes: ["read"] });
    await assert.rejects(
      revokeApiKey(db.sql, { companyId, keyId: key.id, actor: { id: owner.id, role: "owner" } }),
      (e: unknown) => e instanceof HttpError && e.status === 404
    );
    await assert.rejects(
      revokeApiKey(db.sql, { companyId, keyId: "not-a-uuid", actor: { id: owner.id, role: "owner" } }),
      (e: unknown) => e instanceof HttpError && e.status === 404
    );
  });

  test("expired keys stop working", async () => {
    const { secret } = await createApiKey(db.sql, {
      companyId,
      userId: owner.id,
      name: "old",
      scopes: ["read"],
      expiresAt: new Date(Date.now() - 1000),
    });
    await rejects(secret, /expired/);
  });

  test("a key stops working when its maker leaves the company or is no longer allowed", async () => {
    const { secret } = await createApiKey(db.sql, { companyId, userId: member.id, name: "k", scopes: ["read"] });
    process.env.COFOUNDER_ALLOWED_EMAILS = "owner@keys.test";
    await rejects(secret, /no longer has access/);
    delete process.env.COFOUNDER_ALLOWED_EMAILS;
    await authenticateBearer(db.sql, secret, { resources: RESOURCES });
    await db.sql`delete from company_members where company_id = ${companyId} and user_id = ${member.id}`;
    await rejects(secret, /no longer has access/);
  });

  test("deleting the company deletes its keys", async () => {
    const { secret } = await createApiKey(db.sql, { companyId, userId: owner.id, name: "k", scopes: ["read"] });
    await db.sql`delete from companies where id = ${companyId}`;
    await rejects(secret, /not valid/);
  });

  test(`a company may have at most ${MAX_ACTIVE_KEYS_PER_COMPANY} active keys`, async () => {
    for (let i = 0; i < MAX_ACTIVE_KEYS_PER_COMPANY; i++) {
      await createApiKey(db.sql, { companyId, userId: owner.id, name: `k${i}`, scopes: ["read"] });
    }
    await assert.rejects(
      createApiKey(db.sql, { companyId, userId: owner.id, name: "one more", scopes: ["read"] }),
      (e: unknown) => e instanceof HttpError && e.status === 409
    );
    const [first] = await listApiKeys(db.sql, companyId);
    await revokeApiKey(db.sql, { companyId, keyId: first.id, actor: { id: owner.id, role: "owner" } });
    await createApiKey(db.sql, { companyId, userId: owner.id, name: "replacement", scopes: ["read"] });
  });
});

describe("rate limits and the request log", () => {
  test("requests are logged and counted per credential", async () => {
    process.env.COFOUNDER_API_RATE_LIMIT = "3";
    const { secret } = await createApiKey(db.sql, { companyId, userId: owner.id, name: "busy", scopes: ["read"] });
    const other = await createApiKey(db.sql, { companyId, userId: owner.id, name: "quiet", scopes: ["read"] });
    const principal = await authenticateBearer(db.sql, secret, { resources: RESOURCES });
    for (let i = 0; i < 3; i++) {
      await enforceRateLimit(db.sql, principal);
      await logApiRequest(db.sql, principal, {
        surface: "mcp",
        operation: "list_records",
        status: 200,
        ok: true,
        durationMs: 12.4,
        clientName: "claude-code",
      });
    }
    await assert.rejects(enforceRateLimit(db.sql, principal), (e: unknown) => e instanceof HttpError && e.status === 429);
    // Another key has its own budget.
    await enforceRateLimit(db.sql, await authenticateBearer(db.sql, other.secret, { resources: RESOURCES }));

    const log = await listApiRequests(db.sql, companyId);
    assert.equal(log.length, 3);
    assert.equal(log[0].credential, "busy");
    assert.equal(log[0].operation, "list_records");
    assert.equal(log[0].durationMs, 12);
    assert.equal(log[0].clientName, "claude-code");
  });
});

describe("OAuth access tokens", () => {
  async function grant(scopes: string[], resource = `${ORIGIN}/mcp`) {
    await db.sql`
      insert into oauth_clients (client_id, kind, client_name, redirect_uris)
      values ('client-1', 'dynamic', 'ChatGPT', ${["https://chatgpt.com/connector/oauth/callback"]})
      on conflict (client_id) do nothing
    `;
    const [row] = await db.sql`
      insert into oauth_grants (client_id, company_id, user_id, scopes, resource, time_zone)
      values ('client-1', ${companyId}, ${member.id}, ${scopes}, ${resource}, 'Asia/Tokyo')
      returning id
    `;
    return String(row.id);
  }

  test("an access token acts for its grant's member, company and scopes", async () => {
    const grantId = await grant(["read", "write"]);
    const { accessToken, refreshToken, expiresIn } = await issueTokenPair(db.sql, grantId);
    assert.match(accessToken, /^cfat_/);
    assert.match(refreshToken, /^cfrt_/);
    assert.equal(expiresIn, 3600);
    const principal = await authenticateBearer(db.sql, accessToken, { resources: RESOURCES });
    assert.equal(principal.companyId, companyId);
    assert.equal(principal.userId, member.id);
    assert.deepEqual(principal.scopes, ["read", "write"]);
    assert.equal(principal.timeZone, "Asia/Tokyo");
    assert.deepEqual(principal.credential, { kind: "oauth", id: grantId, name: "ChatGPT", clientId: "client-1" });
    // A refresh token is not an access token.
    await rejects(refreshToken, /not valid/);
  });

  test("tokens are refused for another server, after expiry and after revocation", async () => {
    const grantId = await grant(["read"]);
    const { accessToken } = await issueTokenPair(db.sql, grantId);
    await rejects(accessToken, /different server/, ["https://elsewhere.test/mcp"]);
    await assert.rejects(
      authenticateBearer(db.sql, accessToken, { resources: RESOURCES, now: new Date(Date.now() + 2 * 3600 * 1000) }),
      /expired/
    );
    await revokeGrant(db.sql, grantId);
    await rejects(accessToken, /not valid|revoked/);
  });
});

describe("Data API access to credentials", () => {
  const ROLLBACK = Symbol("rollback");
  async function asUser<T>(sql: Sql, userId: string, fn: (tx: TransactionSql) => Promise<T>): Promise<T> {
    let result: T;
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe("set local role authenticated");
        await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: "authenticated" })}, true)`;
        result = await fn(tx);
        throw ROLLBACK;
      });
    } catch (error) {
      if (error !== ROLLBACK) throw error;
    }
    return result!;
  }
  const code = async (run: () => Promise<unknown>) => {
    try {
      await run();
      return null;
    } catch (error) {
      return (error as { code?: string }).code ?? String(error);
    }
  };

  test("members see their company's key names but never hashes, and cannot write", async () => {
    await createApiKey(db.sql, { companyId, userId: owner.id, name: "visible", scopes: ["read"] });
    const outsider = await createUser(db.sql);
    const names = await asUser(db.sql, member.id, (tx) => tx`select name from api_keys where company_id = ${companyId}`);
    assert.deepEqual(names.map((r) => r.name), ["visible"]);
    const none = await asUser(db.sql, outsider.id, (tx) => tx`select name from api_keys`);
    assert.equal(none.length, 0);
    assert.equal(await code(() => asUser(db.sql, member.id, (tx) => tx`select token_hash from api_keys`)), "42501");
    assert.equal(
      await code(() =>
        asUser(db.sql, member.id, (tx) => tx`update api_keys set revoked_at = null where company_id = ${companyId}`)
      ),
      "42501"
    );
    for (const table of ["oauth_tokens", "oauth_codes", "oauth_clients"]) {
      assert.equal(await code(() => asUser(db.sql, member.id, (tx) => tx`select * from ${tx(table)}`)), "42501", table);
    }
  });
});
