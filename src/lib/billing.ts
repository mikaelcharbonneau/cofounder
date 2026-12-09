/**
 * Billing contract shared by the browser and the server (phase 3: Stripe).
 *
 * Routes (all under /api/companies/[companyId]/billing, members only):
 *   GET  /billing                 -> { billing: BillingSummary }
 *   POST /billing/checkout        body CheckoutRequest -> CheckoutResponse
 *   POST /billing/plan            body { plan }       -> { company, billing }
 *   POST /billing/portal          -> { url }   (Stripe only: card, invoices, cancel)
 *   POST /billing/sync            body { sessionId }  -> { company, billing }
 * plus POST /api/companies -> { company, checkoutUrl? } (Stripe: pay for the plan first)
 * and the Stripe webhook at POST /api/stripe/webhook.
 *
 * After Stripe Checkout the browser lands on
 *   /os/c/<slug>/wallet?checkout=success&session_id=cs_...   (or ?checkout=canceled)
 * and calls /billing/sync with the session id so credit shows up even if the
 * webhook is slow.
 */
import { z } from "zod";
import type { PlanName } from "./plans";

/**
 * stripe: real payments (test or live keys).
 * simulated: local development only; credit is added without a card.
 * off: a production deployment without Stripe keys; nothing can be bought.
 */
export type BillingMode = "stripe" | "simulated" | "off";

export interface BillingSummary {
  mode: BillingMode;
  /** True when the Stripe key is a test key (cards like 4242 4242 4242 4242). */
  testMode: boolean;
  plan: PlanName;
  /**
   * "none" until the first plan checkout is paid, then Stripe's subscription
   * status: active, trialing, past_due, canceled, unpaid, incomplete, ...
   * Always "active" in simulated mode.
   */
  status: string;
  /** The plan is paid up (active, trialing or past_due): the agent may run and credit can be bought. */
  active: boolean;
  /** ISO time the current period ends (renewal, or the end date when canceling). */
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /**
   * Saved payment method used for auto-recharge, once one has been used at
   * checkout. A Link wallet has brand "link" and an empty last4.
   */
  card: { brand: string; last4: string } | null;
  /** Why the last auto-recharge failed; cleared by the next successful payment. */
  autoTopUpError: string | null;
}

export const TOP_UP_MIN_CENTS = 500;
export const TOP_UP_MAX_CENTS = 50_000;

const planName = z.enum(["Starter", "Scale"]);

export const checkoutRequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("plan"), plan: planName }).strict(),
  z
    .object({
      kind: z.literal("top_up"),
      amountCents: z.number().int().min(TOP_UP_MIN_CENTS).max(TOP_UP_MAX_CENTS),
    })
    .strict(),
]);
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;

/**
 * Stripe mode: `url` is the Stripe Checkout page to send the browser to.
 * Simulated mode: no url; `company` already includes the change.
 */
export interface CheckoutResponse {
  url?: string;
  company?: import("./types").CompanyWorkspace;
  billing: BillingSummary;
}

export const changePlanRequestSchema = z.object({ plan: planName }).strict();
export const syncCheckoutRequestSchema = z
  .object({ sessionId: z.string().regex(/^cs_[A-Za-z0-9_]{1,200}$/) })
  .strict();

/** Statuses in which a plan counts as paid up. */
export const ACTIVE_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due"] as const;
export const isActiveStatus = (status: string) =>
  (ACTIVE_SUBSCRIPTION_STATUSES as readonly string[]).includes(status);
