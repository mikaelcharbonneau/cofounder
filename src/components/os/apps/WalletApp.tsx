"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Download, Plus, Minus, ExternalLink } from "lucide-react";
import { CompanyWorkspace } from "../../../lib/types";
import { BRAND } from "../../../lib/brand";
import { AppHeader, AppPage, Badge, Card, CardTitle, btn, table } from "../ui";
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

/** Segment colors for the spending breakdown: accent, light accent, ink. */
const SPEND_COLORS = [
  "var(--cf-accent)",
  "color-mix(in srgb, var(--cf-accent) 45%, var(--cf-raised))",
  "var(--cf-ink)",
];

const stepButton =
  "inline-flex size-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--cf-text-80)] transition-colors hover:bg-[var(--cf-hover)] hover:text-[var(--cf-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

/** A bordered − value + control, inline with text. */
function Stepper({
  value,
  lowerLabel,
  raiseLabel,
  onLower,
  onRaise,
}: {
  value: string;
  lowerLabel: string;
  raiseLabel: string;
  onLower: () => void;
  onRaise: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-0.5 rounded-[9px] border border-[var(--cf-border)] bg-[var(--cf-raised)] p-0.5 align-middle leading-none">
      <button type="button" aria-label={lowerLabel} onClick={onLower} className={stepButton}>
        <Minus className="size-3.5" aria-hidden="true" />
      </button>
      <span className="min-w-[64px] px-1 text-center text-[13px] font-semibold tabular-nums text-[var(--cf-text)]">
        {value}
      </span>
      <button type="button" aria-label={raiseLabel} onClick={onRaise} className={stepButton}>
        <Plus className="size-3.5" aria-hidden="true" />
      </button>
    </span>
  );
}

export function WalletApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany, loadBilling, startCheckout, changePlan, openBillingPortal, syncCheckout, sendAgentPrompt } =
    useCofounderStore();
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

  const categories = [
    {
      label: "Agents",
      cents: company.monthlySpend.agentsCents,
      pct: Math.round((company.monthlySpend.agentsCents / Math.max(1, totalSpendCents)) * 100),
    },
    {
      label: "Tools & domains",
      cents: company.monthlySpend.toolsCents,
      pct: Math.round((company.monthlySpend.toolsCents / Math.max(1, totalSpendCents)) * 100),
    },
    {
      label: "Hosting & database",
      cents: company.monthlySpend.hostingCents,
      pct: Math.round((company.monthlySpend.hostingCents / Math.max(1, totalSpendCents)) * 100),
    },
  ];

  const budgetPct = Math.min(
    100,
    Math.round((totalSpendCents / Math.max(1, company.monthlyBudgetCents)) * 100)
  );

  const showPortal = mode === "stripe" && billing !== null && billing.status !== "none";
  const statusAlert = billing !== null && (billing.status === "past_due" || (billing.mode === "stripe" && !billing.active));

  /** What sits on the right of a plan row: the "Current" tag, a Choose button, or Switch. */
  const planAction = (plan: PlanName) => {
    const current = plan === company.plan;
    const currentTag = (
      <span className="inline-flex h-6 shrink-0 items-center rounded-[6px] bg-[var(--cf-accent)] px-2 text-[11.5px] font-semibold text-[var(--cf-on-accent)]">
        Current
      </span>
    );
    if (mode === "off") return current ? currentTag : null;
    if (billing && !active) {
      return (
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => handleChoosePlan(plan)}
          className={current ? btn.primarySm : btn.secondarySm}
        >
          Choose {plan} ({planDollars(PLANS[plan].priceCents)}/mo)
        </button>
      );
    }
    if (current) return currentTag;
    return (
      <button
        type="button"
        disabled={!billing || busy !== null}
        aria-expanded={confirmPlan !== null}
        onClick={() => setConfirmPlan((open) => (open ? null : otherPlan))}
        className={btn.secondarySm}
      >
        Switch to {otherPlan} ({planDollars(PLANS[otherPlan].priceCents)}/mo)
      </button>
    );
  };

  return (
    <AppPage className="@container">
      <AppHeader
        title="Wallet"
        subtitle={`Credits, plan and spending for ${company.name}`}
        actions={
          billing?.testMode || showPortal ? (
            <>
              {billing?.testMode && <Badge tone="warning">Test mode</Badge>}
              {showPortal && (
                <button type="button" disabled={busy !== null} onClick={handlePortal} className={btn.secondary}>
                  <span>{busy === "portal" ? "Opening…" : "Manage billing"}</span>
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </>
          ) : undefined
        }
      />

      {billingError && !billing && (
        <p
          role="alert"
          className="m-0 rounded-[10px] bg-[var(--cf-red-soft)] px-3.5 py-2.5 text-[13px] text-[var(--cf-red)]"
        >
          Couldn&apos;t load billing: {billingError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3.5 @2xl:grid-cols-2">
        {/* Credits and instant top-up */}
        <Card aria-label="Credits" className="flex flex-col gap-3 p-[18px]">
          <div className="flex flex-col gap-1">
            <span className="text-[13px] text-[var(--cf-text-70)]">Available {BRAND.name} credits</span>
            <span className="font-display text-[34px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-[var(--cf-text)]">
              {formatMoney(company.creditsCents)}
            </span>
          </div>

          <div
            role="group"
            aria-label="Credit amount"
            className="grid grid-cols-4 gap-1 rounded-[10px] bg-[var(--cf-well)] p-[3px]"
          >
            {[25, 50, 100, 250].map((amt) => (
              <button
                key={amt}
                type="button"
                aria-pressed={topUpAmount === amt}
                onClick={() => setTopUpAmount(amt)}
                className={`h-8 rounded-[8px] text-[13px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] ${
                  topUpAmount === amt
                    ? "bg-[var(--cf-raised)] font-semibold text-[var(--cf-text)] shadow-[var(--cf-shadow-raised)]"
                    : "font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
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
            className={`${btn.primary} w-full`}
          >
            <Plus className="size-4" aria-hidden="true" />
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
          <p className="m-0 text-[12px] text-[var(--cf-text-50)]">
            {!billing ? (
              " "
            ) : mode === "off" ? (
              "Billing isn't set up on this deployment"
            ) : !active ? (
              "Choose a plan first"
            ) : mode === "simulated" ? (
              "Simulated billing: no card is charged"
            ) : billing.testMode ? (
              <>
                Paid with Stripe · test card <span className="font-mono-cf">4242 4242 4242 4242</span>
              </>
            ) : (
              "Paid with Stripe"
            )}
          </p>
        </Card>

        {/* Plan */}
        <Card aria-label="Plan" className="flex flex-col gap-2.5 p-[18px]">
          <CardTitle
            action={
              billing && (
                <Badge tone={statusAlert ? "danger" : "neutral"}>{planStatusText(billing)}</Badge>
              )
            }
          >
            Plan
          </CardTitle>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {[company.plan, otherPlan].map((plan) => {
              const current = plan === company.plan;
              return (
                <li
                  key={plan}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] px-3 py-2.5 ${
                    current
                      ? "border-[1.5px] border-[var(--cf-accent)] bg-[var(--cf-accent-soft)]"
                      : "border border-[var(--cf-border)]"
                  }`}
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-px">
                    <span className="text-[13.5px] font-semibold text-[var(--cf-text)]">{plan}</span>
                    <span className="text-[12px] text-[var(--cf-text-70)]">{planLabel(plan)}</span>
                  </span>
                  {planAction(plan)}
                </li>
              );
            })}
          </ul>

          {mode === "off" && (
            <p className="m-0 text-[12px] leading-[1.45] text-[var(--cf-text-50)]">
              Billing isn&apos;t set up on this deployment
            </p>
          )}

          {confirmPlan && active && (
            <div className="flex flex-col gap-2.5 rounded-[10px] bg-[var(--cf-well)] p-3">
              <p className="m-0 text-[12.5px] leading-relaxed text-[var(--cf-text-80)]">
                {mode === "simulated"
                  ? `Switch ${company.name} to ${confirmPlan}? Billing is simulated, so nothing is charged.`
                  : PLAN_ORDER.indexOf(confirmPlan) > PLAN_ORDER.indexOf(company.plan)
                    ? `Upgrade to ${confirmPlan} (${planDollars(PLANS[confirmPlan].priceCents)}/mo)? The prorated difference for the rest of this period is charged now, and its share of the ${planDollars(PLANS[confirmPlan].includedCreditCents)} monthly credit is added right away.`
                    : `Move to ${confirmPlan} (${planDollars(PLANS[confirmPlan].priceCents)}/mo)? It takes effect at your next renewal; this period stays as paid and nothing is refunded.`}
              </p>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button type="button" onClick={() => setConfirmPlan(null)} className={btn.secondarySm}>
                  Keep {company.plan}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => handleSwitchPlan(confirmPlan)}
                  className={btn.primarySm}
                >
                  {busy === "plan" ? "Switching…" : `Switch to ${confirmPlan}`}
                </button>
              </div>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3.5 @2xl:grid-cols-2">
        {/* Monthly usage and budget */}
        <Card aria-label="Spending this month" className="flex flex-col gap-3 p-[18px]">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="m-0 text-[15px] font-semibold text-[var(--cf-text)]">Usage this month</h2>
            <span className="font-display text-[20px] font-semibold tabular-nums text-[var(--cf-text)]">
              {formatMoney(totalSpendCents)}
            </span>
          </div>

          <div aria-hidden="true" className="flex h-2.5 gap-0.5 overflow-hidden rounded-[5px] bg-[var(--cf-well)]">
            {categories.map((cat, i) =>
              cat.pct > 0 ? (
                <span key={cat.label} style={{ width: `${cat.pct}%`, background: SPEND_COLORS[i] }} />
              ) : null
            )}
          </div>

          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
            {categories.map((cat, i) => (
              <li key={cat.label} className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-[9px] shrink-0 rounded-[3px]"
                  style={{ background: SPEND_COLORS[i] }}
                />
                <span className="min-w-0 flex-1 text-[var(--cf-text-90)]">{cat.label}</span>
                <span className="tabular-nums text-[var(--cf-text-50)]">{cat.pct}%</span>
                <span className="min-w-[72px] text-right font-semibold tabular-nums text-[var(--cf-text)]">
                  {formatMoney(cat.cents)}
                </span>
              </li>
            ))}
          </ul>

          <div className="flex flex-col gap-2 border-t border-[var(--cf-border-subtle)] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] text-[var(--cf-text-70)]">
                Monthly budget · {budgetPct}% used
              </span>
              <Stepper
                value={formatMoney(company.monthlyBudgetCents)}
                lowerLabel="Lower monthly budget by $10"
                raiseLabel="Raise monthly budget by $10"
                onLower={() => changeBudget(-1000)}
                onRaise={() => changeBudget(1000)}
              />
            </div>
            <div
              role="progressbar"
              aria-label="Budget used"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={budgetPct}
              aria-valuetext={`${formatMoney(totalSpendCents)} of ${formatMoney(company.monthlyBudgetCents)}`}
              className="h-1.5 overflow-hidden rounded-[3px] bg-[var(--cf-border-subtle)]"
            >
              <div className="h-full rounded-[3px] bg-[var(--cf-green)]" style={{ width: `${budgetPct}%` }} />
            </div>
          </div>
        </Card>

        {/* Auto-recharge rule */}
        <Card aria-label="Auto-recharge" className="flex flex-col gap-3.5 p-[18px]">
          <div className="flex items-center justify-between gap-3">
            <h2 className="m-0 text-[15px] font-semibold text-[var(--cf-text)]">Auto-recharge</h2>
            <button
              type="button"
              role="switch"
              aria-checked={company.autoTopUp.enabled}
              aria-label="Auto-recharge"
              onClick={() =>
                updateCompany(company.id, (c) => ({
                  ...c,
                  autoTopUp: { ...c.autoTopUp, enabled: !c.autoTopUp.enabled },
                }))
              }
              className={`inline-flex h-[30px] shrink-0 items-center gap-2 rounded-full pl-2.5 pr-1 text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] ${
                company.autoTopUp.enabled
                  ? "bg-[var(--cf-green-soft)] text-[var(--cf-green)]"
                  : "bg-[var(--cf-well)] text-[var(--cf-text-70)]"
              }`}
            >
              {company.autoTopUp.enabled ? "Enabled" : "Paused"}
              <span
                aria-hidden="true"
                className={`flex h-[22px] w-9 items-center rounded-full p-0.5 transition-colors ${
                  company.autoTopUp.enabled
                    ? "justify-end bg-[var(--cf-green)]"
                    : "justify-start bg-[var(--cf-text-30)]"
                }`}
              >
                <span className="size-[18px] rounded-full bg-[var(--cf-on-accent)]" />
              </span>
            </button>
          </div>

          <p className="m-0 text-[14px] leading-[2.3] text-[var(--cf-text)]">
            When credits fall below{" "}
            <Stepper
              value={formatMoney(company.autoTopUp.thresholdCents)}
              lowerLabel="Lower threshold by $5"
              raiseLabel="Raise threshold by $5"
              onLower={() =>
                updateCompany(company.id, (c) => ({
                  ...c,
                  autoTopUp: {
                    ...c.autoTopUp,
                    thresholdCents: Math.max(0, c.autoTopUp.thresholdCents - 500),
                  },
                }))
              }
              onRaise={() =>
                updateCompany(company.id, (c) => ({
                  ...c,
                  autoTopUp: {
                    ...c.autoTopUp,
                    thresholdCents: c.autoTopUp.thresholdCents + 500,
                  },
                }))
              }
            />
            , automatically add{" "}
            <Stepper
              value={formatMoney(company.autoTopUp.amountCents)}
              lowerLabel="Lower recharge amount by $5"
              raiseLabel="Raise recharge amount by $5"
              onLower={() =>
                updateCompany(company.id, (c) => ({
                  ...c,
                  autoTopUp: {
                    ...c.autoTopUp,
                    amountCents: Math.max(500, c.autoTopUp.amountCents - 500),
                  },
                }))
              }
              onRaise={() =>
                updateCompany(company.id, (c) => ({
                  ...c,
                  autoTopUp: {
                    ...c.autoTopUp,
                    amountCents: c.autoTopUp.amountCents + 500,
                  },
                }))
              }
            />
            .
          </p>

          <div className="flex flex-col gap-1">
            <p className="m-0 text-[12px] leading-[1.45] text-[var(--cf-text-50)]">
              {!billing
                ? " "
                : mode === "simulated"
                  ? "Simulated: credit is added without a charge."
                  : mode === "off"
                    ? "Billing isn't set up on this deployment, so nothing is charged."
                    : billing.card
                      ? `Charges ${cardBrandLabel(billing.card.brand)}${billing.card.last4 ? ` •••• ${billing.card.last4}` : ""} when credit drops below the threshold, at most 5 times a day.`
                      : "Add credit once with a card to turn on auto-recharge."}
            </p>
            {billing?.autoTopUpError && (
              <p className="m-0 text-[12px] leading-[1.45] text-[var(--cf-red)]">
                Last auto-recharge failed: {billing.autoTopUpError}
              </p>
            )}
          </div>
        </Card>
      </div>

      {/* Customer purchases */}
      <Card aria-label="Customer purchases" className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="m-0 text-[15px] font-semibold text-[var(--cf-text)]">
              Customer purchases{" "}
              <span className="font-medium text-[var(--cf-text-50)]">{company.sales.length}</span>
            </h2>
            <p className="m-0 text-[12.5px] text-[var(--cf-text-50)]">
              Customer orders recorded for {company.name}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge>Payments provider not connected yet</Badge>
            <button type="button" onClick={handleExportCsv} className={btn.secondarySm}>
              <Download className="size-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
        <div className="cf-scroll overflow-x-auto border-t border-[var(--cf-border-subtle)]">
          <table className={`${table.table} min-w-[600px]`}>
            <thead>
              <tr>
                <th scope="col" className={`${table.th} w-[24%]`}>Customer</th>
                <th scope="col" className={`${table.th} w-[34%]`}>Item</th>
                <th scope="col" className={`${table.th} w-[13%] text-right`}>Amount</th>
                <th scope="col" className={`${table.th} w-[11%]`}>Status</th>
                <th scope="col" className={`${table.th} w-[18%]`}>Time</th>
              </tr>
            </thead>
            <tbody>
              {company.sales.map((s) => (
                <tr key={s.id} className={`${table.row} [&:last-child>th]:border-b-0`}>
                  <th scope="row" className={`${table.td} font-medium text-[var(--cf-text)]`}>
                    {s.customer}
                  </th>
                  <td className={table.td}>{s.item}</td>
                  <td className={`${table.td} text-right font-semibold tabular-nums text-[var(--cf-text)]`}>
                    {formatMoney(s.amountCents)}
                  </td>
                  <td className={table.td}>
                    <Badge tone={s.status === "Paid" ? "success" : "neutral"}>{s.status}</Badge>
                  </td>
                  <td className={`${table.td} whitespace-nowrap text-[var(--cf-text-50)]`}>{s.time}</td>
                </tr>
              ))}
              {company.sales.length === 0 && (
                <tr className="[&>td]:border-b-0">
                  <td colSpan={5} className={`${table.td} py-8 text-center text-[var(--cf-text-50)]`}>
                    No customer sales recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </AppPage>
  );
}
