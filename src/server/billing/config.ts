/**
 * Billing configuration: which mode the deployment runs in, and the Stripe
 * client.
 *
 * - STRIPE_SECRET_KEY set: real payments through Stripe ("stripe" mode). Live
 *   keys are refused unless STRIPE_ALLOW_LIVE_MODE=1, so a deployment can't
 *   take real money by accident.
 * - No key, outside production (local dev, tests): "simulated", as in phase 1.
 *   COFOUNDER_SIMULATED_BILLING=1 / 0 forces it on or off.
 * - No key in production: "off". Nothing can be bought and no free credit is
 *   handed out.
 */
import Stripe from "stripe";
import type { BillingMode } from "../../lib/billing";
import { ConfigError } from "../errors";

export function billingMode(env: NodeJS.ProcessEnv = process.env): BillingMode {
  if (env.STRIPE_SECRET_KEY) return "stripe";
  if (env.COFOUNDER_SIMULATED_BILLING === "1") return "simulated";
  if (env.COFOUNDER_SIMULATED_BILLING === "0") return "off";
  return env.NODE_ENV === "production" ? "off" : "simulated";
}

export function isLiveKey(key = process.env.STRIPE_SECRET_KEY ?? "") {
  return /^(sk|rk)_live_/.test(key);
}

type Opts = Stripe.RequestOptions;

/**
 * The part of the Stripe API this app uses. The real client satisfies it; the
 * tests pass an in-memory fake.
 */
export interface StripeApi {
  customers: {
    create(params: Stripe.CustomerCreateParams, options?: Opts): Promise<Stripe.Customer>;
  };
  checkout: {
    sessions: {
      create(params: Stripe.Checkout.SessionCreateParams, options?: Opts): Promise<Stripe.Checkout.Session>;
      retrieve(id: string, params?: Stripe.Checkout.SessionRetrieveParams): Promise<Stripe.Checkout.Session>;
      expire(id: string): Promise<Stripe.Checkout.Session>;
    };
  };
  subscriptions: {
    retrieve(id: string, params?: Stripe.SubscriptionRetrieveParams): Promise<Stripe.Subscription>;
    update(id: string, params: Stripe.SubscriptionUpdateParams, options?: Opts): Promise<Stripe.Subscription>;
  };
  invoices: {
    retrieve(id: string, params?: Stripe.InvoiceRetrieveParams): Promise<Stripe.Invoice>;
    listLineItems(
      id: string,
      params?: Stripe.InvoiceListLineItemsParams
    ): Promise<Stripe.ApiList<Stripe.InvoiceLineItem>>;
  };
  paymentIntents: {
    create(params: Stripe.PaymentIntentCreateParams, options?: Opts): Promise<Stripe.PaymentIntent>;
    retrieve(id: string, params?: Stripe.PaymentIntentRetrieveParams): Promise<Stripe.PaymentIntent>;
  };
  paymentMethods: {
    retrieve(id: string): Promise<Stripe.PaymentMethod>;
  };
  products: {
    retrieve(id: string): Promise<Stripe.Product>;
    create(params: Stripe.ProductCreateParams, options?: Opts): Promise<Stripe.Product>;
  };
  prices: {
    list(params: Stripe.PriceListParams): Promise<Stripe.ApiList<Stripe.Price>>;
    retrieve(id: string): Promise<Stripe.Price>;
    create(params: Stripe.PriceCreateParams, options?: Opts): Promise<Stripe.Price>;
  };
  billingPortal: {
    configurations: {
      list(params?: Stripe.BillingPortal.ConfigurationListParams): Promise<Stripe.ApiList<Stripe.BillingPortal.Configuration>>;
      create(params: Stripe.BillingPortal.ConfigurationCreateParams): Promise<Stripe.BillingPortal.Configuration>;
    };
    sessions: {
      create(params: Stripe.BillingPortal.SessionCreateParams): Promise<Stripe.BillingPortal.Session>;
    };
  };
}

const globalForStripe = globalThis as unknown as { __cofounderStripe?: Stripe };

/** The shared Stripe client. Throws a 503 ConfigError when Stripe isn't usable. */
export function getStripe(): StripeApi {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new ConfigError("Stripe is not configured. Add STRIPE_SECRET_KEY to the environment.");
  if (isLiveKey(key) && process.env.STRIPE_ALLOW_LIVE_MODE !== "1") {
    throw new ConfigError(
      "This deployment has a live Stripe key. Set STRIPE_ALLOW_LIVE_MODE=1 once you're ready to take real payments."
    );
  }
  globalForStripe.__cofounderStripe ??= new Stripe(key, {
    maxNetworkRetries: 2,
    timeout: 20_000,
    appInfo: { name: "cofounder" },
  });
  return globalForStripe.__cofounderStripe;
}

/** Checks a webhook's signature and returns the event. Throws if it doesn't verify. */
export async function verifyWebhook(payload: string, signature: string | null, secret: string) {
  if (!signature) throw new Error("Missing Stripe-Signature header.");
  return Stripe.webhooks.constructEventAsync(payload, signature, secret);
}

/** Where Checkout and the billing portal send people back to. */
export function appUrl(request: Request): string {
  const configured = process.env.COFOUNDER_APP_URL?.trim().replace(/\/+$/, "");
  return configured || new URL(request.url).origin;
}

/** A Stripe API error as a short, user-safe sentence (card declines keep Stripe's own wording). */
export function stripeErrorMessage(error: unknown): string | null {
  const e = error as { type?: string; message?: string; code?: string };
  if (e?.code === "authentication_required") return "The bank asked for confirmation, so the card couldn't be charged automatically.";
  if (e?.type === "StripeCardError") return e.message ?? "The card was declined.";
  return null;
}
