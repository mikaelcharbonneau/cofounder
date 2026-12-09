-- Phase 4: access for a founder's own agents (Claude, ChatGPT, Codex, Cursor)
-- through the REST API and the MCP server.
--
-- Two kinds of credentials reach a company from outside the dashboard:
--   * API keys a member creates in the Developer page (pasted into Claude Code,
--     Codex, Cursor or a script), and
--   * OAuth grants a member approves when a connector such as Claude.ai or
--     ChatGPT signs in, which issue short-lived access tokens and rotating
--     refresh tokens.
-- Both belong to one company, act as the member who made them (membership is
-- checked again on every request), and carry scopes: "read" or "read write".
-- Only SHA-256 hashes of secrets are stored. All of these tables are written by
-- the server alone; through the Data API members can at most read their
-- company's keys, grants and request log.

-- ---------------------------------------------------------------------------
-- API keys
-- ---------------------------------------------------------------------------

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  -- The first characters of the key, shown so people can tell keys apart.
  prefix text not null,
  token_hash text not null unique,
  scopes text[] not null check (scopes <@ array['read', 'write']::text[] and cardinality(scopes) > 0),
  -- Time zone of the browser that made the key; labels records the agent writes.
  time_zone text not null default 'UTC',
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index api_keys_company_idx on public.api_keys (company_id, created_at desc);

-- ---------------------------------------------------------------------------
-- OAuth 2.1 for remote MCP connectors
-- ---------------------------------------------------------------------------

-- Clients registered with Dynamic Client Registration (RFC 7591), or a cached
-- Client ID Metadata Document whose client_id is its own https URL.
create table public.oauth_clients (
  client_id text primary key,
  kind text not null check (kind in ('dynamic', 'metadata_document')),
  client_name text not null default '',
  client_uri text,
  logo_uri text,
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 20),
  token_endpoint_auth_method text not null default 'none'
    check (token_endpoint_auth_method in ('none', 'client_secret_post', 'client_secret_basic')),
  client_secret_hash text,
  metadata jsonb not null default '{}',
  fetched_at timestamptz,
  created_at timestamptz not null default now()
);

-- One authorization: a member let a client act on one company.
create table public.oauth_grants (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.oauth_clients (client_id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  scopes text[] not null check (scopes <@ array['read', 'write']::text[] and cardinality(scopes) > 0),
  -- The MCP server or API the tokens are for (RFC 8707 resource indicator).
  resource text not null,
  time_zone text not null default 'UTC',
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index oauth_grants_company_idx on public.oauth_grants (company_id, created_at desc);

-- Authorization codes live for a few minutes and can be redeemed once.
create table public.oauth_codes (
  code_hash text primary key,
  grant_id uuid not null references public.oauth_grants (id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- Access tokens (an hour) and refresh tokens (rotated on every use).
create table public.oauth_tokens (
  token_hash text primary key,
  grant_id uuid not null references public.oauth_grants (id) on delete cascade,
  kind text not null check (kind in ('access', 'refresh')),
  expires_at timestamptz not null,
  -- Set when a refresh token is exchanged; presenting it again revokes the grant.
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index oauth_tokens_grant_idx on public.oauth_tokens (grant_id);
create index oauth_tokens_expiry_idx on public.oauth_tokens (expires_at);

-- ---------------------------------------------------------------------------
-- Request log: what outside agents did, for the Developer page and rate limits
-- ---------------------------------------------------------------------------

create table public.api_requests (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies (id) on delete cascade,
  api_key_id uuid references public.api_keys (id) on delete set null,
  grant_id uuid references public.oauth_grants (id) on delete set null,
  -- "mcp" or "rest"
  surface text not null check (surface in ('mcp', 'rest')),
  -- Tool or endpoint, such as "draft_email" or "GET /api/v1/tasks".
  operation text not null,
  status integer not null,
  ok boolean not null,
  duration_ms integer not null default 0,
  error text,
  client_name text,
  created_at timestamptz not null default now()
);

create index api_requests_company_idx on public.api_requests (company_id, created_at desc);
create index api_requests_key_idx on public.api_requests (api_key_id, created_at desc) where api_key_id is not null;
create index api_requests_grant_idx on public.api_requests (grant_id, created_at desc) where grant_id is not null;

-- ---------------------------------------------------------------------------
-- Row-level security: server-written, member-readable (secrets are hashes)
-- ---------------------------------------------------------------------------

alter table public.api_keys enable row level security;
alter table public.oauth_clients enable row level security;
alter table public.oauth_grants enable row level security;
alter table public.oauth_codes enable row level security;
alter table public.oauth_tokens enable row level security;
alter table public.api_requests enable row level security;

create policy "api keys: members read" on public.api_keys
  for select to authenticated using (private.is_company_member(company_id));
create policy "oauth grants: members read" on public.oauth_grants
  for select to authenticated using (private.is_company_member(company_id));
create policy "api requests: members read" on public.api_requests
  for select to authenticated using (private.is_company_member(company_id));
-- oauth_clients, oauth_codes and oauth_tokens have no policies: no API role can
-- read or write them.

-- Hashes are no use to a browser either; keep them server-side.
revoke select on public.api_keys from anon, authenticated;
grant select (id, company_id, created_by, name, prefix, scopes, time_zone, last_used_at, expires_at, revoked_at, created_at)
  on public.api_keys to authenticated;
revoke insert, update, delete on public.api_keys, public.oauth_grants, public.api_requests from anon, authenticated;
revoke all on public.oauth_clients, public.oauth_codes, public.oauth_tokens from anon, authenticated;
