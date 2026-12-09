"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { Plus, ArrowUpRight, Globe, Sparkles, Terminal } from "lucide-react";
import { useCofounderStore } from "../../../lib/store";

export default function CompaniesPage() {
  const router = useRouter();
  const { hydrated, loadError, user, companies, activeCompany, selectCompany } = useCofounderStore();

  React.useEffect(() => {
    if (hydrated && !loadError && !user) router.replace("/os/login?next=%2Fos%2Fcompanies");
  }, [hydrated, loadError, user, router]);

  if (!hydrated) {
    return <main className="min-h-dvh bg-[var(--cf-surface)]" />;
  }

  return (
    <main className="min-h-dvh bg-[var(--cf-surface)] text-[var(--cf-text)]">
      <header className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] px-6 py-4 max-w-5xl mx-auto">
        <button
          type="button"
          onClick={() => router.push(activeCompany ? `/os/c/${activeCompany.slug}` : "/os")}
          className="flex items-center gap-2.5"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/sunflower-color.svg"
            alt="Cofounder"
            className="size-7"
            style={{ imageRendering: "pixelated" }}
          />
          <span className="font-mark text-[24px] leading-none">Cofounder</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => router.push("/os/developer")}
            className="cf-glass-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium"
          >
            <Terminal className="size-3.5" />
            <span>MCP & Developer</span>
          </button>
          <button
            type="button"
            onClick={() => router.push("/os/onboarding")}
            className="cf-primary-pill inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12.5px] font-medium text-white"
          >
            <Plus className="size-3.5" />
            <span>Run a new company</span>
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-6 py-10 space-y-6">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">Your autonomous companies</h1>
          <p className="mt-1 text-[14px] text-[var(--cf-text-70)]">
            Each company runs in its own isolated Mail, Messages, Contacts, Ads, Social, Wallet, and Domains workspace.
          </p>
        </div>

        {loadError && (
          <p role="alert" className="rounded-[10px] bg-[#d9473b]/10 px-4 py-3 text-[13px] text-[#c0392b]">
            Couldn’t load your companies: {loadError}
          </p>
        )}

        {!loadError && companies.length === 0 && (
          <div className="cf-card rounded-[16px] p-8 text-center">
            <p className="text-[15px] font-semibold">No companies yet</p>
            <p className="mt-1 text-[13px] text-[var(--cf-text-70)]">
              Start one from an idea, or open a copy of the demo company to look around.
            </p>
            <button
              type="button"
              onClick={() => router.push("/os/onboarding")}
              className="cf-primary-pill mt-4 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-medium text-white"
            >
              <Plus className="size-3.5" />
              <span>Start a company</span>
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {companies.map((comp) => {
            const rev7d = comp.metrics.revenue7d.reduce((a, b) => a + b, 0);
            const vis7d = comp.metrics.visitors7d.flat().reduce((a, b) => a + b, 0);
            const pct = Math.min(
              100,
              Math.round((comp.goalCurrent / Math.max(1, comp.goalTarget)) * 100)
            );
            return (
              <div
                key={comp.id}
                onClick={() => {
                  selectCompany(comp.slug);
                  router.push(`/os/c/${comp.slug}`);
                }}
                className="cf-card cursor-pointer rounded-[16px] p-5 transition-all hover:border-[var(--cf-border)] hover:shadow-md flex flex-col justify-between space-y-5"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="flex size-10 items-center justify-center rounded-[10px] bg-[#202020] text-[16px] font-bold text-white dark:bg-white dark:text-[#202020]">
                        {comp.name.charAt(0).toUpperCase() || "?"}
                      </span>
                      <div>
                        <h2 className="text-[17px] font-semibold text-[var(--cf-text)]">
                          {comp.name}
                        </h2>
                        {comp.domain && (
                          <div className="flex items-center gap-1.5 text-[12px] font-mono-cf text-[var(--cf-text-50)]">
                            <Globe className="size-3" />
                            <span>{comp.domain}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#2e9a4a]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#2e9a4a]">
                      <span className="size-1.5 rounded-full bg-[#2e9a4a]" />
                      {comp.plan}
                    </span>
                  </div>

                  <p className="text-[13px] leading-relaxed text-[var(--cf-text-70)]">
                    {comp.tagline}
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="rounded-[10px] bg-[var(--cf-well)] p-3 border border-[var(--cf-border-subtle)] space-y-1.5">
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="flex items-center gap-1.5 font-medium text-[var(--cf-text)]">
                        <Sparkles className="size-3.5 text-[#559a12]" />
                        <span>{comp.goalTitle || "No goal set yet"}</span>
                      </span>
                      <span className="font-mono-cf text-[#559a12] font-semibold">
                        {comp.goalCurrent}/{comp.goalTarget} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--cf-border)]">
                      <div
                        className="h-full rounded-full bg-[#559a12]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 text-[12px]">
                    <div className="flex gap-4 text-[var(--cf-text-70)]">
                      <span>
                        <strong className="text-[var(--cf-text)]">
                          ${rev7d.toLocaleString()}
                        </strong>{" "}
                        7d rev
                      </span>
                      <span>
                        <strong className="text-[var(--cf-text)]">
                          {vis7d.toLocaleString()}
                        </strong>{" "}
                        visitors
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 font-medium text-[var(--cf-blue)]">
                      Open OS <ArrowUpRight className="size-3.5" />
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </main>
  );
}
