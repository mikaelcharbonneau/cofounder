"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Moon, Sun, TriangleAlert } from "lucide-react";
import { ApiError } from "../../../lib/store";
import { BRAND } from "../../../lib/brand";
import { useTheme } from "../../../lib/theme";
import type { CompanyWorkspace } from "../../../lib/types";
import { BrandMark, BrandWordmark } from "../../brand/BrandMark";
import { AppHeader, AppPage, Card, btn } from "../ui";
import { ApiKeysSection } from "./ApiKeysSection";
import { ConnectAgent } from "./ConnectAgent";
import { ConnectedAppsSection } from "./ConnectedAppsSection";
import { RequestLog } from "./RequestLog";
import { ToolsSection } from "./ToolsSection";
import { CopyField, errorText, requestJson, useNow, type CreatedKey, type DeveloperData } from "./shared";

/**
 * The slim bar over the Developer page, which sits outside the workspace shell:
 * the brand, a way back to the company, and the theme toggle.
 */
export function DeveloperTopBar({ company }: { company?: Pick<CompanyWorkspace, "name" | "slug"> | null }) {
  const { theme, toggleTheme } = useTheme();
  const themeLabel = theme === "light" ? "Switch to dark mode" : "Switch to light mode";

  return (
    <header className="sticky top-0 z-20 border-b border-[var(--cf-border)] bg-[var(--cf-canvas)]">
      <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center gap-2 px-4 sm:px-6 md:px-8">
        <span className="inline-flex shrink-0 items-center sm:hidden">
          <BrandMark size={26} />
          <span className="sr-only">{BRAND.name}</span>
        </span>
        <span className="hidden shrink-0 sm:inline-flex">
          <BrandWordmark size={26} />
        </span>

        {company && (
          <>
            <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-[var(--cf-border-strong)]" />
            <Link href={`/os/c/${company.slug}`} className={`${btn.ghost} min-w-0`}>
              <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Back to {company.name}</span>
            </Link>
          </>
        )}

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={themeLabel}
          title={themeLabel}
          className="cf-ghost-btn ml-auto inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]"
        >
          {theme === "light" ? (
            <Moon className="size-[18px]" aria-hidden="true" />
          ) : (
            <Sun className="size-[18px]" aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
}

function SkeletonCard({ height }: { height: number }) {
  return (
    <Card as="div" className="animate-pulse p-[18px]" style={{ height }}>
      <div className="h-4 w-40 rounded bg-[var(--cf-well)]" />
      <div className="mt-3 h-3 w-72 max-w-full rounded bg-[var(--cf-well)]" />
      <div className="mt-6 h-20 rounded-[10px] bg-[var(--cf-well)]" />
    </Card>
  );
}

function LoadingSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only" role="status">
        Loading developer settings…
      </span>
      <div className="flex flex-wrap items-start gap-4" aria-hidden="true">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <SkeletonCard height={320} />
          <SkeletonCard height={260} />
        </div>
        <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-4">
          <SkeletonCard height={160} />
          <SkeletonCard height={200} />
          <SkeletonCard height={220} />
        </div>
      </div>
    </div>
  );
}

/** The Developer page for one company. Keyed by company id, so switching companies starts fresh. */
export function DeveloperView({
  company,
  companies,
  onSelectCompany,
}: {
  company: CompanyWorkspace;
  companies: CompanyWorkspace[];
  onSelectCompany: (companyId: string) => void;
}) {
  const router = useRouter();
  const now = useNow();
  const [data, setData] = useState<DeveloperData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [newKey, setNewKey] = useState<CreatedKey | null>(null);
  const [fillKey, setFillKey] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await requestJson<DeveloperData>(`/api/companies/${company.id}/developer`);
      setData(next);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/os/login?next=${encodeURIComponent("/os/developer")}`);
        return;
      }
      setError(errorText(err));
    }
  }, [company.id, router]);

  useEffect(() => {
    // load() only sets state once its fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const retry = () => {
    setError(null);
    setData(null);
    void load();
  };

  const onCreated = (created: CreatedKey) => {
    setNewKey(created);
    setFillKey(false);
    setData((d) => (d ? { ...d, keys: [created.key, ...d.keys.filter((k) => k.id !== created.key.id)] } : d));
  };

  const onRevoked = (keyId: string) => {
    const at = new Date().toISOString();
    setData((d) => (d ? { ...d, keys: d.keys.map((k) => (k.id === keyId ? { ...k, revokedAt: at } : k)) } : d));
    if (newKey?.key.id === keyId) {
      setNewKey(null);
      setFillKey(false);
    }
  };

  const onDisconnected = (grantId: string) => {
    setData((d) => (d ? { ...d, connectedApps: d.connectedApps.filter((a) => a.id !== grantId) } : d));
  };

  const fillSnippets = () => {
    setFillKey(true);
    document.getElementById("connect")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const dismissNewKey = () => {
    setNewKey(null);
    setFillKey(false);
  };

  return (
    <div className="min-h-dvh bg-[var(--cf-canvas)] text-[var(--cf-text)]">
      <DeveloperTopBar company={company} />
      <main>
        {/* No sidebar here, so the page may use more width: it keeps the API keys table from scrolling. */}
        <AppPage wide className="max-w-[1440px]">
          <AppHeader
            title="MCP & API"
            subtitle={
              <p className="m-0 max-w-[720px] text-[14px] leading-[1.55] text-[var(--cf-text-70)]">
                Let Claude Code, Claude.ai, ChatGPT, Codex, Cursor or your own scripts work on{" "}
                <strong className="font-semibold text-[var(--cf-text)]">{company.name}</strong> through the MCP server
                or the REST API. Every key and connection reaches this company only and acts as the person who made it.
              </p>
            }
            actions={
              <>
                {companies.length > 1 && (
                  <label className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--cf-text-50)]">
                    <span>Company</span>
                    <select
                      value={company.id}
                      onChange={(e) => onSelectCompany(e.target.value)}
                      className="cf-input h-10 max-w-[200px] rounded-[10px] px-3 text-[13px]"
                    >
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {data ? (
                  <CopyField
                    value={data.endpoints.mcp}
                    what="the MCP server URL"
                    label="MCP"
                    className="max-w-[calc(100vw-2rem)] bg-[var(--cf-raised)] sm:max-w-[460px]"
                  />
                ) : (
                  <div className="h-10 w-64 max-w-full animate-pulse rounded-[10px] bg-[var(--cf-well)]" aria-hidden="true" />
                )}
              </>
            }
          />

          {!data && error ? (
            <Card className="mx-auto flex w-full max-w-md flex-col items-center p-6 text-center">
              <TriangleAlert className="size-6 text-[var(--cf-amber)]" aria-hidden="true" />
              <h2 className="m-0 mt-2 text-[16px] font-semibold">Couldn’t load developer settings</h2>
              <p role="alert" className="m-0 mt-1 text-[13px] text-[var(--cf-text-70)]">
                {error}
              </p>
              <button type="button" onClick={retry} className={`${btn.primary} mt-4`}>
                Try again
              </button>
            </Card>
          ) : !data ? (
            <LoadingSkeleton />
          ) : (
            <>
              {error && (
                <p
                  role="alert"
                  className="m-0 flex items-center gap-1.5 rounded-[10px] border border-[var(--cf-red)]/25 bg-[var(--cf-red-soft)] px-4 py-2.5 text-[13px] text-[var(--cf-red)]"
                >
                  <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
                  Couldn’t refresh: {error}
                </p>
              )}
              <div className="flex flex-wrap items-start gap-4">
                <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
                  <ConnectAgent
                    companyName={company.name}
                    endpoints={data.endpoints}
                    rateLimitPerMinute={data.rateLimitPerMinute}
                    newKey={
                      newKey
                        ? { name: newKey.key.name, secret: newKey.secret, canWrite: newKey.key.scopes.includes("write") }
                        : null
                    }
                    fillKey={fillKey}
                    onFillKeyChange={setFillKey}
                  />
                  <ApiKeysSection
                    companyId={company.id}
                    keys={data.keys}
                    role={data.role}
                    userId={data.userId}
                    now={now}
                    newKey={newKey}
                    filled={fillKey}
                    onCreated={onCreated}
                    onRevoked={onRevoked}
                    onUseInSnippets={fillSnippets}
                    onDismissNewKey={dismissNewKey}
                  />
                </div>
                <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-4">
                  <ConnectedAppsSection
                    companyId={company.id}
                    apps={data.connectedApps}
                    role={data.role}
                    userId={data.userId}
                    now={now}
                    onDisconnected={onDisconnected}
                  />
                  <ToolsSection tools={data.tools} />
                  <RequestLog
                    requests={data.requests}
                    now={now}
                    refreshing={refreshing}
                    onRefresh={() => void refresh()}
                  />
                </div>
              </div>
            </>
          )}
        </AppPage>
      </main>
    </div>
  );
}
