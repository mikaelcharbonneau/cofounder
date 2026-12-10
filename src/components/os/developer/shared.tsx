"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../../lib/store";
import { BRAND } from "../../../lib/brand";
import type { ApiKeySummary, ApiRequestSummary, ConnectedApp } from "../../../server/api/credentials";
import { Card } from "../ui";

export type MemberRole = "owner" | "admin" | "member";

export interface DeveloperTool {
  name: string;
  title: string;
  description: string;
  scope: "read" | "write";
  needsApproval: boolean;
}

/** GET /api/companies/{id}/developer */
export interface DeveloperData {
  role: MemberRole;
  userId: string;
  endpoints: { mcp: string; rest: string };
  rateLimitPerMinute: number;
  keys: ApiKeySummary[];
  connectedApps: ConnectedApp[];
  requests: ApiRequestSummary[];
  /** Older servers don't send this. */
  tools?: DeveloperTool[];
}

/** A key made in this visit: the only time its secret is known. */
export interface CreatedKey {
  key: ApiKeySummary;
  secret: string;
}

/** Same contract as the store's calls: JSON in and out, `{ error, code }` on failure. */
export async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
    cache: "no-store",
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string; code?: string } | null;
    throw new ApiError(body?.error ?? `Request failed (${response.status}).`, response.status, body?.code);
  }
  return (await response.json()) as T;
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/** Members may revoke what they made; owners and admins may revoke anything. */
export function canManage(role: MemberRole, userId: string, ownerId: string) {
  return role !== "member" || ownerId === userId;
}

export function accessLabel(scopes: readonly string[]) {
  return scopes.includes("write") ? "Read and write" : "Read only";
}

/**
 * The product's name as it appears in the setup snippets: the MCP server name
 * ("company-os") and the environment variables ("COMPANY_OS_API_KEY").
 */
export const SERVER_NAME = BRAND.id;
export const ENV_PREFIX = BRAND.id.toUpperCase().replace(/[^A-Z0-9]+/g, "_");

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

/** The current time, refreshed every half minute so "5m ago" stays true. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function relativeTime(iso: string, now: number) {
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(iso);
}

// ---------------------------------------------------------------------------
// Copying
// ---------------------------------------------------------------------------

async function writeClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  // Plain-http origins have no async clipboard: fall back to a hidden textarea.
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) throw new Error("Copy failed");
}

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

const COPY_TONES = {
  /** White button with a hairline border. */
  secondary: `cf-secondary-pill text-[var(--cf-text-80)] ${focusRing}`,
  /** Grey well, for copy buttons inside a field. */
  well: `bg-[var(--cf-well)] text-[var(--cf-text-80)] hover:bg-[var(--cf-border-subtle)] hover:text-[var(--cf-text)] ${focusRing}`,
  /** On a code panel: follows the panel's text color in both themes, focus ring included. */
  code: "bg-current/10 hover:bg-current/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current",
} as const;

export function CopyButton({
  text,
  what,
  label = "Copy",
  iconOnly = false,
  tone = "secondary",
  className = "",
}: {
  text: string;
  /** What is being copied, for the toast and the screen-reader label. */
  what: string;
  label?: string;
  iconOnly?: boolean;
  tone?: keyof typeof COPY_TONES;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await writeClipboard(text);
      setCopied(true);
      toast.success(`Copied ${what}`);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Couldn’t copy. Select the text and copy it by hand.");
    }
  };

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={iconOnly ? `Copy ${what}` : undefined}
      title={iconOnly ? `Copy ${what}` : undefined}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[8px] text-[12.5px] font-medium transition-colors ${
        iconOnly ? "size-8" : "h-8 px-3"
      } ${COPY_TONES[tone]} ${className}`}
    >
      {copied ? (
        <Check className={`size-[15px] ${tone === "code" ? "" : "text-[var(--cf-green)]"}`} aria-hidden="true" />
      ) : (
        <Copy className="size-[15px]" aria-hidden="true" />
      )}
      {!iconOnly && <span>{copied ? "Copied" : label}</span>}
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </button>
  );
}

/**
 * A code panel with a caption and a copy button: ink in the light theme, a dark
 * well in the dark theme.
 */
export function CodeBlock({ code, caption, what }: { code: string; caption: string; what: string }) {
  return (
    <div className="overflow-hidden rounded-[10px] bg-[var(--cf-ink)] text-[var(--cf-on-ink)] [.dark_&]:border [.dark_&]:border-[var(--cf-border)] [.dark_&]:bg-[var(--cf-well)] [.dark_&]:text-[var(--cf-text-90)]">
      <div className="flex items-center justify-between gap-2 pb-0.5 pl-3.5 pr-1.5 pt-1.5">
        <span className="font-mono-cf min-w-0 truncate text-[11px] opacity-70">{caption}</span>
        <CopyButton text={code} what={what} tone="code" iconOnly />
      </div>
      <pre className="font-mono-cf cf-scroll m-0 overflow-x-auto px-3.5 pb-3 pt-0.5 text-[12px] leading-[1.65]">
        <code className="font-mono-cf">{code}</code>
      </pre>
    </div>
  );
}

/** A single copyable value, such as a URL, in a field with an optional label. */
export function CopyField({
  value,
  what,
  label,
  className = "",
}: {
  value: string;
  what: string;
  /** A short uppercase label before the value, such as "MCP". */
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={`flex h-10 min-w-0 items-center gap-2 rounded-[10px] border border-[var(--cf-border)] pl-3 pr-1 ${className}`}
    >
      {label && (
        <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--cf-text-50)]">
          {label}
        </span>
      )}
      <code className="font-mono-cf min-w-0 flex-1 truncate text-[12.5px] text-[var(--cf-text)]" title={value}>
        {value}
      </code>
      <CopyButton text={value} what={what} iconOnly tone="well" />
    </div>
  );
}

export function InlineCode({ children }: { children: React.ReactNode }) {
  return (
    <code className="font-mono-cf rounded-[4px] bg-[var(--cf-well)] px-[5px] py-px text-[12px] text-[var(--cf-text-90)]">
      {children}
    </code>
  );
}

// ---------------------------------------------------------------------------
// Layout bits
// ---------------------------------------------------------------------------

/** One white card on the page: a title, a line under it, an optional action on the right. */
export function Section({
  id,
  title,
  description,
  action,
  children,
}: {
  id: string;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card id={id} aria-labelledby={`${id}-title`} className="min-w-0 scroll-mt-20 p-4 sm:p-[18px]">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id={`${id}-title`} className="m-0 text-[16px] font-semibold text-[var(--cf-text)]">
            {title}
          </h2>
          {description && (
            <p className="m-0 max-w-2xl text-[13px] leading-normal text-[var(--cf-text-70)]">{description}</p>
          )}
        </div>
        {action}
      </div>
      <div className="mt-3.5">{children}</div>
    </Card>
  );
}

/** A soft, bordered box for empty lists inside a card. */
export function EmptyBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-[10px] border border-dashed border-[var(--cf-border)] bg-[var(--cf-surface-2)]">
      {children}
    </div>
  );
}

/**
 * A destructive button that asks "Sure?" in place before acting, instead of
 * a browser dialog. Escape or Cancel backs out.
 */
export function ConfirmButton({
  label,
  confirmLabel,
  question,
  busy,
  onConfirm,
  icon,
}: {
  label: string;
  confirmLabel: string;
  question: string;
  busy: boolean;
  onConfirm: () => void;
  icon?: React.ReactNode;
}) {
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (confirming) {
      confirmRef.current?.focus();
    } else if (returnFocus.current) {
      returnFocus.current = false;
      triggerRef.current?.focus();
    }
  }, [confirming]);

  const cancel = () => {
    returnFocus.current = true;
    setConfirming(false);
  };

  if (!confirming) {
    return (
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setConfirming(true)}
        className={`cf-secondary-pill inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-[8px] px-3 text-[12.5px] font-medium ${focusRing}`}
      >
        {/* The pill class sets its own text color, so the red goes on the content. */}
        <span className="inline-flex items-center gap-1.5 text-[var(--cf-red)]">
          {icon}
          <span>{label}</span>
        </span>
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label={question}
      onKeyDown={(e) => {
        if (e.key === "Escape") cancel();
      }}
      className="inline-flex flex-wrap items-center justify-end gap-1.5"
    >
      <span className="text-[12.5px] font-medium text-[var(--cf-text-70)]">{question}</span>
      <span className="inline-flex items-center gap-1.5">
        <button
          ref={confirmRef}
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className={`inline-flex h-8 items-center whitespace-nowrap rounded-[8px] border border-[var(--cf-red)]/30 bg-[var(--cf-red-soft)] px-3 text-[12.5px] font-semibold text-[var(--cf-red)] transition-colors hover:border-[var(--cf-red)]/60 disabled:opacity-50 ${focusRing}`}
        >
          {busy ? "Working…" : confirmLabel}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={cancel}
          className={`cf-secondary-pill inline-flex h-8 items-center rounded-[8px] px-3 text-[12.5px] font-medium disabled:opacity-50 ${focusRing}`}
        >
          Cancel
        </button>
      </span>
    </div>
  );
}
