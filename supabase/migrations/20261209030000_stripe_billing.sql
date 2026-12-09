-- Phase 3: real billing with Stripe.
--
-- One Stripe customer per company. A company's plan is a Stripe subscription
-- (Starter or Scale); each paid plan invoice adds the plan's included credit,
-- and top-ups (Checkout, or auto-recharge on the saved card) add what was paid.
-- Every credit from Stripe is recorded once in wallet_transactions under the
-- Stripe object that paid for it (stripe_ref), so webhook retries and the
-- browser's return from Checkout can both fulfil the same payment safely.

create table public.billing_accounts (
  company_id uuid primary key references public.companies (id) on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  -- 'none' until the first plan checkout is paid, then Stripe's subscription status.
  subscription_status text not null default 'none',
  subscription_price_id text,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  -- The open plan checkout, expired when a new one starts so a company can't pay twice.
  pending_checkout_session_id text,
  -- Saved card for auto-recharge.
  payment_method_id text,
  card_brand text,
  card_last4 text,
  auto_top_up_started_at timestamptz,
  auto_top_up_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.billing_accounts enable row level security;
create policy "billing: members read" on public.billing_accounts
  for select to authenticated using (private.is_company_member(company_id));

-- Ledger: real top-ups and auto-recharges, keyed by the Stripe object that paid.
alter table public.wallet_transactions drop constraint wallet_transactions_kind_check;
alter table public.wallet_transactions add constraint wallet_transactions_kind_check
  check (kind in ('plan_credit', 'top_up', 'auto_top_up', 'top_up_simulated', 'agent_usage'));
alter table public.wallet_transactions add column stripe_ref text unique;

-- The plan now follows the Stripe subscription, so members can no longer set
-- it through the Data API (the app's own API changes it through Stripe).
revoke update (plan) on public.companies from authenticated;
