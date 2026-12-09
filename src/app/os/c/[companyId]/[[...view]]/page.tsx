"use client";

import React, { Suspense } from "react";
import { useParams } from "next/navigation";
import { WorkspaceShell } from "../../../../../components/os/WorkspaceShell";
import { AppViewId, COFOUNDER_APPS } from "../../../../../lib/types";

function resolveAppView(segments?: string[]): AppViewId {
  const joined = (segments || []).join("/");
  if (!joined) return "home";
  const match = (Object.keys(COFOUNDER_APPS) as AppViewId[]).find(
    (id) => COFOUNDER_APPS[id].segment === joined
  );
  return match || "home";
}

function WorkspaceRouteInner() {
  const params = useParams<{ companyId: string; view?: string[] }>();
  const companyId = params?.companyId || "hoverboard";
  const view = resolveAppView(params?.view);

  return <WorkspaceShell companySlug={companyId} initialView={view} />;
}

export default function CompanyWorkspaceRoute() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[var(--cf-canvas)]" />}>
      <WorkspaceRouteInner />
    </Suspense>
  );
}
