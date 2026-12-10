"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Compass, Sparkles } from "lucide-react";
import { useCofounderStore } from "../../../lib/store";
import { createCompanySchema, type CreateCompanyInput } from "../../../lib/schemas";
import { PLANS } from "../../../lib/plans";
import { savePendingFirstPrompt } from "../../../lib/billing-client";
import { toast } from "sonner";
import { BRAND } from "../../../lib/brand";
import { BrandWordmark } from "../../../components/brand/BrandMark";
import { btn } from "../../../components/os/ui";

const field = "flex min-w-0 flex-col gap-1.5";
const label = "text-[13px] font-semibold text-[var(--cf-text)]";
const input = "cf-input h-11 w-full rounded-[10px] px-3 text-[14px]";

const NEXT_STEPS = [
  "The agent writes the company brief in Files.",
  "It turns the brief into a first-week plan of tasks toward your goal.",
  "Anything that sends, publishes or spends waits for your approval.",
];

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

  const backTarget = companies.length > 0 && activeCompany ? activeCompany : null;

  return (
    <div className="min-h-dvh bg-[var(--cf-canvas)] text-[var(--cf-text)]">
      <header className="border-b border-[var(--cf-border)]">
        <div className="mx-auto flex max-w-[1080px] flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-8">
          <div className="flex min-h-11 items-center">
            <BrandWordmark size={28} />
          </div>
          {backTarget && (
            <button
              type="button"
              onClick={() => router.push(`/os/c/${backTarget.slug}`)}
              className={btn.ghost}
            >
              <ArrowLeft className="size-4" />
              <span>Back to {backTarget.name}</span>
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto flex max-w-[1080px] flex-col gap-[22px] px-4 pb-12 pt-8 sm:px-8">
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-semibold leading-tight tracking-[-0.02em] sm:text-[32px]">
            Start a new company
          </h1>
          <p className="m-0 max-w-[680px] text-[14.5px] leading-normal text-[var(--cf-text-50)]">
            Start from an idea or a business you already run. The agent writes the brief, plans the first week and
            keeps working from chat.
          </p>
        </div>

        <div className="flex flex-wrap items-start gap-5">
          <form
            onSubmit={handleSubmit}
            className="cf-card flex min-w-0 flex-[999_1_560px] flex-col gap-4 rounded-[14px] p-5 sm:p-6"
          >
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className={field}>
                <label htmlFor="ob-name" className={label}>
                  Company name
                </label>
                <input
                  id="ob-name"
                  type="text"
                  required
                  value={name}
                  maxLength={120}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Patina"
                  className={input}
                />
              </div>
              <div className={field}>
                <label htmlFor="ob-domain" className={label}>
                  Primary domain <span className="font-normal text-[var(--cf-text-50)]">(optional)</span>
                </label>
                <input
                  id="ob-domain"
                  type="text"
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                  placeholder={
                    name
                      ? `${name.toLowerCase().replace(/[^a-z0-9]/g, "")}.co`
                      : "yourcompany.co"
                  }
                  className={`${input} font-mono-cf text-[13px]`}
                />
              </div>
            </div>

            <div className={field}>
              <label htmlFor="ob-offer" className={label}>
                What does your business offer?
              </label>
              <textarea
                id="ob-offer"
                rows={2}
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="e.g. Guided retinoid routine tracker & dermatology check-ins ($8/mo membership)."
                className="cf-input w-full resize-y rounded-[10px] px-3 py-2.5 text-[14px] leading-normal"
              />
            </div>

            <div className="flex flex-wrap gap-3.5">
              <div className={`${field} flex-[3_1_260px]`}>
                <label htmlFor="ob-goal" className={label}>
                  First 30-day goal
                </label>
                <input
                  id="ob-goal"
                  type="text"
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                  className={input}
                />
              </div>
              <div className={`${field} flex-[1_1_120px]`}>
                <label htmlFor="ob-target" className={label}>
                  Target count
                </label>
                <input
                  id="ob-target"
                  type="number"
                  min={0}
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(e.target.value)}
                  className={`${input} font-mono-cf text-[13.5px]`}
                />
              </div>
            </div>

            <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
              <legend className={`${label} mb-2 p-0`}>Plan</legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {PLAN_TIERS.map((tier) => {
                  const selected = plan === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setPlan(tier.id)}
                      className={`flex flex-col gap-1.5 rounded-[12px] p-3.5 text-left text-[var(--cf-text)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-raised)] ${
                        selected
                          ? "border-[1.5px] border-[var(--cf-accent)] bg-[var(--cf-accent-soft)]"
                          : "border border-[var(--cf-border-strong)] bg-[var(--cf-raised)] hover:border-[var(--cf-text-30)]"
                      }`}
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <span className="text-[14.5px] font-semibold">{tier.id}</span>
                        <span className="font-mono-cf text-[12.5px] font-medium">{tier.price}</span>
                      </span>
                      <span className="text-[12.5px] leading-normal text-[var(--cf-text-70)]">{tier.desc}</span>
                      {selected && (
                        <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--cf-accent-text)]">
                          <Check className="size-3.5" strokeWidth={2.4} /> Selected
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="m-0 mt-0.5 text-[12px] leading-[1.55] text-[var(--cf-text-50)]">
                Plans are billed monthly. When card payments are on, Stripe checkout opens right after you launch,
                and the plan’s usage credit is added to the company’s Wallet each time the plan is paid. Change or
                cancel the plan any time from Wallet.
              </p>
            </fieldset>

            {formError && (
              <p
                role="alert"
                className="m-0 rounded-[10px] border border-[var(--cf-red)]/30 bg-[var(--cf-red-soft)] px-3.5 py-2.5 text-[13px] text-[var(--cf-red)]"
              >
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={busy !== null || !name.trim()}
              className="cf-primary-pill inline-flex h-12 w-full items-center justify-center gap-2 rounded-[11px] px-5 text-[14.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-raised)]"
            >
              <Sparkles className="size-4" />
              <span>
                {busy === "create"
                  ? "Setting up your company…"
                  : `Launch ${name.trim() || "company"} in ${BRAND.name}`}
              </span>
            </button>
          </form>

          <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
            <section className="flex flex-col gap-3.5 rounded-[14px] border border-[var(--cf-border)] bg-[var(--cf-sidebar)] p-5">
              <h2 className="m-0 text-[15px] font-semibold">What happens next</h2>
              <ol className="m-0 flex list-none flex-col gap-3.5 p-0">
                {NEXT_STEPS.map((text, index) => (
                  <li key={text} className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--cf-border-strong)] bg-[var(--cf-raised)] text-[12px] font-semibold"
                    >
                      {index + 1}
                    </span>
                    <span className="text-[13.5px] leading-normal text-[var(--cf-text-80)]">{text}</span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="cf-card flex flex-col gap-3 rounded-[14px] p-5">
              <h2 className="m-0 text-[15px] font-semibold">Just looking around?</h2>
              <p className="m-0 text-[13px] leading-normal text-[var(--cf-text-70)]">
                Open a copy of Hoverboard, a sample company with mail, contacts, tasks and sales already in it.
              </p>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleDemo}
                className={`${btn.secondary} self-start`}
              >
                <Compass className="size-4" strokeWidth={1.8} />
                <span>{busy === "demo" ? "Opening demo…" : "Explore a demo company"}</span>
              </button>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
