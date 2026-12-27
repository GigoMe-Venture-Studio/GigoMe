-- The two texts a report keeps, and a limit on jobs that were never published.
--
--   * job_reports_keep_job() / job_reports_keep_company(): the job title and
--     company name copied into a report are trimmed and fit their columns
--     (120 and 200 characters). Everything else in both functions is as in
--     20261111200000_keep_reports.sql. "create or replace" keeps their owner
--     and grants, so none are repeated here.
--   * job_unpublished_limit(): a company has at most 100 jobs that were never
--     published (published_at is empty: drafts, and jobs in review, closed or
--     rejected before they ever went live). The next one is refused with
--     errcode 54000. Published jobs, also closed or expired ones, don't count.
--
-- No row is read or changed.

create or replace function public.job_reports_keep_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.job_reports r
     set job_id = null,
         job_title = left(btrim(old.title), 120),
         company_name = coalesce(r.company_name, (select left(btrim(c.name), 200) from public.companies c where c.id = old.company_id))
   where r.job_id = old.id;
  return old;
end;
$$;

create or replace function public.job_reports_keep_company()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.job_reports r
     set company_name = left(btrim(old.name), 200)
    from public.jobs j
   where j.id = r.job_id and j.company_id = old.id;
  return old;
end;
$$;

-- Runs as the person adding the job, who reads all jobs of their own company
-- (policy "Owners read their own jobs"); for anyone else's company the insert
-- policy refuses the job. The lock makes jobs added to one company at the same
-- moment wait for each other, so each is counted.
create function public.job_unpublished_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('job_unpublished_limit ' || new.company_id, 0));
  if (select count(*) from public.jobs j where j.company_id = new.company_id and j.published_at is null) >= 100 then
    raise exception 'You have 100 jobs that were never published. Delete some drafts first.' using errcode = '54000';
  end if;
  return new;
end;
$$;

create trigger job_unpublished_limit
  before insert on public.jobs
  for each row execute function public.job_unpublished_limit();

revoke all on function public.job_unpublished_limit() from public, anon, authenticated;
-- Trigger only, no grants.
