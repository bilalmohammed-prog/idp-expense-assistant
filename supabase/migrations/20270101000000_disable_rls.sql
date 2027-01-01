-- TEMPORARY, for development. Run after 20261231000000_goal_planning.sql.
-- Turns row level security off for every table in the public schema. While it is off,
-- anyone with the site's publishable key (it is visible in the browser) may be able to
-- read and change every row, and every account sees everyone's goals and expenses.
--
-- Policies are kept, so to undo this for a table:
--   alter table public.<name> enable row level security;
-- Do that for every table before real people use the app.

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I disable row level security', t.tablename);
  end loop;
end $$;

-- Check: every row should show rowsecurity = false.
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;
