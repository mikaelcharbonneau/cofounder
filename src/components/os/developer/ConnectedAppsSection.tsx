"use client";

import React, { useState } from "react";
import { AppWindow, ExternalLink, Unplug } from "lucide-react";
import { toast } from "sonner";
import type { ConnectedApp } from "../../../server/api/credentials";
import {
  ConfirmButton,
  EmptyState,
  Pill,
  Section,
  accessLabel,
  canManage,
  errorText,
  formatDate,
  formatDateTime,
  relativeTime,
  requestJson,
  type MemberRole,
} from "./shared";

/** Only http(s) links from a client's registration are shown as links. */
function safeHost(uri: string | null): { href: string; host: string } | null {
  if (!uri) return null;
  try {
    const url = new URL(uri);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return { href: url.href, host: url.host };
  } catch {
    return null;
  }
}

export function ConnectedAppsSection({
  companyId,
  apps,
  role,
  userId,
  now,
  onDisconnected,
}: {
  companyId: string;
  apps: ConnectedApp[];
  role: MemberRole;
  userId: string;
  now: number;
  onDisconnected: (grantId: string) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const disconnect = async (app: ConnectedApp) => {
    setBusyId(app.id);
    try {
      await requestJson<{ ok: true }>(`/api/companies/${companyId}/connected-apps/${app.id}`, { method: "DELETE" });
      onDisconnected(app.id);
      toast.success(`Disconnected ${app.clientName}. Its access ended right away.`);
    } catch (err) {
      toast.error(`Couldn’t disconnect ${app.clientName}: ${errorText(err)}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Section
      id="connected-apps"
      icon={<AppWindow className="size-3.5" />}
      title="Connected apps"
      description="Apps that signed in to Cofounder instead of using a key. Each one acts as the person who connected it."
    >
      {apps.length === 0 ? (
        <EmptyState icon={<AppWindow className="size-5" />} title="No apps connected yet">
          When you add Cofounder to Claude.ai, Claude Desktop or ChatGPT, or sign in from Claude Code or Codex, the app
          shows up here once you’ve signed in. You can disconnect it at any time.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-[var(--cf-border-subtle)] overflow-hidden rounded-[12px] border border-[var(--cf-border-subtle)]">
          {apps.map((app) => {
            const site = safeHost(app.clientUri);
            const who = app.user.id === userId ? "you" : app.user.name || app.user.email;
            return (
              <li key={app.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <span
                  aria-hidden="true"
                  className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--cf-border-subtle)] bg-[var(--cf-well)] text-[13px] font-semibold text-[var(--cf-text-70)]"
                >
                  {app.clientName.charAt(0).toUpperCase() || "?"}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[13px] font-semibold">{app.clientName}</span>
                    <Pill tone={app.scopes.includes("write") ? "blue" : "neutral"}>{accessLabel(app.scopes)}</Pill>
                    {site && (
                      <a
                        href={site.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-[11.5px] text-[var(--cf-text-50)] hover:text-[var(--cf-blue)]"
                      >
                        {site.host}
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11.5px] text-[var(--cf-text-50)]">
                    Connected by <span title={app.user.email}>{who}</span> on{" "}
                    <span title={formatDateTime(app.createdAt)}>{formatDate(app.createdAt)}</span> · Last used{" "}
                    {app.lastUsedAt ? (
                      <span title={formatDateTime(app.lastUsedAt)}>{relativeTime(app.lastUsedAt, now)}</span>
                    ) : (
                      "never"
                    )}
                  </p>
                </div>
                {canManage(role, userId, app.user.id) && (
                  <ConfirmButton
                    label="Disconnect"
                    confirmLabel="Disconnect"
                    question={`Disconnect ${app.clientName}?`}
                    busy={busyId === app.id}
                    onConfirm={() => void disconnect(app)}
                    icon={<Unplug className="size-3.5" aria-hidden="true" />}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
