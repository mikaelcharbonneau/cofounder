import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { agentAuthMode, agentClient, identityTokenSource, resetAgentClient } from "../../src/server/agent/client";

/** An unsigned JWT that @vercel/oidc accepts as unexpired (it only reads exp). */
function fakeVercelJwt() {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${part({ alg: "RS256", typ: "JWT" })}.${part({ sub: "owner:t:project:p:environment:production", exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
}

const FED = { ANTHROPIC_FEDERATION_RULE_ID: "fdrl_1", ANTHROPIC_ORGANIZATION_ID: "org-1" };

describe("agent client credentials", () => {
  test("agentAuthMode: an API key wins, then federation, else none", () => {
    assert.equal(agentAuthMode({}), "none");
    assert.equal(agentAuthMode({ ANTHROPIC_FEDERATION_RULE_ID: "fdrl_1" }), "none", "rule alone is not enough");
    assert.equal(agentAuthMode(FED), "federation");
    assert.equal(agentAuthMode({ ...FED, ANTHROPIC_API_KEY: "k" }), "api_key");
    assert.equal(agentAuthMode({ ANTHROPIC_AUTH_TOKEN: "t" }), "api_key");
  });

  test("identityTokenSource: file, then value, then the Vercel token", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cf-idtoken-"));
    const file = join(dir, "token");
    writeFileSync(file, "from-file\n");
    assert.equal(await identityTokenSource({ ANTHROPIC_IDENTITY_TOKEN_FILE: file, ANTHROPIC_IDENTITY_TOKEN: "v" })(), "from-file");
    assert.equal(await identityTokenSource({ ANTHROPIC_IDENTITY_TOKEN: "from-value" })(), "from-value");

    const saved = process.env.VERCEL_OIDC_TOKEN;
    try {
      const jwt = fakeVercelJwt();
      process.env.VERCEL_OIDC_TOKEN = jwt;
      assert.equal(await identityTokenSource({})(), jwt);
    } finally {
      if (saved === undefined) delete process.env.VERCEL_OIDC_TOKEN;
      else process.env.VERCEL_OIDC_TOKEN = saved;
    }
  });

  test("agentClient shares one federated client per configuration", () => {
    resetAgentClient();
    const a = agentClient(FED);
    assert.equal(agentClient(FED), a, "same settings, same client (and token cache)");
    assert.notEqual(agentClient({ ...FED, ANTHROPIC_WORKSPACE_ID: "wrkspc_2" }), a, "new settings, new client");
    assert.notEqual(agentClient({ ANTHROPIC_API_KEY: "k" }), agentClient({ ANTHROPIC_API_KEY: "k" }), "key clients are not shared");
    resetAgentClient();
  });
});
