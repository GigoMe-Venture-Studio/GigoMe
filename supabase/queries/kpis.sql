-- GigoMe KPIs
--
-- Paste into the Supabase SQL Editor and press Run. Read-only: it changes
-- nothing. It is not a migration and is never applied automatically.
--
-- One table: metric | detail | value.
--   * Live job = published, not expired, from an approved company (what
--     students can see on /jobs).
--   * Apply clicks = presses of "Apply" (reveal_job_contact). They are not
--     applications: GigoMe doesn't see whether anyone applied.
--   * Weeks start on Monday (UTC); the last 12 weeks, including weeks with
--     no clicks.
--   * Distinct students per week leaves out clicks of deleted accounts (their
--     user_id is empty); their clicks still count in "Apply clicks".
--   * Students registered = student accounts that entered their code
--     (auth.users.email_confirmed_at is set), as admin_stats() counts them.
--     "Students per university" counts the same way, like the Students
--     table on /admin (admin_student_counts()).
--   * Started sign-up, never entered the code = accounts whose code was
--     asked for but never entered, students and employers separately.
--   * Test and admin accounts are counted like everyone else.
--   * Example listings (is_example: supabase/seed/examples.sql) are left
--     out: example companies, their jobs and any clicks on them. admin_stats()
--     on /admin does the same.

with live_jobs as (
  select j.id, j.company_id
  from public.jobs j
  join public.companies c on c.id = j.company_id
  where j.status = 'published' and j.expires_at > now() and c.status = 'approved'
    and not j.is_example and not c.is_example
),
weeks as (
  select w::date as week
  from generate_series(date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()), interval '1 week') as w
),
weekly as (
  select wk.week,
         count(k.id) as clicks,
         count(distinct k.user_id) as students
  from weeks wk
  left join (
    select k.id, k.user_id, k.created_at
    from public.job_clicks k
    join public.jobs j on j.id = k.job_id
    where not j.is_example
  ) k on k.created_at >= wk.week and k.created_at < wk.week + interval '1 week'
  group by wk.week
)
select metric, detail, value
from (
  select 1 as section, 'Students registered' as metric, '' as detail,
         (select count(*) from public.profiles p join auth.users u on u.id = p.id
          where p.account_type = 'student' and u.email_confirmed_at is not null) as value
  union all
  -- Asked for a code but never entered it (a profile is created when the
  -- code is asked for): students and employers separately, to see whether
  -- the "Check your Junk folder" dialog helps.
  select 1, 'Started sign-up, never entered the code', case p.account_type when 'student' then 'Students' else 'Employers' end, count(*)
  from public.profiles p join auth.users u on u.id = p.id
  where u.email_confirmed_at is null
  group by p.account_type
  union all
  select 2, 'Students per university', u.name, count(p.id)
  from public.universities u
  left join (public.profiles p join auth.users au on au.id = p.id and au.email_confirmed_at is not null)
    on p.university_id = u.id and p.account_type = 'student'
  group by u.name
  union all
  select 3, 'Approved companies', '', (select count(*) from public.companies where status = 'approved' and not is_example)
  union all
  select 4, 'Companies with at least one live job', '', (select count(distinct company_id) from live_jobs)
  union all
  select 5, 'Live jobs', '', (select count(*) from live_jobs)
  union all
  select 6, 'Apply clicks per week (week starting)', to_char(week, 'YYYY-MM-DD'), clicks from weekly
  union all
  select 7, 'Distinct students who clicked per week (week starting)', to_char(week, 'YYYY-MM-DD'), students from weekly
) t
order by section, detail;
