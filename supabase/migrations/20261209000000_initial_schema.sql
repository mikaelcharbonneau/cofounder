-- Cofounder phase 1 schema: accounts, companies and one table per workspace app.
--
-- The Next.js server talks to Postgres directly (DATABASE_URL) and checks
-- membership itself before every read or write. Row-level security below is
-- the second line of defence: it keeps the Supabase Data API (publishable key)
-- limited to the companies a signed-in user belongs to.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Accounts
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  name text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(coalesce(new.email, ''), '@', 1)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Companies and members
-- ---------------------------------------------------------------------------

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  name text not null check (char_length(name) between 1 and 120),
  domain text not null default '',
  tagline text not null default '',
  founder_name text not null default '',
  founder_email text not null default '',
  goal_title text not null default '',
  goal_current numeric not null default 0,
  goal_target numeric not null default 0,
  goal_unit text not null default 'customers',
  goal_deadline text not null default '',
  status_summary text not null default '',
  plan text not null default 'Starter' check (plan in ('Starter', 'Scale')),
  -- Money is kept in cents with 4 decimals so per-message agent usage adds up exactly.
  credits_cents numeric(14, 4) not null default 0,
  monthly_budget_cents integer not null default 10000 check (monthly_budget_cents >= 0),
  monthly_spend jsonb not null default '{"agentsCents":0,"toolsCents":0,"hostingCents":0}',
  auto_top_up jsonb not null default '{"enabled":false,"thresholdCents":1000,"amountCents":2500}',
  metrics jsonb not null default '{}',
  is_demo boolean not null default false,
  agent_run_started_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.company_members (
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

create index company_members_user_idx on public.company_members (user_id);

create or replace function public.is_company_member(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.company_members m
    where m.company_id = cid and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_company_owner(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.company_members m
    where m.company_id = cid and m.user_id = auth.uid() and m.role = 'owner'
  );
$$;

-- ---------------------------------------------------------------------------
-- Workspace apps. Every row belongs to one company; ids are unique per company.
-- sort_at orders each list the way its app shows it.
-- ---------------------------------------------------------------------------

create table public.mail_threads (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  folder text not null check (folder in ('Inbox', 'Sent', 'Drafts')),
  sender text not null default '',
  sender_email text not null default '',
  sender_badge text,
  subject text not null default '',
  excerpt text not null default '',
  time_label text not null default '',
  unread boolean not null default false,
  starred boolean not null default false,
  messages jsonb not null default '[]',
  attachment jsonb,
  sort_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

create table public.conversations (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  name text not null default '',
  handle_or_phone text not null default '',
  platform text not null check (platform in ('SMS', 'Instagram', 'TikTok')),
  channel text not null check (channel in ('Texts', 'DMs')),
  time_label text not null default '',
  unread boolean not null default false,
  preview text not null default '',
  messages jsonb not null default '[]',
  sort_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

create table public.tasks (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  title text not null,
  status text not null check (status in ('Done', 'In progress', 'Open')),
  category text not null check (category in ('Product', 'Sales', 'Marketing', 'Operations')),
  goal text not null default '',
  owner text not null check (owner in ('Agent task', 'User task', 'Agent requires approval')),
  detail text not null default '',
  proof text,
  badges jsonb,
  updated_label text not null default '',
  linked_app text,
  sort_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

create table public.contacts (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  name text not null,
  category text not null check (category in ('People', 'Companies', 'Pipeline')),
  role_or_location text not null default '',
  email text not null default '',
  phone text,
  stage text not null check (stage in ('New', 'Contacted', 'Replied', 'Qualified', 'Customer')),
  value_cents integer,
  note text not null default '',
  activity jsonb not null default '[]',
  sort_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

create table public.meetings (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  title text not null,
  contact_name text,
  -- Local wall-clock time in the company's time zone, YYYY-MM-DDTHH:mm[:ss].
  starts_at text not null check (starts_at ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}'),
  ends_at text not null check (ends_at ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}'),
  status text not null check (status in ('booked', 'held', 'canceled')),
  meet_url text,
  sort_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

create table public.roadmap_milestones (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  stage text not null check (stage in ('Idea stage', 'Initial stage', 'Identity stage', 'Growth stage')),
  title text not null,
  role_label text not null check (role_label in ('User task', 'Agent task', 'Agent requires approval')),
  status text not null check (status in ('done', 'active', 'pending')),
  app text not null,
  detail text not null default '',
  sort_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

create table public.domains (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  domain text not null,
  status text not null check (status in ('Live', 'DNS Verifying', 'Available')),
  is_primary boolean not null default false,
  ssl text not null check (ssl in ('Active', 'Pending')),
  registrar text not null default '',
  renews_at text not null default '',
  price_per_year_cents integer not null default 0,
  records jsonb not null default '[]',
  sort_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

create table public.files (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  name text not null,
  folder text not null check (folder in ('Company', 'Sales', 'Marketing', 'Engineering')),
  kind text not null check (kind in ('document', 'csv', 'slides', 'video')),
  updated_label text not null default '',
  body text,
  csv_rows jsonb,
  slides jsonb,
  sort_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

create table public.social_posts (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  platform text not null check (platform in ('Instagram', 'TikTok', 'X')),
  handle text not null default '',
  status text not null check (status in ('Published', 'Scheduled', 'Draft', 'Pending approval')),
  date_label text not null default '',
  time_label text,
  text text not null default '',
  image text,
  video boolean,
  views integer,
  engaged integer,
  sort_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

create table public.ad_campaigns (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  name text not null,
  channel text not null check (channel in ('Instagram', 'Google', 'TikTok')),
  status text not null check (status in ('Active', 'Paused')),
  weekly_budget_dollars numeric not null default 0,
  spend_dollars numeric not null default 0,
  impressions integer not null default 0,
  clicks integer not null default 0,
  conversions integer not null default 0,
  cpa_dollars numeric not null default 0,
  daily_conversions jsonb not null default '[]',
  ad_headline text not null default '',
  ad_copy text not null default '',
  sort_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

create table public.sales (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  customer text not null default '',
  item text not null default '',
  amount_cents integer not null default 0,
  time_label text not null default '',
  status text not null check (status in ('Paid', 'Refunded')),
  sort_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

-- ---------------------------------------------------------------------------
-- Agent: chat history, approvals, usage and money movements
-- ---------------------------------------------------------------------------

create table public.chat_turns (
  company_id uuid not null references public.companies (id) on delete cascade,
  id text not null,
  role text not null check (role in ('user', 'assistant')),
  timestamp_label text not null default '',
  text text not null default '',
  explanation text,
  tool_calls jsonb,
  proof_summary text,
  user_id uuid references auth.users (id) on delete set null,
  sort_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  turn_id text,
  kind text not null check (kind in ('send_email', 'publish_social_post', 'launch_ad_campaign', 'register_domain')),
  title text not null,
  description text not null default '',
  app text not null,
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'approved', 'dismissed')),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index approvals_company_idx on public.approvals (company_id, created_at);

create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  model text not null,
  iterations integer not null default 0,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  web_searches integer not null default 0,
  cost_cents numeric(14, 4) not null default 0,
  stop_reason text,
  error text,
  created_at timestamptz not null default now()
);

create index agent_runs_company_idx on public.agent_runs (company_id, created_at);

create table public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('plan_credit', 'top_up_simulated', 'agent_usage')),
  amount_cents numeric(14, 4) not null,
  note text not null default '',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index wallet_transactions_company_idx on public.wallet_transactions (company_id, created_at);

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.companies enable row level security;
alter table public.company_members enable row level security;

create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "companies: members read" on public.companies
  for select to authenticated using (public.is_company_member(id));
create policy "companies: members update" on public.companies
  for update to authenticated using (public.is_company_member(id)) with check (public.is_company_member(id));
create policy "companies: owners delete" on public.companies
  for delete to authenticated using (public.is_company_owner(id));

create policy "members: read own companies" on public.company_members
  for select to authenticated using (public.is_company_member(company_id));
create policy "members: owners manage" on public.company_members
  for all to authenticated using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));

do $$
declare
  t text;
begin
  foreach t in array array[
    'mail_threads', 'conversations', 'tasks', 'contacts', 'meetings',
    'roadmap_milestones', 'domains', 'files', 'social_posts', 'ad_campaigns',
    'sales', 'chat_turns'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "members: full access" on public.%I for all to authenticated '
      'using (public.is_company_member(company_id)) with check (public.is_company_member(company_id))',
      t
    );
    execute format('create index %I on public.%I (company_id, sort_at)', t || '_sort_idx', t);
  end loop;
end;
$$;

-- Approvals, usage and wallet history are written only by the server; members can read them.
alter table public.approvals enable row level security;
alter table public.agent_runs enable row level security;
alter table public.wallet_transactions enable row level security;

create policy "approvals: members read" on public.approvals
  for select to authenticated using (public.is_company_member(company_id));
create policy "agent runs: members read" on public.agent_runs
  for select to authenticated using (public.is_company_member(company_id));
create policy "wallet: members read" on public.wallet_transactions
  for select to authenticated using (public.is_company_member(company_id));

-- Policy helpers run for signed-in users only; the sign-up trigger runs for no API role.
revoke execute on function public.is_company_member(uuid) from public, anon;
revoke execute on function public.is_company_owner(uuid) from public, anon;
grant execute on function public.is_company_member(uuid) to authenticated, service_role;
grant execute on function public.is_company_owner(uuid) to authenticated, service_role;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Credits, spend, metrics and the agent lease are owned by the server: through
-- the Data API, members may edit only the descriptive company fields.
revoke update on public.companies from anon, authenticated;
grant update (
  name, domain, tagline, founder_name, founder_email, goal_title, goal_current, goal_target,
  goal_unit, goal_deadline, status_summary, plan, monthly_budget_cents, auto_top_up, updated_at
) on public.companies to authenticated;
