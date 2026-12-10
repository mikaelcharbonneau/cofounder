/**
 * Auto-recharge: when an agent run leaves credit below the company's threshold,
 * charge the saved card for the chosen amount.
 *
 * Guard rails: the plan must be paid up and a card saved from an earlier
 * payment; one attempt at a time (a 10-minute claim); at most
 * AUTO_TOP_UP_DAILY_LIMIT recharges a day; and after a decline it pauses until
 * a payment goes through again.
 */
import { isActiveStatus, TOP_UP_MAX_CENTS, TOP_UP_MIN_CENTS } from "../../lib/billing";
import type { CompanyWorkspace } from "../../lib/types";
import type { Db } from "../db";
import { billingMode, getStripe, stripeErrorMessage, type StripeApi } from "./config";
import { fulfillPaymentIntent } from "./fulfill";
import { BRAND } from "../../lib/brand";

export const AUTO_TOP_UP_DAILY_LIMIT = 5;

export type AutoTopUpOutcome =
  | { status: "skipped"; reason: string }
  | { status: "charged"; amountCents: number; paymentIntentId: string }
  | { status: "pending"; paymentIntentId: string }
  | { status: "failed"; error: string };

export async function maybeAutoTopUp(db: Db, stripe: StripeApi, companyId: string): Promise<AutoTopUpOutcome> {
  const [row] = await db`
    select c.credits_cents, c.auto_top_up, b.subscription_status, b.stripe_customer_id,
           b.payment_method_id, b.auto_top_up_error
    from companies c left join billing_accounts b on b.company_id = c.id
    where c.id = ${companyId}
  `;
  if (!row) return { status: "skipped", reason: "no company" };
  const rule = (row.auto_top_up ?? {}) as Partial<CompanyWorkspace["autoTopUp"]>;
  if (!rule.enabled) return { status: "skipped", reason: "off" };
  if (Number(row.credits_cents) >= Number(rule.thresholdCents ?? 0)) return { status: "skipped", reason: "above threshold" };
  if (!isActiveStatus(String(row.subscription_status ?? "none"))) return { status: "skipped", reason: "no active plan" };
  if (!row.payment_method_id || !row.stripe_customer_id) return { status: "skipped", reason: "no saved card" };
  if (row.auto_top_up_error) return { status: "skipped", reason: "paused after a failed charge" };

  const [today] = await db`
    select count(*)::int as n from wallet_transactions
    where company_id = ${companyId} and kind = 'auto_top_up' and created_at > now() - interval '24 hours'
  `;
  if (today.n >= AUTO_TOP_UP_DAILY_LIMIT) return { status: "skipped", reason: "daily limit reached" };

  const claimed = await db`
    update billing_accounts set auto_top_up_started_at = now()
    where company_id = ${companyId}
      and (auto_top_up_started_at is null or auto_top_up_started_at < now() - interval '10 minutes')
    returning auto_top_up_started_at
  `;
  if (claimed.length === 0) return { status: "skipped", reason: "already in progress" };
  const claimedAt = claimed[0].auto_top_up_started_at as Date;

  const amountCents = Math.min(TOP_UP_MAX_CENTS, Math.max(TOP_UP_MIN_CENTS, Math.round(Number(rule.amountCents ?? 0))));
  try {
    const intent = await stripe.paymentIntents.create(
      {
        amount: amountCents,
        currency: "usd",
        customer: String(row.stripe_customer_id),
        payment_method: String(row.payment_method_id),
        off_session: true,
        confirm: true,
        description: `${BRAND.name} auto-recharge`,
        metadata: { company_id: companyId, kind: "auto_top_up" },
      },
      { idempotencyKey: `cofounder-auto-top-up-${companyId}-${claimedAt.getTime()}` }
    );
    if (intent.status === "succeeded") {
      await fulfillPaymentIntent(db, stripe, intent);
      return { status: "charged", amountCents, paymentIntentId: intent.id };
    }
    if (intent.status === "processing") return { status: "pending", paymentIntentId: intent.id };
    const error = "The bank asked for confirmation, so the card couldn't be charged automatically.";
    await db`update billing_accounts set auto_top_up_error = ${error}, updated_at = now() where company_id = ${companyId}`;
    return { status: "failed", error };
  } catch (err) {
    const error = stripeErrorMessage(err);
    if (!error) {
      // Not the card's fault (network, Stripe outage): free the claim so a later run retries.
      await db`update billing_accounts set auto_top_up_started_at = null where company_id = ${companyId}`;
      throw err;
    }
    await db`update billing_accounts set auto_top_up_error = ${error}, updated_at = now() where company_id = ${companyId}`;
    return { status: "failed", error };
  }
}

/** Called after the agent spends credit. Never throws: billing trouble must not break the chat. */
export async function afterAgentUsage(db: Db, companyId: string) {
  if (billingMode() !== "stripe") return;
  try {
    await maybeAutoTopUp(db, getStripe(), companyId);
  } catch (error) {
    console.error("[billing] auto-recharge failed", error);
  }
}
