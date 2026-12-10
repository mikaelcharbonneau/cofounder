"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCofounderStore } from "../../../lib/store";
import { DeveloperTopBar, DeveloperView } from "../../../components/os/developer/DeveloperView";
import { Card, btn } from "../../../components/os/ui";

export default function DeveloperPage() {
  const router = useRouter();
  const { hydrated, loadError, user, companies, activeCompany, reload, selectCompany } = useCofounderStore();

  useEffect(() => {
    // The proxy normally catches this; it covers a session that ended while the page was open.
    if (hydrated && !loadError && !user) {
      router.replace(`/os/login?next=${encodeURIComponent("/os/developer")}`);
    }
  }, [hydrated, loadError, user, router]);

  if (!hydrated || (!user && !loadError)) {
    return (
      <div className="min-h-dvh bg-[var(--cf-canvas)]">
        <DeveloperTopBar />
        <main>
          <span className="sr-only">Loading…</span>
        </main>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--cf-canvas)] text-[var(--cf-text)]">
        <DeveloperTopBar />
        <main className="flex flex-1 items-center justify-center px-4 py-10">
          <Card className="flex w-full max-w-md flex-col items-center p-6 text-center">
            <h1 className="m-0 text-[18px] font-semibold">Couldn’t load your workspace</h1>
            <p role="alert" className="m-0 mt-1 text-[13.5px] text-[var(--cf-text-70)]">
              {loadError}
            </p>
            <button type="button" onClick={() => void reload()} className={`${btn.primary} mt-4`}>
              Try again
            </button>
          </Card>
        </main>
      </div>
    );
  }

  if (!activeCompany) {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--cf-canvas)] text-[var(--cf-text)]">
        <DeveloperTopBar />
        <main className="flex flex-1 items-center justify-center px-4 py-10">
          <Card className="flex w-full max-w-md flex-col items-center p-6 text-center">
            <h1 className="m-0 text-[18px] font-semibold">No company yet</h1>
            <p className="m-0 mt-1 text-[13.5px] text-[var(--cf-text-70)]">
              MCP and API access is set up per company. Start one first.
            </p>
            <button type="button" onClick={() => router.push("/os/onboarding")} className={`${btn.primary} mt-4`}>
              Start a company
            </button>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <DeveloperView
      key={activeCompany.id}
      company={activeCompany}
      companies={companies}
      onSelectCompany={(id) => selectCompany(id)}
    />
  );
}
