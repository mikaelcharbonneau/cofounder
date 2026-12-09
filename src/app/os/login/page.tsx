"use client";

import React, { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Mail, Terminal } from "lucide-react";
import { getBrowserSupabase } from "../../../lib/supabase/browser";
import { devAuthEnabled, oauthProviders, supabaseConfig } from "../../../lib/supabase/config";

function GoogleIcon() {
  return (
    <svg className="size-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"
      />
      <path
        fill="#FF3D00"
        d="m6.306 14.691 6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571l.003-.002 6.19 5.238C39.718 36.054 44 30.606 44 24c0-1.341-.138-2.65-.389-3.917z"
      />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
    </svg>
  );
}

function PixelHeartIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" fill="none" role="img" aria-label="love" className="shrink-0">
      <path
        d="M10.8643 6.22461H9.3125V7.77246H7.7627V9.31641H6.20898V10.8477H4.6543V9.31641H3.11035V7.76172H4.66406V9.29297H6.20801V7.76172H7.75781V6.21777H9.30957V1.56152H10.8643V6.22461ZM1.55469 6.21777H3.1084V7.77246H1.55371V6.22461H0V1.56152H1.55469V6.21777ZM4.66309 1.54297H6.20312V0H9.3125V1.55469H6.20898V3.09766H4.6543V1.55469H1.55371V0H4.66309V1.54297Z"
        fill="currentColor"
      />
    </svg>
  );
}

type OAuthProvider = "google" | "apple" | "github";
type Step = "options" | "email" | "code" | "dev";

const PROVIDER_LABEL: Record<OAuthProvider, string> = {
  google: "Google",
  apple: "Apple",
  github: "GitHub",
};

const PROVIDER_ICON: Record<OAuthProvider, () => React.ReactElement> = {
  google: GoogleIcon,
  apple: AppleIcon,
  github: GitHubIcon,
};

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
    <p role="alert" className="mb-4 w-full rounded-[10px] border border-[#d9473b]/30 bg-[#fdf0ee] px-3.5 py-2.5 text-left text-[13px] leading-snug text-[#a8281d]">
      {message}
    </p>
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

  const inputClass =
    "flex h-11 w-full rounded-[8px] border border-[#20202080] bg-[#f5f5f2] px-3.5 text-[14px] text-[#202020] placeholder:text-[#20202080] focus:border-[#202020] focus:outline-2 focus:outline-offset-2 focus:outline-[#202020]";

  return (
    <main
      data-color-scheme="light"
      className="flex min-h-dvh flex-col justify-between bg-[#fcfcf9] text-[#202020]"
      style={{ colorScheme: "light" }}
    >
      <div className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="flex w-full max-w-[384px] flex-col items-center text-center">
          {/* Pixel Sunflower + Mondwest Wordmark */}
          <div className="mb-2 flex flex-col items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/sunflower-color.svg"
              alt="Cofounder"
              width={48}
              height={48}
              className="mb-4 size-12"
              style={{ imageRendering: "pixelated" }}
            />
            <h1 className="font-mark text-[32px] leading-tight tracking-[-0.01em] text-[#202020]">
              Cofounder
            </h1>
          </div>

          <p className="mb-8 text-[16px] font-normal text-[#202020b8]">
            Start autonomous companies
          </p>

          <Suspense fallback={null}>
            <UrlError />
          </Suspense>

          {error && (
            <p role="alert" className="mb-4 w-full rounded-[10px] border border-[#d9473b]/30 bg-[#fdf0ee] px-3.5 py-2.5 text-left text-[13px] leading-snug text-[#a8281d]">
              {error}
            </p>
          )}

          {step === "options" && (
            <div className="flex w-full flex-col gap-3">
              {!configured && !devAuth && (
                <p className="rounded-[10px] border border-[#20202026] bg-[#f5f5f2] px-4 py-3 text-left text-[13.5px] leading-relaxed text-[#202020cc]">
                  Sign-in isn’t configured on this server yet. Set{" "}
                  <code className="font-mono-cf text-[12.5px]">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
                  <code className="font-mono-cf text-[12.5px]">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>, then
                  reload this page.
                </p>
              )}

              {providers.map((provider, index) => {
                const Icon = PROVIDER_ICON[provider];
                return (
                  <button
                    key={provider}
                    type="button"
                    disabled={loading}
                    onClick={() => handleOAuth(provider)}
                    className={`${
                      index === 0 ? "cf-primary-pill text-white" : "cf-secondary-pill text-[#202020]"
                    } inline-flex h-[52px] w-full items-center justify-center gap-2.5 rounded-full px-6 text-[15px] font-medium disabled:opacity-60`}
                  >
                    <Icon />
                    <span>Continue with {PROVIDER_LABEL[provider]}</span>
                  </button>
                );
              })}

              {configured && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => go("email")}
                  className={`${
                    providers.length === 0 ? "cf-primary-pill text-white" : "cf-secondary-pill text-[#202020]"
                  } inline-flex h-[52px] w-full items-center justify-center gap-2.5 rounded-full px-6 text-[15px] font-medium disabled:opacity-60`}
                >
                  <Mail
                    className={`size-[18px] ${providers.length === 0 ? "text-white" : "text-[#202020cc]"}`}
                    strokeWidth={1.75}
                  />
                  <span>Continue with Email</span>
                </button>
              )}

              {devAuth && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => go("dev")}
                  className="inline-flex h-[52px] w-full items-center justify-center gap-2.5 rounded-full border border-dashed border-[#b97c00]/60 bg-[#fff8e8] px-6 text-[15px] font-medium text-[#6b4700] hover:bg-[#fff2d4] disabled:opacity-60"
                >
                  <Terminal className="size-[18px]" strokeWidth={1.75} />
                  <span>Dev sign-in (local only)</span>
                </button>
              )}
            </div>
          )}

          {step === "email" && (
            <div className="w-full">
              <p className="mb-4 text-[14px] leading-relaxed text-[#202020b8]">
                Enter your email address and we’ll send you a one-time sign-in code.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendCode(false);
                }}
                className="space-y-3"
              >
                <label htmlFor="login-email" className="sr-only">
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
                  className={inputClass}
                />
                <button
                  type="submit"
                  disabled={loading || !email.trim()}
                  className="cf-primary-pill inline-flex h-[52px] w-full items-center justify-center rounded-full px-6 text-[15px] font-medium text-white disabled:opacity-50"
                >
                  {loading ? "Sending code…" : "Send sign-in code"}
                </button>
              </form>
              <button
                type="button"
                onClick={() => go("options")}
                className="mt-4 text-[13px] font-medium text-[#202020] underline underline-offset-2 hover:opacity-80"
              >
                Back to all sign-in options
              </button>
            </div>
          )}

          {step === "code" && (
            <div className="w-full">
              <p className="mb-4 text-[14px] leading-relaxed text-[#202020b8]">
                Enter the code we sent to{" "}
                <span className="font-medium text-[#202020]">{email.trim()}</span>, or open the link in that
                email.
              </p>
              <form onSubmit={handleVerifyCode} className="space-y-3">
                <label htmlFor="otp-code" className="sr-only">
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
                  className="font-mono-cf flex h-11 w-full rounded-[8px] border border-[#20202080] bg-[#f5f5f2] px-3 text-center text-[18px] tracking-[0.25em] text-[#202020] placeholder:text-[#20202050] focus:outline-2 focus:outline-offset-2 focus:outline-[#202020]"
                />
                <button
                  type="submit"
                  disabled={loading || code.length < 6}
                  className="cf-primary-pill inline-flex h-[52px] w-full items-center justify-center rounded-full px-6 text-[15px] font-medium text-white disabled:opacity-50"
                >
                  {loading ? "Signing in…" : "Sign in"}
                </button>
              </form>
              {notice && <p className="mt-3 text-[12.5px] text-[#2e9a4a]">{notice}</p>}
              <div className="mt-4 flex items-center justify-center gap-4 text-[13px] font-medium text-[#202020b8]">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void sendCode(true)}
                  className="underline-offset-2 hover:text-[#202020] hover:underline disabled:opacity-50"
                >
                  Resend code
                </button>
                <button
                  type="button"
                  onClick={() => go("email")}
                  className="underline-offset-2 hover:text-[#202020] hover:underline"
                >
                  Use a different email
                </button>
              </div>
              <button
                type="button"
                onClick={() => go("options")}
                className="mt-2 text-[13px] font-medium text-[#202020b8] underline-offset-2 hover:text-[#202020] hover:underline"
              >
                Back to all sign-in options
              </button>
            </div>
          )}

          {step === "dev" && devAuth && (
            <div className="w-full">
              <p className="mb-4 text-[14px] leading-relaxed text-[#202020b8]">
                Local development only: sign in as any email without Supabase. This is turned off in production.
              </p>
              <form onSubmit={handleDevSignIn} className="space-y-3">
                <label htmlFor="dev-email" className="sr-only">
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
                  className={inputClass}
                />
                <button
                  type="submit"
                  disabled={loading || !devEmail.trim()}
                  className="cf-primary-pill inline-flex h-[52px] w-full items-center justify-center rounded-full px-6 text-[15px] font-medium text-white disabled:opacity-50"
                >
                  {loading ? "Signing in…" : "Dev sign-in"}
                </button>
              </form>
              <button
                type="button"
                onClick={() => go("options")}
                className="mt-4 text-[13px] font-medium text-[#202020] underline underline-offset-2 hover:opacity-80"
              >
                Back to all sign-in options
              </button>
            </div>
          )}

          <div className="mt-8 px-4 text-center text-[12px] font-medium leading-relaxed text-[#202020b8]">
            <p>By continuing you agree to our</p>
            <p>
              <a
                href="https://cofounder.co/privacy-policy"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-[#202020]"
              >
                Privacy Policy
              </a>{" "}
              and{" "}
              <a
                href="https://cofounder.co/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-[#202020]"
              >
                Terms of Service
              </a>
              .
            </p>
          </div>
        </div>
      </div>

      {/* Exact Pixel Meadow Footer from app.cofounder.co */}
      <div className="relative w-full overflow-hidden pt-[60px]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[75px]"
          style={{
            background: "url('/footer/footer-bg.webp') center bottom / cover",
            imageRendering: "pixelated",
          }}
        />
        <div
          className="relative flex items-center justify-center gap-1.5 px-3 py-2.5 text-center text-[12px] leading-[1.4] tracking-[0.12px]"
          style={{
            color: "#549f4b",
            fontWeight: 460,
            textShadow: "0 0.5px 0.5px #d8ffd4",
          }}
        >
          <span className="whitespace-nowrap">Made with</span>
          <PixelHeartIcon />
          <span>by The General Intelligence Company Of New York</span>
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return <LoginContent />;
}
