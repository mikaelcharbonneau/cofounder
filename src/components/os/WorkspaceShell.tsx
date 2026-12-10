"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LayoutGrid, Menu, Sparkles, TriangleAlert } from "lucide-react";
import { AppViewId, COFOUNDER_APPS } from "../../lib/types";
import { useCofounderStore } from "../../lib/store";
import { BrandMark } from "../brand/BrandMark";
import { btn } from "./ui";
import { ChatPanel } from "./ChatPanel";
import { Sidebar } from "./Sidebar";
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
      <div className="cf-card w-full max-w-md rounded-[14px] p-6 text-center sm:p-8">
        <div className="mb-4 flex justify-center">
          <BrandMark size={36} />
        </div>
        <h1 className="m-0 text-[18px] font-semibold">{title}</h1>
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

  const [activeApp, setActiveApp] = useState<AppViewId>(initialView);
  const [mobilePane, setMobilePane] = useState<"workspace" | "chat">("workspace");
  const [signingOut, setSigningOut] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const drawerId = useId();
  const drawerRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerWasOpen = useRef(false);

  // Follow the URL when it changes (back/forward, links), without an extra effect pass.
  const [viewFromUrl, setViewFromUrl] = useState<AppViewId>(initialView);
  if (viewFromUrl !== initialView) {
    setViewFromUrl(initialView);
    setActiveApp(initialView);
  }

  // Close the drawer after switching to another company from it.
  const [slugShown, setSlugShown] = useState(companySlug);
  if (slugShown !== companySlug) {
    setSlugShown(companySlug);
    setSidebarOpen(false);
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

  // The drawer takes focus when it opens and gives it back to the menu button when it closes.
  useEffect(() => {
    if (sidebarOpen) drawerRef.current?.focus();
    else if (drawerWasOpen.current) menuButtonRef.current?.focus();
    drawerWasOpen.current = sidebarOpen;
  }, [sidebarOpen]);

  // The drawer only exists below the lg breakpoint: close it if the window grows past it.
  useEffect(() => {
    if (!sidebarOpen) return;
    const wide = window.matchMedia("(min-width: 64rem)");
    const onChange = () => {
      if (wide.matches) setSidebarOpen(false);
    };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, [sidebarOpen]);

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
        <button type="button" onClick={() => void reload()} className={`${btn.primary} mt-5`}>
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
        <button type="button" onClick={() => router.push("/os")} className={`${btn.primary} mt-5`}>
          Back to your companies
        </button>
      </CenteredMessage>
    );
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--cf-canvas)] text-[var(--cf-text)]">
      {/* Sidebar (lg and up) */}
      <div className="relative z-30 hidden w-[240px] shrink-0 lg:flex">
        <Sidebar
          activeApp={activeApp}
          company={company}
          onNavigate={handleNavigateApp}
          onSignOut={handleSignOut}
          signingOut={signingOut}
        />
      </div>

      <div inert={sidebarOpen || undefined} className="flex min-w-0 flex-1 flex-col">
        {/* Slim top bar below lg: opens the sidebar as a drawer */}
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-[var(--cf-border)] bg-[var(--cf-sidebar)] px-2 lg:hidden">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
            aria-expanded={sidebarOpen}
            aria-controls={drawerId}
            className="cf-ghost-btn flex size-10 shrink-0 items-center justify-center rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]"
          >
            <Menu className="size-5" aria-hidden="true" />
          </button>
          <span
            aria-hidden="true"
            className="flex size-7 shrink-0 items-center justify-center rounded-[7px] bg-[var(--cf-accent)] text-[13px] font-semibold text-[var(--cf-on-accent)]"
          >
            {company.name.charAt(0).toUpperCase() || "?"}
          </span>
          <span className="font-display min-w-0 flex-1 truncate text-[15px] font-semibold">{company.name}</span>

          {/* Swap the app for the agent panel on small screens */}
          <button
            type="button"
            onClick={() => setMobilePane((p) => (p === "workspace" ? "chat" : "workspace"))}
            className="cf-secondary-pill inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] md:hidden"
          >
            {mobilePane === "workspace" ? (
              <>
                <Sparkles className="size-4 text-[var(--cf-accent-text)]" aria-hidden="true" />
                <span>Agent</span>
              </>
            ) : (
              <>
                <LayoutGrid className="size-4 text-[var(--cf-text-70)]" aria-hidden="true" />
                <span>Apps</span>
              </>
            )}
          </button>
        </header>

        <div className="flex min-h-0 flex-1">
          {/* The active app */}
          <div
            className={`${
              mobilePane === "workspace" ? "flex" : "hidden md:flex"
            } min-w-0 flex-1 flex-col bg-[var(--cf-canvas)]`}
          >
            {agent && !agent.configured && (
              <div
                role="status"
                className="flex shrink-0 items-start gap-2 border-b border-[var(--cf-amber-border)] bg-[var(--cf-amber-soft)] px-4 py-2 text-[12.5px] leading-snug text-[var(--cf-amber-text)] md:px-6"
              >
                <TriangleAlert className="mt-px size-4 shrink-0" aria-hidden="true" />
                <span>
                  The agent is offline until the server is connected to Claude (Workload Identity Federation or{" "}
                  <code className="font-mono-cf">ANTHROPIC_API_KEY</code>). Your apps still work and save.
                </span>
              </div>
            )}

            <main className="relative min-h-0 flex-1 overflow-hidden">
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
            </main>
          </div>

          {/* The agent panel */}
          <div
            className={`${
              mobilePane === "chat" ? "flex" : "hidden"
            } min-h-0 w-full min-w-0 shrink-0 bg-[var(--cf-raised)] md:flex md:w-[340px] md:border-l md:border-[var(--cf-border)] xl:w-[380px]`}
          >
            <ChatPanel company={company} onOpenApp={handleNavigateApp} />
          </div>
        </div>
      </div>

      {/* Sidebar as an overlay drawer (below lg) */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          onKeyDown={(e) => {
            if (e.key === "Escape") setSidebarOpen(false);
          }}
        >
          <div
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
            className="absolute inset-0 bg-[var(--cf-canvas)]/70 backdrop-blur-[2px]"
          />
          <div
            id={drawerId}
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            tabIndex={-1}
            className="absolute inset-y-0 left-0 flex w-[min(280px,86vw)] shadow-[var(--cf-shadow-panel)] focus:outline-none"
          >
            <Sidebar
              activeApp={activeApp}
              company={company}
              onNavigate={(app) => {
                handleNavigateApp(app);
                setSidebarOpen(false);
              }}
              onSignOut={handleSignOut}
              signingOut={signingOut}
              onClose={() => setSidebarOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
