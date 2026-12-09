-- Move the row-level-security helpers out of the API schema so they can't be
-- called as RPC endpoints (Supabase security advisor 0029). Policies refer to
-- functions by id, so they keep working after the move.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

alter function public.is_company_member(uuid) set schema private;
alter function public.is_company_owner(uuid) set schema private;
