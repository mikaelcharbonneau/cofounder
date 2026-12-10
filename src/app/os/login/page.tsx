"use client";

import React, { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CircleUserRound, Code, Laptop, LayoutGrid, Mail, ShieldCheck, Terminal, type LucideIcon } from "lucide-react";
import { getBrowserSupabase } from "../../../lib/supabase/browser";
import { devAuthEnabled, oauthProviders, supabaseConfig } from "../../../lib/supabase/config";
import { BRAND } from "../../../lib/brand";
import { BrandWordmark } from "../../../components/brand/BrandMark";

type OAuthProvider = "google" | "apple" | "github";
type Step = "options" | "email" | "code" | "dev";

const PROVIDER_LABEL: Record<OAuthProvider, string> = {
  google: "Google",
  apple: "Apple",
  github: "GitHub",
};

/** Generic icons only: no third-party logos. */
const PROVIDER_ICON: Record<OAuthProvider, LucideIcon> = {
  google: CircleUserRound,
  apple: Laptop,
  github: Code,
};

const ABOUT_POINTS = [
  { icon: LayoutGrid, text: "Mail, tasks, contacts, files and money in one workspace per company." },
  { icon: ShieldCheck, text: "Anything that sends, publishes or spends waits for your approval." },
  { icon: Code, text: "Bring your own agent over MCP or the REST API." },
];

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-canvas)]";
const primaryButton = `cf-primary-pill inline-flex h-[46px] w-full items-center justify-center gap-2 rounded-[11px] px-5 text-[14px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`;
const secondaryButton = `cf-secondary-pill inline-flex h-[46px] w-full items-center justify-center gap-2.5 rounded-[11px] px-5 text-[14px] font-medium disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`;
const textButton = `inline-flex h-10 items-center justify-center rounded-[10px] px-2.5 text-[13px] font-medium hover:underline hover:underline-offset-2 disabled:opacity-50 ${focusRing}`;
const fieldLabel = "text-[13px] font-semibold text-[var(--cf-text)]";
const fieldInput = "cf-input h-[46px] w-full rounded-[11px] px-3.5 text-[14px]";
const alertBox =
  "w-full rounded-[11px] border border-[var(--cf-red)]/30 bg-[var(--cf-red-soft)] px-3.5 py-2.5 text-left text-[13px] leading-snug text-[var(--cf-red)]";

/** Where to go after signing in: a same-site path from ?next=, else the dashboard. */
function nextPath() {
  const raw = new URLSearchParams(window.location.search).get("next");
  return raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw : "/os";
}

function callbackUrl() {
  return `${window.location.origin}/os/auth/callback?next=${encodeURIComponent(nextPath())}`;
}

function errorText(error: unknown) {
  return error instanceof Error && error.message ? error.message : "Something went wrong. Try again.";
}

/** Shows ?error= from the URL, e.g. when the sign-in callback failed. */
function UrlError() {
  const message = useSearchParams().get("error");
  if (!message) return null;
  return (
    <p role="alert" className={alertBox}>
      {message}
    </p>
  );
}

/** Step title and the line under it. */
function StepHeading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="m-0 text-[28px] font-semibold leading-tight tracking-[-0.02em] text-[var(--cf-text)] sm:text-[30px]">
        {title}
      </h1>
      {children && <p className="m-0 text-[14px] leading-normal text-[var(--cf-text-50)]">{children}</p>}
    </div>
  );
}

function LoginContent() {
  const configured = supabaseConfig() !== null;
  const devAuth = devAuthEnabled();
  const providers = configured ? oauthProviders() : [];

  const [step, setStep] = useState<Step>("options");
  const [email, setEmail] = useState("");
  const [devEmail, setDevEmail] = useState("founder@example.com");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const go = (nextStep: Step) => {
    setError(null);
    setNotice(null);
    setStep(nextStep);
  };

  const handleOAuth = async (provider: OAuthProvider) => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    setError(null);
    setLoading(true);
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: callbackUrl() },
    });
    // On success the browser is already on its way to the provider.
    if (oauthError) {
      setError(oauthError.message);
      setLoading(false);
    }
  };

  const sendCode = async (resend: boolean) => {
    const supabase = getBrowserSupabase();
    const address = email.trim();
    if (!supabase || !address) return;
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: address,
        options: { shouldCreateUser: true, emailRedirectTo: callbackUrl() },
      });
      if (otpError) throw otpError;
      setStep("code");
      setCode("");
      setNotice(resend ? "We sent a new code." : null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase || code.length < 6) return;
    setError(null);
    setLoading(true);
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: code,
        type: "email",
      });
      if (verifyError) throw verifyError;
      // A full page load, so the store starts fresh with the new session.
      window.location.assign(nextPath());
    } catch (err) {
      setError(errorText(err));
      setLoading(false);
    }
  };

  const handleDevSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devEmail.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const response = await fetch("/api/auth/dev-login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: devEmail.trim() }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `Dev sign-in failed (${response.status}).`);
      }
      window.location.assign(nextPath());
    } catch (err) {
      setError(errorText(err));
      setLoading(false);
    }
  };

  const backToOptions = (
    <button
      type="button"
      onClick={() => go("options")}
      className={`${textButton} self-center text-[var(--cf-text-70)] hover:text-[var(--cf-text)]`}
    >
      Back to all sign-in options
    </button>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--cf-canvas)] text-[var(--cf-text)] lg:flex-row">
      <section
        aria-label={`About ${BRAND.name}`}
        className="order-2 flex min-w-0 flex-col justify-between gap-10 border-t border-[var(--cf-border)] bg-[var(--cf-sidebar)] px-6 py-10 sm:px-10 lg:order-1 lg:flex-[1_1_520px] lg:gap-12 lg:border-r lg:border-t-0 lg:px-14 lg:py-10"
      >
        <div className="hidden lg:block">
          <BrandWordmark size={30} />
        </div>
        <div className="flex max-w-[520px] flex-col gap-6 lg:gap-7">
          <p className="font-display m-0 text-[30px] font-semibold leading-[1.08] tracking-[-0.03em] text-[var(--cf-text)] sm:text-[36px] lg:text-[44px]">
            Start a company. Let the agent run the busywork.
          </p>
          <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
            {ABOUT_POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-[9px] border border-[var(--cf-border)] bg-[var(--cf-raised)] text-[var(--cf-accent)]"
                >
                  <Icon className="size-4" strokeWidth={2} />
                </span>
                <span className="pt-[5px] text-[14.5px] leading-normal text-[var(--cf-text-80)]">{text}</span>
              </li>
            ))}
          </ul>
        </div>
        <span aria-hidden="true" className="hidden h-[18px] lg:block" />
      </section>

      <main className="order-1 flex min-w-0 flex-1 flex-col px-5 py-8 sm:px-8 lg:order-2 lg:flex-[1_1_480px] lg:items-center lg:justify-center lg:py-12">
        <BrandWordmark size={28} className="mb-10 lg:hidden" />
        <div className="mx-auto flex w-full max-w-[380px] flex-1 flex-col justify-center gap-[22px] lg:flex-none">
          {step === "options" && (
            <StepHeading title="Sign in">
              {configured || devAuth ? "New here? Signing in creates your account." : null}
            </StepHeading>
          )}
          {step === "email" && (
            <StepHeading title="Sign in">
              Enter your email address and we’ll send you a one-time sign-in code.
            </StepHeading>
          )}
          {step === "code" && (
            <StepHeading title="Check your email">
              Enter the code we sent to{" "}
              <span className="font-semibold text-[var(--cf-text)]">{email.trim()}</span>, or open the link in that
              email.
            </StepHeading>
          )}
          {step === "dev" && devAuth && (
            <StepHeading title="Dev sign-in">
              Local development only: sign in as any email without Supabase. This is turned off in production.
            </StepHeading>
          )}

          <Suspense fallback={null}>
            <UrlError />
          </Suspense>

          {error && (
            <p role="alert" className={alertBox}>
              {error}
            </p>
          )}

          {step === "options" && (
            <div className="flex w-full flex-col gap-[22px]">
              {!configured && !devAuth && (
                <p className="m-0 rounded-[11px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-4 py-3 text-left text-[13.5px] leading-relaxed text-[var(--cf-text-80)]">
                  Sign-in isn’t configured on this server yet. Set{" "}
                  <code className="font-mono-cf text-[12.5px]">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
                  <code className="font-mono-cf text-[12.5px]">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>, then
                  reload this page.
                </p>
              )}

              {providers.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  {providers.map((provider) => {
                    const Icon = PROVIDER_ICON[provider];
                    return (
                      <button
                        key={provider}
                        type="button"
                        disabled={loading}
                        onClick={() => handleOAuth(provider)}
                        className={secondaryButton}
                      >
                        <Icon className="size-[17px] shrink-0 text-[var(--cf-text-70)]" strokeWidth={1.8} />
                        <span>Continue with {PROVIDER_LABEL[provider]}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {configured && providers.length > 0 && (
                <div className="flex items-center gap-3 text-[12px] text-[var(--cf-text-50)]">
                  <span aria-hidden="true" className="h-px flex-1 bg-[var(--cf-border)]" />
                  or use your email
                  <span aria-hidden="true" className="h-px flex-1 bg-[var(--cf-border)]" />
                </div>
              )}

              {configured && (
                <button type="button" disabled={loading} onClick={() => go("email")} className={primaryButton}>
                  <Mail className="size-[17px]" strokeWidth={1.9} aria-hidden="true" />
                  <span>Continue with Email</span>
                </button>
              )}

              {devAuth && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => go("dev")}
                  className={`inline-flex h-10 items-center justify-center gap-2 self-center rounded-[10px] border border-dashed border-[var(--cf-amber-border)] bg-[var(--cf-amber-soft)] px-3.5 text-[12.5px] font-medium text-[var(--cf-amber-text)] hover:border-[var(--cf-amber)] disabled:opacity-60 ${focusRing}`}
                >
                  <Terminal className="size-4" strokeWidth={1.8} aria-hidden="true" />
                  <span>Dev sign-in (local only)</span>
                </button>
              )}
            </div>
          )}

          {step === "email" && (
            <div className="flex w-full flex-col gap-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendCode(false);
                }}
                className="flex flex-col gap-2.5"
              >
                <label htmlFor="login-email" className={fieldLabel}>
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoFocus
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className={fieldInput}
                />
                <button type="submit" disabled={loading || !email.trim()} className={primaryButton}>
                  {loading ? "Sending code…" : "Send sign-in code"}
                </button>
                <p className="m-0 text-[12.5px] leading-normal text-[var(--cf-text-50)]">
                  We’ll email you a one-time code. No password needed.
                </p>
              </form>
              {backToOptions}
            </div>
          )}

          {step === "code" && (
            <div className="flex w-full flex-col gap-4">
              <form onSubmit={handleVerifyCode} className="flex flex-col gap-2.5">
                <label htmlFor="otp-code" className={fieldLabel}>
                  Verification code
                </label>
                <input
                  id="otp-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={10}
                  autoFocus
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  placeholder="123456"
                  className="cf-input font-mono-cf h-[52px] w-full rounded-[11px] px-3.5 text-center text-[20px] tracking-[0.3em]"
                />
                <button type="submit" disabled={loading || code.length < 6} className={primaryButton}>
                  {loading ? "Signing in…" : "Sign in"}
                </button>
              </form>
              {notice && (
                <p role="status" className="m-0 text-[13px] font-medium text-[var(--cf-green)]">
                  {notice}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-center gap-1">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void sendCode(true)}
                  className={`${textButton} text-[var(--cf-accent-text)]`}
                >
                  Resend code
                </button>
                <button
                  type="button"
                  onClick={() => go("email")}
                  className={`${textButton} text-[var(--cf-accent-text)]`}
                >
                  Use a different email
                </button>
                <button
                  type="button"
                  onClick={() => go("options")}
                  className={`${textButton} text-[var(--cf-text-70)] hover:text-[var(--cf-text)]`}
                >
                  Back to all sign-in options
                </button>
              </div>
            </div>
          )}

          {step === "dev" && devAuth && (
            <div className="flex w-full flex-col gap-3">
              <form onSubmit={handleDevSignIn} className="flex flex-col gap-2.5">
                <label htmlFor="dev-email" className={fieldLabel}>
                  Email
                </label>
                <input
                  id="dev-email"
                  type="email"
                  required
                  autoFocus
                  value={devEmail}
                  onChange={(e) => setDevEmail(e.target.value)}
                  placeholder="you@company.com"
                  className={fieldInput}
                />
                <button type="submit" disabled={loading || !devEmail.trim()} className={primaryButton}>
                  {loading ? "Signing in…" : "Dev sign-in"}
                </button>
              </form>
              {backToOptions}
            </div>
          )}

          {BRAND.privacyUrl && BRAND.termsUrl && (
            <p className="m-0 text-center text-[12px] leading-relaxed text-[var(--cf-text-50)]">
              By continuing you agree to our{" "}
              <a
                href={BRAND.privacyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-[3px] text-[var(--cf-accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]"
              >
                Privacy Policy
              </a>{" "}
              and{" "}
              <a
                href={BRAND.termsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-[3px] text-[var(--cf-accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]"
              >
                Terms of Service
              </a>
              .
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return <LoginContent />;
}
