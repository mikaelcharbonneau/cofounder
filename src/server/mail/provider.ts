/**
 * The mail provider: sending, and fetching the content of a received email.
 * Resend is the only implementation; tests swap in a fake with
 * setMailProviderForTests().
 */
import { mailConfig, type MailConfig } from "./config";

export interface OutgoingEmail {
  from: string;
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
  headers?: Record<string, string>;
  tags?: { name: string; value: string }[];
}

export interface ReceivedEmail {
  id: string;
  from: string;
  to: string[];
  cc: string[];
  subject: string;
  text: string | null;
  html: string | null;
  messageId: string | null;
  headers: Record<string, string>;
  attachments: { filename: string; contentType: string }[];
  /** "pass", "fail", ... when the provider reports it. */
  dmarc: string | null;
}

export interface MailProvider {
  readonly name: string;
  /** Sends one email. The key makes retries of the same send safe. */
  send(email: OutgoingEmail, idempotencyKey: string): Promise<{ id: string }>;
  getReceivedEmail(id: string): Promise<ReceivedEmail>;
  /**
   * Signing secrets of the account's enabled webhooks whose endpoint is this
   * path, so the server can check webhook signatures without a stored secret.
   */
  webhookSecrets?(endpointPath: string): Promise<string[]>;
}

/** A provider refusal or outage, with a message that is safe to show. */
export class MailProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** True when retrying later could work (timeouts, rate limits, 5xx). */
    readonly retryable: boolean
  ) {
    super(message);
  }
}

type FetchLike = typeof fetch;

const asString = (v: unknown) => (typeof v === "string" ? v : null);
const asStrings = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? [v] : [];

function lowerKeys(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === "string") out[k.toLowerCase()] = v;
      else if (Array.isArray(v)) out[k.toLowerCase()] = v.filter((x) => typeof x === "string").join(", ");
    }
  } else if (Array.isArray(value)) {
    // Some APIs return [{ name, value }].
    for (const item of value) {
      const name = asString((item as Record<string, unknown>)?.name);
      const val = asString((item as Record<string, unknown>)?.value);
      if (name && val !== null) out[name.toLowerCase()] = val;
    }
  }
  return out;
}

function authResult(value: unknown): string | null {
  if (typeof value === "string") return value.toLowerCase();
  if (value && typeof value === "object") {
    const result = asString((value as Record<string, unknown>).result ?? (value as Record<string, unknown>).status);
    return result ? result.toLowerCase() : null;
  }
  return null;
}

export function resendProvider(config: MailConfig, fetchImpl: FetchLike = fetch): MailProvider {
  async function call(path: string, init: RequestInit & { idempotencyKey?: string }) {
    const headers: Record<string, string> = {
      authorization: `Bearer ${config.apiKey}`,
      "content-type": "application/json",
      "user-agent": "cofounder-app",
    };
    if (init.idempotencyKey) headers["idempotency-key"] = init.idempotencyKey;
    let response: Response;
    try {
      response = await fetchImpl(`${config.apiBase}${path}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      const timedOut = (error as Error)?.name === "TimeoutError";
      throw new MailProviderError(
        timedOut ? "The mail provider took too long to answer." : "Could not reach the mail provider.",
        504,
        true
      );
    }
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      const detail = asString(body?.message) ?? asString(body?.error) ?? `HTTP ${response.status}`;
      throw new MailProviderError(
        `The mail provider refused: ${detail}`,
        response.status,
        response.status === 429 || response.status >= 500
      );
    }
    return body ?? {};
  }

  return {
    name: "resend",
    async send(email, idempotencyKey) {
      const body = await call("/emails", {
        method: "POST",
        idempotencyKey,
        body: JSON.stringify({
          from: email.from,
          to: [email.to],
          subject: email.subject,
          text: email.text,
          ...(email.replyTo ? { reply_to: email.replyTo } : {}),
          ...(email.headers && Object.keys(email.headers).length ? { headers: email.headers } : {}),
          ...(email.tags?.length ? { tags: email.tags } : {}),
        }),
      });
      const id = asString(body.id);
      if (!id) throw new MailProviderError("The mail provider did not return an id.", 502, false);
      return { id };
    },
    async getReceivedEmail(id) {
      const body = await call(`/emails/receiving/${encodeURIComponent(id)}`, { method: "GET" });
      const headers = lowerKeys(body.headers);
      const attachments = Array.isArray(body.attachments) ? body.attachments : [];
      return {
        id,
        from: headers.from ?? asString(body.from) ?? "",
        to: asStrings(body.to),
        cc: asStrings(body.cc),
        subject: asString(body.subject) ?? "",
        text: asString(body.text),
        html: asString(body.html),
        messageId: asString(body.message_id) ?? headers["message-id"] ?? null,
        headers,
        attachments: attachments.map((a: Record<string, unknown>) => ({
          filename: asString(a?.filename) ?? "attachment",
          contentType: asString(a?.content_type) ?? "application/octet-stream",
        })),
        dmarc: authResult(body.dmarc),
      };
    },
    async webhookSecrets(endpointPath) {
      const list = await call("/webhooks?limit=100", { method: "GET" });
      const items = Array.isArray(list.data) ? (list.data as Record<string, unknown>[]) : [];
      const secrets: string[] = [];
      for (const item of items) {
        const id = asString(item?.id);
        const endpoint = asString(item?.endpoint);
        if (!id || !endpoint || (item.status && item.status !== "enabled")) continue;
        let path: string;
        try {
          path = new URL(endpoint).pathname.replace(/\/+$/, "");
        } catch {
          continue;
        }
        if (path !== endpointPath) continue;
        const secret = asString(item.signing_secret) ?? asString((await call(`/webhooks/${encodeURIComponent(id)}`, { method: "GET" })).signing_secret);
        if (secret) secrets.push(secret);
        if (secrets.length >= 5) break;
      }
      return secrets;
    },
  };
}

const globalForMail = globalThis as unknown as { __cofounderMailProvider?: MailProvider | null };

/** The configured provider, or null when mail isn't connected. */
export function getMailProvider(): MailProvider | null {
  if (globalForMail.__cofounderMailProvider !== undefined) return globalForMail.__cofounderMailProvider;
  const config = mailConfig();
  return config ? resendProvider(config) : null;
}

/** Tests: use this provider (null = not connected); undefined restores the env-based one. */
export function setMailProviderForTests(provider: MailProvider | null | undefined) {
  globalForMail.__cofounderMailProvider = provider;
}
