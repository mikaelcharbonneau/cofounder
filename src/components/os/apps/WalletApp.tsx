"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Download, ChevronRight, ChevronLeft, Plus, CreditCard, Check, ExternalLink } from "lucide-react";
import { CompanyWorkspace } from "../../../lib/types";
import { ApiError, useCofounderStore } from "../../../lib/store";
import { PLANS, type PlanName } from "../../../lib/plans";
import type { BillingSummary } from "../../../lib/billing";
import {
  cardBrandLabel,
  planStatusText,
  takePendingFirstPrompt,
} from "../../../lib/billing-client";
import { toast } from "sonner";

const planDollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

function planLabel(plan: CompanyWorkspace["plan"]) {
  const terms = PLANS[plan];
  return `${planDollars(terms.priceCents)}/mo, includes ${planDollars(terms.includedCreditCents)} credit`;
}

const PLAN_ORDER: PlanName[] = ["Starter", "Scale"];

// Checkout sessions already confirmed in this tab, so a remount doesn't confirm twice.
const handledCheckouts = new Set<string>();

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "unknown error";
}

export function WalletApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany, loadBilling, startCheckout, changePlan, openBillingPortal, syncCheckout, sendAgentPrompt } =
    useCofounderStore();
  const [view, setView] = useState<"overview" | "purchases">("overview");
  const [topUpAmount, setTopUpAmount] = useState<number>(50);
  const [billing, setBilling] = useState<BillingSummary | null>(null);
  const [billingError, setBillingError] = useState<string | null>(null);
  /** Which billing action is running: blocks double clicks and labels the button. */
  const [busy, setBusy] = useState<"top_up" | "plan" | "portal" | "sync" | null>(null);
  const [confirmPlan, setConfirmPlan] = useState<PlanName | null>(null);

  const companyId = company.id;
  const companyRef = useRef(company);
  useEffect(() => {
    companyRef.current = company;
  }, [company]);

  const refreshBilling = useCallback(async () => {
    try {
      const next = await loadBilling(companyId);
      setBilling(next);
      setBillingError(null);
      return next;
    } catch (error) {
      setBillingError(errorMessage(error));
      return null;
    }
  }, [companyId, loadBilling]);

  /**
   * On arrival: load billing, and when Stripe Checkout sent us back here,
   * confirm the payment and clean the address bar.
   */
  const arrive = useCallback(async () => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get("checkout");
    const sessionId = params.get("session_id");
    if (!outcome) {
      await refreshBilling();
      return;
    }
    params.delete("checkout");
    params.delete("session_id");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);

    if (outcome !== "success" || !sessionId) {
      toast("Checkout canceled, nothing was charged.");
      await refreshBilling();
      return;
    }
    if (handledCheckouts.has(sessionId)) {
      await refreshBilling();
      return;
    }
    handledCheckouts.add(sessionId);

    const before = companyRef.current;
    setBusy("sync");
    try {
      const wasActive = (await loadBilling(companyId).catch(() => null))?.active ?? false;
      const { company: fresh, billing: next } = await syncCheckout(companyId, sessionId);
      setBilling(next);
      setBillingError(null);
      const added = fresh.creditsCents - before.creditsCents;
      const result =
        added >= 1
          ? `${planDollars(Math.round(added))} credit added`
          : `Wallet balance ${planDollars(Math.max(0, Math.round(fresh.creditsCents)))}`;
      if (next.active && !wasActive) {
        toast.success(`${fresh.plan} plan active: ${result}.`);
      } else {
        toast.success(`Payment received: ${result}.`);
      }
      if (next.active) {
        const prompt = takePendingFirstPrompt(companyId);
        if (prompt) void sendAgentPrompt(companyId, prompt);
      }
    } catch (error) {
      toast.error(`Couldn't confirm the payment yet: ${errorMessage(error)}. Refresh in a moment.`);
      handledCheckouts.delete(sessionId);
      await refreshBilling();
    } finally {
      setBusy(null);
    }
  }, [companyId, loadBilling, refreshBilling, sendAgentPrompt, syncCheckout]);

  useEffect(() => {
    // arrive() sets state only after its first fetch starts; it runs once per company.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void arrive();
    // The query string is read on arrival only, not when the store's functions change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const mode = billing?.mode ?? null;
  const active = billing?.active ?? false;
  const otherPlan: PlanName = company.plan === "Scale" ? "Starter" : "Scale";

  const handleBillingError = (error: unknown, what: string) => {
    if (error instanceof ApiError && error.code === "no_plan") {
      toast.error("Choose a plan first: credit can be added once the plan is active.");
    } else if (error instanceof ApiError && error.code === "not_configured") {
      toast.error("Billing isn't set up on this deployment yet.");
    } else {
      toast.error(`Couldn't ${what}: ${errorMessage(error)}`);
    }
  };

  const handleTopUp = async () => {
    if (busy || !active) return;
    setBusy("top_up");
    try {
      const next = await startCheckout(companyId, { kind: "top_up", amountCents: topUpAmount * 100 });
      setBilling(next);
      if (next.mode !== "stripe") {
        toast.success(`Added $${topUpAmount}.00 of credit to ${company.name} (simulated, no card charged)`);
        setBusy(null);
      }
      // Stripe: the browser is on its way to Checkout; keep the button busy.
    } catch (error) {
      handleBillingError(error, "start the payment");
      setBusy(null);
    }
  };

  const handleChoosePlan = async (plan: PlanName) => {
    if (busy) return;
    setBusy("plan");
    try {
      const next = await startCheckout(companyId, { kind: "plan", plan });
      setBilling(next);
      if (next.mode !== "stripe") {
        toast.success(`${company.name} is on the ${plan} plan (simulated, no card charged)`);
        setBusy(null);
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === "plan_active") {
        toast.error("This company already has an active plan. Use Switch plan instead.");
        void refreshBilling();
      } else {
        handleBillingError(error, "start checkout");
      }
      setBusy(null);
    }
  };

  const handleSwitchPlan = async (plan: PlanName) => {
    if (busy) return;
    setBusy("plan");
    try {
      const next = await changePlan(companyId, plan);
      setBilling(next);
      setConfirmPlan(null);
      toast.success(
        next.mode === "simulated"
          ? `Switched ${company.name} to the ${plan} plan (simulated: nothing charged)`
          : PLAN_ORDER.indexOf(plan) > PLAN_ORDER.indexOf(company.plan)
            ? `Upgraded ${company.name} to ${plan}. The prorated difference was charged and its credit added.`
            : `${company.name} moves to ${plan} at the next renewal.`
      );
    } catch (error) {
      if (error instanceof ApiError && error.code === "no_plan") {
        toast.error("There's no active plan to switch. Choose a plan instead.");
        void refreshBilling();
      } else {
        handleBillingError(error, "switch plans");
      }
    } finally {
      setBusy(null);
    }
  };

  const handlePortal = async () => {
    if (busy) return;
    setBusy("portal");
    try {
      await openBillingPortal(companyId);
    } catch (error) {
      handleBillingError(error, "open billing settings");
      setBusy(null);
    }
  };

  const totalSpendCents =
    company.monthlySpend.agentsCents +
    company.monthlySpend.toolsCents +
    company.monthlySpend.hostingCents;

  const formatMoney = (cents: number) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

  const changeBudget = (deltaCents: number) =>
    updateCompany(company.id, (c) => ({
      ...c,
      monthlyBudgetCents: Math.min(100_000_000, Math.max(0, c.monthlyBudgetCents + deltaCents)),
    }));

  const handleExportCsv = () => {
    const csv =
      "Customer,Item,Amount,Status,Time\n" +
      company.sales
        .map(
          (s) =>
            `"${s.customer}","${s.item}",${(s.amountCents / 100).toFixed(2)},${s.status},"${s.time}"`
        )
        .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${company.slug}-recent-sales.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(`Exported ${company.slug}-recent-sales.csv`);
  };

  if (view === "purchases") {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        <header className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setView("overview")}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--cf-blue)] hover:underline"
          >
            <ChevronLeft className="size-4" />
            <span>Wallet</span>
          </button>
          <span className="rounded-full bg-[var(--cf-well)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cf-text-50)]">
            Payments provider not connected yet
          </span>
        </header>

        <div className="cf-scroll flex-1 overflow-y-auto p-6 max-w-3xl mx-auto w-full space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[19px] font-semibold text-[var(--cf-text)]">Recent sales</h2>
              <p className="text-[12.5px] text-[var(--cf-text-50)]">
                Customer orders recorded for {company.name}
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="cf-glass-btn inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
          </div>

          <ul className="cf-card divide-y divide-[var(--cf-border-subtle)] rounded-[14px] overflow-hidden">
            {company.sales.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-full bg-[var(--cf-well)] text-[12px] font-semibold text-[var(--cf-text-80)] border border-[var(--cf-border-subtle)]">
                    {s.customer
                      .split(" ")
                      .map((p) => p[0])
                      .join("")
                      .slice(0, 2)}
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-[var(--cf-text)]">{s.customer}</p>
                    <p className="text-[11.5px] text-[var(--cf-text-50)]">
                      {s.item} · {s.time}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-[13.5px] font-semibold text-[var(--cf-text)] tabular-nums">
                    {formatMoney(s.amountCents)}
                  </p>
                  <span className="text-[11px] font-medium text-[#2e9a4a]">✓ {s.status}</span>
                </div>
              </li>
            ))}
            {company.sales.length === 0 && (
              <li className="p-8 text-center text-[12.5px] text-[var(--cf-text-50)]">
                No customer sales recorded yet.
              </li>
            )}
          </ul>
        </div>
      </div>
    );
  }

  const categories = [
    {
      label: "Agents",
      cents: company.monthlySpend.agentsCents,
      pct: Math.round((company.monthlySpend.agentsCents / Math.max(1, totalSpendCents)) * 100),
    },
    {
      label: "Tools & Domains",
      cents: company.monthlySpend.toolsCents,
      pct: Math.round((company.monthlySpend.toolsCents / Math.max(1, totalSpendCents)) * 100),
    },
    {
      label: "Hosting & Database",
      cents: company.monthlySpend.hostingCents,
      pct: Math.round((company.monthlySpend.hostingCents / Math.max(1, totalSpendCents)) * 100),
    },
  ];

  const budgetPct = Math.min(
    100,
    Math.round((totalSpendCents / Math.max(1, company.monthlyBudgetCents)) * 100)
  );

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/app-rail/rail-wallet.svg" alt="" className="size-5" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">Wallet</h2>
          <span className="rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[11px] font-medium text-[var(--cf-text-70)]">
            {company.plan} plan ({planLabel(company.plan)})
            {billing && (
              <span
                className={
                  billing.status === "past_due" || (billing.mode === "stripe" && !billing.active)
                    ? "text-[#c0392b]"
                    : undefined
                }
              >
                {" · "}
                {planStatusText(billing)}
              </span>
            )}
          </span>
          {billing?.testMode && (
            <span className="rounded-full bg-[#f5a623]/15 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#b7791f]">
              Test mode
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {mode === "stripe" && billing && billing.status !== "none" && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={handlePortal}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)] disabled:opacity-50"
            >
              <span>{busy === "portal" ? "Opening…" : "Manage billing"}</span>
              <ExternalLink className="size-3" />
            </button>
          )}
          {mode === "off" ? (
            <span className="rounded-full bg-[var(--cf-well)] px-3 py-1 text-[11.5px] font-medium text-[var(--cf-text-50)]">
              Billing isn&apos;t set up on this deployment
            </span>
          ) : billing && !active ? (
            PLAN_ORDER.map((plan) => (
              <button
                key={plan}
                type="button"
                disabled={busy !== null}
                onClick={() => handleChoosePlan(plan)}
                className={`rounded-full px-3 py-1 text-[11.5px] font-medium disabled:opacity-50 ${
                  plan === company.plan
                    ? "bg-[#202020] text-white dark:bg-white dark:text-[#202020] hover:opacity-90"
                    : "cf-glass-btn"
                }`}
              >
                Choose {plan} ({planDollars(PLANS[plan].priceCents)}/mo)
              </button>
            ))
          ) : (
            <button
              type="button"
              disabled={!billing || busy !== null}
              aria-expanded={confirmPlan !== null}
              onClick={() => setConfirmPlan((open) => (open ? null : otherPlan))}
              className="cf-glass-btn rounded-full px-3 py-1 text-[11.5px] font-medium disabled:opacity-50"
            >
              Switch to {otherPlan} ({planDollars(PLANS[otherPlan].priceCents)}/mo)
            </button>
          )}
        </div>
      </header>

      {confirmPlan && active && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cf-border-subtle)] bg-[var(--cf-well)] px-4 py-2.5 shrink-0">
          <p className="text-[12px] leading-relaxed text-[var(--cf-text-80)]">
            {mode === "simulated"
              ? `Switch ${company.name} to ${confirmPlan}? Billing is simulated, so nothing is charged.`
              : PLAN_ORDER.indexOf(confirmPlan) > PLAN_ORDER.indexOf(company.plan)
                ? `Upgrade to ${confirmPlan} (${planDollars(PLANS[confirmPlan].priceCents)}/mo)? The prorated difference for the rest of this period is charged now, and its share of the ${planDollars(PLANS[confirmPlan].includedCreditCents)} monthly credit is added right away.`
                : `Move to ${confirmPlan} (${planDollars(PLANS[confirmPlan].priceCents)}/mo)? It takes effect at your next renewal; this period stays as paid and nothing is refunded.`}
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmPlan(null)}
              className="rounded-full px-3 py-1 text-[11.5px] font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
            >
              Keep {company.plan}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleSwitchPlan(confirmPlan)}
              className="rounded-full bg-[#202020] px-3 py-1 text-[11.5px] font-medium text-white hover:opacity-90 disabled:opacity-50 dark:bg-white dark:text-[#202020]"
            >
              {busy === "plan" ? "Switching…" : `Switch to ${confirmPlan}`}
            </button>
          </div>
        </div>
      )}

      {billingError && !billing && (
        <p className="border-b border-[var(--cf-border-subtle)] bg-[#d9473b]/10 px-4 py-2 text-[12px] text-[#c0392b]">
          Couldn&apos;t load billing: {billingError}
        </p>
      )}

      <div className="cf-scroll flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          {/* Top Metallic Card + Balance */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Tactile Wallet Card */}
            <div className="relative flex h-[176px] flex-col justify-between rounded-[16px] bg-gradient-to-br from-[#232326] via-[#171719] to-[#2e2e34] p-5 text-white shadow-[0_12px_28px_-6px_rgba(0,0,0,0.32),inset_0_1px_0_rgba(255,255,255,0.2)]">
              <div className="flex items-center justify-between">
                <div className="flex h-7 w-9 items-center justify-center rounded-[5px] bg-gradient-to-br from-[#e7c97a] to-[#b9923b] shadow-inner">
                  <CreditCard className="size-4 text-[#3b2d0c]" />
                </div>
                <span className="font-mark text-[20px] tracking-tight text-white/95">
                  Cofounder
                </span>
              </div>
              <div className="flex items-end justify-between">
                <div>
                  <div className="text-[10.5px] uppercase tracking-widest text-white/55">
                    General Operating Card
                  </div>
                  <div className="text-[15px] font-medium text-white">{company.name}</div>
                </div>
                <div className="font-mono-cf text-[18px] font-semibold tabular-nums">
                  {formatMoney(company.creditsCents)}
                </div>
              </div>
            </div>

            {/* Balance & Instant Top-Up */}
            <div className="cf-card flex flex-col justify-between rounded-[16px] p-5">
              <div>
                <span className="text-[12px] font-medium text-[var(--cf-text-50)]">
                  Available Cofounder credits
                </span>
                <div className="mt-1 text-[30px] font-semibold tracking-tight text-[var(--cf-text)] tabular-nums">
                  {formatMoney(company.creditsCents)}
                </div>
              </div>

              <div className="mt-4 space-y-2.5">
                <div className="grid grid-cols-4 gap-1.5 rounded-[10px] bg-[var(--cf-well)] p-1 border border-[var(--cf-border-subtle)]">
                  {[25, 50, 100, 250].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setTopUpAmount(amt)}
                      className={`h-8 rounded-[7px] text-[12.5px] font-medium tabular-nums transition-all ${
                        topUpAmount === amt
                          ? "bg-[var(--cf-raised)] text-[var(--cf-text)] shadow-xs"
                          : "text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
                      }`}
                    >
                      ${amt}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={busy !== null || !active}
                  onClick={handleTopUp}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[9px] bg-[#202020] dark:bg-white text-[12.5px] font-medium text-white dark:text-[#202020] hover:opacity-90 disabled:opacity-50"
                >
                  <Plus className="size-3.5" />
                  <span>
                    {busy === "top_up"
                      ? mode === "stripe"
                        ? "Opening checkout…"
                        : "Adding credit…"
                      : busy === "sync"
                        ? "Confirming payment…"
                        : `Add $${topUpAmount}.00 credit`}
                  </span>
                </button>
                <p className="text-center text-[11px] text-[var(--cf-text-50)]">
                  {!billing
                    ? "\u00a0"
                    : mode === "off"
                      ? "Billing isn't set up on this deployment"
                      : !active
                        ? "Choose a plan first"
                        : mode === "simulated"
                          ? "Simulated billing: no card is charged"
                          : billing.testMode
                            ? "Paid with Stripe · test card 4242 4242 4242 4242"
                            : "Paid with Stripe"}
                </p>
              </div>
            </div>
          </div>

          {/* Purchases Row Button */}
          <button
            type="button"
            onClick={() => setView("purchases")}
            className="cf-card flex w-full items-center justify-between rounded-[14px] px-4 py-3.5 text-left hover:border-[var(--cf-border)] transition-colors"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-[9px] bg-[#2e9a4a]/15 text-[#2e9a4a] font-semibold">
                $
              </span>
              <div>
                <div className="text-[13.5px] font-semibold text-[var(--cf-text)]">
                  Customer purchases ({company.sales.length})
                </div>
                <div className="text-[12px] text-[var(--cf-text-50)]">
                  View recent orders and export them as CSV
                </div>
              </div>
            </div>
            <ChevronRight className="size-4 text-[var(--cf-text-50)]" />
          </button>

          {/* Monthly Usage & Auto-Recharge Rule */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="cf-card rounded-[14px] p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[13.5px] font-semibold text-[var(--cf-text)]">
                  Usage this month
                </h3>
                <span className="font-mono-cf text-[13px] font-semibold text-[var(--cf-text)]">
                  {formatMoney(totalSpendCents)}
                </span>
              </div>

              <ul className="space-y-2.5">
                {categories.map((cat) => (
                  <li key={cat.label} className="space-y-1">
                    <div className="flex justify-between text-[12px]">
                      <span className="text-[var(--cf-text-80)]">{cat.label}</span>
                      <span className="font-mono-cf text-[var(--cf-text-70)]">
                        {formatMoney(cat.cents)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--cf-well)]">
                      <div
                        className="h-full rounded-full bg-[#4087f2]"
                        style={{ width: `${cat.pct}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>

              <div className="border-t border-[var(--cf-border-subtle)] pt-3 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-medium text-[var(--cf-text-80)]">
                    Monthly budget guardrail
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono-cf text-[var(--cf-text-70)]">
                    {formatMoney(totalSpendCents)} of
                    <button
                      type="button"
                      aria-label="Lower monthly budget by $10"
                      onClick={() => changeBudget(-1000)}
                      className="px-1 text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                    >
                      −
                    </button>
                    {formatMoney(company.monthlyBudgetCents)}
                    <button
                      type="button"
                      aria-label="Raise monthly budget by $10"
                      onClick={() => changeBudget(1000)}
                      className="px-1 text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                    >
                      +
                    </button>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--cf-well)]">
                  <div
                    className="h-full rounded-full bg-[#559a12]"
                    style={{ width: `${budgetPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Auto-Recharge Sentence Stepper (extracted from gjsl9q_sentence in CSS!) */}
            <div className="cf-card rounded-[14px] p-4 flex flex-col justify-between space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[13.5px] font-semibold text-[var(--cf-text)]">
                  Auto-recharge rule
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    updateCompany(company.id, (c) => ({
                      ...c,
                      autoTopUp: { ...c.autoTopUp, enabled: !c.autoTopUp.enabled },
                    }))
                  }
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    company.autoTopUp.enabled
                      ? "bg-[#2e9a4a]/15 text-[#2e9a4a]"
                      : "bg-[var(--cf-well)] text-[var(--cf-text-50)]"
                  }`}
                >
                  {company.autoTopUp.enabled && <Check className="size-3" />}
                  {company.autoTopUp.enabled ? "Enabled" : "Paused"}
                </button>
              </div>

              <div className="rounded-[12px] bg-[var(--cf-well)] p-3.5 text-[14px] leading-[2.1] text-[var(--cf-text-90)] border border-[var(--cf-border-subtle)]">
                When credits fall below{" "}
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cf-raised)] px-2.5 py-0.5 font-mono-cf text-[13px] font-semibold shadow-2xs">
                  <button
                    type="button"
                    onClick={() =>
                      updateCompany(company.id, (c) => ({
                        ...c,
                        autoTopUp: {
                          ...c.autoTopUp,
                          thresholdCents: Math.max(0, c.autoTopUp.thresholdCents - 500),
                        },
                      }))
                    }
                    className="px-1 text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                  >
                    −
                  </button>
                  {formatMoney(company.autoTopUp.thresholdCents)}
                  <button
                    type="button"
                    onClick={() =>
                      updateCompany(company.id, (c) => ({
                        ...c,
                        autoTopUp: {
                          ...c.autoTopUp,
                          thresholdCents: c.autoTopUp.thresholdCents + 500,
                        },
                      }))
                    }
                    className="px-1 text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                  >
                    +
                  </button>
                </span>
                , automatically add{" "}
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cf-raised)] px-2.5 py-0.5 font-mono-cf text-[13px] font-semibold shadow-2xs">
                  <button
                    type="button"
                    onClick={() =>
                      updateCompany(company.id, (c) => ({
                        ...c,
                        autoTopUp: {
                          ...c.autoTopUp,
                          amountCents: Math.max(500, c.autoTopUp.amountCents - 500),
                        },
                      }))
                    }
                    className="px-1 text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                  >
                    −
                  </button>
                  {formatMoney(company.autoTopUp.amountCents)}
                  <button
                    type="button"
                    onClick={() =>
                      updateCompany(company.id, (c) => ({
                        ...c,
                        autoTopUp: {
                          ...c.autoTopUp,
                          amountCents: c.autoTopUp.amountCents + 500,
                        },
                      }))
                    }
                    className="px-1 text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                  >
                    +
                  </button>
                </span>
                .
              </div>
              <div className="space-y-1">
                <p className="text-[11px] leading-relaxed text-[var(--cf-text-50)]">
                  {!billing
                    ? "\u00a0"
                    : mode === "simulated"
                      ? "Simulated: credit is added without a charge."
                      : mode === "off"
                        ? "Billing isn't set up on this deployment, so nothing is charged."
                        : billing.card
                          ? `Charges ${cardBrandLabel(billing.card.brand)}${billing.card.last4 ? ` •••• ${billing.card.last4}` : ""} when credit drops below the threshold, at most 5 times a day.`
                          : "Add credit once with a card to turn on auto-recharge."}
                </p>
                {billing?.autoTopUpError && (
                  <p className="text-[11px] leading-relaxed text-[#c0392b]/80">
                    Last auto-recharge failed: {billing.autoTopUpError}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
