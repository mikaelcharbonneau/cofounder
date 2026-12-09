/**
 * Mail settings from the environment.
 *
 * Mail is "connected" when RESEND_API_KEY and MAIL_DOMAIN are both set. Each
 * company then gets <slug>@MAIL_DOMAIN; the domain must be verified in Resend
 * for sending (SPF/DKIM) and point its MX record at Resend for receiving.
 * Without them, sends are recorded in the app and labelled simulated.
 */

export interface MailConfig {
  apiKey: string;
  domain: string;
  apiBase: string;
  /** Resend webhook signing secret (whsec_...). Needed to accept webhooks. */
  webhookSecret: string | null;
  /** Most emails one company may send in 24 hours. */
  dailyLimit: number;
}

export function mailConfig(env: Record<string, string | undefined> = process.env): MailConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const domain = env.MAIL_DOMAIN?.trim().toLowerCase().replace(/^@/, "");
  if (!apiKey || !domain) return null;
  const limit = Number(env.MAIL_DAILY_LIMIT ?? 100);
  return {
    apiKey,
    domain,
    apiBase: (env.RESEND_API_BASE?.trim() || "https://api.resend.com").replace(/\/+$/, ""),
    webhookSecret: env.RESEND_WEBHOOK_SECRET?.trim() || null,
    dailyLimit: Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 100,
  };
}

export function isMailConnected(env: Record<string, string | undefined> = process.env) {
  return mailConfig(env) !== null;
}
