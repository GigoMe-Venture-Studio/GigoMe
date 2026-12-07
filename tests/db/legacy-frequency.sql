-- For tests/db/run-check.sh only (run as "supa", the tables' owner): jobs
-- that were live or in review before 20261206210000_job_frequency_required.sql
-- and have no frequency (every job on the live project when it was applied).
-- They keep working: they can be edited and closed, and they stay live or in
-- review; they can't be submitted or published again without one. One row
-- per check (check | expected | actual | passed), then removes everything it
-- made.
\set ON_ERROR_STOP on

create temporary table r (n serial, check_name text, expected text, actual text);

-- The old rows, written with the new rule switched off (only here, to make
-- rows that exist from before it).
insert into public.companies (id, owner_id, name, contact_email, status, is_example)
  values ('f1000000-0000-4000-8000-0000000000c1', null, 'Example company from before how often', 'hello@gigome.org', 'approved', true);
alter table public.jobs disable trigger job_frequency_required;
insert into public.jobs (id, company_id, is_example, status, title, description, job_type, remote, area_id, hours_per_week,
                         pay_unit, pay_min, schedule, expires_at)
values
  ('f1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-0000000000c1', true, 'published',
   'Live job without how often', 'Old description', 'part_time', false, 1, 10, 'hour', 10, array['flexible'], now() + interval '30 days'),
  ('f1000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-0000000000c1', true, 'pending',
   'Job in review without how often', 'Old description', 'gig', false, 1, 10, 'hour', 10, array['flexible'], now() + interval '30 days');
alter table public.jobs enable trigger job_frequency_required;

create function pg_temp.try(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return 'done';
exception when others then
  return 'error: ' || sqlerrm;
end;
$$;
-- Runs sql, then reads the job's status (and frequency) afresh, as the
-- statement that calls it can't see the change.
create function pg_temp.try_then(sql text, job uuid, with_frequency boolean default false) returns text language plpgsql as $$
declare v text;
begin
  v := pg_temp.try(sql);
  return v || ', ' || (select status || case when with_frequency then ', ' || coalesce(frequency, 'empty') else '' end
                       from public.jobs where id = job);
end;
$$;

insert into r (check_name, expected, actual) values
  ('Live without how often: other details can still be changed, and it stays live', 'done, published',
   pg_temp.try_then($q$update public.jobs set description = 'New description', hours_per_week = 12 where id = 'f1000000-0000-4000-8000-000000000001'$q$,
                    'f1000000-0000-4000-8000-000000000001')),
  ('In review without how often: other details can still be changed, and it stays in review', 'done, pending',
   pg_temp.try_then($q$update public.jobs set title = 'Job in review, new title' where id = 'f1000000-0000-4000-8000-000000000002'$q$,
                    'f1000000-0000-4000-8000-000000000002')),
  ('In review without how often: cannot be published as it is', 'refused',
   case when pg_temp.try($q$update public.jobs set status = 'published' where id = 'f1000000-0000-4000-8000-000000000002'$q$) like 'error:%how often%'
        then 'refused' else 'allowed' end),
  ('In review without how often: can be published once it has one', 'done, published, one_off',
   pg_temp.try_then($q$update public.jobs set frequency = 'one_off', status = 'published' where id = 'f1000000-0000-4000-8000-000000000002'$q$,
                    'f1000000-0000-4000-8000-000000000002', true)),
  ('Live without how often: can be closed', 'done, closed',
   pg_temp.try_then($q$update public.jobs set status = 'closed' where id = 'f1000000-0000-4000-8000-000000000001'$q$,
                    'f1000000-0000-4000-8000-000000000001')),
  ('Closed without how often: cannot be submitted again as it is', 'refused',
   case when pg_temp.try($q$update public.jobs set status = 'pending' where id = 'f1000000-0000-4000-8000-000000000001'$q$) like 'error:%how often%'
        then 'refused' else 'allowed' end),
  ('The rule is back on after this test', 'O',
   (select tgenabled::text from pg_trigger where tgname = 'job_frequency_required'));

delete from public.companies where id = 'f1000000-0000-4000-8000-0000000000c1';

select check_name, expected, coalesce(actual, '(null)'), actual is not distinct from expected
from r order by n;
