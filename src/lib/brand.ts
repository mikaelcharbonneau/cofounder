/**
 * The product's name, in one place. "Company OS" is a placeholder until the real
 * name is chosen: change it here and every screen, email subject and server
 * description follows.
 */
export const BRAND = {
  name: "Company OS",
  /** Lower-case id for machine-readable names (MCP server name, config keys). */
  id: "company-os",
  description:
    "An AI agent that runs your company's day-to-day work: Mail, Messages, Tasks, Contacts, Calendar, Wallet, Files, Analytics, Social, Ads and Domains.",
  /**
   * Your own privacy policy and terms. The sign-in page shows the "By continuing
   * you agree…" line only once both are set.
   */
  privacyUrl: null as string | null,
  termsUrl: null as string | null,
} as const;
