"use client";

import React, { useState } from "react";
import { AppWindow, ExternalLink, Unplug } from "lucide-react";
import { toast } from "sonner";
import { BRAND } from "../../../lib/brand";
import type { ConnectedApp } from "../../../server/api/credentials";
import { EmptyState, IconTile, table } from "../ui";
import {
  ConfirmButton,
  EmptyBox,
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
      title="Connected apps"
      description={`Apps that signed in to ${BRAND.name} instead of using a key. Each one acts as the person who connected it.`}
    >
      {apps.length === 0 ? (
        <EmptyBox>
          <EmptyState icon={<AppWindow className="size-5" />} title="No apps connected yet">
            When you add {BRAND.name} to Claude.ai, Claude Desktop or ChatGPT, or sign in from Claude Code or Codex, the
            app shows up here once you’ve signed in. You can disconnect it at any time.
          </EmptyState>
        </EmptyBox>
      ) : (
        <div className={table.wrap}>
          <table className={`${table.table} min-w-[400px]`}>
            <caption className="sr-only">Apps connected to this company</caption>
            <thead>
              <tr>
                <th scope="col" className={table.th}>
                  App
                </th>
                <th scope="col" className={table.th}>
                  Last used
                </th>
                <th scope="col" className={`${table.th} text-right`}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {apps.map((app) => {
                const site = safeHost(app.clientUri);
                const who = app.user.id === userId ? "you" : app.user.name || app.user.email;
                return (
                  <tr key={app.id} className={table.row}>
                    <th scope="row" className={`${table.td} text-left font-normal`}>
                      <div className="flex min-w-0 items-center gap-3">
                        <IconTile size={32}>
                          <span className="text-[13px] font-semibold">
                            {app.clientName.charAt(0).toUpperCase() || "?"}
                          </span>
                        </IconTile>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="text-[13px] font-semibold text-[var(--cf-text)]">{app.clientName}</span>
                            {site && (
                              <a
                                href={site.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 rounded-[4px] text-[12px] text-[var(--cf-text-50)] hover:text-[var(--cf-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]"
                              >
                                {site.host}
                                <ExternalLink className="size-3" aria-hidden="true" />
                                <span className="sr-only">(opens in a new tab)</span>
                              </a>
                            )}
                          </div>
                          <p className="m-0 mt-0.5 text-[12px] leading-normal text-[var(--cf-text-50)]">
                            {accessLabel(app.scopes)} · by <span title={app.user.email}>{who}</span> on{" "}
                            <span title={formatDateTime(app.createdAt)}>{formatDate(app.createdAt)}</span>
                          </p>
                        </div>
                      </div>
                    </th>
                    <td className={`${table.td} whitespace-nowrap`}>
                      {app.lastUsedAt ? (
                        <span title={formatDateTime(app.lastUsedAt)}>{relativeTime(app.lastUsedAt, now)}</span>
                      ) : (
                        <span className="text-[var(--cf-text-50)]">Never</span>
                      )}
                    </td>
                    <td className={`${table.td} text-right`}>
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
