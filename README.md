# Cofounder

A workspace where an AI agent runs a small company alongside its founder: Mail,
Messages, Tasks, Contacts, Calendar, Roadmap, Domains, Wallet, Files, Analytics,
Social and Ads, with a chat on the left that works across all of them.

> **Before any public deploy:** give the product its own name and logo. The UI
> still mirrors cofounder.co's look and naming.

## What's real in phase 1

| Area | Status |
| --- | --- |
| Sign-in | Supabase Auth: email one-time code or magic link, Google / Apple / GitHub (each must be enabled in Supabase) |
| Data | Postgres (Supabase). Every app's records are saved per company; edits sync as small patches |
| Agent | Claude via the Anthropic API (`claude-opus-5-5` by default) with tools for every app, web search, and approval cards for anything that would leave the workspace |
| Email | **Real** once Resend is configured (see below): each company gets `<slug>@MAIL_DOMAIN`, approved emails and Mail app sends go out through Resend, and replies arrive by webhook into the right thread. Without it, sends are recorded and labelled simulated. The demo company never sends real mail |
| Posting, ads, buying domains | **Simulated.** Approving marks the item done and says so; nothing leaves the app yet |
| Money | **Simulated.** Plans grant their included credit ($12 Starter, $120 Scale); top-ups add credit without charging a card. Agent usage is metered at real token prices and deducted (phase 3 adds Stripe) |

## How it fits together

- `src/app/api/**`: route handlers. Each one checks the signed-in user, then
  their membership of the company, before touching data.
- `src/server/**`: data layer (`postgres.js`, direct connection through the
  Supabase transaction pooler), approvals, and the agent loop in
  `src/server/agent/` (Messages API tool loop with prompt caching, server-side
  fallback and a per-company run lock; the monthly budget is checked before a
  run, and credit before and during it).
- `src/lib/store.tsx`: browser store. Loads `/api/workspace`, applies edits
  optimistically and saves the changed records in order.
- `supabase/migrations/`: schema. Row-level security limits the Supabase Data
  API to a member's own companies, as a second line of defence; credits, spend,
  approvals, usage and chat history can only be written by the server.
- `src/proxy.ts`: refreshes the Supabase session and sends signed-out visitors
  to `/os/login`.

## Run it locally

Requirements: Node 22+, and Postgres 15+ or a Supabase project.

```bash
npm install
cp .env.example .env.local   # then fill it in
npm run dev
```

Against a plain local Postgres instead of Supabase, load the stand-in for
Supabase's `auth` schema first, then the migrations, and use dev sign-in:

```bash
createdb cofounder_dev
psql -d cofounder_dev -f scripts/test/supabase-shim.sql
for f in supabase/migrations/*.sql; do psql -d cofounder_dev -f "$f"; done
# .env.local: DATABASE_URL=postgres://localhost/cofounder_dev
#             NEXT_PUBLIC_COFOUNDER_DEV_AUTH=1
```

To try the agent without an Anthropic key, run the mock API and point the app
at it: `npm run mock:anthropic`, then start the app with
`ANTHROPIC_API_KEY=test ANTHROPIC_BASE_URL=http://127.0.0.1:4010`.

## Email

Mail goes through [Resend](https://resend.com). To turn it on:

1. In Resend, add a domain for the app's mail (for example `mail.yourapp.com`),
   add the DNS records it shows for sending (SPF, DKIM), and enable receiving,
   which adds an MX record. Every address on that domain is then received.
2. Create an API key with sending access and a webhook to
   `https://<your-app>/api/mail/webhooks/resend` for `email.received`,
   `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`,
   `email.complained` and `email.failed`.
3. Set `RESEND_API_KEY` and `MAIL_DOMAIN` (see `.env.example`). Installing
   Resend from the Vercel Marketplace sets `RESEND_API_KEY` for you. The
   webhook's signing secret is read from Resend with the API key and cached;
   set `RESEND_WEBHOOK_SECRET` only if you prefer to pin it.

How it works (`src/server/mail/`):

- Sending (`send.ts`) reserves the message, calls Resend with an idempotency
  key, then records the result, so a retry after a timeout never sends twice
  and no database lock is held during the call. A refusal marks the message
  failed and keeps the approval pending, so it can be approved again.
- Replies come back through a per-message `Reply-To` (`<slug>+<token>@domain`),
  or else `In-Reply-To`/`References`, or else the same sender and subject.
  Outgoing replies carry `In-Reply-To` so they thread in the recipient's app.
- Delivery events update each message's status (sent, delivered, bounced…);
  events arriving out of order never move a status back.
- Browser edits to a thread are merged with what the server wrote meanwhile
  (`merge.ts`), so a stale copy can't drop a received message.
- At most `MAIL_DAILY_LIMIT` (default 100) emails per company per 24 hours.

## Tests

```bash
npm test            # everything (needs Postgres at 127.0.0.1:54329, or set TEST_PG_URL)
npm run test:unit   # no database needed
npm run test:db     # schema, data layer, approvals, row-level security
npm run test:agent  # agent loop against the mock Anthropic API
```

Each database test file creates and drops its own `cofounder_test_*` database.

## Deploy on Vercel

1. Import the repository in Vercel (framework: Next.js).
2. Add the environment variables from `.env.example` (Production and Preview).
   `DATABASE_URL` is a secret: paste it only into Vercel, never into code or
   chat.
3. Connect the agent to Claude without an API key, using Workload Identity
   Federation. In Claude Console › Workload identity › Connect workload, pick
   Custom OIDC and enter:
   - Issuer URL `https://oidc.vercel.com/<team-slug>` (JWKS: discovery). This is
     Vercel's "Team" issuer mode, the default under Project › Settings ›
     Security › Secure backend access with OIDC federation.
   - Maximum token lifetime 2 hours (Vercel function tokens live 2 hours).
   - Rule: audience `https://api.anthropic.com`, subject prefix
     `owner:<team-slug>:project:<project-name>:environment:*`, and claims
     `owner_id` = your team ID and `project_id` = your project ID, so only this
     project's deployments match. Scope `workspace:developer`.
   Then set `ANTHROPIC_FEDERATION_RULE_ID` (`fdrl_...`),
   `ANTHROPIC_ORGANIZATION_ID` and `ANTHROPIC_SERVICE_ACCOUNT_ID` (`svac_...`)
   in Vercel and redeploy. Leave `ANTHROPIC_API_KEY` unset there: a key wins
   over federation. The function asks Vercel (`@vercel/oidc`) for an OIDC
   token addressed to `https://api.anthropic.com` and exchanges it for a
   short-lived Claude token that the SDK caches and renews.
4. In Supabase › Authentication › URL Configuration, set the Site URL to your
   Vercel domain and add `https://<your-domain>/os/auth/callback` (and your
   preview domains) to the redirect URLs.
5. For the 6-digit email code, include `{{ .Token }}` in Supabase's "Magic Link"
   email template. Without it, people sign in with the link instead.
6. Apply `supabase/migrations/` to the project (already done for the current
   project).

## Roadmap

Phase 2: real mail (done), files, calendar and texts. Phase 3: Stripe billing and
payouts. Phase 4: API keys, REST and MCP access for your own agents, Settings.
Phase 5: domains, social, ads and analytics integrations, routines.
