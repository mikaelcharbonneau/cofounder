"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Compass, Sparkles } from "lucide-react";
import { useCofounderStore } from "../../../lib/store";
import { createCompanySchema, type CreateCompanyInput } from "../../../lib/schemas";
import { PLANS } from "../../../lib/plans";
import { savePendingFirstPrompt } from "../../../lib/billing-client";
import { toast } from "sonner";

const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

const PLAN_TIERS = [
  {
    id: "Starter" as const,
    price: `${dollars(PLANS.Starter.priceCents)}/month`,
    desc: `Includes ${dollars(PLANS.Starter.includedCreditCents)} of agent usage credit. Mail, tasks, contacts, files and the rest of the apps.`,
  },
  {
    id: "Scale" as const,
    price: `${dollars(PLANS.Scale.priceCents)}/month`,
    desc: `Includes ${dollars(PLANS.Scale.includedCreditCents)} of agent usage credit, for companies where the agent does more every day.`,
  },
];

/** The first message the agent gets, built from what the founder typed. */
function firstPrompt(input: CreateCompanyInput) {
  const lines = [`Let's get started: ${input.name}${input.tagline ? `: ${input.tagline}` : "."}`];
  if (input.domain) lines.push(`Our domain is ${input.domain}.`);
  if (input.goalTitle) {
    lines.push(`Our first goal: ${input.goalTitle}${input.goalTarget ? ` (target: ${input.goalTarget})` : ""}.`);
  }
  lines.push("Write the company brief in Files and turn it into a first-week plan of tasks.");
  return lines.join(" ");
}

export default function OnboardingPage() {
  const router = useRouter();
  const {
    hydrated,
    loadError,
    user,
    companies,
    activeCompany,
    createCompany,
    loadDemoCompany,
    sendAgentPrompt,
  } = useCofounderStore();

  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [domain, setDomain] = useState("");
  const [goalTitle, setGoalTitle] = useState("25 paying customers in 30 days");
  const [goalTarget, setGoalTarget] = useState("25");
  const [plan, setPlan] = useState<"Starter" | "Scale">("Starter");
  const [busy, setBusy] = useState<"create" | "demo" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated && !loadError && !user) router.replace("/os/login?next=%2Fos%2Fonboarding");
  }, [hydrated, loadError, user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const parsed = createCompanySchema.safeParse({
      name,
      tagline,
      domain,
      goalTitle,
      goalTarget: Number(goalTarget) || 0,
      plan,
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setFormError(issue ? `${issue.path.join(".") || "Form"}: ${issue.message}` : "Check the form and try again.");
      return;
    }
    setFormError(null);
    setBusy("create");
    try {
      const { company: created, checkoutUrl, checkoutError } = await createCompany(parsed.data);
      if (checkoutUrl) {
        // Pay for the plan first; the first agent message is sent once Checkout brings us back.
        savePendingFirstPrompt(created.id, firstPrompt(parsed.data));
        toast.success(`${created.name} is set up. Taking you to checkout…`);
        window.location.assign(checkoutUrl);
        return;
      }
      if (checkoutError) {
        savePendingFirstPrompt(created.id, firstPrompt(parsed.data));
        toast.error(checkoutError);
        router.push(`/os/c/${created.slug}/wallet`);
        setBusy(null);
        return;
      }
      toast.success(`${created.name} is ready`);
      router.push(`/os/c/${created.slug}`);
      // The agent's first run streams into the workspace's chat; navigation doesn't wait for it.
      void sendAgentPrompt(created.id, firstPrompt(parsed.data));
    } catch (error) {
      toast.error(`Couldn't create the company: ${error instanceof Error ? error.message : "unknown error"}`);
      setBusy(null);
    }
  };

  const handleDemo = async () => {
    if (busy) return;
    setBusy("demo");
    try {
      const demo = await loadDemoCompany();
      toast.success(`Opened a copy of the ${demo.name} demo company`);
      router.push(`/os/c/${demo.slug}`);
    } catch (error) {
      toast.error(`Couldn't load the demo company: ${error instanceof Error ? error.message : "unknown error"}`);
      setBusy(null);
    }
  };

  return (
    <main className="min-h-dvh bg-[var(--cf-surface)] text-[var(--cf-text)] px-4 py-10">
      <div className="mx-auto max-w-xl space-y-6">
        {companies.length > 0 && activeCompany ? (
          <button
            type="button"
            onClick={() => router.push(`/os/c/${activeCompany.slug}`)}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
          >
            <ArrowLeft className="size-4" />
            <span>Back to {activeCompany.name}</span>
          </button>
        ) : (
          <div className="h-5" aria-hidden="true" />
        )}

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
              Start from an idea or a business you already run. Cofounder writes the brief, plans the first week and
              keeps working from chat.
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
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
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
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="e.g. Guided retinoid routine tracker & dermatology check-ins ($8/mo membership)."
              className="w-full rounded-[8px] border border-[var(--cf-border)] bg-[var(--cf-well)] p-3 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-[var(--cf-ring)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[var(--cf-text-80)] mb-1">
                Primary domain <span className="font-normal text-[var(--cf-text-50)]">(optional)</span>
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
                min={0}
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
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-3 text-[13.5px] focus:outline-none"
            />
          </div>

          <div className="space-y-2 pt-1">
            <label className="block text-[12px] font-semibold text-[var(--cf-text-80)]">
              Select company plan
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {PLAN_TIERS.map((tier) => {
                const selected = plan === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    aria-pressed={selected}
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

          <p className="-mt-1 text-[11.5px] leading-relaxed text-[var(--cf-text-50)]">
            Plans are billed monthly. When card payments are on, Stripe checkout opens right after you launch,
            and the plan’s usage credit is added to the company’s Wallet each time the plan is paid. Change or
            cancel the plan any time from Wallet.
          </p>

          {formError && (
            <p role="alert" className="rounded-[8px] bg-[#d9473b]/10 px-3 py-2 text-[12.5px] text-[#c0392b]">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={busy !== null || !name.trim()}
            className="cf-primary-pill mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-medium text-white disabled:opacity-50"
          >
            <Sparkles className="size-4" />
            <span>
              {busy === "create"
                ? "Setting up your company…"
                : `Launch ${name.trim() || "Company"} in Cofounder OS`}
            </span>
          </button>
        </form>

        <div className="cf-card flex flex-col items-start justify-between gap-3 rounded-[16px] p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-[13.5px] font-semibold">Just looking around?</p>
            <p className="text-[12.5px] text-[var(--cf-text-70)]">
              Open a copy of Hoverboard, a sample company with mail, contacts, tasks and sales already in it.
            </p>
          </div>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleDemo}
            className="cf-glass-btn inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-[12.5px] font-medium disabled:opacity-50"
          >
            <Compass className="size-3.5" />
            <span>{busy === "demo" ? "Opening demo…" : "Explore a demo company"}</span>
          </button>
        </div>
      </div>
    </main>
  );
}
