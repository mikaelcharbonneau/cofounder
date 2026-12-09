/**
 * The Anthropic client the agent uses, and how it signs in to Claude.
 *
 * Two ways, in the SDK's own order of precedence:
 *
 * 1. An API key (`ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN`). Handy for
 *    local work and the mock API. A key left in the environment wins over
 *    federation, as it does in the SDK.
 * 2. Workload Identity Federation: set `ANTHROPIC_FEDERATION_RULE_ID` and
 *    `ANTHROPIC_ORGANIZATION_ID` (plus `ANTHROPIC_SERVICE_ACCOUNT_ID`, and
 *    `ANTHROPIC_WORKSPACE_ID` when the rule covers several workspaces). The
 *    deployment proves who it is with an identity token from Vercel (audience
 *    https://api.anthropic.com), and Anthropic swaps it for a short-lived
 *    access token. No secret is stored anywhere. `ANTHROPIC_IDENTITY_TOKEN_FILE` or
 *    `ANTHROPIC_IDENTITY_TOKEN` replace the Vercel token when set (for other
 *    hosts or local testing).
 *
 * In federation mode one client is shared across requests, so the SDK caches
 * the access token and renews it shortly before it expires instead of
 * exchanging on every message.
 */
import Anthropic from "@anthropic-ai/sdk";
import { oidcFederationProvider } from "@anthropic-ai/sdk/lib/credentials/oidc-federation";
import { identityTokenFromFile, identityTokenFromValue } from "@anthropic-ai/sdk/lib/credentials/identity-token";
import type { IdentityTokenProvider } from "@anthropic-ai/sdk/lib/credentials/types";
import { getVercelOidcToken } from "@vercel/oidc";

export type AgentAuthMode = "api_key" | "federation" | "none";

type Env = Record<string, string | undefined>;

const DEFAULT_BASE_URL = "https://api.anthropic.com";
/**
 * Anthropic accepts identity tokens minted for this audience. Vercel's default
 * token is for `https://vercel.com/<team>`, so the function asks Vercel for one
 * with this audience (same team issuer, same subject and claims).
 */
export const FEDERATION_AUDIENCE = "https://api.anthropic.com";
const CLIENT_OPTIONS = { maxRetries: 2, timeout: 120_000 } as const;

export function agentAuthMode(env: Env = process.env): AgentAuthMode {
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN) return "api_key";
  if (env.ANTHROPIC_FEDERATION_RULE_ID && env.ANTHROPIC_ORGANIZATION_ID) return "federation";
  return "none";
}

/** Where the identity token comes from: an explicit file or value, else Vercel. */
export function identityTokenSource(env: Env = process.env): IdentityTokenProvider {
  if (env.ANTHROPIC_IDENTITY_TOKEN_FILE) return identityTokenFromFile(env.ANTHROPIC_IDENTITY_TOKEN_FILE);
  if (env.ANTHROPIC_IDENTITY_TOKEN) return identityTokenFromValue(env.ANTHROPIC_IDENTITY_TOKEN);
  // Vercel hands each function request a token (x-vercel-oidc-token); swap it
  // for one addressed to Anthropic at exchange time. skipCache: each Claude
  // token exchange presents a newly minted JWT, so a replay check never trips.
  return () => getVercelOidcToken({ audience: FEDERATION_AUDIENCE, skipCache: true });
}

function federationKey(env: Env) {
  return [
    env.ANTHROPIC_BASE_URL ?? "",
    env.ANTHROPIC_FEDERATION_RULE_ID,
    env.ANTHROPIC_ORGANIZATION_ID,
    env.ANTHROPIC_SERVICE_ACCOUNT_ID ?? "",
    env.ANTHROPIC_WORKSPACE_ID ?? "",
    env.ANTHROPIC_IDENTITY_TOKEN_FILE ?? "",
    env.ANTHROPIC_IDENTITY_TOKEN ? "value" : "",
  ].join("|");
}

/** A new client for the given environment. Prefer `agentClient()` in app code. */
export function createAgentClient(env: Env = process.env, fetchImpl: typeof fetch = fetch): Anthropic {
  if (agentAuthMode(env) !== "federation") return new Anthropic(CLIENT_OPTIONS);
  const baseURL = env.ANTHROPIC_BASE_URL || DEFAULT_BASE_URL;
  return new Anthropic({
    ...CLIENT_OPTIONS,
    baseURL,
    credentials: oidcFederationProvider({
      identityTokenProvider: identityTokenSource(env),
      federationRuleId: env.ANTHROPIC_FEDERATION_RULE_ID!,
      organizationId: env.ANTHROPIC_ORGANIZATION_ID!,
      serviceAccountId: env.ANTHROPIC_SERVICE_ACCOUNT_ID || undefined,
      workspaceId: env.ANTHROPIC_WORKSPACE_ID || undefined,
      baseURL,
      fetch: fetchImpl,
    }),
  });
}

let shared: { key: string; client: Anthropic } | null = null;

/**
 * The client for this process. Federated clients are reused so their access
 * token is cached; API-key clients are cheap and built per call.
 */
export function agentClient(env: Env = process.env): Anthropic {
  if (agentAuthMode(env) !== "federation") return createAgentClient(env);
  const key = federationKey(env);
  if (!shared || shared.key !== key) shared = { key, client: createAgentClient(env) };
  return shared.client;
}

/** For tests: forget the shared client. */
export function resetAgentClient() {
  shared = null;
}
