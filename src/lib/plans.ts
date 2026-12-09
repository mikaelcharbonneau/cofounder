/**
 * Plan terms, as on cofounder.co/pricing (checked Dec 9, 2026).
 * Billing is simulated until Stripe arrives in phase 3: choosing a plan grants
 * its usage credit once, and no card is charged.
 */
export const PLANS = {
  Starter: {
    name: "Starter",
    priceCents: 2_000,
    includedCreditCents: 1_200,
    defaultMonthlyBudgetCents: 2_000,
  },
  Scale: {
    name: "Scale",
    priceCents: 20_000,
    includedCreditCents: 12_000,
    defaultMonthlyBudgetCents: 20_000,
  },
} as const;

export type PlanName = keyof typeof PLANS;
