"use client";

import React, { useState } from "react";
import { Activity, ChevronRight, RefreshCw } from "lucide-react";
import type { ApiRequestSummary } from "../../../server/api/credentials";
import { Badge, EmptyState, btn, table } from "../ui";
import { EmptyBox, Section, formatDateTime, relativeTime } from "./shared";

function RequestRow({ request, now }: { request: ApiRequestSummary; now: number }) {
  const [open, setOpen] = useState(false);
  const via =
    request.clientName && request.clientName !== request.credential
      ? `${request.credential} · ${request.clientName}`
      : request.credential;
  const errorId = `request-error-${request.id}`;
  const expanded = Boolean(request.error && open);

  return (
    <>
      <tr
        title={request.error ?? undefined}
        className={`${table.row} ${expanded ? "[&>td]:border-b-0" : ""}`}
      >
        <td className={table.td}>
          <Badge tone={request.ok ? "success" : "danger"} className="font-mono-cf tabular-nums">
            {request.status}
          </Badge>
        </td>
        <td className={table.td}>
          <div className="flex min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="font-mono-cf truncate text-[12px] text-[var(--cf-text)]" title={request.operation}>
                <span className="text-[var(--cf-text-50)]">{request.surface === "mcp" ? "MCP " : "REST "}</span>
                {request.operation}
              </div>
              <div className="truncate text-[12px] text-[var(--cf-text-50)]" title={`via ${via}`}>
                via {via}
              </div>
            </div>
            {request.error && (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={errorId}
                aria-label={open ? "Hide the error" : "Show the error"}
                onClick={() => setOpen((v) => !v)}
                className="flex size-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--cf-red)] hover:bg-[var(--cf-red-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]"
              >
                <ChevronRight
                  className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>
        </td>
        <td className={`${table.td} text-right`}>
          <span className="font-mono-cf whitespace-nowrap text-[12px] tabular-nums text-[var(--cf-text-70)]">
            {request.durationMs} ms
          </span>
        </td>
        <td className={`${table.td} text-right`}>
          <span
            className="whitespace-nowrap text-[12px] text-[var(--cf-text-70)]"
            title={formatDateTime(request.createdAt)}
          >
            {relativeTime(request.createdAt, now)}
          </span>
        </td>
      </tr>
      {expanded && (
        <tr className="[&:last-child>td]:border-b-0">
          <td colSpan={4} className="border-b border-[var(--cf-border-subtle)] px-4 pb-3">
            <p
              id={errorId}
              className="font-mono-cf m-0 whitespace-pre-wrap break-words rounded-[8px] bg-[var(--cf-red-soft)] px-3 py-2 text-[12px] leading-normal text-[var(--cf-red)]"
            >
              {request.error}
            </p>
          </td>
        </tr>
      )}
    </>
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
          aria-label={refreshing ? "Refreshing the request log…" : "Refresh the request log"}
          title={refreshing ? "Refreshing…" : "Refresh"}
          className={btn.icon}
        >
          <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
        </button>
      }
    >
      {requests.length === 0 ? (
        <EmptyBox>
          <EmptyState icon={<Activity className="size-5" />} title="No requests yet">
            Once your agent calls the MCP server or the REST API, each call appears here with its status, how long it
            took and, when it fails, why.
          </EmptyState>
        </EmptyBox>
      ) : (
        <div className={table.wrap}>
          <table className={`${table.table} min-w-[380px] table-fixed`}>
            <caption className="sr-only">Recent API and MCP requests</caption>
            <colgroup>
              <col className="w-[76px]" />
              <col />
              <col className="w-[88px]" />
              <col className="w-[112px]" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={table.th}>
                  Status
                </th>
                <th scope="col" className={table.th}>
                  Call
                </th>
                <th scope="col" className={`${table.th} text-right`}>
                  Time
                </th>
                <th scope="col" className={`${table.th} text-right`}>
                  When
                </th>
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => (
                <RequestRow key={request.id} request={request} now={now} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
