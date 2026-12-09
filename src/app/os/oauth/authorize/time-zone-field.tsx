"use client";

import { useEffect, useRef } from "react";

/** A hidden field with the browser's time zone, so records the connected app writes get local times. */
export function TimeZoneField() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (ref.current && zone) ref.current.value = zone;
    } catch {
      // Keep UTC.
    }
  }, []);
  return <input ref={ref} type="hidden" name="time_zone" defaultValue="UTC" />;
}
