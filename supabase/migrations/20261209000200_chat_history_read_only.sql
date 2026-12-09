-- Chat history is written only by the server (the agent reads it back as
-- context), so through the Data API members may read it but not write it.
-- Restrictive policies are ANDed with the members' policy, so they veto
-- writes without dropping anything.
create policy "chat: no member inserts" on public.chat_turns
  as restrictive for insert to authenticated with check (false);
create policy "chat: no member updates" on public.chat_turns
  as restrictive for update to authenticated using (false);
create policy "chat: no member deletes" on public.chat_turns
  as restrictive for delete to authenticated using (false);
