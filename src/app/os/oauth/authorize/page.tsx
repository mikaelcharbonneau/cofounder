import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Bot, Laptop, ShieldCheck, TriangleAlert } from "lucide-react";
import { getSessionUser, isEmailAllowed } from "../../../../server/auth";
import { getSql } from "../../../../server/db";
import { listCompanyIdsForUser } from "../../../../server/workspace";
import { clientDisplayName, isLoopbackRedirect, redirectLabel } from "../../../../server/oauth/clients";
import { checkAuthorizeRequest, consentFields } from "../../../../server/oauth/flow";
import { originFromHeaders } from "../../../../server/oauth/http";
import { BRAND } from "../../../../lib/brand";
import { BrandMark, BrandWordmark } from "../../../../components/brand/BrandMark";
import { TimeZoneField } from "./time-zone-field";

export const metadata: Metadata = {
  title: `Connect an app · ${BRAND.name}`,
  robots: { index: false },
};

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * The OAuth consent screen (/os/oauth/authorize). A connector such as Claude.ai
 * or ChatGPT opens the authorization endpoint, /api/oauth/authorize, which
 * checks the request and sends the browser here so the founder can pick a
 * company and approve access. The form posts back to /api/oauth/authorize.
 */
export default function AuthorizePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <Suspense
      fallback={
        <Frame wide>
          <div className="cf-card h-[420px] rounded-[16px]" aria-busy="true" />
        </Frame>
      }
    >
      <Authorize searchParams={searchParams} />
    </Suspense>
  );
}

function toQuery(params: SearchParams): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, v);
  }
  return query.toString();
}

async function Authorize({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const origin = originFromHeaders(await headers());

  const user = await getSessionUser();
  if (!user) {
    redirect(`/os/login?next=${encodeURIComponent(`/os/oauth/authorize?${toQuery(params)}`)}`);
  }
  if (!isEmailAllowed(user.email)) {
    return (
      <ErrorCard
        title="Invite-only for now"
        message="This workspace is invite-only for now. Ask the owner to add your email, then connect the app again."
      />
    );
  }

  const sql = getSql();
  const check = await checkAuthorizeRequest(sql, params, { origin });
  if (check.status === "redirect") redirect(check.location);
  if (check.status === "invalid") return <ErrorCard title={check.title} message={check.message} />;

  const { request } = check;
  const ids = await listCompanyIdsForUser(sql, user.id);
  const rows = ids.length ? await sql`select id, name from companies where id = any(${ids}::uuid[])` : [];
  const names = new Map(rows.map((r) => [String(r.id), String(r.name)]));
  const companies = ids.map((id) => ({ id, name: names.get(id) ?? "Untitled company" }));

  const appName = clientDisplayName(request.client);
  const returnsTo = redirectLabel(request.redirectUri);
  const local = isLoopbackRedirect(request.redirectUri);
  const canWrite = request.scopes.includes("write");
  let publisher: string | null = null;
  if (request.client.kind === "metadata_document") {
    try {
      publisher = new URL(request.client.clientId).host;
    } catch {
      publisher = null;
    }
  }

  return (
    <Frame wide>
      <form
        method="post"
        action="/api/oauth/authorize"
        className="cf-card grid grid-cols-1 overflow-hidden rounded-[16px] md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"
      >
        {Object.entries(consentFields(request)).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <TimeZoneField />

        <section className="flex min-w-0 flex-col gap-[22px] border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] p-6 sm:p-8 md:border-b-0 md:border-r">
          <div aria-hidden="true" className="flex items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-[13px] border border-[var(--cf-border)] bg-[var(--cf-raised)] text-[var(--cf-text-80)]">
              {local ? <Laptop className="size-[22px]" strokeWidth={1.8} /> : <Bot className="size-[22px]" strokeWidth={1.8} />}
            </span>
            <span className="flex gap-1">
              <span className="size-[5px] rounded-full bg-[var(--cf-text-30)]" />
              <span className="size-[5px] rounded-full bg-[var(--cf-text-30)]" />
              <span className="size-[5px] rounded-full bg-[var(--cf-text-30)]" />
            </span>
            <BrandMark size={48} />
          </div>

          <div className="flex flex-col gap-2">
            <h1 className="m-0 break-words text-[26px] font-semibold leading-tight tracking-[-0.02em] sm:text-[28px]">
              Connect {appName}
            </h1>
            <p className="m-0 break-words text-[14px] leading-[1.55] text-[var(--cf-text-70)]">
              {appName} wants to work in one of your companies as{" "}
              <span className="font-semibold text-[var(--cf-text)]">{user.email}</span>.
            </p>
          </div>

          <div className="flex flex-col gap-1 break-words rounded-[12px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-4 py-3.5 text-[13px] leading-normal">
            <div className="font-semibold text-[var(--cf-text)]">{appName}</div>
            <div className="text-[var(--cf-text-70)]">
              Sends you back to <span className="font-mono-cf text-[12.5px] text-[var(--cf-text)]">{returnsTo}</span>
            </div>
            {publisher ? (
              <div className="text-[var(--cf-text-50)]">App details published by {publisher}</div>
            ) : (
              <div className="text-[var(--cf-text-50)]">
                This app registered itself; {BRAND.name} hasn’t verified who made it.
              </div>
            )}
          </div>

          {local && (
            <p className="m-0 flex gap-2.5 break-words rounded-[11px] border border-[var(--cf-amber-border)] bg-[var(--cf-amber-soft)] px-3.5 py-3 text-[13px] leading-[1.5] text-[var(--cf-text-80)]">
              <Laptop className="mt-0.5 size-4 shrink-0 text-[var(--cf-amber)]" aria-hidden="true" />
              <span>
                This app runs on your computer ({returnsTo}). Only continue if you started connecting it yourself just now.
              </span>
            </p>
          )}

          {companies.length > 0 && (
            <p className="m-0 flex gap-2.5 text-[13px] leading-[1.55] text-[var(--cf-text-80)]">
              <ShieldCheck className="mt-px size-[18px] shrink-0 text-[var(--cf-green)]" aria-hidden="true" />
              <span>
                Anything that sends, publishes or spends still waits for your approval in the dashboard. You can
                disconnect {appName} any time from the Developer page.
              </span>
            </p>
          )}
        </section>

        <section className="flex min-w-0 flex-col gap-[22px] p-6 sm:p-8">
          {companies.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 py-6 text-center">
              <p className="m-0 max-w-[320px] text-[14px] leading-normal text-[var(--cf-text-70)]">
                You don’t have a company yet. Start one, then connect {appName} again.
              </p>
              <a href="/os/onboarding" className={primaryButton}>
                Start a company
              </a>
            </div>
          ) : (
            <>
              <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                <legend className="mb-2 p-0 text-[13px] font-semibold text-[var(--cf-text)]">Company</legend>
                {companies.map((company, index) => (
                  <label key={company.id} className={`${choice} group min-h-12 items-center py-2.5 text-[14px]`}>
                    <input
                      type="radio"
                      name="company_id"
                      value={company.id}
                      defaultChecked={index === 0}
                      required
                      className={radio}
                    />
                    <span
                      aria-hidden="true"
                      className="flex size-[26px] shrink-0 items-center justify-center rounded-[7px] bg-[var(--cf-ink)] text-[12px] font-semibold text-[var(--cf-on-ink)] group-has-[:checked]:bg-[var(--cf-accent)] group-has-[:checked]:text-[var(--cf-on-accent)]"
                    >
                      {company.name.charAt(0).toUpperCase() || "?"}
                    </span>
                    <span className="truncate font-medium">{company.name}</span>
                  </label>
                ))}
              </fieldset>

              <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                <legend className="mb-2 p-0 text-[13px] font-semibold text-[var(--cf-text)]">Access</legend>
                <label className={`${choice} items-start py-3`}>
                  <input
                    type="radio"
                    name="access"
                    value="read"
                    defaultChecked={!canWrite}
                    className={`${radio} mt-0.5`}
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-[14px] font-medium">Read only</span>
                    <span className="text-[12.5px] leading-[1.45] text-[var(--cf-text-70)]">
                      See tasks, contacts, mail, files and the rest of the company.
                    </span>
                  </span>
                </label>
                {canWrite && (
                  <label className={`${choice} items-start py-3`}>
                    <input
                      type="radio"
                      name="access"
                      value="write"
                      defaultChecked
                      className={`${radio} mt-0.5`}
                    />
                    <span className="flex flex-col gap-0.5">
                      <span className="text-[14px] font-medium">Read and write</span>
                      <span className="text-[12.5px] leading-[1.45] text-[var(--cf-text-70)]">
                        Also create and update records and draft messages.
                      </span>
                    </span>
                  </label>
                )}
              </fieldset>

              <div className="mt-1 flex flex-wrap gap-2.5">
                <button type="submit" name="decision" value="allow" className={`${primaryButton} flex-[1_1_140px]`}>
                  Allow
                </button>
                <button
                  type="submit"
                  name="decision"
                  value="deny"
                  formNoValidate
                  className={`${secondaryButton} flex-[1_1_140px]`}
                >
                  Cancel
                </button>
              </div>
            </>
          )}
        </section>
      </form>
    </Frame>
  );
}

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-raised)]";
const primaryButton = `cf-primary-pill inline-flex h-[46px] items-center justify-center rounded-[11px] px-5 text-[14px] font-semibold ${focusRing}`;
const secondaryButton = `cf-secondary-pill inline-flex h-[46px] items-center justify-center rounded-[11px] px-5 text-[14px] font-medium ${focusRing}`;
/** A radio row: hairline border, accent border and tint when its radio is checked, a ring when it has keyboard focus. */
const choice =
  "flex cursor-pointer gap-3 rounded-[11px] border border-[var(--cf-border-strong)] bg-[var(--cf-raised)] px-3.5 text-[var(--cf-text)] transition-colors hover:border-[var(--cf-text-30)] has-[:checked]:border-[var(--cf-accent)] has-[:checked]:bg-[var(--cf-accent-soft)] has-[:checked]:shadow-[inset_0_0_0_0.5px_var(--cf-accent)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--cf-ring)] has-[:focus-visible]:ring-offset-1 has-[:focus-visible]:ring-offset-[var(--cf-raised)]";
const radio = "m-0 size-4 shrink-0 accent-[var(--cf-accent)]";

function Frame({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <main className="flex min-h-dvh flex-col items-center gap-8 bg-[var(--cf-canvas)] px-4 py-10 text-[var(--cf-text)] sm:px-6">
      <div className="flex min-h-11 items-center">
        <BrandWordmark size={28} />
      </div>
      <div className={`w-full ${wide ? "max-w-[900px]" : "max-w-[440px]"} my-auto`}>{children}</div>
    </main>
  );
}

function ErrorCard({ title, message }: { title: string; message: string }) {
  return (
    <Frame>
      <div className="cf-card flex flex-col items-center rounded-[16px] p-6 text-center sm:p-8">
        <span
          aria-hidden="true"
          className="mb-4 flex size-12 items-center justify-center rounded-[13px] bg-[var(--cf-amber-soft)] text-[var(--cf-amber)]"
        >
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="m-0 text-[20px] font-semibold leading-tight tracking-[-0.01em]">{title}</h1>
        <p role="alert" className="m-0 mt-2 break-words text-[14px] leading-relaxed text-[var(--cf-text-70)]">
          {message}
        </p>
        <a
          href="/os"
          className={`cf-secondary-pill mt-6 inline-flex h-10 items-center justify-center rounded-[10px] px-4 text-[13.5px] font-medium ${focusRing}`}
        >
          Go to {BRAND.name}
        </a>
      </div>
    </Frame>
  );
}
