"use client";

import React, { useState } from "react";
import { Download, ChevronRight, ChevronLeft, Plus, CreditCard, Check } from "lucide-react";
import { CompanyWorkspace } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

export function WalletApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany } = useCofounderStore();
  const [view, setView] = useState<"overview" | "purchases">("overview");
  const [topUpAmount, setTopUpAmount] = useState<number>(50);
  const [charging, setCharging] = useState(false);

  const totalSpendCents =
    company.monthlySpend.agentsCents +
    company.monthlySpend.toolsCents +
    company.monthlySpend.hostingCents;

  const formatMoney = (cents: number) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

  const handleTopUp = async () => {
    setCharging(true);
    await new Promise((r) => setTimeout(r, 500));
    updateCompany(company.id, (c) => ({
      ...c,
      creditsCents: c.creditsCents + topUpAmount * 100,
    }));
    setCharging(false);
    toast.success(`Added $${topUpAmount}.00 to ${company.name} Wallet`);
  };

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
          <span className="rounded-full bg-[#2e9a4a]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#2e9a4a]">
            Stripe connected
          </span>
        </header>

        <div className="cf-scroll flex-1 overflow-y-auto p-6 max-w-3xl mx-auto w-full space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[19px] font-semibold text-[var(--cf-text)]">Recent sales</h2>
              <p className="text-[12.5px] text-[var(--cf-text-50)]">
                Customer orders and Stripe payments for {company.domain}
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
            {company.plan} Plan ({company.plan === "Scale" ? "$200/mo" : "$20/mo"})
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            const nextPlan = company.plan === "Scale" ? "Starter" : "Scale";
            updateCompany(company.id, (c) => ({ ...c, plan: nextPlan }));
            toast.success(`Switched ${company.name} to ${nextPlan} plan`);
          }}
          className="cf-glass-btn rounded-full px-3 py-1 text-[11.5px] font-medium"
        >
          Switch to {company.plan === "Scale" ? "Starter ($20/mo)" : "Scale ($200/mo)"}
        </button>
      </header>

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
                  disabled={charging}
                  onClick={handleTopUp}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[9px] bg-[#202020] dark:bg-white text-[12.5px] font-medium text-white dark:text-[#202020] hover:opacity-90 disabled:opacity-50"
                >
                  <Plus className="size-3.5" />
                  <span>{charging ? "Adding credits…" : `Add $${topUpAmount}.00 credits`}</span>
                </button>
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
                  Customer Purchases & Stripe Sales ({company.sales.length})
                </div>
                <div className="text-[12px] text-[var(--cf-text-50)]">
                  View recent orders, Stripe receipts, and export CSV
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
                <div className="flex justify-between text-[12px]">
                  <span className="font-medium text-[var(--cf-text-80)]">
                    Company budget guardrail
                  </span>
                  <span className="font-mono-cf text-[var(--cf-text-70)]">
                    {formatMoney(totalSpendCents)} of {formatMoney(company.monthlyBudgetCents)}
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
                          thresholdCents: Math.max(1000, c.autoTopUp.thresholdCents - 500),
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
                          amountCents: Math.max(1000, c.autoTopUp.amountCents - 1000),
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
                          amountCents: c.autoTopUp.amountCents + 1000,
                        },
                      }))
                    }
                    className="px-1 text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                  >
                    +
                  </button>
                </span>{" "}
                from Visa •••• 4242.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
