-- How often a job happens (jobs.frequency, 'one_off' or 'recurring') is
-- required to submit or publish a job (pending, published), the same way as
-- its schedule (job_schedule_required):
--
--   * A job can't enter review or publication without one, or lose it while
--     there. Admins included. Drafts are free.
--   * The rule fires only when status or frequency change, so jobs that are
--     already live or in review without one keep working, and can still be
--     edited or closed. Existing rows are not touched.
--   * The column, its check and its grants come from
--     20261206090100_frequency_preferences_stats.sql; this only adds the rule.
--   * The start date a one-off job asks for is a rule of the job form only,
--     not of the database.

create function public.job_frequency_required()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('pending', 'published') and new.frequency is null
     and (tg_op = 'INSERT'
          or new.status is distinct from old.status
          or new.frequency is distinct from old.frequency) then
    raise exception 'Choose how often the job happens before it is submitted or published.'
      using errcode = '23514', hint = 'One-off or recurring.';
  end if;
  return new;
end;
$$;

create trigger job_frequency_required
  before insert or update of status, frequency on public.jobs
  for each row execute function public.job_frequency_required();

revoke all on function public.job_frequency_required() from public, anon, authenticated;
-- Trigger only, no grants.
