/**
 * Pure pieces of the OAuth server: redirect URI rules, SSRF guards for Client
 * ID Metadata Documents, resource indicators, PKCE, request parsing and the
 * discovery documents.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { BRAND } from "../../src/lib/brand";
import {
  isBlockedHost,
  isMetadataDocumentClientId,
  isPrivateIp,
  metadataDocumentUrlProblem,
  redirectLabel,
  redirectUriAllowed,
  redirectUriProblem,
} from "../../src/server/oauth/clients";
import { authorizationResponseUrl, canonicalResource, matchResource, pkceChallenge } from "../../src/server/oauth/flow";
import { OAuthError, basicCredentials, oauthErrorResponse, originFromHeaders, readParams } from "../../src/server/oauth/http";
import { authorizationServerMetadata, protectedResourceMetadata } from "../../src/server/oauth/metadata";

const ORIGIN = "https://cofounder.test";

describe("redirect URIs", () => {
  test("https anywhere, http only on loopback, private-use schemes allowed", () => {
    for (const ok of [
      "https://claude.ai/api/mcp/auth_callback",
      "https://chatgpt.com/connector_platform_oauth_redirect",
      "http://localhost:33418/callback",
      "http://127.0.0.1/callback",
      "http://[::1]:8080/cb",
      "cursor://anysphere.cursor-retrieval/oauth/user-cofounder/callback",
      "vscode://vscode.github-authentication/did-authenticate",
      "com.example.app:/oauth2redirect",
    ]) {
      assert.equal(redirectUriProblem(ok), null, ok);
    }
  });

  test("dangerous schemes, plain http, fragments and credentials are refused", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,hi",
      "file:///etc/passwd",
      "vbscript:msgbox",
      "blob:https://x.test/abc",
      "http://example.com/cb",
      "http://localhost.evil.com/cb",
      "https://claude.ai/cb#frag",
      "https://user:pw@claude.ai/cb",
      "/relative/path",
      "",
      "https://claude.ai/a b",
      `https://claude.ai/${"x".repeat(2100)}`,
      42,
    ]) {
      assert.notEqual(redirectUriProblem(bad), null, String(bad));
    }
  });

  test("exact match, except loopback http may use any port", () => {
    const registered = ["https://claude.ai/cb", "http://127.0.0.1:3000/callback", "http://localhost/cb?x=1"];
    assert.equal(redirectUriAllowed(registered, "https://claude.ai/cb"), true);
    assert.equal(redirectUriAllowed(registered, "https://claude.ai/cb/"), false);
    assert.equal(redirectUriAllowed(registered, "https://claude.ai/cb?x=1"), false);
    assert.equal(redirectUriAllowed(registered, "http://127.0.0.1:51234/callback"), true);
    assert.equal(redirectUriAllowed(registered, "http://127.0.0.1:51234/other"), false);
    assert.equal(redirectUriAllowed(registered, "http://localhost:51234/callback"), false);
    assert.equal(redirectUriAllowed(registered, "http://localhost:9999/cb?x=1"), true);
    assert.equal(redirectUriAllowed(registered, "https://127.0.0.1:3000/callback"), false);
  });

  test("labels show the host the founder will be sent to", () => {
    assert.equal(redirectLabel("https://claude.ai/api/mcp/auth_callback"), "claude.ai");
    assert.equal(redirectLabel("http://localhost:33418/callback"), "localhost:33418");
    assert.equal(redirectLabel("cursor://anysphere.cursor-retrieval/oauth/cb"), "cursor://anysphere.cursor-retrieval");
  });
});

describe("metadata document URLs", () => {
  test("only https URLs with a path are metadata documents", () => {
    assert.equal(isMetadataDocumentClientId("https://claude.ai/oauth/claude-code-client-metadata"), true);
    assert.equal(isMetadataDocumentClientId("https://claude.ai/"), false);
    assert.equal(isMetadataDocumentClientId("https://claude.ai"), false);
    assert.equal(isMetadataDocumentClientId("http://claude.ai/client.json"), false);
    assert.equal(isMetadataDocumentClientId("cfc_abc"), false);
  });

  test("private, loopback and link-local hosts are refused", () => {
    for (const host of [
      "localhost",
      "app.localhost",
      "printer.local",
      "intranet",
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "[::1]",
      "[::]",
      "[fe80::1]",
      "[fd00::1]",
      "[::ffff:7f00:1]",
      "[::ffff:a00:1]",
    ]) {
      assert.equal(isBlockedHost(host), true, host);
    }
    for (const host of ["claude.ai", "chatgpt.com", "8.8.8.8", "[2606:4700::1111]", "[::ffff:808:808]"]) {
      assert.equal(isBlockedHost(host), false, host);
    }
    assert.equal(isPrivateIp("127.0.0.53"), true);
    assert.equal(isPrivateIp("2001:db8::1"), true);
    assert.equal(isPrivateIp("1.1.1.1"), false);
  });

  test("URL problems are explained", () => {
    assert.equal(metadataDocumentUrlProblem("https://claude.ai/client.json"), null);
    assert.match(metadataDocumentUrlProblem("http://claude.ai/client.json") ?? "", /https/);
    assert.match(metadataDocumentUrlProblem("https://claude.ai/") ?? "", /path/);
    assert.match(metadataDocumentUrlProblem("https://claude.ai/a/../client.json") ?? "", /\.\./);
    assert.match(metadataDocumentUrlProblem("https://u:p@claude.ai/client.json") ?? "", /password/);
    assert.match(metadataDocumentUrlProblem("https://127.0.0.1/client.json") ?? "", /private|localhost/);
    // WHATWG URL turns numeric hosts into dotted IPv4, so they are caught too.
    assert.match(metadataDocumentUrlProblem("https://2130706433/client.json") ?? "", /private|localhost/);
  });
});

describe("resource indicators", () => {
  test("canonical form: lower-case host, no trailing slash, no fragment", () => {
    assert.equal(canonicalResource("HTTPS://Cofounder.TEST/mcp/"), "https://cofounder.test/mcp");
    assert.equal(canonicalResource("https://cofounder.test/"), "https://cofounder.test");
    assert.equal(canonicalResource("https://cofounder.test/mcp#x"), null);
    assert.equal(canonicalResource("cofounder.test/mcp"), null);
  });

  test("only this origin's MCP server, REST API or origin are accepted", () => {
    assert.equal(matchResource("https://cofounder.test/mcp", ORIGIN), `${ORIGIN}/mcp`);
    assert.equal(matchResource("https://COFOUNDER.test/mcp/", ORIGIN), `${ORIGIN}/mcp`);
    assert.equal(matchResource("https://cofounder.test/api/v1", ORIGIN), `${ORIGIN}/api/v1`);
    assert.equal(matchResource("https://cofounder.test/", ORIGIN), ORIGIN);
    assert.equal(matchResource("https://other.test/mcp", ORIGIN), null);
    assert.equal(matchResource("https://cofounder.test/admin", ORIGIN), null);
  });
});

describe("PKCE and responses", () => {
  test("S256 matches the RFC 7636 appendix B example", () => {
    assert.equal(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  test("authorization responses keep the redirect URI's own query and add iss", () => {
    const url = new URL(authorizationResponseUrl("https://app.test/cb?tenant=1", { code: "cfac_x", state: "s t", iss: ORIGIN }));
    assert.equal(url.searchParams.get("tenant"), "1");
    assert.equal(url.searchParams.get("code"), "cfac_x");
    assert.equal(url.searchParams.get("state"), "s t");
    assert.equal(url.searchParams.get("iss"), ORIGIN);
    const custom = authorizationResponseUrl("cursor://anysphere.cursor-retrieval/cb", { error: "access_denied", state: null });
    assert.equal(custom, "cursor://anysphere.cursor-retrieval/cb?error=access_denied");
  });
});

describe("request parsing", () => {
  test("form bodies, JSON bodies and repeated parameters", async () => {
    const form = (body: string) =>
      new Request("https://x.test/t", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body,
      });
    assert.deepEqual(await readParams(form("grant_type=refresh_token&refresh_token=abc")), {
      grant_type: "refresh_token",
      refresh_token: "abc",
    });
    await assert.rejects(readParams(form("code=a&code=b")), (e: unknown) => e instanceof OAuthError && e.error === "invalid_request");
    await assert.rejects(
      readParams(form("resource=https://a.test&resource=https://b.test")),
      (e: unknown) => e instanceof OAuthError && e.error === "invalid_target"
    );
    const json = new Request("https://x.test/t", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ grant_type: "authorization_code", code: "x", nested: { a: 1 } }),
    });
    assert.deepEqual(await readParams(json), { grant_type: "authorization_code", code: "x" });
    await assert.rejects(readParams(form(`a=${"x".repeat(70 * 1024)}`)), (e: unknown) => e instanceof OAuthError && e.status === 413);
  });

  test("HTTP Basic client credentials are form-decoded", () => {
    const header = (v: string) => new Headers({ authorization: `Basic ${Buffer.from(v).toString("base64")}` });
    assert.deepEqual(basicCredentials(header("cfc_1:cfcs_2")), { clientId: "cfc_1", clientSecret: "cfcs_2" });
    assert.deepEqual(basicCredentials(header("a%3Ab:c+d")), { clientId: "a:b", clientSecret: "c d" });
    assert.equal(basicCredentials(new Headers()), null);
    assert.equal(basicCredentials(new Headers({ authorization: "Bearer x" })), null);
    assert.throws(() => basicCredentials(header("no-colon")), (e: unknown) => e instanceof OAuthError && e.status === 401);
  });

  test("errors are RFC 6749 JSON with CORS and no-store", async () => {
    const response = oauthErrorResponse(new OAuthError("invalid_client", "Client authentication failed.", 401));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("www-authenticate") ?? "", /^Basic/);
    assert.deepEqual(await response.json(), { error: "invalid_client", error_description: "Client authentication failed." });
  });

  test("the origin seen by a page follows forwarded headers unless configured", () => {
    const saved = process.env.COFOUNDER_PUBLIC_URL;
    delete process.env.COFOUNDER_PUBLIC_URL;
    try {
      assert.equal(originFromHeaders(new Headers({ host: "localhost:3000", "x-forwarded-proto": "http" })), "http://localhost:3000");
      assert.equal(
        originFromHeaders(new Headers({ host: "internal", "x-forwarded-host": "app.test", "x-forwarded-proto": "https" })),
        "https://app.test"
      );
      process.env.COFOUNDER_PUBLIC_URL = "https://cofounder.test/";
      assert.equal(originFromHeaders(new Headers({ host: "elsewhere" })), "https://cofounder.test");
    } finally {
      if (saved === undefined) delete process.env.COFOUNDER_PUBLIC_URL;
      else process.env.COFOUNDER_PUBLIC_URL = saved;
    }
  });
});

describe("discovery documents", () => {
  test("protected resource metadata names this origin as the authorization server", () => {
    assert.deepEqual(protectedResourceMetadata(ORIGIN, `${ORIGIN}/mcp`), {
      resource: `${ORIGIN}/mcp`,
      authorization_servers: [ORIGIN],
      scopes_supported: ["read", "write"],
      bearer_methods_supported: ["header"],
      resource_name: BRAND.name,
    });
  });

  test("authorization server metadata", () => {
    const m = authorizationServerMetadata(ORIGIN);
    assert.equal(m.issuer, ORIGIN);
    assert.equal(m.authorization_endpoint, `${ORIGIN}/api/oauth/authorize`);
    assert.equal(m.token_endpoint, `${ORIGIN}/api/oauth/token`);
    assert.equal(m.registration_endpoint, `${ORIGIN}/api/oauth/register`);
    assert.equal(m.revocation_endpoint, `${ORIGIN}/api/oauth/revoke`);
    assert.deepEqual(m.code_challenge_methods_supported, ["S256"]);
    assert.deepEqual(m.response_types_supported, ["code"]);
    assert.deepEqual(m.grant_types_supported, ["authorization_code", "refresh_token"]);
    assert.deepEqual(m.token_endpoint_auth_methods_supported, ["none", "client_secret_post", "client_secret_basic"]);
    assert.equal(m.client_id_metadata_document_supported, true);
    assert.equal(m.authorization_response_iss_parameter_supported, true);
  });
});
