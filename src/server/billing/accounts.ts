/**
 * Billing accounts (one Stripe customer per company), the credit ledger, and
 * the summary the Wallet shows.
 */
import { isActiveStatus, type BillingMode, type BillingSummary } from "../../lib/billing";
import type { PlanName } from "../../lib/plans";
import type { Db, Sql } from "../db";
import { HttpError } from "../errors";
import { billingMode, isLiveKey, type StripeApi } from "./config";

export interface BillingAccount {
  companyId: string;
  customerId: string | null;
  subscriptionId: string | null;
  status: string;
  priceId: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  pendingCheckoutSessionId: string | null;
  paymentMethodId: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  autoTopUpStartedAt: Date | null;
  autoTopUpError: string | null;
}

type Row = Record<string, unknown>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fromRow(r: Row): BillingAccount {
  return {
    companyId: String(r.company_id),
    customerId: (r.stripe_customer_id as string | null) ?? null,
    subscriptionId: (r.stripe_subscription_id as string | null) ?? null,
    status: String(r.subscription_status ?? "none"),
    priceId: (r.subscription_price_id as string | null) ?? null,
    currentPeriodEnd: (r.current_period_end as Date | null) ?? null,
    cancelAtPeriodEnd: Boolean(r.cancel_at_period_end),
    pendingCheckoutSessionId: (r.pending_checkout_session_id as string | null) ?? null,
    paymentMethodId: (r.payment_method_id as string | null) ?? null,
    cardBrand: (r.card_brand as string | null) ?? null,
    cardLast4: (r.card_last4 as string | null) ?? null,
    autoTopUpStartedAt: (r.auto_top_up_started_at as Date | null) ?? null,
    autoTopUpError: (r.auto_top_up_error as string | null) ?? null,
  };
}

/** Run fn in a transaction (or inside the caller's). */
export async function inTx<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  return "begin" in db ? ((await (db as Sql).begin((tx) => fn(tx))) as T) : fn(db);
}

export async function getBillingAccount(db: Db, companyId: string): Promise<BillingAccount | null> {
  const [row] = await db`select * from billing_accounts where company_id = ${companyId}`;
  return row ? fromRow(row) : null;
}

export async function companyIdForCustomer(db: Db, customerId: string): Promise<string | null> {
  const [row] = await db`select company_id from billing_accounts where stripe_customer_id = ${customerId}`;
  return row ? String(row.company_id) : null;
}

/**
 * The company's Stripe customer, created on first use. Concurrent callers wait
 * on the row lock, so a company never ends up with two customers.
 */
export async function ensureCustomer(
  db: Db,
  stripe: StripeApi,
  companyId: string,
  user: { id: string; email: string }
): Promise<string> {
  const existing = await getBillingAccount(db, companyId);
  if (existing?.customerId) return existing.customerId;
  return inTx(db, async (tx) => {
    await tx`insert into billing_accounts (company_id) values (${companyId}) on conflict (company_id) do nothing`;
    const [row] = await tx`
      select b.stripe_customer_id, c.name from billing_accounts b join companies c on c.id = b.company_id
      where b.company_id = ${companyId} for update of b
    `;
    if (row.stripe_customer_id) return String(row.stripe_customer_id);
    const customer = await stripe.customers.create(
      { email: user.email || undefined, name: String(row.name), metadata: { company_id: companyId, created_by: user.id } },
      { idempotencyKey: `cofounder-customer-${companyId}` }
    );
    await tx`
      update billing_accounts set stripe_customer_id = ${customer.id}, updated_at = now()
      where company_id = ${companyId}
    `;
    return customer.id;
  });
}

export interface CreditInput {
  companyId: string;
  cents: number;
  kind: "plan_credit" | "top_up" | "auto_top_up" | "top_up_simulated";
  note: string;
  /** The Stripe object that paid for it (invoice or payment intent). Credit is added once per ref. */
  stripeRef: string | null;
  userId?: string | null;
}

/** Add credit and record it in the ledger. Returns false if this ref was already credited. */
export async function addCredit(db: Db, input: CreditInput): Promise<boolean> {
  const cents = Math.round(input.cents * 10_000) / 10_000;
  if (!(cents > 0)) return false;
  // Ids from Stripe metadata are only kept if that user still exists.
  const userId = input.userId && UUID_RE.test(input.userId) ? input.userId : null;
  return inTx(db, async (tx) => {
    const inserted = await tx`
      insert into wallet_transactions (company_id, kind, amount_cents, note, created_by, stripe_ref)
      values (
        ${input.companyId}, ${input.kind}, ${cents}, ${input.note},
        (select id from auth.users where id = ${userId}), ${input.stripeRef}
      )
      on conflict (stripe_ref) do nothing
      returning id
    `;
    if (inserted.length === 0) return false;
    await tx`update companies set credits_cents = credits_cents + ${cents}, updated_at = now() where id = ${input.companyId}`;
    return true;
  });
}

export async function billingSummary(
  db: Db,
  companyId: string,
  mode: BillingMode = billingMode()
): Promise<BillingSummary> {
  const [company] = await db`select plan from companies where id = ${companyId}`;
  if (!company) throw new HttpError(404, "Company not found.");
  const plan = company.plan as PlanName;
  if (mode !== "stripe") {
    return {
      mode,
      testMode: false,
      plan,
      status: mode === "simulated" ? "active" : "none",
      active: mode === "simulated",
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      card: null,
      autoTopUpError: null,
    };
  }
  const account = await getBillingAccount(db, companyId);
  return {
    mode,
    testMode: !isLiveKey(),
    plan,
    status: account?.status ?? "none",
    active: isActiveStatus(account?.status ?? "none"),
    currentPeriodEnd: account?.currentPeriodEnd ? account.currentPeriodEnd.toISOString() : null,
    cancelAtPeriodEnd: account?.cancelAtPeriodEnd ?? false,
    // Checkout also offers Link, which saves a wallet without card digits.
    card: account?.paymentMethodId
      ? { brand: account.cardBrand ?? "card", last4: account.cardLast4 ?? "" }
      : null,
    autoTopUpError: account?.autoTopUpError ?? null,
  };
}

/**
 * Why the agent can't run for billing reasons, as a sentence for the chat, or
 * null when the plan is paid up. Credit and the monthly budget are checked
 * separately.
 */
export async function billingBlocker(db: Db, companyId: string, mode: BillingMode = billingMode()) {
  if (mode === "simulated") return null;
  if (mode === "off") return "Billing isn't set up on this deployment yet, so I can't run. Add Stripe keys to turn it on.";
  const status = (await getBillingAccount(db, companyId))?.status ?? "none";
  if (isActiveStatus(status)) return null;
  if (status === "none" || status === "incomplete_expired") {
    return "Pick a plan in Wallet to get started. Starter and Scale both include monthly agent credit.";
  }
  if (status === "canceled") return "This company's plan has ended. Choose a plan in Wallet to keep going.";
  return "The last plan payment didn't go through. Update your card in Wallet › Manage billing and I'll pick this up.";
}

/** 409 unless the company's plan is paid up. */
export async function requireActivePlan(db: Db, companyId: string) {
  const account = await getBillingAccount(db, companyId);
  if (!account || !isActiveStatus(account.status)) {
    throw new HttpError(409, "Choose a plan for this company first.", "no_plan");
  }
  return account;
}
