"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Plus, SquareTerminal } from "lucide-react";
import { useCofounderStore } from "../../../lib/store";
import { BrandWordmark } from "../../../components/brand/BrandMark";
import { Badge, btn } from "../../../components/os/ui";

export default function CompaniesPage() {
  const router = useRouter();
  const { hydrated, loadError, user, companies, activeCompany, selectCompany } = useCofounderStore();

  React.useEffect(() => {
    if (hydrated && !loadError && !user) router.replace("/os/login?next=%2Fos%2Fcompanies");
  }, [hydrated, loadError, user, router]);

  if (!hydrated) {
    return <main className="min-h-dvh bg-[var(--cf-canvas)]" />;
  }

  return (
    <div className="min-h-dvh bg-[var(--cf-canvas)] text-[var(--cf-text)]">
      <header className="border-b border-[var(--cf-border)]">
        <div className="mx-auto flex max-w-[1040px] flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-8">
          <button
            type="button"
            onClick={() => router.push(activeCompany ? `/os/c/${activeCompany.slug}` : "/os")}
            className="-mx-1.5 flex min-h-11 items-center rounded-[10px] px-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]"
          >
            <BrandWordmark size={28} />
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => router.push("/os/developer")} className={btn.secondary}>
              <SquareTerminal className="size-4" strokeWidth={1.8} />
              <span>MCP &amp; API</span>
            </button>
            <button type="button" onClick={() => router.push("/os/onboarding")} className={btn.primary}>
              <Plus className="size-4" strokeWidth={2.2} />
              <span>Start a new company</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1040px] flex-col gap-7 px-4 pb-14 pt-8 sm:px-8 sm:pt-10">
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-semibold leading-tight tracking-[-0.02em] sm:text-[32px]">
            Your companies
          </h1>
          <p className="m-0 max-w-[640px] text-[14.5px] leading-normal text-[var(--cf-text-50)]">
            Each company runs in its own workspace, with separate Mail, Messages, Contacts, Ads, Social media, Wallet
            and Domains.
          </p>
        </div>

        {loadError && (
          <p
            role="alert"
            className="m-0 rounded-[11px] border border-[var(--cf-red)]/30 bg-[var(--cf-red-soft)] px-4 py-3 text-[13px] text-[var(--cf-red)]"
          >
            Couldn’t load your companies: {loadError}
          </p>
        )}

        {!loadError && companies.length === 0 && (
          <div className="flex flex-col items-center gap-2.5 rounded-[14px] border-[1.5px] border-dashed border-[var(--cf-border-strong)] px-6 py-10 text-center">
            <span
              aria-hidden="true"
              className="flex size-10 items-center justify-center rounded-[11px] border border-[var(--cf-border)] bg-[var(--cf-raised)] text-[var(--cf-accent)]"
            >
              <Plus className="size-[18px]" strokeWidth={2.2} />
            </span>
            <p className="m-0 text-[15px] font-semibold">No companies yet</p>
            <p className="m-0 max-w-[340px] text-[13px] leading-normal text-[var(--cf-text-50)]">
              Start one from an idea, or open a copy of the demo company to look around.
            </p>
            <button type="button" onClick={() => router.push("/os/onboarding")} className={`${btn.primary} mt-2`}>
              <Plus className="size-4" strokeWidth={2.2} />
              <span>Start a company</span>
            </button>
          </div>
        )}

        {companies.length > 0 && (
          <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,440px),1fr))] gap-4 p-0">
            {companies.map((comp) => {
              const rev7d = comp.metrics.revenue7d.reduce((a, b) => a + b, 0);
              const vis7d = comp.metrics.visitors7d.flat().reduce((a, b) => a + b, 0);
              const pct = Math.min(100, Math.round((comp.goalCurrent / Math.max(1, comp.goalTarget)) * 100));
              const isActive = activeCompany?.id === comp.id;
              return (
                <li key={comp.id} className="flex">
                  <button
                    type="button"
                    onClick={() => {
                      selectCompany(comp.slug);
                      router.push(`/os/c/${comp.slug}`);
                    }}
                    className="group flex w-full flex-col gap-4 rounded-[14px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-5 py-5 text-left text-[var(--cf-text)] transition-colors hover:border-[var(--cf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-canvas)] sm:px-[22px]"
                  >
                    <span className="flex w-full items-start gap-3">
                      <span
                        aria-hidden="true"
                        className={`flex size-[42px] shrink-0 items-center justify-center rounded-[11px] text-[18px] font-semibold ${
                          isActive
                            ? "bg-[var(--cf-accent)] text-[var(--cf-on-accent)]"
                            : "bg-[var(--cf-ink)] text-[var(--cf-on-ink)]"
                        }`}
                      >
                        {comp.name.charAt(0).toUpperCase() || "?"}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="font-display truncate text-[19px] font-semibold">{comp.name}</span>
                        {comp.domain && (
                          <span className="font-mono-cf truncate text-[12px] text-[var(--cf-text-50)]">
                            {comp.domain}
                          </span>
                        )}
                      </span>
                      <Badge tone={comp.plan === "Scale" ? "accent" : "neutral"}>{comp.plan}</Badge>
                    </span>

                    {comp.tagline && (
                      <span className="block text-[13.5px] leading-[1.55] text-[var(--cf-text-70)]">
                        {comp.tagline}
                      </span>
                    )}

                    <span className="mt-auto flex w-full flex-col gap-2 rounded-[10px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] px-3.5 py-3">
                      <span className="flex justify-between gap-2.5 text-[13px]">
                        <span className="min-w-0 font-medium">{comp.goalTitle || "No goal set yet"}</span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {comp.goalCurrent} / {comp.goalTarget}
                        </span>
                      </span>
                      <span
                        role="progressbar"
                        aria-label={`${comp.name} goal progress`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={pct}
                        className="block h-1.5 overflow-hidden rounded-[3px] bg-[var(--cf-border)]"
                      >
                        <span
                          className="block h-full rounded-[3px] bg-[var(--cf-accent)]"
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                    </span>

                    <span className="flex w-full flex-wrap items-center justify-between gap-3 text-[13px] text-[var(--cf-text-70)]">
                      <span className="flex flex-wrap gap-x-[18px] gap-y-1">
                        <span>
                          <strong className="font-semibold text-[var(--cf-text)]">${rev7d.toLocaleString()}</strong>{" "}
                          revenue, 7 days
                        </span>
                        <span>
                          <strong className="font-semibold text-[var(--cf-text)]">{vis7d.toLocaleString()}</strong>{" "}
                          visitors
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--cf-accent-text)]">
                        Open
                        <ArrowRight className="size-[15px] transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            <li className="flex">
              <button
                type="button"
                onClick={() => router.push("/os/onboarding")}
                className="flex min-h-[180px] w-full flex-col items-center justify-center gap-2.5 rounded-[14px] border-[1.5px] border-dashed border-[var(--cf-border-strong)] px-5 py-5 text-center text-[var(--cf-text)] transition-colors hover:border-[var(--cf-text-30)] hover:bg-[var(--cf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]"
              >
                <span
                  aria-hidden="true"
                  className="flex size-10 items-center justify-center rounded-[11px] border border-[var(--cf-border)] bg-[var(--cf-raised)] text-[var(--cf-accent)]"
                >
                  <Plus className="size-[18px]" strokeWidth={2.2} />
                </span>
                <span className="text-[14.5px] font-semibold">Start a new company</span>
                <span className="max-w-[320px] text-[13px] leading-normal text-[var(--cf-text-50)]">
                  Start from an idea or a business you already run, or open a copy of the demo company.
                </span>
              </button>
            </li>
          </ul>
        )}
      </main>
    </div>
  );
}
