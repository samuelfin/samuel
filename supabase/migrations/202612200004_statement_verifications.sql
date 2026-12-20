-- Who checked a statement's figures against the filing: a person or an AI agent.
--
-- The company page said every AI-suggested statement was "verified by a
-- person against the page". That is false when an AI agent did the checking on
-- the owner's instruction (rule 10: facts and their handling are labelled
-- truthfully). Nothing on financial_statements records the verifier's kind, and
-- approved rows are not edited in place (rule 6), so the record is a separate,
-- append-only row. A statement without one keeps the person wording, which is
-- what the figures desk's review screen attests.

create table if not exists public.statement_verifications (
  id uuid primary key default gen_random_uuid(),
  statement_id uuid not null references public.financial_statements (id) on delete restrict,
  verifier_kind text not null check (verifier_kind in ('person', 'ai_agent')),
  -- The agent or model that checked, when verifier_kind is ai_agent.
  agent_name text check (agent_name is null or (char_length(btrim(agent_name)) between 2 and 80 and agent_name !~ '[[:cntrl:]]')),
  -- The person on whose instruction an agent acted, or who checked.
  instructed_by uuid references auth.users (id) on delete set null,
  note text check (note is null or (char_length(btrim(note)) between 2 and 500 and note !~ '[[:cntrl:]]')),
  created_at timestamptz not null default now(),
  check (verifier_kind = 'person' or agent_name is not null)
);

create index if not exists statement_verifications_statement_idx
  on public.statement_verifications (statement_id, created_at desc);

drop trigger if exists statement_verifications_forbid_update on public.statement_verifications;
create trigger statement_verifications_forbid_update before update on public.statement_verifications
for each row execute function public.forbid_update();
drop trigger if exists statement_verifications_forbid_delete on public.statement_verifications;
create trigger statement_verifications_forbid_delete before delete on public.statement_verifications
for each row execute function public.forbid_delete();

alter table public.statement_verifications enable row level security;
revoke all on public.statement_verifications from anon, authenticated;
grant select on public.statement_verifications to authenticated;
grant select, insert on public.statement_verifications to service_role;

-- Visible exactly where the statement itself is visible: the subquery runs
-- under the reader's own financial_statements policy.
drop policy if exists "Users can view verifications of visible statements" on public.statement_verifications;
create policy "Users can view verifications of visible statements" on public.statement_verifications
for select to authenticated using (
  exists (select 1 from public.financial_statements s where s.id = statement_id)
);
