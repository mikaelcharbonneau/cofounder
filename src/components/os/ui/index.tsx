/**
 * Shared building blocks for the redesigned screens, so every app has the same
 * header, buttons, cards and badges. Colors come from the --cf-* tokens in
 * app/globals.css, which also carry the dark theme.
 */
import React from "react";

/** Button classes. Use with <button> or <a>; add width or margin classes as needed. */
export const btn = {
  primary:
    "cf-primary-pill inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-4 text-[13.5px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-canvas)]",
  secondary:
    "cf-secondary-pill inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-3.5 text-[13px] font-medium disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]",
  ghost:
    "cf-ghost-btn inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-3 text-[13px] font-medium disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]",
  /** Square icon-only button: always give it an aria-label. */
  icon:
    "cf-secondary-pill inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] text-[var(--cf-text-70)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]",
  /** Smaller variants for dense rows and cards. */
  primarySm:
    "cf-primary-pill inline-flex h-9 items-center justify-center gap-1.5 rounded-[9px] px-3.5 text-[13px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]",
  secondarySm:
    "cf-secondary-pill inline-flex h-9 items-center justify-center gap-1.5 rounded-[9px] px-3 text-[13px] font-medium disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]",
  link: "inline-flex items-center gap-1 text-[13px] font-medium text-[var(--cf-accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] rounded-[4px]",
} as const;

/** Text input / select / textarea class. */
export const inputClass =
  "cf-input h-10 w-full rounded-[10px] px-3 text-[13.5px]";

/** A scrolling page body for an app, with the standard padding and width. */
export function AppPage({
  children,
  className = "",
  wide = false,
}: {
  children: React.ReactNode;
  className?: string;
  /** Let the content use the full width instead of capping it. */
  wide?: boolean;
}) {
  return (
    <div className="cf-scroll h-full overflow-y-auto">
      <div
        className={`mx-auto flex w-full flex-col gap-4 px-4 py-5 sm:px-6 md:px-8 md:py-7 ${wide ? "" : "max-w-[1180px]"} ${className}`}
      >
        {children}
      </div>
    </div>
  );
}

/** The title row at the top of every app: big title, one line under it, actions on the right. */
export function AppHeader({
  title,
  subtitle,
  actions,
  className = "",
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-end justify-between gap-x-4 gap-y-3 ${className}`}>
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="m-0 text-[24px] font-semibold leading-tight tracking-[-0.02em] text-[var(--cf-text)] md:text-[28px]">
          {title}
        </h1>
        {subtitle && <div className="text-[14px] text-[var(--cf-text-50)]">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** White card with a hairline border. */
export function Card({
  children,
  className = "",
  as: Tag = "section",
  ...rest
}: {
  children: React.ReactNode;
  className?: string;
  as?: "section" | "div" | "article" | "aside" | "li";
} & React.HTMLAttributes<HTMLElement>) {
  return (
    <Tag className={`cf-card rounded-[14px] ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

/** Card heading with an optional action (a link or a small button) on the right. */
export function CardTitle({
  children,
  action,
  className = "",
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-center justify-between gap-3 ${className}`}>
      <h2 className="m-0 text-[15px] font-semibold text-[var(--cf-text)]">{children}</h2>
      {action}
    </div>
  );
}

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger";

const TONES: Record<Tone, string> = {
  neutral: "bg-[var(--cf-well)] text-[var(--cf-text-70)]",
  accent: "bg-[var(--cf-accent-soft)] text-[var(--cf-accent-text)]",
  success: "bg-[var(--cf-green-soft)] text-[var(--cf-green)]",
  warning: "bg-[var(--cf-amber-soft)] text-[var(--cf-amber-text)]",
  danger: "bg-[var(--cf-red-soft)] text-[var(--cf-red)]",
};

/** Small status chip. */
export function Badge({
  tone = "neutral",
  children,
  className = "",
  dot = false,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
  /** Show a dot before the label. */
  dot?: boolean;
}) {
  return (
    <span
      className={`inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2 text-[12px] font-semibold ${TONES[tone]} ${className}`}
    >
      {dot && <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** Uppercase label for small groups ("Goal", "3 steps done"). */
export function Eyebrow({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--cf-text-50)] ${className}`}>
      {children}
    </span>
  );
}

/** Rounded square holding an icon, for list rows and empty states. */
export function IconTile({
  children,
  tone = "neutral",
  size = 32,
}: {
  children: React.ReactNode;
  tone?: Tone;
  size?: number;
}) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-[8px] ${TONES[tone]}`}
      style={{ width: size, height: size }}
    >
      {children}
    </span>
  );
}

/** Data table classes: wrap the <table> in `table.wrap`, then use the rest on cells. */
export const table = {
  wrap: "cf-card cf-scroll overflow-x-auto rounded-[14px]",
  table: "w-full border-separate border-spacing-0 text-left text-[13px]",
  th: "border-b border-[var(--cf-border)] bg-[var(--cf-surface-2)] px-4 py-2.5 text-[12px] font-semibold text-[var(--cf-text-50)] whitespace-nowrap",
  td: "border-b border-[var(--cf-border-subtle)] px-4 py-3 align-middle text-[var(--cf-text-80)]",
  row: "transition-colors hover:bg-[var(--cf-hover)] [&:last-child>td]:border-b-0",
} as const;

/** A centered message for an empty list. */
export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      {icon && <IconTile size={40}>{icon}</IconTile>}
      <p className="m-0 text-[14px] font-semibold text-[var(--cf-text)]">{title}</p>
      {children && <p className="m-0 max-w-[360px] text-[13px] leading-relaxed text-[var(--cf-text-50)]">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
