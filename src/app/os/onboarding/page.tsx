"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Sparkles } from "lucide-react";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

export default function OnboardingPage() {
  const router = useRouter();
  const { createCompany, companies } = useCofounderStore();

  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [domain, setDomain] = useState("");
  const [goalTitle, setGoalTitle] = useState("25 paying customers in 30 days");
  const [goalTarget, setGoalTarget] = useState("25");
  const [plan, setPlan] = useState<"Starter" | "Scale">("Starter");
  const [provisioning, setProvisioning] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setProvisioning(true);
    await new Promise((r) => setTimeout(r, 650));
    const created = createCompany({
      name: name.trim(),
      tagline: tagline.trim(),
      domain: domain.trim(),
      goalTitle: goalTitle.trim(),
      goalTarget: Number(goalTarget) || 25,
      plan,
    });
    toast.success(`Provisioned ${created.name} (${created.domain})!`);
    router.push(`/os/c/${created.slug}`);
  };

  return (
    <main className="min-h-dvh bg-[var(--cf-surface)] text-[var(--cf-text)] px-4 py-10">
      <div className="mx-auto max-w-xl space-y-6">
        <button
          type="button"
          onClick={() => router.push(`/os/c/${companies[0].slug}`)}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
        >
          <ArrowLeft className="size-4" />
          <span>Back to workspace</span>
        </button>

        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/sunflower-color.svg"
            alt="Cofounder"
            className="size-10"
            style={{ imageRendering: "pixelated" }}
          />
          <div>
            <h1 className="font-mark text-[30px] leading-tight">Start an autonomous company</h1>
            <p className="text-[13.5px] text-[var(--cf-text-70)]">
              Start from an idea or a business you already run. Cofounder sets up its own domain, mailbox, payments, and agent apps.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="cf-card rounded-[16px] p-6 space-y-4">
          <div>
            <label className="block text-[12px] font-semibold text-[var(--cf-text-80)] mb-1">
              Company name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!domain) {
                  // auto-preview handled in placeholder
                }
              }}
              placeholder="e.g. Patina"
              className="h-10 w-full rounded-[8px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-3 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-[var(--cf-ring)]"
            />
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[var(--cf-text-80)] mb-1">
              What does your business offer?
            </label>
            <textarea
              rows={3}
              required
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="e.g. Guided retinoid routine tracker & dermatology check-ins ($8/mo membership)."
              className="w-full rounded-[8px] border border-[var(--cf-border)] bg-[var(--cf-well)] p-3 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-[var(--cf-ring)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[var(--cf-text-80)] mb-1">
                Primary domain
              </label>
              <input
                type="text"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder={
                  name
                    ? `${name.toLowerCase().replace(/[^a-z0-9]/g, "")}.co`
                    : "yourcompany.co"
                }
                className="h-10 w-full rounded-[8px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-3 font-mono-cf text-[13px] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[var(--cf-text-80)] mb-1">
                Target count
              </label>
              <input
                type="number"
                min={1}
                value={goalTarget}
                onChange={(e) => setGoalTarget(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-3 font-mono-cf text-[13px] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[var(--cf-text-80)] mb-1">
              First 30-day goal
            </label>
            <input
              type="text"
              required
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-3 text-[13.5px] focus:outline-none"
            />
          </div>

          {/* Exact Cofounder Pricing Tiers recovered from RSC payload ($20/mo Starter, $200/mo Scale) */}
          <div className="space-y-2 pt-1">
            <label className="block text-[12px] font-semibold text-[var(--cf-text-80)]">
              Select company plan
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  id: "Starter" as const,
                  price: "$20/month",
                  desc: "$20 monthly agent & hosting credits included. Dedicated mailbox, domain & Stripe.",
                },
                {
                  id: "Scale" as const,
                  price: "$200/month",
                  desc: "$200 monthly agent & hosting credits, 24/7 outbound & multi-channel ad optimization.",
                },
              ].map((tier) => {
                const selected = plan === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setPlan(tier.id)}
                    className={`rounded-[12px] border p-3.5 text-left transition-all ${
                      selected
                        ? "border-[var(--cf-blue)] bg-[#dcecff]/25"
                        : "border-[var(--cf-border)] bg-[var(--cf-well)]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[14px] font-semibold">{tier.id}</span>
                      <span className="font-mono-cf text-[12.5px] font-semibold text-[#559a12]">
                        {tier.price}
                      </span>
                    </div>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--cf-text-70)]">
                      {tier.desc}
                    </p>
                    {selected && (
                      <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--cf-blue)]">
                        <Check className="size-3.5" /> Selected
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={provisioning || !name.trim()}
            className="cf-primary-pill mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-medium text-white disabled:opacity-50"
          >
            <Sparkles className="size-4" />
            <span>
              {provisioning
                ? "Provisioning company OS…"
                : `Launch ${name.trim() || "Company"} in Cofounder OS`}
            </span>
          </button>
        </form>
      </div>
    </main>
  );
}
