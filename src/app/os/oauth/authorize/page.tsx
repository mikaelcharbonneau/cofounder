import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Building2, Eye, Laptop, PenLine, ShieldCheck, TriangleAlert } from "lucide-react";
import { getSessionUser, isEmailAllowed } from "../../../../server/auth";
import { getSql } from "../../../../server/db";
import { listCompanyIdsForUser } from "../../../../server/workspace";
import { clientDisplayName, isLoopbackRedirect, redirectLabel } from "../../../../server/oauth/clients";
import { checkAuthorizeRequest, consentFields } from "../../../../server/oauth/flow";
import { originFromHeaders } from "../../../../server/oauth/http";
import { TimeZoneField } from "./time-zone-field";

export const metadata: Metadata = {
  title: "Connect an app · Cofounder",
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
        <Frame>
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
    <Frame>
      <div className="mb-6 flex flex-col items-center text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/sunflower-color.svg"
          alt="Cofounder"
          width={40}
          height={40}
          className="mb-3 size-10"
          style={{ imageRendering: "pixelated" }}
        />
        <h1 className="font-mark text-[28px] leading-tight">Connect {appName}</h1>
        <p className="mt-1 text-[13.5px] text-[var(--cf-text-70)]">
          {appName} wants to work in one of your companies as{" "}
          <span className="font-medium text-[var(--cf-text)]">{user.email}</span>.
        </p>
      </div>

      <form method="post" action="/api/oauth/authorize" className="cf-card space-y-5 rounded-[16px] p-6">
        {Object.entries(consentFields(request)).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <TimeZoneField />

        <div className="rounded-[12px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-4 py-3 text-[13px] leading-relaxed">
          <div className="font-semibold text-[var(--cf-text)]">{appName}</div>
          <div className="text-[var(--cf-text-70)]">
            Sends you back to <span className="font-mono-cf text-[12.5px] text-[var(--cf-text)]">{returnsTo}</span>
          </div>
          {publisher ? (
            <div className="text-[var(--cf-text-50)]">App details published by {publisher}</div>
          ) : (
            <div className="text-[var(--cf-text-50)]">This app registered itself; Cofounder hasn’t verified who made it.</div>
          )}
        </div>

        {local && (
          <p className="flex gap-2 rounded-[10px] border border-[var(--cf-amber)]/30 bg-[var(--cf-amber)]/10 px-3.5 py-2.5 text-[12.5px] leading-snug text-[var(--cf-text-80)]">
            <Laptop className="mt-0.5 size-4 shrink-0 text-[var(--cf-amber)]" aria-hidden="true" />
            <span>
              This app runs on your computer ({returnsTo}). Only continue if you started connecting it yourself just now.
            </span>
          </p>
        )}

        {companies.length === 0 ? (
          <div className="space-y-3 text-center">
            <p className="text-[13.5px] text-[var(--cf-text-70)]">
              You don’t have a company yet. Start one, then connect {appName} again.
            </p>
            <a
              href="/os/onboarding"
              className="cf-primary-pill inline-flex h-10 items-center rounded-full px-5 text-[13.5px] font-medium text-white"
            >
              Start a company
            </a>
          </div>
        ) : (
          <>
            <fieldset className="space-y-2">
              <legend className="mb-1 block text-[12px] font-semibold text-[var(--cf-text-80)]">Company</legend>
              {companies.map((company, index) => (
                <label
                  key={company.id}
                  className="flex cursor-pointer items-center gap-3 rounded-[12px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-3.5 py-2.5 text-[13.5px] has-[:checked]:border-[var(--cf-blue)] has-[:checked]:bg-[#dcecff]/25"
                >
                  <input
                    type="radio"
                    name="company_id"
                    value={company.id}
                    defaultChecked={index === 0}
                    required
                    className="accent-[var(--cf-blue)]"
                  />
                  <Building2 className="size-4 shrink-0 text-[var(--cf-text-50)]" aria-hidden="true" />
                  <span className="truncate font-medium">{company.name}</span>
                </label>
              ))}
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="mb-1 block text-[12px] font-semibold text-[var(--cf-text-80)]">Access</legend>
              <label className="flex cursor-pointer items-start gap-3 rounded-[12px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-3.5 py-2.5 has-[:checked]:border-[var(--cf-blue)] has-[:checked]:bg-[#dcecff]/25">
                <input
                  type="radio"
                  name="access"
                  value="read"
                  defaultChecked={!canWrite}
                  className="mt-1 accent-[var(--cf-blue)]"
                />
                <Eye className="mt-0.5 size-4 shrink-0 text-[var(--cf-text-50)]" aria-hidden="true" />
                <span>
                  <span className="block text-[13.5px] font-medium">Read only</span>
                  <span className="block text-[12px] text-[var(--cf-text-70)]">
                    See tasks, contacts, mail, files and the rest of the company.
                  </span>
                </span>
              </label>
              {canWrite && (
                <label className="flex cursor-pointer items-start gap-3 rounded-[12px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-3.5 py-2.5 has-[:checked]:border-[var(--cf-blue)] has-[:checked]:bg-[#dcecff]/25">
                  <input
                    type="radio"
                    name="access"
                    value="write"
                    defaultChecked
                    className="mt-1 accent-[var(--cf-blue)]"
                  />
                  <PenLine className="mt-0.5 size-4 shrink-0 text-[var(--cf-text-50)]" aria-hidden="true" />
                  <span>
                    <span className="block text-[13.5px] font-medium">Read and write</span>
                    <span className="block text-[12px] text-[var(--cf-text-70)]">
                      Also create and update records and draft messages.
                    </span>
                  </span>
                </label>
              )}
            </fieldset>

            <p className="flex gap-2 text-[12.5px] leading-snug text-[var(--cf-text-70)]">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[var(--cf-green)]" aria-hidden="true" />
              <span>
                Anything that sends, publishes or spends still waits for your approval in the dashboard. You can
                disconnect {appName} any time from the Developer page.
              </span>
            </p>

            <div className="flex flex-col gap-2.5">
              <button
                type="submit"
                name="decision"
                value="allow"
                className="cf-primary-pill inline-flex h-[48px] w-full items-center justify-center rounded-full px-6 text-[15px] font-medium text-white"
              >
                Allow
              </button>
              <button
                type="submit"
                name="decision"
                value="deny"
                formNoValidate
                className="cf-secondary-pill inline-flex h-[48px] w-full items-center justify-center rounded-full px-6 text-[15px] font-medium text-[var(--cf-text)]"
              >
                Cancel
              </button>
            </div>
          </>
        )}
      </form>
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--cf-surface)] px-4 py-10 text-[var(--cf-text)]">
      <div className="w-full max-w-[440px]">{children}</div>
    </main>
  );
}

function ErrorCard({ title, message }: { title: string; message: string }) {
  return (
    <Frame>
      <div className="cf-card rounded-[16px] p-6 text-center">
        <TriangleAlert className="mx-auto mb-3 size-8 text-[var(--cf-amber)]" aria-hidden="true" />
        <h1 className="text-[17px] font-semibold">{title}</h1>
        <p role="alert" className="mt-2 break-words text-[13.5px] leading-relaxed text-[var(--cf-text-70)]">
          {message}
        </p>
        <a
          href="/os"
          className="cf-glass-btn mt-5 inline-flex h-10 items-center justify-center rounded-full px-5 text-[13.5px] font-medium"
        >
          Go to Cofounder
        </a>
      </div>
    </Frame>
  );
}
