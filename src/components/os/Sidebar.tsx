"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CalendarDays,
  ChartColumn,
  Check,
  ChevronsUpDown,
  Ellipsis,
  Folder,
  Globe,
  House,
  LogOut,
  Mail,
  Map as MapIcon,
  Megaphone,
  MessageCircle,
  Moon,
  Plus,
  Share2,
  SquareCheck,
  SquareTerminal,
  Sun,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { AppViewId, COFOUNDER_APPS, CompanyWorkspace, RAIL_APP_ORDER } from "../../lib/types";
import { useCofounderStore } from "../../lib/store";
import { useTheme } from "../../lib/theme";
import { BrandWordmark } from "../brand/BrandMark";

/** One line icon per app, shared by the sidebar and the agent panel's step list. */
export const APP_ICONS: Record<AppViewId, LucideIcon> = {
  home: House,
  inbox: Mail,
  messages: MessageCircle,
  tasks: SquareCheck,
  contacts: Users,
  calendar: CalendarDays,
  wallet: Wallet,
  files: Folder,
  analytics: ChartColumn,
  social: Share2,
  ads: Megaphone,
  roadmap: MapIcon,
  domains: Globe,
};

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

const navRow = `flex h-10 w-full items-center gap-[11px] rounded-[9px] px-2.5 text-left text-[13.5px] transition-colors ${focusRing}`;
const navRowActive =
  "bg-[var(--cf-raised)] font-semibold text-[var(--cf-text)] shadow-[0_0_0_1px_var(--cf-border),var(--cf-shadow-raised)]";
const navRowIdle =
  "font-medium text-[var(--cf-text-70)] hover:bg-[var(--cf-hover)] hover:text-[var(--cf-text)]";

const menuPanel =
  "absolute z-50 rounded-[12px] border border-[var(--cf-border)] bg-[var(--cf-raised)] p-1.5 shadow-[var(--cf-shadow-panel)]";
const menuItem = `flex min-h-10 w-full items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 text-left text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`;

/** Closes an open popover on a click outside it. */
function useCloseOnOutsideClick(rootRef: React.RefObject<HTMLDivElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [rootRef, open, close]);
}

export function Sidebar({
  activeApp,
  company,
  onNavigate,
  onSignOut,
  signingOut,
  onClose,
}: {
  activeApp: AppViewId;
  company: CompanyWorkspace;
  onNavigate: (app: AppViewId) => void;
  onSignOut: () => Promise<void>;
  signingOut: boolean;
  /** Shown as a close button when the sidebar is an overlay drawer. */
  onClose?: () => void;
}) {
  const router = useRouter();

  const unreadMail = company.mail.filter((m) => m.folder === "Inbox" && m.unread).length;
  const unreadMessages = company.messages.filter((m) => m.unread).length;
  const badges: Partial<Record<AppViewId, number>> = {
    ...(unreadMail > 0 ? { inbox: unreadMail } : {}),
    ...(unreadMessages > 0 ? { messages: unreadMessages } : {}),
  };

  return (
    <div className="flex h-full w-full flex-col border-r border-[var(--cf-border)] bg-[var(--cf-sidebar)] text-[var(--cf-text)]">
      {/* Brand and company switcher */}
      <div className="flex shrink-0 flex-col gap-3.5 px-3 pt-4 pb-3">
        <div className="flex min-h-[34px] items-center justify-between gap-2 pl-2">
          <BrandWordmark size={26} />
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close menu"
              className={`cf-ghost-btn flex size-10 items-center justify-center rounded-[10px] ${focusRing}`}
            >
              <X className="size-[18px]" aria-hidden="true" />
            </button>
          )}
        </div>

        <CompanySwitcher company={company} />
      </div>

      {/* App list */}
      <nav aria-label="Company apps" className="cf-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <ul className="m-0 flex list-none flex-col gap-px p-0">
          {RAIL_APP_ORDER.map((appId) => {
            const app = COFOUNDER_APPS[appId];
            const Icon = APP_ICONS[appId];
            const isActive = activeApp === appId;
            const badge = badges[appId];
            return (
              <li key={appId}>
                <button
                  type="button"
                  aria-label={badge ? `${app.label}, ${badge} unread` : app.label}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onNavigate(appId)}
                  className={`${navRow} ${isActive ? navRowActive : navRowIdle}`}
                >
                  <Icon className="size-[18px] shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{app.label}</span>
                  {badge && (
                    <span
                      aria-hidden="true"
                      className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--cf-accent)] px-1.5 text-[11px] font-semibold text-[var(--cf-on-accent)]"
                    >
                      {badge}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Developer portal and account */}
      <div className="flex shrink-0 flex-col gap-2 border-t border-[var(--cf-border)] px-3 pt-3 pb-3">
        <button
          type="button"
          onClick={() => router.push("/os/developer")}
          className={`${navRow} ${navRowIdle}`}
        >
          <SquareTerminal className="size-[18px] shrink-0" strokeWidth={1.8} aria-hidden="true" />
          <span className="flex-1">MCP &amp; API</span>
        </button>

        <AccountMenu company={company} onSignOut={onSignOut} signingOut={signingOut} />
      </div>
    </div>
  );
}

/** The company card at the top of the sidebar, and its menu of companies. */
function CompanySwitcher({ company }: { company: CompanyWorkspace }) {
  const router = useRouter();
  const { companies, selectCompany } = useCofounderStore();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useCloseOnOutsideClick(rootRef, open, close);
  // Escape closes the menu and puts focus back on its button; it stops here so a surrounding drawer stays open.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (open && e.key === "Escape") {
      e.stopPropagation();
      close();
      rootRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }
  };
  const initial = company.name.charAt(0).toUpperCase() || "?";

  return (
    <div ref={rootRef} onKeyDown={onKeyDown} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`${company.name}, switch company`}
        className={`flex min-h-[52px] w-full items-center gap-2.5 rounded-[10px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2.5 py-2 text-left shadow-[var(--cf-shadow-raised)] transition-colors hover:border-[var(--cf-border-strong)] ${focusRing}`}
      >
        <span
          aria-hidden="true"
          className="flex size-[30px] shrink-0 items-center justify-center rounded-[8px] bg-[var(--cf-accent)] text-[14px] font-semibold text-[var(--cf-on-accent)]"
        >
          {initial}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13.5px] font-semibold leading-tight">{company.name}</span>
          <span className="font-mono-cf truncate text-[11px] leading-snug text-[var(--cf-text-50)]">
            {company.domain}
          </span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-[var(--cf-text-50)]" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={menuId}
          className={`${menuPanel} left-0 top-[calc(100%+6px)] w-[min(264px,calc(100vw-24px))]`}
        >
          <div className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--cf-text-50)]">
            Your companies
          </div>
          {companies.map((c) => {
            const current = c.id === company.id;
            return (
              <button
                key={c.id}
                type="button"
                aria-current={current ? "true" : undefined}
                onClick={() => {
                  close();
                  selectCompany(c.slug);
                  router.push(`/os/c/${c.slug}`);
                }}
                className={`${menuItem} justify-between ${
                  current
                    ? "bg-[var(--cf-well)] font-semibold text-[var(--cf-text)]"
                    : "text-[var(--cf-text-80)] hover:bg-[var(--cf-hover)]"
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate">{c.name}</span>
                  <span className="font-mono-cf block truncate text-[11px] font-normal text-[var(--cf-text-50)]">
                    {c.domain}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="inline-flex h-6 items-center rounded-[7px] bg-[var(--cf-well)] px-2 text-[11.5px] font-semibold text-[var(--cf-text-70)]">
                    {c.plan}
                  </span>
                  {current && <Check className="size-4 text-[var(--cf-accent-text)]" aria-hidden="true" />}
                </span>
              </button>
            );
          })}
          <div className="my-1 border-t border-[var(--cf-border-subtle)]" />
          <button
            type="button"
            onClick={() => {
              close();
              router.push("/os/companies");
            }}
            className={`${menuItem} text-[var(--cf-text-80)] hover:bg-[var(--cf-hover)]`}
          >
            <Building2 className="size-4 text-[var(--cf-text-50)]" aria-hidden="true" />
            <span>All companies</span>
          </button>
          <button
            type="button"
            onClick={() => {
              close();
              router.push("/os/onboarding");
            }}
            className={`${menuItem} font-medium text-[var(--cf-accent-text)] hover:bg-[var(--cf-hover)]`}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Start a new company</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** The signed-in person at the bottom of the sidebar, with the theme switch and sign-out. */
function AccountMenu({
  company,
  onSignOut,
  signingOut,
}: {
  company: CompanyWorkspace;
  onSignOut: () => Promise<void>;
  signingOut: boolean;
}) {
  const { user } = useCofounderStore();
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useCloseOnOutsideClick(rootRef, open, close);
  // Escape closes the menu and puts focus back on its button; it stops here so a surrounding drawer stays open.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (open && e.key === "Escape") {
      e.stopPropagation();
      close();
      rootRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }
  };
  const userLabel = user?.name || user?.email || "Account";
  const userInitial = userLabel.charAt(0).toUpperCase() || "?";

  return (
    <div ref={rootRef} onKeyDown={onKeyDown} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Account: ${userLabel}`}
        className={`flex min-h-12 w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left transition-colors hover:bg-[var(--cf-hover)] ${focusRing}`}
      >
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--cf-border-strong)] text-[13px] font-semibold text-[var(--cf-text)]"
        >
          {userInitial}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] font-semibold leading-snug">{userLabel}</span>
          <span className="truncate text-[11.5px] leading-snug text-[var(--cf-text-50)]">
            {company.plan} plan
          </span>
        </span>
        <Ellipsis className="size-4 shrink-0 text-[var(--cf-text-50)]" aria-hidden="true" />
      </button>

      {open && (
        <div id={menuId} className={`${menuPanel} bottom-[calc(100%+6px)] left-0 w-full min-w-[216px]`}>
          {user && (
            <div className="px-2.5 pt-1 pb-2">
              <div className="truncate text-[13px] font-semibold text-[var(--cf-text)]">{user.name || user.email}</div>
              <div className="font-mono-cf truncate text-[11.5px] text-[var(--cf-text-50)]">{user.email}</div>
            </div>
          )}
          <div className="mb-1 border-t border-[var(--cf-border-subtle)]" />
          <button
            type="button"
            onClick={toggleTheme}
            className={`${menuItem} text-[var(--cf-text-80)] hover:bg-[var(--cf-hover)]`}
          >
            {theme === "light" ? (
              <Moon className="size-4 text-[var(--cf-text-50)]" aria-hidden="true" />
            ) : (
              <Sun className="size-4 text-[var(--cf-text-50)]" aria-hidden="true" />
            )}
            <span>{theme === "light" ? "Switch to dark mode" : "Switch to light mode"}</span>
          </button>
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void onSignOut()}
            className={`${menuItem} text-[var(--cf-text-80)] hover:bg-[var(--cf-hover)]`}
          >
            <LogOut className="size-4 text-[var(--cf-text-50)]" aria-hidden="true" />
            <span>{signingOut ? "Signing out…" : "Sign out"}</span>
          </button>
        </div>
      )}
    </div>
  );
}
