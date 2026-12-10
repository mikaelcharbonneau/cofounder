"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useCofounderStore } from "../../lib/store";
import { BrandMark } from "../../components/brand/BrandMark";
import { btn } from "../../components/os/ui";

export default function OsIndexPage() {
  const router = useRouter();
  const { hydrated, loadError, user, companies, activeCompany, reload, signOut } = useCofounderStore();
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!hydrated || loadError) return;
    if (!user) router.replace("/os/login");
    else if (companies.length === 0 || !activeCompany) router.replace("/os/onboarding");
    else router.replace(`/os/c/${activeCompany.slug}`);
  }, [hydrated, loadError, user, companies.length, activeCompany, router]);

  if (hydrated && loadError) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[var(--cf-canvas)] px-4 text-[var(--cf-text)]">
        <div className="cf-card w-full max-w-md rounded-[14px] p-6 text-center sm:p-8">
          <div className="mb-4 flex justify-center">
            <BrandMark size={36} />
          </div>
          <h1 className="m-0 text-[18px] font-semibold">Couldn’t load your workspace</h1>
          <p role="alert" className="mt-2 text-[13.5px] leading-relaxed text-[var(--cf-text-70)]">
            {loadError}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={retrying}
              onClick={async () => {
                setRetrying(true);
                await reload();
                setRetrying(false);
              }}
              className={btn.primary}
            >
              {retrying ? "Retrying…" : "Try again"}
            </button>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                // A full page load, so no signed-in state survives in memory.
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                window.location.assign("/os/login");
              }}
              className={btn.secondary}
            >
              Sign out
            </button>
          </div>
        </div>
      </main>
    );
  }

  return <div className="min-h-dvh bg-[var(--cf-canvas)]" />;
}
