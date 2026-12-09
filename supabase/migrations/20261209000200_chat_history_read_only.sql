-- Chat history is written only by the server (the agent reads it back as
-- context), so through the Data API members may read it but not write it.
drop policy "members: full access" on public.chat_turns;
create policy "chat: members read" on public.chat_turns
  for select to authenticated using (private.is_company_member(company_id));
