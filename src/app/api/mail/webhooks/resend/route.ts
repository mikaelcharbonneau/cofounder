import { getSql } from "../../../../../server/db";
import { HttpError, route } from "../../../../../server/errors";
import { mailConfig } from "../../../../../server/mail/config";
import { handleMailWebhook, type MailWebhookEvent } from "../../../../../server/mail/inbound";
import { MailProviderError } from "../../../../../server/mail/provider";
import { signatureHeaders, verifyWebhookSignature } from "../../../../../server/mail/webhook-signature";

export const maxDuration = 60;

/**
 * Resend webhook: received emails (email.received) and delivery updates for
 * the emails we sent. Requests must carry a valid signature. Any 2xx tells
 * Resend not to retry, so failures that could pass later answer 5xx.
 */
export const POST = route(async (request: Request) => {
  const secret = mailConfig()?.webhookSecret;
  if (!secret) throw new HttpError(503, "Mail webhooks are not configured.", "not_configured");
  const body = await request.text();
  if (!verifyWebhookSignature(secret, signatureHeaders(request.headers), body)) {
    throw new HttpError(401, "Invalid signature.", "invalid_signature");
  }
  let event: MailWebhookEvent;
  try {
    event = JSON.parse(body) as MailWebhookEvent;
  } catch {
    throw new HttpError(400, "Invalid JSON body.", "invalid");
  }
  try {
    const outcome = await handleMailWebhook(getSql(), event);
    return Response.json({ ok: true, outcome });
  } catch (error) {
    if (error instanceof MailProviderError) {
      throw new HttpError(error.retryable ? 503 : 502, error.message, "provider_error");
    }
    throw error;
  }
});
