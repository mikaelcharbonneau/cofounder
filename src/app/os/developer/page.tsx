"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCofounderStore } from "../../../lib/store";
import { DeveloperView } from "../../../components/os/developer/DeveloperView";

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
      <main className="min-h-dvh bg-[var(--cf-surface)]">
        <span className="sr-only">Loading…</span>
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[var(--cf-surface)] px-4 text-[var(--cf-text)]">
        <div className="cf-card w-full max-w-md rounded-[16px] p-6 text-center">
          <h1 className="text-[17px] font-semibold">Couldn’t load your workspace</h1>
          <p role="alert" className="mt-1 text-[13.5px] text-[var(--cf-text-70)]">
            {loadError}
          </p>
          <button
            type="button"
            onClick={() => void reload()}
            className="cf-primary-pill mt-4 inline-flex h-10 items-center rounded-full px-5 text-[13.5px] font-medium text-white"
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  if (!activeCompany) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[var(--cf-surface)] px-4 text-[var(--cf-text)]">
        <div className="cf-card w-full max-w-md rounded-[16px] p-6 text-center">
          <h1 className="text-[17px] font-semibold">No company yet</h1>
          <p className="mt-1 text-[13.5px] text-[var(--cf-text-70)]">
            MCP and API access is set up per company. Start one first.
          </p>
          <button
            type="button"
            onClick={() => router.push("/os/onboarding")}
            className="cf-primary-pill mt-4 inline-flex h-10 items-center rounded-full px-5 text-[13.5px] font-medium text-white"
          >
            Start a company
          </button>
        </div>
      </main>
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
