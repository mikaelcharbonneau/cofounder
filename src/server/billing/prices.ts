/**
 * The Stripe prices behind the two plans.
 *
 * Each plan is a fixed product (cofounder_plan_starter / cofounder_plan_scale)
 * with a monthly USD price found by lookup key. Both are created on first use
 * in whatever account STRIPE_SECRET_KEY belongs to, so a fresh test account
 * needs no setup. STRIPE_PRICE_STARTER / STRIPE_PRICE_SCALE override them.
 */
import { PLANS, type PlanName } from "../../lib/plans";
import type { StripeApi } from "./config";
import { BRAND } from "../../lib/brand";

export const PLAN_NAMES = Object.keys(PLANS) as PlanName[];

const PRODUCT_IDS: Record<PlanName, string> = {
  Starter: "cofounder_plan_starter",
  Scale: "cofounder_plan_scale",
};

export const PLAN_LOOKUP_KEYS: Record<PlanName, string> = {
  Starter: "cofounder_starter_monthly",
  Scale: "cofounder_scale_monthly",
};

export type PlanPrices = Record<PlanName, string>;

const cache = new WeakMap<StripeApi, Promise<PlanPrices>>();

function envOverride(): PlanPrices | null {
  const starter = process.env.STRIPE_PRICE_STARTER?.trim();
  const scale = process.env.STRIPE_PRICE_SCALE?.trim();
  return starter && scale ? { Starter: starter, Scale: scale } : null;
}

const code = (error: unknown) => (error as { code?: string })?.code;

async function ensureProduct(stripe: StripeApi, plan: PlanName) {
  const id = PRODUCT_IDS[plan];
  try {
    await stripe.products.retrieve(id);
  } catch (error) {
    if (code(error) !== "resource_missing") throw error;
    try {
      await stripe.products.create({
        id,
        name: `${BRAND.name} ${plan}`,
        description: `${PLANS[plan].name} plan: includes $${PLANS[plan].includedCreditCents / 100} of agent credit each month.`,
      });
    } catch (createError) {
      // Another request created it first.
      if (code(createError) !== "resource_already_exists") throw createError;
    }
  }
}

async function lookUp(stripe: StripeApi): Promise<Partial<PlanPrices>> {
  const found: Partial<PlanPrices> = {};
  const list = await stripe.prices.list({ lookup_keys: Object.values(PLAN_LOOKUP_KEYS), active: true, limit: 10 });
  for (const price of list.data) {
    const plan = PLAN_NAMES.find((p) => PLAN_LOOKUP_KEYS[p] === price.lookup_key);
    if (plan) found[plan] = price.id;
  }
  return found;
}

async function resolve(stripe: StripeApi): Promise<PlanPrices> {
  const fromEnv = envOverride();
  if (fromEnv) return fromEnv;
  const found = await lookUp(stripe);
  for (const plan of PLAN_NAMES) {
    if (found[plan]) continue;
    await ensureProduct(stripe, plan);
    try {
      const price = await stripe.prices.create({
        product: PRODUCT_IDS[plan],
        currency: "usd",
        unit_amount: PLANS[plan].priceCents,
        recurring: { interval: "month" },
        lookup_key: PLAN_LOOKUP_KEYS[plan],
        nickname: `${plan} monthly`,
      });
      found[plan] = price.id;
    } catch (error) {
      // Lost a race for the lookup key: use the price the other request made.
      const again = await lookUp(stripe);
      if (!again[plan]) throw error;
      found[plan] = again[plan];
    }
  }
  return found as PlanPrices;
}

/** Price ids for both plans, looked up (or created) once per process. */
export function planPrices(stripe: StripeApi): Promise<PlanPrices> {
  let pending = cache.get(stripe);
  if (!pending) {
    pending = resolve(stripe);
    pending.catch(() => cache.delete(stripe));
    cache.set(stripe, pending);
  }
  return pending;
}

export function planForPrice(prices: PlanPrices, priceId: string | null | undefined): PlanName | null {
  if (!priceId) return null;
  return PLAN_NAMES.find((p) => prices[p] === priceId) ?? null;
}

/** Agent credit included per dollar of plan price (0.6 for both plans today). */
export const creditRatio = (plan: PlanName) => PLANS[plan].includedCreditCents / PLANS[plan].priceCents;
export const MAX_CREDIT_RATIO = Math.max(...PLAN_NAMES.map(creditRatio));
