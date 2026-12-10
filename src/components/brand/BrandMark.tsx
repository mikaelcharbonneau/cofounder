import { BRAND } from "../../lib/brand";

/** The placeholder logo: an ink tile with a ring. Swap it with the real mark once the name is chosen. */
export function BrandMark({ size = 26, className = "" }: { size?: number; className?: string }) {
  const ring = Math.round(size * 0.42);
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center bg-[var(--cf-ink)] ${className}`}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.3) }}
    >
      <span
        className="box-border rounded-full border-[var(--cf-on-ink)]"
        style={{ width: ring, height: ring, borderWidth: Math.max(2, Math.round(size / 10.5)) }}
      />
    </span>
  );
}

/** Mark plus name, for headers and the sign-in page. */
export function BrandWordmark({ size = 26, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <BrandMark size={size} />
      <span className="font-display text-[16px] font-semibold text-[var(--cf-text)]">{BRAND.name}</span>
    </span>
  );
}
