-- Phase 2: real email. Each company gets a mailbox on the app's mail domain;
-- outgoing mail is sent through the provider (Resend) and incoming mail
-- arrives by webhook. These tables are written only by the server; members can
-- read their own companies' rows through the Data API.

create table public.mailboxes (
  address text primary key check (address = lower(address) and address ~ '^[a-z0-9._-]+@[a-z0-9.-]+$'),
  company_id uuid not null references public.companies (id) on delete cascade,
  is_primary boolean not null default true,
  -- The members' time zone, last seen when they sent mail; labels received mail.
  time_zone text,
  created_at timestamptz not null default now()
);

create unique index mailboxes_primary_idx on public.mailboxes (company_id) where is_primary;

-- One row per message handed to the provider. The thread keeps the message
-- itself; this row keeps the provider's id and the delivery state.
create table public.outbound_emails (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  thread_id text not null,
  message_id text not null,
  approval_id uuid references public.approvals (id) on delete set null,
  provider text not null default 'resend',
  provider_id text unique,
  -- Replies to this message come back to <mailbox>+<reply_token>@<domain>.
  reply_token text not null unique,
  from_address text not null,
  to_address text not null,
  subject text not null default '',
  status text not null default 'sending'
    check (status in ('sending', 'sent', 'delivered', 'delayed', 'bounced', 'complained', 'failed')),
  error text,
  -- Bumped after a definite refusal, so a retry gets a fresh idempotency key.
  attempts integer not null default 1,
  sent_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, thread_id, message_id)
);

create index outbound_emails_company_idx on public.outbound_emails (company_id, created_at);

-- One row per received email, so webhook retries never add a message twice.
create table public.inbound_emails (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  provider text not null default 'resend',
  provider_id text not null unique,
  thread_id text not null,
  message_id text not null,
  -- The RFC 5322 Message-ID, used to thread replies both ways.
  rfc_message_id text,
  from_address text not null,
  to_address text not null,
  subject text not null default '',
  created_at timestamptz not null default now()
);

create index inbound_emails_company_idx on public.inbound_emails (company_id, created_at);
create index inbound_emails_rfc_idx on public.inbound_emails (company_id, rfc_message_id);

alter table public.mailboxes enable row level security;
alter table public.outbound_emails enable row level security;
alter table public.inbound_emails enable row level security;

create policy "mailboxes: members read" on public.mailboxes
  for select to authenticated using (private.is_company_member(company_id));
create policy "outbound mail: members read" on public.outbound_emails
  for select to authenticated using (private.is_company_member(company_id));
create policy "inbound mail: members read" on public.inbound_emails
  for select to authenticated using (private.is_company_member(company_id));
