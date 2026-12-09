/**
 * Verifies Resend webhook requests. Resend signs them the Svix way:
 * HMAC-SHA256 over "<svix-id>.<svix-timestamp>.<raw body>" with the
 * base64-decoded part of the "whsec_..." secret; the svix-signature header
 * lists one or more "v1,<base64 signature>" entries separated by spaces.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** Reject requests whose timestamp is further than this from now (replay protection). */
const TOLERANCE_SECONDS = 5 * 60;

export interface SignedHeaders {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
}

export function signatureHeaders(headers: Headers): SignedHeaders {
  return {
    id: headers.get("svix-id") ?? headers.get("webhook-id"),
    timestamp: headers.get("svix-timestamp") ?? headers.get("webhook-timestamp"),
    signature: headers.get("svix-signature") ?? headers.get("webhook-signature"),
  };
}

function secretBytes(secret: string) {
  const raw = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  return Buffer.from(raw, "base64");
}

export function signPayload(secret: string, id: string, timestamp: string, body: string) {
  return createHmac("sha256", secretBytes(secret)).update(`${id}.${timestamp}.${body}`).digest("base64");
}

export function verifyWebhookSignature(
  secret: string,
  headers: SignedHeaders,
  body: string,
  now: Date = new Date()
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return false;
  if (!/^\d{1,12}$/.test(timestamp)) return false;
  const ageSeconds = Math.abs(now.getTime() / 1000 - Number(timestamp));
  if (ageSeconds > TOLERANCE_SECONDS) return false;

  const expected = Buffer.from(signPayload(secret, id, timestamp, body), "base64");
  for (const entry of signature.split(" ")) {
    const [version, value] = entry.split(",", 2);
    if (version !== "v1" || !value) continue;
    const given = Buffer.from(value, "base64");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}
