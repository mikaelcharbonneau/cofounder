"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  ChevronDown,
  Code2,
  LogOut,
  Moon,
  Plus,
  RotateCcw,
  Sun,
  Terminal,
  MessageCircle,
  LayoutGrid,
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
import { toast } from "sonner";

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
    user,
    companies,
    activeCompany,
    selectCompany,
    signOut,
    resetDemoData,
  } = useCofounderStore();
  const { theme, toggleTheme } = useTheme();

  const [activeApp, setActiveApp] = useState<AppViewId>(initialView);
  const [companyMenuOpen, setCompanyMenuOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"workspace" | "chat">("workspace");

  useEffect(() => {
    setActiveApp(initialView);
  }, [initialView]);

  useEffect(() => {
    if (hydrated && companySlug) {
      selectCompany(companySlug);
    }
  }, [hydrated, companySlug, selectCompany]);

  const company =
    companies.find((c) => c.slug === companySlug || c.id === companySlug) ||
    activeCompany;

  const handleNavigateApp = (nextApp: AppViewId) => {
    setActiveApp(nextApp);
    setMobilePane("workspace");
    const seg = COFOUNDER_APPS[nextApp].segment;
    const targetPath = seg
      ? `/os/c/${company.slug}/${seg}`
      : `/os/c/${company.slug}`;
    window.history.replaceState(null, "", targetPath);
  };

  if (!hydrated) {
    return <div className="min-h-dvh bg-[var(--cf-canvas)]" />;
  }

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[var(--cf-canvas)] text-[var(--cf-text)]">
      {/* Cofounder OS Top Window Bar */}
      <header className="relative flex h-[38px] shrink-0 items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-canvas)] px-3.5 select-none">
        {/* Left: Company Switcher Dropdown */}
        <div className="relative flex items-center gap-2.5">
          <div className="hidden sm:flex items-center gap-1.5 mr-1" aria-hidden="true">
            <span className="size-[11px] rounded-full bg-[#ff5f57] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.12)]" />
            <span className="size-[11px] rounded-full bg-[#febc2e] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.12)]" />
            <span className="size-[11px] rounded-full bg-[#28c840] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.12)]" />
          </div>

          <button
            type="button"
            onClick={() => setCompanyMenuOpen((v) => !v)}
            className="cf-glass-btn inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] font-medium"
          >
            <span className="flex size-4 items-center justify-center rounded-[4px] bg-[#202020] text-[9.5px] font-bold text-white dark:bg-white dark:text-[#202020]">
              {company.name[0]}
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
                    <span className="rounded-full bg-[#2e9a4a]/15 px-2 py-0.5 text-[10px] font-medium text-[#2e9a4a]">
                      Live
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

        {/* Right: MCP / Developer, Theme, Reset & Account */}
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
            onClick={() => {
              resetDemoData();
              toast.success("Reset workspace to initial seeded state");
            }}
            className="cf-glass-btn flex size-7 items-center justify-center rounded-[7px]"
            title="Reset demo state"
          >
            <RotateCcw className="size-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              signOut();
              router.push("/os/login");
            }}
            className="cf-glass-btn inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-[11.5px] font-medium"
            title={user ? `Signed in as ${user.email} — Click to open Login screen` : "Sign in"}
          >
            <LogOut className="size-3.5 text-[var(--cf-text-70)]" />
            <span className="hidden sm:inline">{user ? "Sign out" : "Sign in"}</span>
          </button>
        </div>
      </header>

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
