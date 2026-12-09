"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  ChevronDown,
  LogOut,
  Moon,
  Plus,
  Sun,
  Terminal,
  MessageCircle,
  LayoutGrid,
  TriangleAlert,
} from "lucide-react";
import { AppViewId, COFOUNDER_APPS } from "../../lib/types";
import { useCofounderStore } from "../../lib/store";
import { useTheme } from "../../lib/theme";
import { ChatPanel } from "./ChatPanel";
import { AppRail } from "./AppRail";
import { HomeApp } from "./apps/HomeApp";
import { MailApp } from "./apps/MailApp";
import { MessagesApp } from "./apps/MessagesApp";
import { TasksApp } from "./apps/TasksApp";
import { ContactsApp } from "./apps/ContactsApp";
import { WalletApp } from "./apps/WalletApp";
import { FilesApp } from "./apps/FilesApp";
import { AnalyticsApp } from "./apps/AnalyticsApp";
import { SocialApp } from "./apps/SocialApp";
import { AdsApp } from "./apps/AdsApp";
import { CalendarApp } from "./apps/CalendarApp";
import { RoadmapApp } from "./apps/RoadmapApp";
import { DomainsApp } from "./apps/DomainsApp";

function CenteredMessage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--cf-canvas)] px-4 text-[var(--cf-text)]">
      <div className="cf-card w-full max-w-md rounded-[16px] p-6 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/sunflower-color.svg"
          alt=""
          className="mx-auto mb-3 size-10"
          style={{ imageRendering: "pixelated" }}
        />
        <h1 className="text-[17px] font-semibold">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function WorkspaceShell({
  companySlug,
  initialView = "home",
}: {
  companySlug: string;
  initialView?: AppViewId;
}) {
  const router = useRouter();
  const {
    hydrated,
    loadError,
    user,
    companies,
    agent,
    reload,
    selectCompany,
    signOut,
  } = useCofounderStore();
  const { theme, toggleTheme } = useTheme();

  const [activeApp, setActiveApp] = useState<AppViewId>(initialView);
  const [companyMenuOpen, setCompanyMenuOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"workspace" | "chat">("workspace");
  const [signingOut, setSigningOut] = useState(false);

  // Follow the URL when it changes (back/forward, links), without an extra effect pass.
  const [viewFromUrl, setViewFromUrl] = useState<AppViewId>(initialView);
  if (viewFromUrl !== initialView) {
    setViewFromUrl(initialView);
    setActiveApp(initialView);
  }

  useEffect(() => {
    if (hydrated && companySlug) {
      selectCompany(companySlug);
    }
  }, [hydrated, companySlug, selectCompany]);

  useEffect(() => {
    // The proxy normally catches this; it covers a session that ended while the page was open.
    if (hydrated && !loadError && !user) {
      router.replace(`/os/login?next=${encodeURIComponent(`/os/c/${companySlug}`)}`);
    }
  }, [hydrated, loadError, user, companySlug, router]);

  const company = companies.find((c) => c.slug === companySlug || c.id === companySlug) ?? null;

  const handleNavigateApp = (nextApp: AppViewId) => {
    setActiveApp(nextApp);
    setMobilePane("workspace");
    if (!company) return;
    const seg = COFOUNDER_APPS[nextApp].segment;
    const targetPath = seg
      ? `/os/c/${company.slug}/${seg}`
      : `/os/c/${company.slug}`;
    window.history.replaceState(null, "", targetPath);
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      // A full page load, so no signed-in state survives in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/os/login");
    }
  };

  if (!hydrated || (!user && !loadError)) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--cf-canvas)]">
        <span className="sr-only">Loading workspace…</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <CenteredMessage title="Couldn’t load your workspace">
        <p role="alert" className="mt-2 text-[13.5px] leading-relaxed text-[var(--cf-text-70)]">
          {loadError}
        </p>
        <button
          type="button"
          onClick={() => void reload()}
          className="cf-primary-pill mt-5 inline-flex h-10 items-center justify-center rounded-full px-5 text-[13.5px] font-medium text-white"
        >
          Try again
        </button>
      </CenteredMessage>
    );
  }

  if (!company) {
    return (
      <CenteredMessage title="Company not found">
        <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--cf-text-70)]">
          There’s no company at <span className="font-mono-cf">/os/c/{companySlug}</span> in your account. It may
          have been removed, or it belongs to someone else.
        </p>
        <button
          type="button"
          onClick={() => router.push("/os")}
          className="cf-primary-pill mt-5 inline-flex h-10 items-center justify-center rounded-full px-5 text-[13.5px] font-medium text-white"
        >
          Back to your companies
        </button>
      </CenteredMessage>
    );
  }

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[var(--cf-canvas)] text-[var(--cf-text)]">
      {/* Cofounder OS Top Window Bar */}
      <header className="relative flex h-[38px] shrink-0 items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-canvas)] px-3.5 select-none">
        {/* Left: Company Switcher Dropdown */}
        <div className="relative flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setCompanyMenuOpen((v) => !v)}
            className="cf-glass-btn inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] font-medium"
          >
            <span className="flex size-4 items-center justify-center rounded-[4px] bg-[#202020] text-[9.5px] font-bold text-white dark:bg-white dark:text-[#202020]">
              {company.name.charAt(0).toUpperCase() || "?"}
            </span>
            <span className="max-w-[130px] truncate">{company.name}</span>
            <span className="hidden md:inline text-[11px] text-[var(--cf-text-40)] font-mono-cf">
              {company.domain}
            </span>
            <ChevronDown className="size-3 text-[var(--cf-text-50)]" />
          </button>

          {companyMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setCompanyMenuOpen(false)}
              />
              <div className="absolute left-0 top-9 z-50 w-[264px] rounded-[12px] border border-[var(--cf-border)] bg-[var(--cf-raised)] p-1.5 shadow-xl">
                <div className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--cf-text-40)]">
                  Autonomous Companies
                </div>
                {companies.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCompanyMenuOpen(false);
                      selectCompany(c.slug);
                      router.push(`/os/c/${c.slug}`);
                    }}
                    className={`flex w-full items-center justify-between rounded-[8px] px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                      c.id === company.id
                        ? "bg-[var(--cf-well)] font-semibold text-[var(--cf-text)]"
                        : "text-[var(--cf-text-80)] hover:bg-[var(--cf-hover)]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate">{c.name}</div>
                      <div className="truncate text-[10.5px] font-mono-cf text-[var(--cf-text-50)]">
                        {c.domain}
                      </div>
                    </div>
                    <span className="rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[10px] font-medium text-[var(--cf-text-70)]">
                      {c.plan}
                    </span>
                  </button>
                ))}
                <div className="my-1 border-t border-[var(--cf-border-subtle)]" />
                <button
                  type="button"
                  onClick={() => {
                    setCompanyMenuOpen(false);
                    router.push("/os/companies");
                  }}
                  className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12px] text-[var(--cf-text-80)] hover:bg-[var(--cf-hover)]"
                >
                  <Building2 className="size-3.5 text-[var(--cf-text-50)]" />
                  <span>All companies</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCompanyMenuOpen(false);
                    router.push("/os/onboarding");
                  }}
                  className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12px] font-medium text-[var(--cf-blue)] hover:bg-[var(--cf-hover)]"
                >
                  <Plus className="size-3.5" />
                  <span>Start a new company</span>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Center: OS Window Title */}
        <div className="pointer-events-none hidden lg:flex items-center gap-1.5 text-[12px] text-[var(--cf-text-50)]">
          <span>Cofounder</span>
          <span>—</span>
          <span className="font-medium text-[var(--cf-text-80)]">
            {COFOUNDER_APPS[activeApp].label}
          </span>
        </div>

        {/* Right: MCP / Developer, Theme & Account */}
        <div className="flex items-center gap-1.5">
          {/* Mobile Switcher between Chat & Apps */}
          <button
            type="button"
            onClick={() =>
              setMobilePane((p) => (p === "workspace" ? "chat" : "workspace"))
            }
            className="cf-glass-btn md:hidden inline-flex h-7 items-center gap-1 rounded-[7px] px-2 text-[11.5px] font-medium"
          >
            {mobilePane === "workspace" ? (
              <>
                <MessageCircle className="size-3.5" />
                <span>Chat</span>
              </>
            ) : (
              <>
                <LayoutGrid className="size-3.5" />
                <span>Apps</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => router.push("/os/developer")}
            className="cf-glass-btn hidden sm:inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-[11.5px] font-medium"
            title="MCP Server & CLI Developer Portal"
          >
            <Terminal className="size-3.5 text-[var(--cf-text-70)]" />
            <span>MCP & API</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="cf-glass-btn flex size-7 items-center justify-center rounded-[7px]"
            title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
          >
            {theme === "light" ? (
              <Moon className="size-3.5" />
            ) : (
              <Sun className="size-3.5" />
            )}
          </button>

          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
            className="cf-glass-btn inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-[11.5px] font-medium disabled:opacity-60"
            title={user ? `Signed in as ${user.email}` : undefined}
          >
            <LogOut className="size-3.5 text-[var(--cf-text-70)]" />
            <span className="hidden sm:inline">{signingOut ? "Signing out…" : "Sign out"}</span>
          </button>
        </div>
      </header>

      {agent && !agent.configured && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-center gap-1.5 border-b border-[#e9a82e]/30 bg-[#fffaf0] px-3 py-1 text-[11.5px] text-[#7a5200] dark:bg-[#2a2418] dark:text-[#f2b52b]"
        >
          <TriangleAlert className="size-3.5 shrink-0" />
          <span>
            The agent is offline: connect the server to Claude (Workload Identity Federation or{" "}
            <code className="font-mono-cf">ANTHROPIC_API_KEY</code>) to turn it on. Your apps still work and save.
          </span>
        </div>
      )}

      {/* Main Split Workspace: Left Orchestration Chat + Right Inset App Desktop */}
      <div className="flex flex-1 min-h-0 gap-2 p-2 md:gap-2.5 md:p-2.5 overflow-hidden">
        {/* Left Orchestration Chat Panel */}
        <div
          className={`${
            mobilePane === "chat" ? "flex w-full" : "hidden"
          } md:flex md:w-auto h-full min-h-0 overflow-hidden rounded-[12px] border border-[var(--cf-border-subtle)]`}
        >
          <ChatPanel company={company} onOpenApp={handleNavigateApp} />
        </div>

        {/* Right Recessed Workspace Pad (App Rail + Active App Window) */}
        <div
          className={`${
            mobilePane === "workspace" ? "flex" : "hidden md:flex"
          } cf-workspace-pad flex-1 flex-col md:flex-row min-w-0 min-h-0 overflow-hidden rounded-[14px]`}
        >
          {/* Left Vertical Dock / App Rail */}
          <AppRail
            activeApp={activeApp}
            company={company}
            onNavigate={handleNavigateApp}
          />

          {/* Active Application Surface */}
          <main className="flex-1 min-w-0 min-h-0 p-1.5 md:py-2.5 md:pr-2.5 md:pl-0.5 overflow-hidden">
            <div className="h-full w-full overflow-hidden rounded-[12px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
              {activeApp === "home" && (
                <HomeApp company={company} onNavigate={handleNavigateApp} />
              )}
              {activeApp === "inbox" && <MailApp company={company} />}
              {activeApp === "messages" && <MessagesApp company={company} />}
              {activeApp === "tasks" && (
                <TasksApp company={company} onNavigate={handleNavigateApp} />
              )}
              {activeApp === "contacts" && (
                <ContactsApp company={company} onNavigate={handleNavigateApp} />
              )}
              {activeApp === "calendar" && <CalendarApp company={company} />}
              {activeApp === "roadmap" && (
                <RoadmapApp company={company} onNavigate={handleNavigateApp} />
              )}
              {activeApp === "domains" && <DomainsApp company={company} />}
              {activeApp === "wallet" && <WalletApp company={company} />}
              {activeApp === "files" && <FilesApp company={company} />}
              {activeApp === "analytics" && <AnalyticsApp company={company} />}
              {activeApp === "social" && <SocialApp company={company} />}
              {activeApp === "ads" && <AdsApp company={company} />}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
