/**
 * Turning Stripe payments into credit and plan state.
 *
 * Every function here re-reads the object from Stripe by id instead of trusting
 * a webhook payload, so events that arrive late, twice or out of order (or with
 * another API version) all end in the same state. Credit is added once per
 * paying object (see addCredit).
 */
import type Stripe from "stripe";
import { isActiveStatus } from "../../lib/billing";
import type { Db } from "../db";
import { HttpError } from "../errors";
import { addCredit, companyIdForCustomer, getBillingAccount, inTx } from "./accounts";
import type { StripeApi } from "./config";
import { creditRatio, MAX_CREDIT_RATIO, planForPrice, planPrices } from "./prices";
import type { PlanName } from "../../lib/plans";

type Ref = string | { id: string } | null | undefined;
export const idOf = (ref: Ref): string | null => (ref == null ? null : typeof ref === "string" ? ref : ref.id);

/** Remember the card a payment used, for auto-recharge. */
async function savePaymentMethod(db: Db, stripe: StripeApi, companyId: string, ref: string | Stripe.PaymentMethod | null) {
  if (!ref) return;
  const method = typeof ref === "string" ? await stripe.paymentMethods.retrieve(ref) : ref;
  await db`
    update billing_accounts set
      payment_method_id = ${method.id},
      card_brand = ${method.card?.brand ?? method.type ?? null},
      card_last4 = ${method.card?.last4 ?? null},
      updated_at = now()
    where company_id = ${companyId}
  `;
}

export interface SyncedSubscription {
  companyId: string;
  subscription: Stripe.Subscription;
  plan: PlanName | null;
}

/** Copy a subscription's status, plan and period onto its company. */
export async function syncSubscription(db: Db, stripe: StripeApi, subscriptionId: string): Promise<SyncedSubscription | null> {
  const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["default_payment_method"] });
  const customerId = idOf(sub.customer);
  const companyId = customerId ? await companyIdForCustomer(db, customerId) : null;
  if (!companyId) {
    console.warn(`[billing] subscription ${sub.id} belongs to no company here; ignoring`);
    return null;
  }
  const prices = await planPrices(stripe);
  const item = sub.items.data[0];
  const priceId = item?.price?.id ?? null;
  const plan = planForPrice(prices, priceId);
  const endUnix = sub.cancel_at ?? item?.current_period_end ?? null;
  const canceling = Boolean(sub.cancel_at_period_end || sub.cancel_at);

  const applied = await inTx(db, async (tx) => {
    const [account] = await tx`
      select stripe_subscription_id, subscription_status, payment_method_id from billing_accounts
      where company_id = ${companyId} for update
    `;
    const current = account?.stripe_subscription_id ? String(account.stripe_subscription_id) : null;
    if (current && current !== sub.id && isActiveStatus(String(account.subscription_status))) {
      // An older or duplicate subscription: the active one stays in charge.
      if (isActiveStatus(sub.status)) {
        console.warn(`[billing] company ${companyId} has a second active subscription ${sub.id}; keeping ${current}`);
      }
      return false;
    }
    await tx`
      update billing_accounts set
        stripe_subscription_id = ${sub.id},
        subscription_status = ${sub.status},
        subscription_price_id = ${priceId},
        current_period_end = ${endUnix ? new Date(endUnix * 1000) : null},
        cancel_at_period_end = ${canceling},
        pending_checkout_session_id = case when ${isActiveStatus(sub.status)} then null else pending_checkout_session_id end,
        updated_at = now()
      where company_id = ${companyId}
    `;
    if (plan) await tx`update companies set plan = ${plan}, updated_at = now() where id = ${companyId}`;
    return !account?.payment_method_id;
  });
  // The plan's card becomes the auto-recharge card if there isn't one yet.
  const pm = sub.default_payment_method;
  if (applied && pm && typeof pm === "object") await savePaymentMethod(db, stripe, companyId, pm);
  return { companyId, subscription: sub, plan };
}

/**
 * Add the plan credit a paid subscription invoice includes: each plan line's
 * amount times the plan's credit ratio ($12 per $20 Starter, $120 per $200
 * Scale), so prorated upgrades get prorated credit. Never more than the
 * money actually paid would buy.
 */
export async function fulfillInvoice(db: Db, stripe: StripeApi, invoiceId: string) {
  const invoice = await stripe.invoices.retrieve(invoiceId);
  if (invoice.status !== "paid") return null;
  const customerId = idOf(invoice.customer);
  const companyId = customerId ? await companyIdForCustomer(db, customerId) : null;
  if (!companyId) return null;

  const lines = [...invoice.lines.data];
  let hasMore = invoice.lines.has_more;
  while (hasMore && lines.length > 0) {
    const page = await stripe.invoices.listLineItems(invoice.id, { limit: 100, starting_after: lines[lines.length - 1].id });
    lines.push(...page.data);
    hasMore = page.has_more && page.data.length > 0;
  }

  const prices = await planPrices(stripe);
  let credit = 0;
  let plan: PlanName | null = null;
  let biggest = 0;
  for (const line of lines) {
    const linePlan = planForPrice(prices, idOf(line.pricing?.price_details?.price));
    if (!linePlan) continue;
    credit += line.amount * creditRatio(linePlan);
    if (line.amount > biggest) {
      biggest = line.amount;
      plan = linePlan;
    }
  }
  credit = Math.min(credit, invoice.amount_paid * MAX_CREDIT_RATIO);
  if (!plan || credit <= 0) return { companyId, creditedCents: 0 };
  const note =
    invoice.billing_reason === "subscription_update"
      ? `${plan} plan upgrade credit (prorated)`
      : `${plan} plan credit${invoice.number ? ` (invoice ${invoice.number})` : ""}`;
  const added = await addCredit(db, { companyId, cents: credit, kind: "plan_credit", note, stripeRef: invoice.id });
  return { companyId, creditedCents: added ? credit : 0 };
}

/** Add a paid top-up (from Checkout or auto-recharge) to its company's credit. */
export async function fulfillPaymentIntent(db: Db, stripe: StripeApi, ref: string | Stripe.PaymentIntent) {
  const intent = typeof ref === "string" ? await stripe.paymentIntents.retrieve(ref) : ref;
  const kind = intent.metadata?.kind;
  const companyId = intent.metadata?.company_id;
  if ((kind !== "top_up" && kind !== "auto_top_up") || !companyId) return null;
  if (intent.status !== "succeeded" || intent.currency !== "usd") return null;
  const account = await getBillingAccount(db, companyId);
  if (!account?.customerId || account.customerId !== idOf(intent.customer)) {
    console.warn(`[billing] payment ${intent.id} doesn't match company ${companyId}'s customer; ignoring`);
    return null;
  }
  const added = await addCredit(db, {
    companyId,
    cents: intent.amount_received,
    kind,
    note: kind === "auto_top_up" ? "Auto-recharge" : "Credit top-up",
    stripeRef: intent.id,
    userId: intent.metadata?.user_id || null,
  });
  await savePaymentMethod(db, stripe, companyId, intent.payment_method as string | Stripe.PaymentMethod | null);
  // A payment that went through means the saved card works again.
  await db`
    update billing_accounts set
      auto_top_up_error = null,
      auto_top_up_started_at = case when ${kind} = 'auto_top_up' then null else auto_top_up_started_at end,
      updated_at = now()
    where company_id = ${companyId}
  `;
  return { companyId, creditedCents: added ? intent.amount_received : 0 };
}

/** Record why an auto-recharge failed; auto-recharge pauses until a payment succeeds. */
export async function recordAutoTopUpFailure(db: Db, stripe: StripeApi, paymentIntentId: string) {
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
  const companyId = intent.metadata?.company_id;
  if (intent.metadata?.kind !== "auto_top_up" || !companyId || intent.status === "succeeded") return;
  const reason = intent.last_payment_error?.message ?? "The card was declined.";
  await db`
    update billing_accounts set auto_top_up_error = ${reason}, updated_at = now()
    where company_id = ${companyId} and stripe_customer_id = ${idOf(intent.customer)}
  `;
}

export interface FulfilledSession {
  companyId: string;
  mode: "payment" | "subscription" | string;
  creditedCents: number;
}

/**
 * Fulfil a finished Checkout session: a paid top-up adds credit; a completed
 * plan checkout starts the plan and adds its first month's credit. Used by the
 * webhook and by the browser on its way back from Checkout.
 */
export async function fulfillCheckoutSession(
  db: Db,
  stripe: StripeApi,
  sessionId: string,
  expectedCompanyId?: string
): Promise<FulfilledSession> {
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent"] });
  const companyId = session.metadata?.company_id ?? session.client_reference_id ?? null;
  const account = companyId ? await getBillingAccount(db, companyId) : null;
  if (
    !companyId ||
    (expectedCompanyId && companyId !== expectedCompanyId) ||
    !account?.customerId ||
    account.customerId !== idOf(session.customer)
  ) {
    throw new HttpError(404, "Checkout session not found.", "not_found");
  }

  let creditedCents = 0;
  if (session.mode === "payment") {
    if (session.payment_status === "paid" && session.payment_intent) {
      const out = await fulfillPaymentIntent(db, stripe, session.payment_intent as string | Stripe.PaymentIntent);
      creditedCents = out?.creditedCents ?? 0;
    }
  } else if (session.mode === "subscription" && session.status === "complete") {
    const subscriptionId = idOf(session.subscription);
    const synced = subscriptionId ? await syncSubscription(db, stripe, subscriptionId) : null;
    const invoiceId = idOf(synced?.subscription.latest_invoice);
    if (invoiceId) creditedCents = (await fulfillInvoice(db, stripe, invoiceId))?.creditedCents ?? 0;
  }
  if (session.status !== "open") {
    await db`
      update billing_accounts set pending_checkout_session_id = null
      where company_id = ${companyId} and pending_checkout_session_id = ${session.id}
    `;
  }
  return { companyId, mode: session.mode, creditedCents };
}
