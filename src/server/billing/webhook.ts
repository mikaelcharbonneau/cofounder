/**
 * Stripe webhook events. Only the event's type and the id of its object are
 * used: the handlers fetch the object from Stripe again (see fulfill.ts).
 */
import type { Db } from "../db";
import { HttpError } from "../errors";
import type { StripeApi } from "./config";
import {
  fulfillCheckoutSession,
  fulfillInvoice,
  fulfillPaymentIntent,
  recordAutoTopUpFailure,
  syncSubscription,
} from "./fulfill";

export interface StripeEventLike {
  id: string;
  type: string;
  data: { object: { id?: string; object?: string } };
}

export const HANDLED_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "invoice.paid",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "payment_intent.succeeded",
  "payment_intent.payment_failed",
] as const;

export async function handleStripeEvent(db: Db, stripe: StripeApi, event: StripeEventLike): Promise<"handled" | "ignored"> {
  const id = event.data.object.id;
  if (!id) return "ignored";
  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await fulfillCheckoutSession(db, stripe, id);
        return "handled";
      case "invoice.paid":
        // Renewals and upgrades. The period and status come with customer.subscription.updated.
        await fulfillInvoice(db, stripe, id);
        return "handled";
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await syncSubscription(db, stripe, id);
        return "handled";
      case "payment_intent.succeeded":
        await fulfillPaymentIntent(db, stripe, id);
        return "handled";
      case "payment_intent.payment_failed":
        await recordAutoTopUpFailure(db, stripe, id);
        return "handled";
      default:
        return "ignored";
    }
  } catch (error) {
    // Objects from another app on the same Stripe account: nothing to do, and retrying won't help.
    if (error instanceof HttpError && error.status === 404) return "ignored";
    throw error;
  }
}
