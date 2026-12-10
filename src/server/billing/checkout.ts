/**
 * Starting payments: Stripe Checkout for a plan or a credit top-up, switching
 * plans, the billing portal, and the simulated equivalents for local work.
 */
import { isActiveStatus, type CheckoutRequest } from "../../lib/billing";
import { PLANS, type PlanName } from "../../lib/plans";
import type { Db } from "../db";
import { HttpError } from "../errors";
import { addCredit, ensureCustomer, getBillingAccount, inTx, requireActivePlan } from "./accounts";
import { stripeErrorMessage, type StripeApi } from "./config";
import { fulfillCheckoutSession, fulfillInvoice, idOf, syncSubscription } from "./fulfill";
import { planForPrice, planPrices } from "./prices";
import { BRAND } from "../../lib/brand";

export interface CheckoutContext {
  companyId: string;
  user: { id: string; email: string };
  /** Origin the browser comes back to, e.g. https://app.example.com */
  baseUrl: string;
}

async function companyInfo(db: Db, companyId: string) {
  const [row] = await db`select slug, name from companies where id = ${companyId}`;
  if (!row) throw new HttpError(404, "Company not found.");
  return { slug: String(row.slug), name: String(row.name) };
}

function returnUrls(baseUrl: string, slug: string) {
  const wallet = `${baseUrl}/os/c/${encodeURIComponent(slug)}/wallet`;
  return {
    success_url: `${wallet}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${wallet}?checkout=canceled`,
  };
}

/**
 * A Checkout page that subscribes the company to a plan. Refused when a plan is
 * already active; an earlier unfinished checkout is expired first, so a company
 * can't end up paying for two plans from two tabs.
 */
export async function createPlanCheckout(
  db: Db,
  stripe: StripeApi,
  ctx: CheckoutContext & { plan: PlanName }
): Promise<string> {
  const { companyId, plan } = ctx;
  const company = await companyInfo(db, companyId);
  const prices = await planPrices(stripe);
  const url = await inTx(db, async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${"billing-checkout:" + companyId}))`;
    const customer = await ensureCustomer(tx, stripe, companyId, ctx.user);
    let account = await getBillingAccount(tx, companyId);
    const pending = account?.pendingCheckoutSessionId;
    if (pending && !isActiveStatus(account?.status ?? "none")) {
      let old = await stripe.checkout.sessions.retrieve(pending);
      if (old.status === "open") {
        try {
          old = await stripe.checkout.sessions.expire(pending);
        } catch {
          old = await stripe.checkout.sessions.retrieve(pending);
        }
      }
      if (old.status === "complete") {
        await fulfillCheckoutSession(tx, stripe, old.id, companyId);
        account = await getBillingAccount(tx, companyId);
      }
    }
    // Already paid (maybe in another tab): keep what was just fulfilled, then refuse.
    if (account && isActiveStatus(account.status)) return null;
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer,
      client_reference_id: companyId,
      line_items: [{ price: prices[plan], quantity: 1 }],
      metadata: { company_id: companyId, kind: "plan", plan },
      subscription_data: {
        description: `${BRAND.name} ${plan} plan for ${company.name}`,
        metadata: { company_id: companyId, plan },
      },
      ...returnUrls(ctx.baseUrl, company.slug),
    });
    await tx`
      update billing_accounts set pending_checkout_session_id = ${session.id}, updated_at = now()
      where company_id = ${companyId}
    `;
    if (!session.url) throw new Error("Stripe returned a checkout session without a URL.");
    return session.url;
  });
  if (!url) throw new HttpError(409, "This company already has a plan. Switch plans in Wallet instead.", "plan_active");
  return url;
}

/**
 * A Checkout page that buys credit. Needs an active plan. The card is saved
 * for auto-recharge.
 */
export async function createTopUpCheckout(
  db: Db,
  stripe: StripeApi,
  ctx: CheckoutContext & { amountCents: number }
): Promise<string> {
  const { companyId, amountCents } = ctx;
  await requireActivePlan(db, companyId);
  const company = await companyInfo(db, companyId);
  const customer = await ensureCustomer(db, stripe, companyId, ctx.user);
  const metadata = { company_id: companyId, kind: "top_up", user_id: ctx.user.id };
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer,
    client_reference_id: companyId,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: amountCents,
          product_data: { name: `${BRAND.name} agent credit`, description: `Credit for ${company.name}` },
        },
      },
    ],
    payment_intent_data: {
      setup_future_usage: "off_session",
      description: `${BRAND.name} credit for ${company.name}`,
      metadata,
    },
    metadata,
    ...returnUrls(ctx.baseUrl, company.slug),
  });
  if (!session.url) throw new Error("Stripe returned a checkout session without a URL.");
  return session.url;
}

/**
 * Switch an active plan. Upgrades charge the prorated difference now (and add
 * the prorated credit); downgrades bill the new price from the next renewal.
 */
export async function changePlan(db: Db, stripe: StripeApi, companyId: string, plan: PlanName) {
  const account = await requireActivePlan(db, companyId);
  if (!account.subscriptionId) throw new HttpError(409, "Choose a plan for this company first.", "no_plan");
  const prices = await planPrices(stripe);
  const sub = await stripe.subscriptions.retrieve(account.subscriptionId);
  const item = sub.items.data[0];
  const current = planForPrice(prices, item?.price?.id);
  if (!item || current === plan) {
    await syncSubscription(db, stripe, sub.id);
    return;
  }
  const upgrade = !current || PLANS[plan].priceCents > PLANS[current].priceCents;
  let updated;
  try {
    updated = await stripe.subscriptions.update(sub.id, {
      items: [{ id: item.id, price: prices[plan] }],
      proration_behavior: upgrade ? "always_invoice" : "none",
      ...(upgrade ? { payment_behavior: "error_if_incomplete" as const } : {}),
      metadata: { ...sub.metadata, plan },
    });
  } catch (error) {
    const message = stripeErrorMessage(error);
    if (message) throw new HttpError(402, `The plan change didn't go through: ${message}`, "payment_failed");
    throw error;
  }
  await syncSubscription(db, stripe, updated.id);
  const invoiceId = upgrade ? idOf(updated.latest_invoice) : null;
  if (invoiceId) await fulfillInvoice(db, stripe, invoiceId);
}

const portalConfigs = new WeakMap<StripeApi, Promise<string>>();

/** This app's billing portal settings: card, invoices, cancel at period end. Plan switching stays in the app. */
function portalConfiguration(stripe: StripeApi): Promise<string> {
  let pending = portalConfigs.get(stripe);
  if (!pending) {
    pending = (async () => {
      const list = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
      const ours = list.data.find((c) => c.metadata?.app === "cofounder");
      if (ours) return ours.id;
      const created = await stripe.billingPortal.configurations.create({
        business_profile: { headline: `Manage your ${BRAND.name} plan` },
        features: {
          invoice_history: { enabled: true },
          payment_method_update: { enabled: true },
          customer_update: { enabled: true, allowed_updates: ["email", "name", "address", "tax_id"] },
          subscription_cancel: { enabled: true, mode: "at_period_end", proration_behavior: "none" },
        },
        metadata: { app: "cofounder" },
      });
      return created.id;
    })();
    pending.catch(() => portalConfigs.delete(stripe));
    portalConfigs.set(stripe, pending);
  }
  return pending;
}

export async function billingPortalUrl(db: Db, stripe: StripeApi, companyId: string, baseUrl: string) {
  const account = await getBillingAccount(db, companyId);
  if (!account?.customerId) {
    throw new HttpError(409, "There's no billing history for this company yet. Choose a plan first.", "no_plan");
  }
  const company = await companyInfo(db, companyId);
  const session = await stripe.billingPortal.sessions.create({
    customer: account.customerId,
    configuration: await portalConfiguration(stripe),
    return_url: `${baseUrl}/os/c/${encodeURIComponent(company.slug)}/wallet`,
  });
  return session.url;
}

// ---------------------------------------------------------------------------
// Simulated billing (local development and tests only; see billingMode)
// ---------------------------------------------------------------------------

export async function simulatedCheckout(db: Db, companyId: string, request: CheckoutRequest, userId: string) {
  if (request.kind === "plan") {
    await db`update companies set plan = ${request.plan}, updated_at = now() where id = ${companyId}`;
    return;
  }
  await addCredit(db, {
    companyId,
    cents: request.amountCents,
    kind: "top_up_simulated",
    note: "Top-up (simulated, no card charged)",
    stripeRef: null,
    userId,
  });
}

export async function simulatedChangePlan(db: Db, companyId: string, plan: PlanName) {
  await db`update companies set plan = ${plan}, updated_at = now() where id = ${companyId}`;
}
