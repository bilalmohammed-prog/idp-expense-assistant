-- Run once in the Supabase SQL editor (or with `supabase db push`).
-- Adds deadlines and priorities to goals, and a table for accepted spending limits.

alter table public.goals add column if not exists deadline date;
alter table public.goals add column if not exists priority smallint not null default 2;

alter table public.goals drop constraint if exists goals_priority_check;
alter table public.goals add constraint goals_priority_check check (priority between 1 and 3);

create table if not exists public.budgets (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category text not null,
  monthly_limit numeric not null check (monthly_limit >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, category)
);

alter table public.budgets enable row level security;
drop policy if exists "own budgets" on public.budgets;
create policy "own budgets" on public.budgets for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.budgets to authenticated;

-- Refresh the API's view of the schema.
notify pgrst, 'reload schema';

-- Check: expenditure and goals are read without a user filter in the app, so both
-- must show rowsecurity = true here or users can see each other's data.
select tablename, rowsecurity from pg_tables
where schemaname = 'public' and tablename in ('expenditure', 'goals', 'wallet', 'budgets');
