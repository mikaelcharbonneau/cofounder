import { Suspense } from "react";
import { CofounderProvider } from "../../lib/store";

/**
 * Everything under /os shares one store: the signed-in user and their companies,
 * loaded from /api/workspace. The store reads the current path, so it sits inside
 * a Suspense boundary for routes with dynamic segments.
 */
export default function OsLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[var(--cf-canvas)]" />}>
      <CofounderProvider>{children}</CofounderProvider>
    </Suspense>
  );
}
