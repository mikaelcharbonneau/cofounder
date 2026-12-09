/**
 * The secrets a webhook request may be signed with.
 *
 * RESEND_WEBHOOK_SECRET wins when set. Otherwise the secrets are read from the
 * mail provider with the API key (the webhooks registered for this endpoint)
 * and kept in memory, so no signing secret has to be copied into the
 * environment. A failed check refetches at most once a minute, which picks up
 * a new or rotated webhook without letting unsigned requests flood the API.
 */
import { mailConfig } from "./config";
import { getMailProvider, type MailProvider } from "./provider";
import { verifyWebhookSignature, type SignedHeaders } from "./webhook-signature";

export const WEBHOOK_PATH = "/api/mail/webhooks/resend";

const FRESH_MS = 10 * 60 * 1000;
const RETRY_MS = 60 * 1000;

const globalForSecrets = globalThis as unknown as {
  __cofounderWebhookSecrets?: { secrets: string[]; fetchedAt: number; pending?: Promise<string[]> };
};

async function fetchSecrets(provider: MailProvider, now: number): Promise<string[]> {
  const cache = (globalForSecrets.__cofounderWebhookSecrets ??= { secrets: [], fetchedAt: 0 });
  if (!cache.pending) {
    cache.pending = (async () => {
      try {
        const secrets = (await provider.webhookSecrets?.(WEBHOOK_PATH)) ?? [];
        cache.secrets = secrets;
      } catch (error) {
        console.error("[mail] could not read webhook secrets", error);
      } finally {
        cache.fetchedAt = now;
        cache.pending = undefined;
      }
      return cache.secrets;
    })();
  }
  return cache.pending;
}

export function resetWebhookSecretsForTests() {
  globalForSecrets.__cofounderWebhookSecrets = undefined;
}

/** "ok", "invalid" (bad or missing signature) or "not_configured" (no secret to check with). */
export async function checkWebhookSignature(
  headers: SignedHeaders,
  body: string,
  provider: MailProvider | null = getMailProvider(),
  now: Date = new Date()
): Promise<"ok" | "invalid" | "not_configured"> {
  const config = mailConfig();
  if (config?.webhookSecret) {
    return verifyWebhookSignature(config.webhookSecret, headers, body, now) ? "ok" : "invalid";
  }
  if (!config || !provider?.webhookSecrets) return "not_configured";
  const cache = globalForSecrets.__cofounderWebhookSecrets;
  const age = cache ? now.getTime() - cache.fetchedAt : Infinity;
  let secrets = cache && age < FRESH_MS ? cache.secrets : await fetchSecrets(provider, now.getTime());
  const matches = (list: string[]) => list.some((secret) => verifyWebhookSignature(secret, headers, body, now));
  if (matches(secrets)) return "ok";
  // The webhook may be new or rotated since the last read.
  if (cache && age >= RETRY_MS && age < FRESH_MS) {
    secrets = await fetchSecrets(provider, now.getTime());
    if (matches(secrets)) return "ok";
  }
  return secrets.length === 0 ? "not_configured" : "invalid";
}
