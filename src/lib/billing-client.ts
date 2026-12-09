"use client";

/**
 * Browser helpers for billing: the onboarding prompt that waits for checkout,
 * and the wording for plan status.
 */
import type { BillingSummary } from "./billing";

const FIRST_PROMPT_KEY = (companyId: string) => `cofounder_first_prompt:${companyId}`;

/** Keep the agent's first message until the plan is paid (Stripe Checkout leaves the page). */
export function savePendingFirstPrompt(companyId: string, prompt: string) {
  try {
    sessionStorage.setItem(FIRST_PROMPT_KEY(companyId), prompt);
  } catch {
    // Private mode: the founder can ask the agent themselves once the plan is active.
  }
}

/** The waiting first message, removed from storage as it's read. */
export function takePendingFirstPrompt(companyId: string): string | null {
  try {
    const key = FIRST_PROMPT_KEY(companyId);
    const prompt = sessionStorage.getItem(key);
    if (prompt !== null) sessionStorage.removeItem(key);
    return prompt;
  } catch {
    return null;
  }
}

export function hasPendingFirstPrompt(companyId: string): boolean {
  try {
    return sessionStorage.getItem(FIRST_PROMPT_KEY(companyId)) !== null;
  } catch {
    return false;
  }
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** "renews Jan 9, 2027", "ends Jan 9, 2027", "No active plan", "Payment past due", ... */
export function planStatusText(billing: BillingSummary): string {
  if (billing.mode === "off") return "Billing not set up";
  if (billing.mode === "simulated") return "simulated billing";
  if (billing.status === "past_due") return "Payment past due";
  if (!billing.active) return billing.status === "none" ? "No active plan" : `Plan ${billing.status.replace(/_/g, " ")}`;
  if (billing.currentPeriodEnd) {
    return billing.cancelAtPeriodEnd
      ? `ends ${shortDate(billing.currentPeriodEnd)}`
      : `renews ${shortDate(billing.currentPeriodEnd)}`;
  }
  return billing.status === "trialing" ? "trial" : "active";
}

export function cardBrandLabel(brand: string) {
  const known: Record<string, string> = {
    visa: "Visa",
    mastercard: "Mastercard",
    amex: "American Express",
    discover: "Discover",
    diners: "Diners Club",
    jcb: "JCB",
    unionpay: "UnionPay",
    link: "Link",
  };
  return known[brand.toLowerCase()] ?? brand.charAt(0).toUpperCase() + brand.slice(1);
}
