"use client";

import React, { useState } from "react";
import { Activity, ChevronRight, RefreshCw } from "lucide-react";
import type { ApiRequestSummary } from "../../../server/api/credentials";
import { EmptyState, Pill, Section, formatDateTime, relativeTime } from "./shared";

function RequestRow({ request, now }: { request: ApiRequestSummary; now: number }) {
  const [open, setOpen] = useState(false);
  const via =
    request.clientName && request.clientName !== request.credential
      ? `${request.credential} · ${request.clientName}`
      : request.credential;
  const errorId = `request-error-${request.id}`;

  return (
    <li className="px-4 py-2.5" title={request.error ?? undefined}>
      <div className="flex items-center gap-3">
        <Pill tone={request.ok ? "green" : "red"} mono className="w-[46px] justify-center">
          {request.status}
        </Pill>
        <Pill mono className="hidden w-[46px] justify-center sm:inline-flex">
          {request.surface === "mcp" ? "MCP" : "REST"}
        </Pill>
        <div className="min-w-0 flex-1">
          <div className="font-mono-cf truncate text-[12.5px]" title={request.operation}>
            <span className="sm:hidden text-[var(--cf-text-50)]">{request.surface === "mcp" ? "MCP " : "REST "}</span>
            {request.operation}
          </div>
          <div className="truncate text-[11.5px] text-[var(--cf-text-50)]">via {via}</div>
        </div>
        <span className="font-mono-cf hidden shrink-0 text-[11.5px] tabular-nums text-[var(--cf-text-50)] sm:inline">
          {request.durationMs} ms
        </span>
        <span
          className="w-[72px] shrink-0 text-right text-[11.5px] text-[var(--cf-text-50)]"
          title={formatDateTime(request.createdAt)}
        >
          {relativeTime(request.createdAt, now)}
        </span>
        {request.error ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={errorId}
            aria-label={open ? "Hide the error" : "Show the error"}
            onClick={() => setOpen((v) => !v)}
            className="flex size-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--cf-text-50)] hover:bg-[var(--cf-hover)] hover:text-[var(--cf-text)]"
          >
            <ChevronRight className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
          </button>
        ) : (
          <span className="size-6 shrink-0" aria-hidden="true" />
        )}
      </div>
      {request.error && open && (
        <p
          id={errorId}
          className="font-mono-cf mt-2 whitespace-pre-wrap break-words rounded-[8px] bg-[var(--cf-red)]/10 px-3 py-2 text-[11.5px] leading-relaxed text-[var(--cf-red)]"
        >
          {request.error}
        </p>
      )}
    </li>
  );
}

export function RequestLog({
  requests,
  now,
  refreshing,
  onRefresh,
}: {
  requests: ApiRequestSummary[];
  now: number;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const failures = requests.filter((r) => !r.ok).length;

  return (
    <Section
      id="requests"
      icon={<Activity className="size-3.5" />}
      title="Recent requests"
      description={
        requests.length > 0
          ? `The latest ${requests.length} calls from keys and connected apps${
              failures > 0 ? `, ${failures} of them failed` : ""
            }. Kept for 30 days.`
          : "Every call your agent makes shows up here. Kept for 30 days."
      }
      action={
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-busy={refreshing}
          className="cf-glass-btn inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium disabled:opacity-60"
        >
          <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      }
    >
      {requests.length === 0 ? (
        <EmptyState icon={<Activity className="size-5" />} title="No requests yet">
          Once your agent calls the MCP server or the REST API, each call appears here with its status, how long it took
          and, when it fails, why.
        </EmptyState>
      ) : (
        <ul
          aria-label="Recent API and MCP requests"
          className="divide-y divide-[var(--cf-border-subtle)] overflow-hidden rounded-[12px] border border-[var(--cf-border-subtle)]"
        >
          {requests.map((request) => (
            <RequestRow key={request.id} request={request} now={now} />
          ))}
        </ul>
      )}
    </Section>
  );
}
