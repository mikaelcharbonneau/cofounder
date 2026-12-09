"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCofounderStore } from "../../lib/store";

export default function OsIndexPage() {
  const router = useRouter();
  const { hydrated, user, activeCompany } = useCofounderStore();

  useEffect(() => {
    if (!hydrated) return;
    if (!user) {
      router.replace("/os/login?next=%2F");
    } else {
      router.replace(`/os/c/${activeCompany.slug}`);
    }
  }, [hydrated, user, activeCompany.slug, router]);

  return <div className="min-h-dvh bg-[var(--cf-surface)]" />;
}
