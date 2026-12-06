-- Three additive changes; no existing row is changed.
--
--   * jobs.frequency: how often a job happens, 'one_off' or 'recurring'.
--     Optional for now (existing jobs keep it empty); readable like the rest
--     of a job, written by owners (same column grants as schedule).
--   * saved_searches.is_preferences: a student's preferences ("What you're
--     looking for" on /account) are one saved search with this set. At most
--     one per student, set only when it's inserted, never changed after. Its
--     params can be updated (a trigger refuses that on every other saved
--     search). It counts toward the 20 saved searches like any other.
--   * admin_stats(): "students" counts only student accounts that entered
--     their code (auth.users.email_confirmed_at is set). A profile is created
--     as soon as someone asks for a code, so counting profiles counted
--     sign-ups that were never finished. kpis.sql counts the same way.

-- ===========================================================================
-- jobs.frequency
-- ===========================================================================

alter table public.jobs
  add column frequency text
    constraint jobs_frequency_check check (frequency in ('one_off', 'recurring'));

grant select (frequency) on table public.jobs to anon, authenticated;
grant insert (frequency) on table public.jobs to authenticated;
grant update (frequency) on table public.jobs to authenticated;

-- ===========================================================================
-- saved_searches.is_preferences
-- ===========================================================================

alter table public.saved_searches
  add column is_preferences boolean not null default false;

create unique index saved_searches_one_preferences_idx
  on public.saved_searches (user_id) where is_preferences;

grant insert (is_preferences) on table public.saved_searches to authenticated;
grant update (params) on table public.saved_searches to authenticated;

-- is_preferences never changes after insert; params change only on the
-- preferences row. For everyone, the dashboard included.
create function public.saved_search_params_locked()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_preferences is distinct from old.is_preferences then
    raise exception 'A saved search can''t become or stop being your preferences.' using errcode = '42501';
  end if;
  if new.params is distinct from old.params and not old.is_preferences then
    raise exception 'A saved search''s filters can''t be changed. Save a new search instead.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger saved_search_params_locked
  before update on public.saved_searches
  for each row execute function public.saved_search_params_locked();

revoke all on function public.saved_search_params_locked() from public, anon, authenticated;
-- Trigger only, no grants.

-- ===========================================================================
-- admin_stats(): students who entered their code
-- ===========================================================================

-- As in 20261112120000_example_listings.sql, with students counted only when
-- their email is confirmed (they entered the code).
create or replace function public.admin_stats()
returns table (
  students bigint,
  companies_approved bigint,
  companies_with_live_job bigint,
  live_jobs bigint,
  apply_clicks_this_week bigint,
  students_clicked_this_week bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can read the numbers.' using errcode = '42501';
  end if;
  return query
  with live as (
    select j.id, j.company_id
    from public.jobs j
    join public.companies c on c.id = j.company_id
    where j.status = 'published' and j.expires_at > now() and c.status = 'approved'
      and not j.is_example and not c.is_example
  ),
  week as (
    select k.id, k.user_id
    from public.job_clicks k
    join public.jobs j on j.id = k.job_id
    where k.created_at >= date_trunc('week', now()) and not j.is_example
  )
  select
    (select count(*) from public.profiles p join auth.users u on u.id = p.id
      where p.account_type = 'student' and u.email_confirmed_at is not null),
    (select count(*) from public.companies c where c.status = 'approved' and not c.is_example),
    (select count(distinct l.company_id) from live l),
    (select count(*) from live),
    (select count(*) from week),
    (select count(distinct w.user_id) from week w);
end;
$$;
revoke all on function public.admin_stats() from public, anon, authenticated;
grant execute on function public.admin_stats() to authenticated;
