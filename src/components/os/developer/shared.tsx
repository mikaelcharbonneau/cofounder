"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../../lib/store";
import type { ApiKeySummary, ApiRequestSummary, ConnectedApp } from "../../../server/api/credentials";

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

export function CopyButton({
  text,
  what,
  label = "Copy",
  iconOnly = false,
  tone = "glass",
  className = "",
}: {
  text: string;
  /** What is being copied, for the toast and the screen-reader label. */
  what: string;
  label?: string;
  iconOnly?: boolean;
  tone?: "glass" | "dark";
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

  const toneClass =
    tone === "dark"
      ? "text-white/70 hover:bg-white/10 hover:text-white"
      : "cf-glass-btn text-[var(--cf-text-80)]";

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={iconOnly ? `Copy ${what}` : undefined}
      title={iconOnly ? `Copy ${what}` : undefined}
      className={`inline-flex shrink-0 items-center gap-1 rounded-[6px] text-[11.5px] font-medium transition-colors ${
        iconOnly ? "size-7 justify-center" : "h-7 px-2.5"
      } ${toneClass} ${className}`}
    >
      {copied ? (
        <Check className="size-3.5 text-[var(--cf-green)]" aria-hidden="true" />
      ) : (
        <Copy className="size-3.5" aria-hidden="true" />
      )}
      {!iconOnly && <span>{copied ? "Copied" : label}</span>}
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </button>
  );
}

/** A dark code panel with a caption and a copy button. */
export function CodeBlock({ code, caption, what }: { code: string; caption: string; what: string }) {
  return (
    <div className="overflow-hidden rounded-[10px] border border-[var(--cf-border)] bg-[#16161a]">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#1d1d22] py-1 pl-3 pr-1">
        <span className="font-mono-cf truncate text-[11px] text-white/55">{caption}</span>
        <CopyButton text={code} what={what} tone="dark" />
      </div>
      <pre className="font-mono-cf cf-scroll overflow-x-auto p-4 text-[12px] leading-relaxed text-[#e6edf3]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/** A single copyable value, such as a URL, in a light well. */
export function CopyField({ value, what }: { value: string; what: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-[9px] border border-[var(--cf-border)] bg-[var(--cf-well)] py-1 pl-3 pr-1">
      <code className="font-mono-cf min-w-0 flex-1 truncate text-[12px]" title={value}>
        {value}
      </code>
      <CopyButton text={value} what={what} iconOnly />
    </div>
  );
}

export function InlineCode({ children }: { children: React.ReactNode }) {
  return (
    <code className="font-mono-cf rounded-[5px] border border-[var(--cf-border-subtle)] bg-[var(--cf-well)] px-1 py-px text-[11.5px]">
      {children}
    </code>
  );
}

// ---------------------------------------------------------------------------
// Layout bits
// ---------------------------------------------------------------------------

type Tone = "neutral" | "green" | "red" | "amber" | "blue";

const TONES: Record<Tone, string> = {
  neutral: "border-[var(--cf-border-subtle)] bg-[var(--cf-well)] text-[var(--cf-text-70)]",
  green: "border-[var(--cf-green)]/25 bg-[var(--cf-green)]/10 text-[var(--cf-green)]",
  red: "border-[var(--cf-red)]/25 bg-[var(--cf-red)]/10 text-[var(--cf-red)]",
  amber: "border-[var(--cf-amber)]/30 bg-[var(--cf-amber)]/10 text-[var(--cf-amber)]",
  blue: "border-[var(--cf-blue)]/25 bg-[var(--cf-blue)]/10 text-[var(--cf-blue)]",
};

export function Pill({
  tone = "neutral",
  mono = false,
  children,
  className = "",
}: {
  tone?: Tone;
  mono?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium ${
        mono ? "font-mono-cf tabular-nums" : ""
      } ${TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Section({
  id,
  icon,
  title,
  description,
  action,
  children,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="cf-card scroll-mt-6 rounded-[16px] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            aria-hidden="true"
            className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[8px] border border-[var(--cf-border-subtle)] bg-[var(--cf-well)] text-[var(--cf-text-70)]"
          >
            {icon}
          </span>
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="text-[15px] font-semibold leading-7">
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 max-w-2xl text-[12.5px] leading-relaxed text-[var(--cf-text-70)]">{description}</p>
            )}
          </div>
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function EmptyState({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-[12px] border border-dashed border-[var(--cf-border)] bg-[var(--cf-well)]/50 px-4 py-7 text-center">
      <span aria-hidden="true" className="text-[var(--cf-text-40)]">
        {icon}
      </span>
      <p className="mt-2 text-[13px] font-semibold">{title}</p>
      <p className="mt-1 max-w-md text-[12.5px] leading-relaxed text-[var(--cf-text-50)]">{children}</p>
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
        className="cf-glass-btn inline-flex h-7 shrink-0 items-center gap-1 rounded-[7px] px-2.5 text-[11.5px] font-medium text-[var(--cf-red)]"
      >
        {icon}
        <span>{label}</span>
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
      className="inline-flex shrink-0 items-center gap-1.5"
    >
      <span className="text-[11.5px] font-medium text-[var(--cf-text-70)]">{question}</span>
      <button
        ref={confirmRef}
        type="button"
        disabled={busy}
        onClick={onConfirm}
        className="inline-flex h-7 items-center rounded-[7px] bg-[var(--cf-red)] px-2.5 text-[11.5px] font-medium text-white hover:opacity-90 disabled:opacity-50"
      >
        {busy ? "Working…" : confirmLabel}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={cancel}
        className="cf-glass-btn inline-flex h-7 items-center rounded-[7px] px-2.5 text-[11.5px] font-medium disabled:opacity-50"
      >
        Cancel
      </button>
    </div>
  );
}
