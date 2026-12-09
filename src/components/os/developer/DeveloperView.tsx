"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, TriangleAlert } from "lucide-react";
import { ApiError } from "../../../lib/store";
import type { CompanyWorkspace } from "../../../lib/types";
import { ApiKeysSection } from "./ApiKeysSection";
import { ConnectAgent } from "./ConnectAgent";
import { ConnectedAppsSection } from "./ConnectedAppsSection";
import { RequestLog } from "./RequestLog";
import { ToolsSection } from "./ToolsSection";
import { CopyButton, errorText, requestJson, useNow, type CreatedKey, type DeveloperData } from "./shared";

function LoadingSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <span className="sr-only" role="status">
        Loading developer settings…
      </span>
      {[220, 260, 140].map((h, i) => (
        <div key={i} className="cf-card animate-pulse rounded-[16px] p-6" style={{ height: h }}>
          <div className="h-4 w-40 rounded bg-[var(--cf-well)]" />
          <div className="mt-3 h-3 w-72 max-w-full rounded bg-[var(--cf-well)]" />
          <div className="mt-6 h-20 rounded-[10px] bg-[var(--cf-well)]" />
        </div>
      ))}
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
    <main className="min-h-dvh bg-[var(--cf-surface)] px-4 py-8 text-[var(--cf-text)] sm:py-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => router.push(`/os/c/${company.slug}`)}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to {company.name}</span>
          </button>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {companies.length > 1 && (
              <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--cf-text-50)]">
                <span>Company</span>
                <select
                  value={company.id}
                  onChange={(e) => onSelectCompany(e.target.value)}
                  className="h-8 max-w-[180px] rounded-full border border-[var(--cf-border)] bg-[var(--cf-well)] px-3 text-[12px] text-[var(--cf-text)] focus:outline-none focus:ring-2 focus:ring-[var(--cf-ring)]"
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
              <div className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-[var(--cf-border-subtle)] bg-[var(--cf-well)] py-0.5 pl-3 pr-0.5">
                <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--cf-text-50)]">MCP</span>
                <code className="font-mono-cf min-w-0 truncate text-[11.5px] text-[var(--cf-text-80)]" title={data.endpoints.mcp}>
                  {data.endpoints.mcp}
                </code>
                <CopyButton text={data.endpoints.mcp} what="the MCP server URL" iconOnly className="rounded-full" />
              </div>
            ) : (
              <div className="h-8 w-56 animate-pulse rounded-full bg-[var(--cf-well)]" aria-hidden="true" />
            )}
          </div>
        </header>

        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">MCP &amp; API</h1>
          <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-[var(--cf-text-70)]">
            Let Claude Code, Claude.ai, ChatGPT, Codex, Cursor or your own scripts work on{" "}
            <strong className="font-semibold text-[var(--cf-text)]">{company.name}</strong> through the MCP server or
            the REST API. Every key and connection reaches this company only and acts as the person who made it.
          </p>
        </div>

        {!data && error ? (
          <div className="cf-card rounded-[16px] p-6 text-center">
            <TriangleAlert className="mx-auto size-6 text-[var(--cf-amber)]" aria-hidden="true" />
            <h2 className="mt-2 text-[15px] font-semibold">Couldn’t load developer settings</h2>
            <p role="alert" className="mt-1 text-[13px] text-[var(--cf-text-70)]">
              {error}
            </p>
            <button
              type="button"
              onClick={retry}
              className="cf-primary-pill mt-4 inline-flex h-10 items-center rounded-full px-5 text-[13.5px] font-medium text-white"
            >
              Try again
            </button>
          </div>
        ) : !data ? (
          <LoadingSkeleton />
        ) : (
          <>
            {error && (
              <p
                role="alert"
                className="flex items-center gap-1.5 rounded-[10px] border border-[var(--cf-red)]/25 bg-[var(--cf-red)]/10 px-4 py-2.5 text-[12.5px] text-[var(--cf-red)]"
              >
                <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                Couldn’t refresh: {error}
              </p>
            )}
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
            <ConnectedAppsSection
              companyId={company.id}
              apps={data.connectedApps}
              role={data.role}
              userId={data.userId}
              now={now}
              onDisconnected={onDisconnected}
            />
            <ToolsSection tools={data.tools} />
            <RequestLog requests={data.requests} now={now} refreshing={refreshing} onRefresh={() => void refresh()} />
          </>
        )}
      </div>
    </main>
  );
}
