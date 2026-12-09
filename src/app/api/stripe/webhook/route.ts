import { getSql } from "../../../../server/db";
import { getStripe, verifyWebhook } from "../../../../server/billing/config";
import { handleStripeEvent } from "../../../../server/billing/webhook";

/**
 * Stripe webhook. Point an endpoint at https://<your-domain>/api/stripe/webhook
 * with the events in HANDLED_EVENTS (server/billing/webhook.ts) and put its
 * signing secret in STRIPE_WEBHOOK_SECRET.
 */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "STRIPE_WEBHOOK_SECRET is not set." }, { status: 503 });
  const payload = await request.text();
  let event;
  try {
    event = await verifyWebhook(payload, request.headers.get("stripe-signature"), secret);
  } catch {
    return Response.json({ error: "Invalid signature." }, { status: 400 });
  }
  try {
    const outcome = await handleStripeEvent(getSql(), getStripe(), event);
    return Response.json({ received: true, outcome });
  } catch (error) {
    // A 500 makes Stripe retry the event later.
    console.error(`[billing] webhook ${event.type} ${event.id} failed`, error);
    return Response.json({ error: "Webhook handler failed." }, { status: 500 });
  }
}
