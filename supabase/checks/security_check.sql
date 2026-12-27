-- GigoMe security check
--
-- Paste the whole file into the Supabase SQL Editor and press Run, after the
-- migrations are applied. It returns one row per check:
--   check_name | expected | actual | passed
-- Every row should say passed = true.
--
-- It creates test users, companies and jobs, acts as a logged-out visitor
-- (anon), a company user and a student, and then undoes everything: all test
-- data is created inside a block that is rolled back before the results are
-- shown. Nothing is left behind. It is not a migration and is never applied
-- automatically.

do $check$
declare
  results   jsonb := '[]';
  t         record;
  v_count   int;
  v_rows    int;
  v_text    text;
  v_err     text;
  -- test data
  v_student   uuid := gen_random_uuid();
  v_company   uuid := gen_random_uuid();   -- company user under test
  v_other     uuid := gen_random_uuid();   -- owner of the approved test company
  v_lookalike uuid := gen_random_uuid();
  v_co_own      uuid;  -- v_company's company (pending)
  v_co_approved uuid;  -- v_other's company (approved)
  v_job_live      uuid;
  v_job_draft     uuid;
  v_job_pending   uuid;
  v_job_closed    uuid;
  v_job_expired   uuid;
  v_job_unapproved uuid;  -- published, but its company is pending
  v_job_own_draft uuid;  -- v_company's own draft
  v_bocconi uuid;
  test_jobs uuid[];
  -- universities added later
  v_late        uuid := gen_random_uuid();   -- matches the new university
  v_late_alt    uuid := gen_random_uuid();   -- matches a domain added afterwards
  v_late_owner  uuid := gen_random_uuid();   -- matches, but owns a company
  v_late_sub    uuid := gen_random_uuid();   -- sub.check-uni.example: no exact match
  v_new_uni     uuid;
  -- account deletion
  v_leaver      uuid := gen_random_uuid();   -- student who deletes their account
  v_leaver_co   uuid := gen_random_uuid();   -- company account that deletes itself
  v_leaver_company uuid;
  v_leaver_job  uuid;
  v_clicks      bigint[];
  -- employer side
  v_emp         uuid := gen_random_uuid();   -- owner of an approved company (not an admin)
  v_emp2        uuid := gen_random_uuid();   -- owner of another approved company
  v_co_emp      uuid;
  v_co_emp2     uuid;
  v_emp_draft   uuid;
  v_emp_draft2  uuid;
  v_emp_live    uuid;
  v_emp2_live   uuid;
  v_count_text  text;
  -- areas and job locations
  v_loc_job     uuid;
  -- metro, categories, publication date
  v_st_a        smallint;
  v_st_b        smallint;
  v_pub         timestamptz;
  -- moderation and reports
  v_report      uuid;
  -- schedule, languages, saved searches, follows, opened jobs
  v_sched_job   uuid;
  v_freq_job    uuid;  -- how often a job happens (job_frequency_required)
  v_pay_job     uuid;
  -- launch audit
  v_live_a      uuid;
  v_live_b      uuid;
  v_old_user    uuid := gen_random_uuid();
  v_old_admin   uuid := gen_random_uuid();
  v_ts          timestamptz;
  v_json        jsonb;
  v_exp_recent  uuid;
  v_exp_old     uuid;
  v_unapproved_job uuid;
  v_ss          uuid;
  v_n           int;
  -- on-site jobs need an area
  v_area_job    uuid;
  v_remote_job  uuid;
  v_log_before  bigint;
  -- data protection: Terms, access claims, dashboard deletion, retention
  v_dp_student  uuid := gen_random_uuid();   -- a student whose data others must not see
  v_dp_gone     uuid := gen_random_uuid();   -- student deleted in the dashboard
  v_dp_gone_owner uuid := gen_random_uuid(); -- company account deleted in the dashboard
  v_dp_gone_admin uuid := gen_random_uuid(); -- admin deleted in the dashboard
  v_dp_gone_company uuid;
  v_dp_gone_job uuid;
  v_dp_click    bigint;
  v_su          uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
                                gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  -- retention and the verification method (20261119130000)
  v_sr          uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  v_rt_closed   uuid;
  v_rt_expired  uuid;
  v_rt_reported uuid;
  v_rt_recent   uuid;
  v_rt_draft    uuid;
  v_rt_click_old bigint;
  v_rt_click_new bigint;
  v_rt_click_orphan bigint;
  v_kr_job      uuid;   -- a reported job its owner deletes
  -- example listings
  v_ex_co       uuid;
  v_ex_job      uuid;
  v_ex_before   text;
  v_ex_student  uuid := gen_random_uuid();
begin
  begin  -- sandbox: everything in here is rolled back at the end

    -- Helper: append one result row.
    create function pg_temp.res(acc jsonb, name text, expected text, actual text, passed boolean)
    returns jsonb language sql as $f$
      select acc || jsonb_build_array(jsonb_build_object(
        'n', jsonb_array_length(acc) + 1, 'check_name', name,
        'expected', expected, 'actual', coalesce(actual, '(null)'), 'passed', coalesce(passed, false)))
    $f$;

    -- ----------------------------------------------------------------------
    -- Structure
    -- ----------------------------------------------------------------------
    for t in
      select c.relname, c.relrowsecurity
      from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
      where ns.nspname = 'public' and c.relkind in ('r', 'p')
      order by c.relname
    loop
      results := pg_temp.res(results, 'RLS is on: public.' || t.relname, 'on',
                             case when t.relrowsecurity then 'on' else 'off' end, t.relrowsecurity);
    end loop;

    foreach v_text in array array['admins', 'job_contacts', 'analytics_days', 'analytics_breakdown', 'analytics_fetches'] loop
      select string_agg(x, ', ') into v_err from (
        select r || ':' || p from unnest(array['anon', 'authenticated']) r,
               unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
        where has_table_privilege(r, 'public.' || v_text, p)
        union all
        select r || ':column ' || p from unnest(array['anon', 'authenticated']) r,
               unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) p
        where has_any_column_privilege(r, 'public.' || v_text, p) and not has_table_privilege(r, 'public.' || v_text, p)
      ) s(x);
      results := pg_temp.res(results, 'No API privileges at all on public.' || v_text, 'none',
                             coalesce(v_err, 'none'), v_err is null);
    end loop;

    select string_agg(x, ', ') into v_err from (
      select r || ':' || p from unnest(array['anon', 'authenticated']) r,
             unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
      where has_table_privilege(r, 'public.universities', p)
      union all
      select r || ':column ' || p from unnest(array['anon', 'authenticated']) r, unnest(array['INSERT', 'UPDATE']) p
      where has_any_column_privilege(r, 'public.universities', p)
    ) s(x);
    results := pg_temp.res(results, 'anon and authenticated can only read public.universities', 'SELECT only',
                           coalesce('also: ' || v_err, 'SELECT only'), v_err is null);

    select string_agg(p.proname, ', ') into v_err
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public' and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
    results := pg_temp.res(results, 'Every SECURITY DEFINER function has a fixed search_path', 'all',
                           coalesce('missing: ' || v_err, 'all'), v_err is null);

    select string_agg(p.proname, ', ') into v_err
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'EXECUTE');
    results := pg_temp.res(results, 'anon cannot execute any SECURITY DEFINER function', 'none',
                           coalesce(v_err, 'none'), v_err is null);

    -- The project's "Enable automatic RLS" setting must still work: a table
    -- created now gets RLS without asking. The table is dropped right away.
    begin
      create table public.gigome_security_check_auto_rls (id int);
      select case when c.relrowsecurity then 'on' else 'off' end into v_text
      from pg_class c where c.oid = 'public.gigome_security_check_auto_rls'::regclass;
      drop table public.gigome_security_check_auto_rls;
    exception when others then v_text := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Automatic RLS: a new table in public gets RLS turned on', 'on', v_text, v_text = 'on');

    -- ----------------------------------------------------------------------
    -- Test data (as the SQL Editor's own role, which bypasses RLS)
    -- ----------------------------------------------------------------------
    insert into auth.users (id, email) values
      (v_student,   'Check.Student@StudBocconi.IT'),
      (v_company,   'owner@check-company.example'),
      (v_other,     'owner@check-approved.example'),
      (v_lookalike, 'someone@notstudbocconi.it');

    select id into v_bocconi from public.universities where 'studbocconi.it' = any (email_domains) limit 1;

    select account_type || ', ' || coalesce((select name from public.universities where id = university_id), 'no university')
      into v_text from public.profiles where id = v_student;
    results := pg_temp.res(results, 'Sign-up with an @studbocconi.it email (any case) creates a Bocconi student',
                           'student, Bocconi University', v_text, v_text = 'student, Bocconi University');

    select account_type || ', ' || coalesce(university_id::text, 'no university') into v_text from public.profiles where id = v_company;
    results := pg_temp.res(results, 'Sign-up with another email domain creates a company account',
                           'company, no university', v_text, v_text = 'company, no university');

    select account_type into v_text from public.profiles where id = v_lookalike;
    results := pg_temp.res(results, 'A look-alike domain (notstudbocconi.it) is not a student', 'company', v_text, v_text = 'company');

    -- The other Milan universities (migration 20261119120000): each student
    -- domain makes a student (any case); the universities' staff domains,
    -- look-alikes and sub-domains don't. A staff domain listed in the
    -- dashboard would fail here: it lets staff get student accounts.
    declare
      v_domains text[] := array['mail.polimi.it', 'studenti.unimi.it', 'icatt.it', 'campus.unimib.it',
                                'studenti.iulm.it', 'st.hunimed.eu', 'studenti.unisr.it'];
      v_others  text[] := array['unibocconi.it', 'polimi.it', 'unimi.it', 'unicatt.it', 'unimib.it', 'iulm.it', 'hunimed.eu', 'unisr.it',
                                'notmail.polimi.it', 'mail.polimi.it.example', 'sub.studenti.unimi.it', 'icatt.it.example',
                                'campus-unimib.it', 'studenti.iulm.com', 'st.hunimed.eu.example', 'xstudenti.unisr.it'];
      v_ids     uuid[] := '{}';
      v_id      uuid;
      v_d       text;
    begin
      foreach v_d in array v_domains loop
        v_id := gen_random_uuid();
        insert into auth.users (id, email) values (v_id, 'Check.Student@' || upper(v_d));
        v_ids := v_ids || v_id;
      end loop;
      select string_agg(v_domains[i] || ': ' || coalesce(p.account_type, 'no profile')
                        || case when p.university_id is null then '' else ' of a university' end, ', ' order by i)
        filter (where p.account_type is distinct from 'student' or p.university_id is null)
        into v_text
      from generate_subscripts(v_ids, 1) as i left join public.profiles p on p.id = v_ids[i];
      results := pg_temp.res(results, 'Sign-up with each Milan university''s student domain (any case) creates a student',
                             'all 7 students', coalesce(v_text, 'all 7 students'), v_text is null);

      v_ids := '{}';
      foreach v_d in array v_others loop
        v_id := gen_random_uuid();
        insert into auth.users (id, email) values (v_id, 'someone@' || v_d);
        v_ids := v_ids || v_id;
      end loop;
      select string_agg(v_others[i], ', ' order by i) filter (where p.account_type is distinct from 'company')
        into v_text
      from generate_subscripts(v_ids, 1) as i left join public.profiles p on p.id = v_ids[i];
      results := pg_temp.res(results, 'Staff domains, look-alikes and sub-domains of the Milan universities are not students',
                             'all company', coalesce('students: ' || v_text, 'all company'), v_text is null);
    end;

    insert into public.companies (owner_id, name, status) values (v_company, 'Check Co (pending)', 'pending') returning id into v_co_own;
    insert into public.companies (owner_id, name, status) values (v_other, 'Check Co (approved)', 'approved') returning id into v_co_approved;

    -- A university added after its students signed up
    insert into auth.users (id, email) values
      (v_late,       'Late.Student@Check-Uni.example'),
      (v_late_alt,   'second@check-alt.example'),
      (v_late_owner, 'owner@check-uni.example'),
      (v_late_sub,   'someone@sub.check-uni.example');
    insert into public.companies (owner_id, name) values (v_late_owner, 'Check Co (owned by a check-uni address)');

    select string_agg(account_type, ',' order by account_type) into v_text
    from public.profiles where id in (v_late, v_late_alt, v_late_owner, v_late_sub);
    results := pg_temp.res(results, 'Before the university exists, its students get company accounts',
                           'company,company,company,company', v_text, v_text = 'company,company,company,company');

    insert into public.universities (name, email_domains) values ('Check University', array['check-uni.example'])
      returning id into v_new_uni;
    select account_type || ', ' || coalesce((select name from public.universities where id = university_id), 'no university')
      into v_text from public.profiles where id = v_late;
    results := pg_temp.res(results, 'Adding a university upgrades a matching company account to student',
                           'student, Check University', v_text, v_text = 'student, Check University');

    select account_type into v_text from public.profiles where id = v_late_owner;
    results := pg_temp.res(results, 'Adding a university does not upgrade an account that owns a company', 'company', v_text, v_text = 'company');

    select account_type into v_text from public.profiles where id = v_late_sub;
    results := pg_temp.res(results, 'Adding a university does not upgrade a sub-domain (sub.check-uni.example)', 'company', v_text, v_text = 'company');

    select account_type into v_text from public.profiles where id = v_late_alt;
    results := pg_temp.res(results, 'Adding a university does not upgrade other domains', 'company', v_text, v_text = 'company');

    update public.universities set email_domains = array_append(email_domains, 'Check-Alt.example') where id = v_new_uni;
    select account_type || ', ' || coalesce((select name from public.universities where id = university_id), 'no university')
      into v_text from public.profiles where id = v_late_alt;
    results := pg_temp.res(results, 'Adding a domain to a university upgrades matching company accounts',
                           'student, Check University', v_text, v_text = 'student, Check University');

    update public.universities set email_domains = '{}' where id = v_new_uni;
    select string_agg(account_type, ',' order by account_type) into v_text from public.profiles where id in (v_late, v_late_alt);
    results := pg_temp.res(results, 'Removing domains never downgrades a student', 'student,student', v_text, v_text = 'student,student');

    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_approved, 'Check live job', 'gig', 10, 'published', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_job_live;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_approved, 'Check draft job', 'gig', 10, 'draft', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_job_draft;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_approved, 'Check pending job', 'gig', 10, 'pending', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_job_pending;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_approved, 'Check closed job', 'gig', 10, 'closed', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_job_closed;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, expires_at, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_approved, 'Check expired job', 'gig', 10, 'published', now() - interval '1 day', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_job_expired;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_own, 'Check job of a pending company', 'gig', 10, 'published', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_job_unapproved;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_own, 'Check own draft', 'part_time', 10, 'draft', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_job_own_draft;
    test_jobs := array[v_job_live, v_job_draft, v_job_pending, v_job_closed, v_job_expired, v_job_unapproved, v_job_own_draft];

    insert into public.job_contacts (job_id, apply_url, apply_email) values
      (v_job_live, 'https://check.example/apply', 'jobs@check.example'),
      (v_job_draft, 'https://check.example/draft', null);
    insert into public.job_clicks (job_id, user_id) values (v_job_live, v_other);
    insert into public.feedback (user_id, page, message) values (v_other, '/check', 'check feedback');
    insert into public.admins (user_id) values (v_other);

    -- ----------------------------------------------------------------------
    -- Logged-out visitor (anon)
    -- ----------------------------------------------------------------------
    foreach v_text in array array['job_contacts', 'admins', 'feedback', 'job_clicks', 'profiles', 'job_reports', 'moderation_log', 'saved_jobs'] loop
      begin
        perform set_config('request.jwt.claims', '{"role":"anon"}', true);
        perform set_config('role', 'anon', true);
        execute format('select count(*) from public.%I', v_text) into v_count;
        perform set_config('role', 'none', true);
        v_err := v_count || ' rows visible';
      exception when others then
        v_err := 'error: ' || sqlerrm; v_count := 0;
      end;
      results := pg_temp.res(results, 'anon cannot read ' || v_text, '0 rows or permission denied', v_err, v_count = 0);
    end loop;

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select count(*) into v_count from public.jobs where id in (v_job_draft, v_job_pending, v_job_closed);
      perform set_config('role', 'none', true);
      v_err := v_count || ' visible';
    exception when others then v_err := 'error: ' || sqlerrm; v_count := -1;
    end;
    results := pg_temp.res(results, 'anon cannot read draft, pending or closed jobs', '0 visible', v_err, v_count = 0);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select count(*) into v_count from public.jobs where id = v_job_expired;
      perform set_config('role', 'none', true);
      v_err := v_count || ' visible';
    exception when others then v_err := 'error: ' || sqlerrm; v_count := -1;
    end;
    results := pg_temp.res(results, 'anon cannot read an expired published job', '0 visible', v_err, v_count = 0);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select count(*) into v_count from public.jobs where id = v_job_unapproved;
      perform set_config('role', 'none', true);
      v_err := v_count || ' visible';
    exception when others then v_err := 'error: ' || sqlerrm; v_count := -1;
    end;
    results := pg_temp.res(results, 'anon cannot read a published job of a pending company', '0 visible', v_err, v_count = 0);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select count(*) into v_count from public.jobs where id = v_job_live;
      perform set_config('role', 'none', true);
      v_err := v_count || ' visible';
    exception when others then v_err := 'error: ' || sqlerrm; v_count := -1;
    end;
    results := pg_temp.res(results, 'anon can read a published job of an approved company', '1 visible', v_err, v_count = 1);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select count(*) into v_count from public.companies where id = v_co_approved;
      perform set_config('role', 'none', true);
      v_err := v_count || ' visible';
    exception when others then v_err := 'error: ' || sqlerrm; v_count := -1;
    end;
    results := pg_temp.res(results, 'anon can read an approved company', '1 visible', v_err, v_count = 1);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select count(*) into v_count from public.companies where id = v_co_own;
      perform set_config('role', 'none', true);
      v_err := v_count || ' visible';
    exception when others then v_err := 'error: ' || sqlerrm; v_count := -1;
    end;
    results := pg_temp.res(results, 'anon cannot read a pending company', '0 visible', v_err, v_count = 0);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select count(*) into v_count from public.universities where id = v_bocconi;
      perform set_config('role', 'none', true);
      v_err := v_count || ' visible';
    exception when others then v_err := 'error: ' || sqlerrm; v_count := -1;
    end;
    results := pg_temp.res(results, 'anon can read universities (Bocconi)', '1 visible', v_err, v_count = 1);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      delete from public.universities where id = v_bocconi;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'deleted ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select count(*) into v_count from public.universities where id = v_bocconi;
    results := pg_temp.res(results, 'anon cannot delete a university', 'error, Bocconi still there',
                           v_err || case when v_count = 1 then ', Bocconi still there' else ', Bocconi gone' end,
                           v_err like 'error:%' and v_count = 1);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      perform * from public.reveal_job_contact(v_job_live);
      perform set_config('role', 'none', true);
      v_err := 'returned the contact';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot call reveal_job_contact', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      insert into public.feedback (page, message) values ('/check', 'anon feedback');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot send feedback', 'error', v_err, v_err like 'error:%');

    -- ----------------------------------------------------------------------
    -- Logged-in company user (owner of a pending company)
    -- ----------------------------------------------------------------------
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.profiles set account_type = 'student' where id = v_company;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select account_type into v_text from public.profiles where id = v_company;
    results := pg_temp.res(results, 'Company user cannot change their own account_type', 'error, still company',
                           v_err || ', now ' || v_text, v_err like 'error:%' and v_text = 'company');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.profiles set university_id = v_bocconi where id = v_company;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select coalesce(university_id::text, 'none') into v_text from public.profiles where id = v_company;
    results := pg_temp.res(results, 'Company user cannot set their own university_id', 'error, still none',
                           v_err || ', now ' || v_text, v_err like 'error:%' and v_text = 'none');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.profiles set full_name = 'Check Owner' where id = v_company;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Company user can edit their own full_name (control)', 'updated 1 row(s)', v_err, v_err = 'updated 1 row(s)');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set status = 'published' where id = v_job_own_draft;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_job_own_draft;
    results := pg_temp.res(results, 'Company user cannot publish their own job', 'error, still draft',
                           v_err || ', now ' || v_text, v_err like 'error:%' and v_text = 'draft');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_co_own, 'Check sneaky job', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Company user cannot create a job as published', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set status = 'pending' where id = v_job_own_draft;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_job_own_draft;
    results := pg_temp.res(results, 'Company user cannot submit a job while their company is pending', 'error, still draft',
                           v_err || ', now ' || v_text, v_err like 'error:%' and v_text = 'draft');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set title = 'Hijacked' where id = v_job_draft;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Company user cannot edit another company''s job', 'updated 0 row(s) or error',
                           v_err, v_err = 'updated 0 row(s)' or v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.companies set status = 'approved' where id = v_co_own;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.companies where id = v_co_own;
    results := pg_temp.res(results, 'Company user cannot approve their own company', 'error, still pending',
                           v_err || ', now ' || v_text, v_err like 'error:%' and v_text = 'pending');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_set_company_status(v_co_own, 'approved');
      perform set_config('role', 'none', true);
      v_err := 'status changed';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.companies where id = v_co_own;
    results := pg_temp.res(results, 'Company user cannot approve their company through admin_set_company_status', 'error, still pending',
                           v_err || ', now ' || v_text, v_err like 'error:%' and v_text = 'pending');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_lookalike, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.universities (name, email_domains) values ('Check Fake University', array['notstudbocconi.it']);
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select account_type into v_text from public.profiles where id = v_lookalike;
    results := pg_temp.res(results, 'Signed-in user cannot add a university (and so cannot make themselves a student)', 'error, still company',
                           v_err || ', now ' || v_text, v_err like 'error:%' and v_text = 'company');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.universities set email_domains = array_append(email_domains, 'check-company.example') where id = v_bocconi;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select array_to_string(email_domains, ',') into v_text from public.universities where id = v_bocconi;
    results := pg_temp.res(results, 'Signed-in user cannot change a university''s email domains', 'error, unchanged',
                           v_err || ', domains: ' || v_text, v_err like 'error:%' and v_text not like '%check-company.example%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform * from public.reveal_job_contact(v_job_live);
      perform set_config('role', 'none', true);
      v_err := 'returned the contact';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Company user cannot call reveal_job_contact', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.profiles where id <> v_company;
      perform set_config('role', 'none', true);
      v_err := v_count || ' other profiles visible';
    exception when others then v_err := 'error: ' || sqlerrm; v_count := 0;
    end;
    results := pg_temp.res(results, 'Company user cannot read other users'' profiles', '0 other profiles visible', v_err, v_count = 0);

    -- ----------------------------------------------------------------------
    -- Logged-in student
    -- ----------------------------------------------------------------------
    select count(*) into v_rows from public.job_clicks where job_id = v_job_live;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select apply_url into v_text from public.reveal_job_contact(v_job_live);
      perform set_config('role', 'none', true);
      v_err := coalesce(v_text, 'no contact returned');
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Student can call reveal_job_contact on a live job', 'https://check.example/apply', v_err, v_err = 'https://check.example/apply');

    select count(*) into v_count from public.job_clicks where job_id = v_job_live and user_id = v_student;
    results := pg_temp.res(results, 'reveal_job_contact records the student''s click', '1 click', v_count || ' click(s)', v_count = 1);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform * from public.reveal_job_contact(v_job_draft);
      perform set_config('role', 'none', true);
      v_err := 'returned the contact';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Student cannot reveal the contact of a draft job', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.job_contacts;
      perform set_config('role', 'none', true);
      v_err := v_count || ' rows visible';
    exception when others then v_err := 'error: ' || sqlerrm; v_count := 0;
    end;
    results := pg_temp.res(results, 'Student cannot read job_contacts directly', '0 rows or permission denied', v_err, v_count = 0);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.job_clicks where user_id is distinct from v_student;
      perform set_config('role', 'none', true);
      v_err := v_count || ' rows of others visible';
    exception when others then v_err := 'error: ' || sqlerrm; v_count := 0;
    end;
    results := pg_temp.res(results, 'Student cannot read other people''s job_clicks (only their own)', '0 rows of others visible', v_err, v_count = 0);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.job_clicks (job_id, user_id) values (v_job_live, v_student);
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Student cannot write job_clicks directly', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.companies (name, terms_accepted_at) values ('Check student company', now());
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Student cannot create a company', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.feedback (page, message) values ('/check', 'student feedback');
      select count(*) into v_count from public.feedback;
      perform set_config('role', 'none', true);
      v_err := 'sent, ' || v_count || ' feedback rows readable';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Student can send feedback but not read it', 'sent, 0 feedback rows readable', v_err, v_err = 'sent, 0 feedback rows readable');

    -- ----------------------------------------------------------------------
    -- Employer side: job review, owner rules, apply-click numbers
    -- ----------------------------------------------------------------------
    select string_agg(x, ', ') into v_err from (
      select r || ':' || c from unnest(array['anon', 'authenticated']) r, unnest(array['reviewed_by']) c
      where has_column_privilege(r, 'public.jobs', c, 'SELECT')
      union all
      select 'anon:' || c from unnest(array['review_note', 'reviewed_at']) c
      where has_column_privilege('anon', 'public.jobs', c, 'SELECT')
    ) s(x);
    results := pg_temp.res(results, 'Review fields: nobody reads reviewed_by through the API, anon reads no review field', 'none',
                           coalesce(v_err, 'none'), v_err is null);

    select string_agg(x, ', ') into v_err from (
      select r || ':' || p || ' ' || c from unnest(array['anon', 'authenticated']) r, unnest(array['INSERT', 'UPDATE']) p,
             unnest(array['review_note', 'reviewed_by', 'reviewed_at', 'status']) c
      where has_column_privilege(r, 'public.jobs', c, p) and not (r = 'authenticated' and c = 'status')
    ) s(x);
    results := pg_temp.res(results, 'Review fields: only admin_review_job writes them (no insert or update grants)', 'none',
                           coalesce(v_err, 'none'), v_err is null);

    select string_agg(x, ', ') into v_err from (
      select r || ':contact_email' from unnest(array['anon', 'authenticated']) r
      where has_column_privilege(r, 'public.companies', 'contact_email', 'SELECT')
      union all
      select 'anon:owner_id' where has_column_privilege('anon', 'public.companies', 'owner_id', 'SELECT')
    ) s(x);
    results := pg_temp.res(results, 'Nobody reads companies.contact_email directly; anon doesn''t read owner_id either', 'none', coalesce(v_err, 'none'), v_err is null);

    select string_agg(f || ' ' || coalesce(nullif(g, ''), 'nobody'), '; ' order by f) into v_text from (
      select f, (select string_agg(case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, ',' order by 1)
                 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 where p.oid = f::regprocedure and a.privilege_type = 'EXECUTE'
                   and (a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated'))) g
      from unnest(array['public.admin_review_job(uuid,text,text)', 'public.my_job_stats()', 'public.get_company_contact_email(uuid)']) f
    ) s;
    results := pg_temp.res(results, 'admin_review_job, my_job_stats, get_company_contact_email: only authenticated can execute them',
                           'public.admin_review_job(uuid,text,text) authenticated; public.get_company_contact_email(uuid) authenticated; public.my_job_stats() authenticated', v_text,
                           v_text = 'public.admin_review_job(uuid,text,text) authenticated; public.get_company_contact_email(uuid) authenticated; public.my_job_stats() authenticated');

    -- Two owners of approved companies, neither an admin.
    insert into auth.users (id, email) values (v_emp, 'owner@check-emp.example'), (v_emp2, 'owner@check-emp2.example');
    insert into public.companies (owner_id, name, status) values (v_emp, 'Check Emp', 'approved') returning id into v_co_emp;
    insert into public.companies (owner_id, name, status) values (v_emp2, 'Check Emp Two', 'approved') returning id into v_co_emp2;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_emp, 'Check emp live', 'gig', 10, 'published', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_emp_live;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_emp2, 'Check emp2 live', 'gig', 10, 'published', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_emp2_live;
    insert into public.job_clicks (job_id, user_id) values (v_emp_live, v_student), (v_emp_live, v_student), (v_emp2_live, v_student);

    update public.companies set contact_email = 'hiring@check-emp.example' where id = v_co_emp;
    v_text := '';
    foreach v_err in array array['owner', 'admin', 'other company', 'student'] loop
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub',
          case v_err when 'owner' then v_emp when 'admin' then v_other when 'other company' then v_emp2 else v_student end,
          'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        v_text := v_text || v_err || ': ' || coalesce(public.get_company_contact_email(v_co_emp), 'nothing') || '; ';
        perform set_config('role', 'none', true);
      exception when others then v_text := v_text || v_err || ': error; ';
      end;
    end loop;
    results := pg_temp.res(results, 'get_company_contact_email: the owner and admins get it, other users get nothing',
                           'owner: hiring@check-emp.example; admin: hiring@check-emp.example; other company: nothing; student: nothing; ',
                           v_text, v_text = 'owner: hiring@check-emp.example; admin: hiring@check-emp.example; other company: nothing; student: nothing; ');

    foreach v_text in array array['name', 'website'] loop
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        if v_text = 'name' then
          update public.companies set name = 'Check Emp Renamed' where id = v_co_emp;
        else
          update public.companies set website = 'https://elsewhere.example' where id = v_co_emp;
        end if;
        get diagnostics v_rows = row_count;
        perform set_config('role', 'none', true);
        v_err := 'updated ' || v_rows || ' row(s)';
      exception when others then v_err := 'error: ' || sqlerrm;
      end;
      select name || ', ' || coalesce(website, 'no website') into v_count_text from public.companies where id = v_co_emp;
      results := pg_temp.res(results, 'Owner of an approved company cannot change its ' || v_text, 'error, unchanged',
                             case when v_err like 'error:%' then 'error' else v_err end || ', ' ||
                             case when v_count_text = 'Check Emp, no website' then 'unchanged' else 'now ' || v_count_text end,
                             v_err like 'error:%' and v_count_text = 'Check Emp, no website');
    end loop;

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.companies set description = 'Check description', contact_email = 'jobs@check-emp.example' where id = v_co_emp;
      get diagnostics v_rows = row_count;
      update public.companies set name = 'Check Emp', website = null, description = 'Check description 2' where id = v_co_emp;
      get diagnostics v_count = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ', unchanged name and website sent: updated ' || v_count;
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Owner of an approved company can still edit its description and contact email (control)',
                           'updated 1, unchanged name and website sent: updated 1', v_err, v_err = 'updated 1, unchanged name and website sent: updated 1');
    update public.companies set contact_email = 'hiring@check-emp.example' where id = v_co_emp;

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.companies set name = 'Check Co (pending, renamed)', website = 'https://check.example' where id = v_co_own;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Owner of a pending company can still change its name and website (control)', 'updated 1 row(s)', v_err, v_err = 'updated 1 row(s)');

    begin
      update public.companies set name = 'Check Emp (renamed by the team)' where id = v_co_emp;
      select name into v_err from public.companies where id = v_co_emp;
      update public.companies set name = 'Check Emp' where id = v_co_emp;
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'The dashboard (SQL Editor) can still rename an approved company', 'Check Emp (renamed by the team)',
                           v_err, v_err = 'Check Emp (renamed by the team)');

    -- Terms of use: accepted on creation, stamped by the database, never changed through the API.
    select string_agg(r || ':' || p, ', ') into v_err
    from unnest(array['anon', 'authenticated']) r, unnest(array['UPDATE']) p
    where has_column_privilege(r, 'public.companies', 'terms_accepted_at', p)
       or (r = 'anon' and has_column_privilege(r, 'public.companies', 'terms_accepted_at', 'INSERT'));
    results := pg_temp.res(results, 'terms_accepted_at: nobody updates it through the API (logged-in users only set it on creation)',
                           'none', coalesce(v_err, 'none'), v_err is null);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_lookalike, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.companies (name, contact_email) values ('Check Co (no terms)', 'x@check.example');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A company account cannot create its company without accepting the terms', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_lookalike, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.companies (name, contact_email, terms_accepted_at)
        values ('Check Co (terms)', 'x@check.example', '2000-01-01T00:00:00Z');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || case when terms_accepted_at = now() then 'stamped now' else coalesce(terms_accepted_at::text, 'empty') end
      into v_text from public.companies where owner_id = v_lookalike;
    results := pg_temp.res(results, 'Accepting the terms on creation stores the database''s time, not the one sent',
                           'inserted, stamped now', coalesce(v_text, v_err), v_text = 'inserted, stamped now');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_lookalike, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.companies set terms_accepted_at = null where owner_id = v_lookalike;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select case when terms_accepted_at = now() then 'unchanged' else 'changed' end into v_text from public.companies where owner_id = v_lookalike;
    results := pg_temp.res(results, 'The owner cannot change when the terms were accepted', 'error, unchanged',
                           case when v_err like 'error:%' then 'error' else v_err end || ', ' || coalesce(v_text, 'no company'),
                           v_err like 'error:%' and v_text = 'unchanged');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select contact_email into v_text from public.companies where id = v_co_emp;
      perform set_config('role', 'none', true);
      v_err := 'read ' || coalesce(v_text, '(null)');
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A student cannot read an approved company''s contact email directly', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_co_own, 'Check draft of a pending company', 'gig', 5, 'draft', 1, array['flexible'], 'hour', 10, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Company user with a pending company can still prepare a draft (control)', 'inserted', v_err, v_err = 'inserted');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_co_own, 'Check submitted by a pending company', 'gig', 5, 'pending', 1, array['flexible'], 'hour', 10, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Company user with a pending company cannot create a job as submitted', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check emp draft', 'part_time', 12, 'draft', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_emp_draft;
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check emp draft 2', 'gig', 6, 'pending', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_emp_draft2;
      update public.jobs set status = 'pending' where id = v_emp_draft;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Owner of an approved company can submit a draft for review (control)', 'updated 1 row(s)', v_err, v_err = 'updated 1 row(s)');

    foreach v_text in array array['changes_requested', 'rejected', 'published'] loop
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        update public.jobs set status = v_text where id = v_emp_draft;
        get diagnostics v_rows = row_count;
        perform set_config('role', 'none', true);
        v_err := 'updated ' || v_rows || ' row(s)';
      exception when others then v_err := 'error: ' || sqlerrm;
      end;
      results := pg_temp.res(results, 'Owner cannot set their own job to ' || v_text, 'error', v_err, v_err like 'error:%');
    end loop;

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set review_note = 'looks great', reviewed_at = now() where id = v_emp_draft;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Owner cannot write the review note or date', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_emp_draft, 'published', null);
      perform set_config('role', 'none', true);
      v_err := 'reviewed';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_emp_draft;
    results := pg_temp.res(results, 'A non-admin cannot call admin_review_job (not even on their own job)', 'error, still pending',
                           v_err || ', now ' || v_text, v_err like 'error:%' and v_text = 'pending');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_emp_draft, 'changes_requested', '   ');
      perform set_config('role', 'none', true);
      v_err := 'reviewed';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Admin cannot request changes without a note', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_emp_draft, 'changes_requested', 'Please state the pay.');
      perform set_config('role', 'none', true);
      v_err := 'reviewed';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || status || ', note ' || coalesce(review_note, '(none)') || ', by '
           || case when reviewed_by = v_other then 'the admin' else coalesce(reviewed_by::text, 'nobody') end
           || ', ' || case when reviewed_at is not null then 'dated' else 'no date' end
      into v_text from public.jobs where id = v_emp_draft;
    results := pg_temp.res(results, 'Admin requests changes with a note: status, note, reviewer and date recorded',
                           'reviewed, changes_requested, note Please state the pay., by the admin, dated', v_text,
                           v_text = 'reviewed, changes_requested, note Please state the pay., by the admin, dated');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select review_note into v_text from public.jobs where id = v_emp_draft;
      perform set_config('role', 'none', true);
      v_err := coalesce(v_text, '(no note)');
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Owner sees the reviewer''s note on their own job', 'Please state the pay.', v_err, v_err = 'Please state the pay.');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp2, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.jobs where id = v_emp_draft;
      perform set_config('role', 'none', true);
      v_err := v_count || ' visible';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Another company cannot see a job (or its note) that isn''t live', '0 visible', v_err, v_err = '0 visible');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set pay = '€12/h', status = 'pending' where id = v_emp_draft;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_emp_draft;
    results := pg_temp.res(results, 'Owner can edit a job with changes requested and resubmit it', 'updated 1 row(s), now pending',
                           v_err || ', now ' || v_text, v_err = 'updated 1 row(s)' and v_text = 'pending');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_emp_draft, 'rejected', 'Asks students for a deposit.');
      perform set_config('role', 'none', true);
    exception when others then null;
    end;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set title = 'Check emp resubmitted', status = 'pending' where id = v_emp_draft;
      get diagnostics v_rows = row_count;
      delete from public.jobs where id = v_emp_draft;
      get diagnostics v_count = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ', deleted ' || v_count;
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_emp_draft;
    results := pg_temp.res(results, 'Owner cannot edit, resubmit or delete a rejected job', 'updated 0, deleted 0, still rejected',
                           v_err || ', still ' || coalesce(v_text, '(gone)'), v_err in ('updated 0, deleted 0') and v_text = 'rejected');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set pay = '€14/h' where id = v_emp_live;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status || ', ' || coalesce(pay, 'no pay') into v_text from public.jobs where id = v_emp_live;
    results := pg_temp.res(results, 'Owner cannot edit a published job and keep it published', 'error, still published, no pay',
                           v_err || ', still ' || v_text, v_err like 'error:%' and v_text = 'published, no pay');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select coalesce(sum(apply_clicks), -1) || ' clicks on ' || count(*) || ' job(s), '
             || count(*) filter (where job_id not in (select id from public.jobs j where j.company_id = v_co_emp)) || ' not theirs'
        into v_text from public.my_job_stats() where job_id = v_emp_live or job_id = v_emp2_live;
      perform set_config('role', 'none', true);
      v_err := v_text;
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'my_job_stats: an owner gets their own job''s apply clicks', '2 clicks on 1 job(s), 0 not theirs', v_err,
                           v_err = '2 clicks on 1 job(s), 0 not theirs');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp2, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.my_job_stats() where job_id in (v_emp_live, v_emp_draft, v_job_live);
      select count(*) into v_rows from public.my_job_stats();
      perform set_config('role', 'none', true);
      v_err := v_count || ' rows of other companies, ' || v_rows || ' row(s) in total';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'my_job_stats: another company sees none of these numbers, only its own job', '0 rows of other companies, 1 row(s) in total',
                           v_err, v_err = '0 rows of other companies, 1 row(s) in total');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.my_job_stats();
      perform set_config('role', 'none', true);
      v_err := v_count || ' rows';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'my_job_stats: a student gets no numbers', '0 rows', v_err, v_err = '0 rows');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select count(*) into v_count from public.my_job_stats();
      perform set_config('role', 'none', true);
      v_err := v_count || ' rows';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'my_job_stats: anon cannot call it', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select j.title || ' by ' || c.name || coalesce(', ' || c.website, '') into v_text
      from public.jobs j join public.companies c on c.id = j.company_id
      where j.id = v_job_live and j.status = 'published' and c.status = 'approved';
      perform set_config('role', 'none', true);
      v_err := coalesce(v_text, 'nothing');
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon can still read a live job with its company (what the job board needs)', 'Check live job by Check Co (approved)',
                           v_err, v_err = 'Check live job by Check Co (approved)');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_emp_live, 'changes_requested', 'Old note');
      perform public.admin_review_job(v_emp_live, 'published', null);
      perform set_config('role', 'none', true);
    exception when others then null;
    end;
    select status || ', note ' || coalesce(review_note, '(none)') into v_text from public.jobs where id = v_emp_live;
    results := pg_temp.res(results, 'Publishing clears an earlier review note', 'published, note (none)', v_text, v_text = 'published, note (none)');

    -- ----------------------------------------------------------------------
    -- Moderation: job reports, admin decisions and the moderation log
    -- ----------------------------------------------------------------------
    select string_agg(x, ', ') into v_err from (
      select r || ':' || p from unnest(array['anon', 'authenticated']) r,
             unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
      where has_table_privilege(r, 'public.moderation_log', p)
      union all
      select r || ':column ' || p from unnest(array['anon', 'authenticated']) r, unnest(array['INSERT', 'UPDATE']) p
      where has_any_column_privilege(r, 'public.moderation_log', p)
    ) s(x);
    results := pg_temp.res(results, 'Nobody writes moderation_log through the API (only the admin functions do)', 'none',
                           coalesce(v_err, 'none'), v_err is null);

    select string_agg(x, ', ') into v_err from (
      select r || ':' || p from unnest(array['anon', 'authenticated']) r, unnest(array['UPDATE', 'DELETE', 'TRUNCATE']) p
      where has_table_privilege(r, 'public.job_reports', p) or (p = 'UPDATE' and has_any_column_privilege(r, 'public.job_reports', p))
      union all
      select 'anon:INSERT' where has_any_column_privilege('anon', 'public.job_reports', 'INSERT')
      union all
      select 'authenticated:INSERT ' || c from unnest(array['reporter_id', 'status', 'resolution_note', 'resolved_by', 'resolved_at', 'created_at', 'job_title', 'company_name']) c
      where has_column_privilege('authenticated', 'public.job_reports', c, 'INSERT')
    ) s(x);
    results := pg_temp.res(results, 'job_reports: logged-in users insert only job, reason and details; nobody updates or deletes',
                           'none', coalesce(v_err, 'none'), v_err is null);

    select string_agg(f || ' ' || coalesce(nullif(g, ''), 'nobody'), '; ' order by f) into v_text from (
      select f, (select string_agg(case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, ',' order by 1)
                 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 where p.oid = f::regprocedure and a.privilege_type = 'EXECUTE'
                   and (a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated'))) g
      from unnest(array['public.admin_resolve_report(uuid,text)', 'public.admin_job_contact(uuid)', 'public.admin_company_contact(uuid)']) f
    ) s;
    results := pg_temp.res(results, 'admin_resolve_report, admin_job_contact, admin_company_contact: only authenticated can execute them',
                           'public.admin_company_contact(uuid) authenticated; public.admin_job_contact(uuid) authenticated; public.admin_resolve_report(uuid,text) authenticated',
                           v_text, v_text = 'public.admin_company_contact(uuid) authenticated; public.admin_job_contact(uuid) authenticated; public.admin_resolve_report(uuid,text) authenticated');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      insert into public.job_reports (job_id, reason) values (v_job_live, 'scam');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot report a job', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.job_reports (job_id, reason, details) values (v_job_live, 'scam', 'They asked me for a €50 registration fee.');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select id into v_report from public.job_reports where job_id = v_job_live and reporter_id = v_student and status = 'open';
    results := pg_temp.res(results, 'Student can report a live job (control), recorded as theirs and open', 'inserted, theirs',
                           v_err || case when v_report is not null then ', theirs' else ', not found' end, v_err = 'inserted' and v_report is not null);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.job_reports (job_id, reason) values (v_job_live, 'other');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A user cannot open a second report on the same job while one is open', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.job_reports (job_id, reason, status) values (v_emp2_live, 'other', 'resolved');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A user cannot file a report as already resolved', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.job_reports (job_id, reason) values (v_job_draft, 'other');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A user cannot report a job they can''t see (a draft)', 'error', v_err, v_err like 'error:%');

    foreach v_err in array array['student', 'company'] loop
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', case v_err when 'student' then v_student else v_emp end, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        select count(*) into v_count from public.job_reports;
        select count(*) into v_rows from public.moderation_log;
        perform set_config('role', 'none', true);
        v_text := v_count || ' reports, ' || v_rows || ' log rows visible';
      exception when others then v_text := 'error: ' || sqlerrm;
      end;
      results := pg_temp.res(results, 'A ' || v_err || ' cannot read reports (not even their own) or the moderation log',
                             '0 reports, 0 log rows visible', v_text, v_text = '0 reports, 0 log rows visible' or v_text like 'error:%');
    end loop;

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_resolve_report(v_report, 'Not a problem');
      perform set_config('role', 'none', true);
      v_err := 'resolved';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.job_reports where id = v_report;
    results := pg_temp.res(results, 'A non-admin cannot resolve a report', 'error, still open', v_err || ', still ' || v_text,
                           v_err like 'error:%' and v_text = 'open');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.job_reports where id = v_report;
      perform public.admin_resolve_report(v_report, '  ');
      perform set_config('role', 'none', true);
      v_err := 'resolved';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Admin reads reports, but cannot resolve one without a note', 'reads 1, error',
                           'reads ' || v_count || ', ' || case when v_err like 'error:%' then 'error' else v_err end,
                           v_count = 1 and v_err like 'error:%');

    select coalesce(max(id), 0) into v_log_before from public.moderation_log;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_job_live, 'closed', 'Unpublished after a report: asks for a fee.');
      perform public.admin_resolve_report(v_report, 'Job unpublished; asked for a fee.');
      perform set_config('role', 'none', true);
      v_err := 'done';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', job ' || (select status from public.jobs where id = v_job_live)
           || ', report ' || r.status || ', by ' || case when r.resolved_by = v_other then 'the admin' else coalesce(r.resolved_by::text, 'nobody') end
           || ', ' || case when r.resolved_at is not null then 'dated' else 'no date' end
      into v_text from public.job_reports r where r.id = v_report;
    results := pg_temp.res(results, 'Admin unpublishes the job and resolves the report: who and when recorded',
                           'done, job closed, report resolved, by the admin, dated', v_text,
                           v_text = 'done, job closed, report resolved, by the admin, dated');

    select string_agg(action || ' by ' || case when admin_id = v_other then 'the admin' else coalesce(admin_id::text, 'nobody') end
                      || case when created_at is not null then ' (dated)' else '' end, ', ' order by id) into v_text
    from public.moderation_log where id > v_log_before;
    results := pg_temp.res(results, 'Both decisions are in the moderation log with who and when',
                           'job_closed by the admin (dated), report_resolved by the admin (dated)', v_text,
                           v_text = 'job_closed by the admin (dated), report_resolved by the admin (dated)');

    select coalesce(max(id), 0), count(*) into v_log_before, v_rows from public.moderation_log;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_set_company_status(v_co_own, 'approved');
      perform public.admin_set_company_status(v_co_own, 'rejected');
      select count(*) into v_count from public.moderation_log;
      perform set_config('role', 'none', true);
      v_err := 'done, admin reads ' || v_count || ' log rows';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || '; ' || string_agg(action, ', ' order by id) into v_text from public.moderation_log where id > v_log_before;
    results := pg_temp.res(results, 'Company decisions are logged too, and admins can read the log',
                           'done, admin reads ' || (v_rows + 2) || ' log rows; company_approved, company_rejected', v_text,
                           v_text = 'done, admin reads ' || (v_rows + 2) || ' log rows; company_approved, company_rejected');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.job_reports (job_id, reason) values (v_emp_live, 'misleading');
      insert into public.job_reports (job_id, reason) values (v_job_closed, 'other');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A user can report another live job, but not a closed one', 'error',
                           v_err, v_err like 'error:%' and exists (select 1 from public.job_reports where job_id = v_emp_live and reporter_id = v_student) is false);

    insert into public.job_contacts (job_id, apply_url, apply_email) values (v_emp_live, 'https://check-emp.example/jobs', null)
      on conflict (job_id) do nothing;
    v_text := '';
    foreach v_err in array array['admin', 'owner', 'student'] loop
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub',
          case v_err when 'admin' then v_other when 'owner' then v_emp else v_student end, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        v_text := v_text || v_err || ': ' || coalesce((select apply_url from public.admin_job_contact(v_emp_live)), 'nothing') || '; ';
        perform set_config('role', 'none', true);
      exception when others then v_text := v_text || v_err || ': error; ';
      end;
    end loop;
    results := pg_temp.res(results, 'admin_job_contact: admins only (not even the job''s owner)',
                           'admin: https://check-emp.example/jobs; owner: error; student: error; ', v_text,
                           v_text = 'admin: https://check-emp.example/jobs; owner: error; student: error; ');

    v_text := '';
    foreach v_err in array array['admin', 'owner', 'student'] loop
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub',
          case v_err when 'admin' then v_other when 'owner' then v_emp else v_student end, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        v_text := v_text || v_err || ': ' || coalesce((select login_email from public.admin_company_contact(v_co_emp)), 'nothing') || '; ';
        perform set_config('role', 'none', true);
      exception when others then v_text := v_text || v_err || ': error; ';
      end;
    end loop;
    results := pg_temp.res(results, 'admin_company_contact (with the owner''s login email): admins only',
                           'admin: owner@check-emp.example; owner: error; student: error; ', v_text,
                           v_text = 'admin: owner@check-emp.example; owner: error; student: error; ');

    -- ----------------------------------------------------------------------
    -- Areas and job locations
    -- ----------------------------------------------------------------------
    select string_agg(x, ', ') into v_err from (
      select r || ':' || p from unnest(array['anon', 'authenticated']) r,
             unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
      where has_table_privilege(r, 'public.areas', p)
      union all
      select r || ':column ' || p from unnest(array['anon', 'authenticated']) r, unnest(array['INSERT', 'UPDATE']) p
      where has_any_column_privilege(r, 'public.areas', p)
    ) s(x);
    results := pg_temp.res(results, 'anon and authenticated can only read public.areas', 'SELECT only',
                           coalesce('also: ' || v_err, 'SELECT only'), v_err is null);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select count(*) || ' areas, Elsewhere ' || coalesce(max(case when name = 'Elsewhere in Milan' then
               case when latitude is null then 'without a centre' else 'with a centre' end end), 'missing')
        into v_text from public.areas;
      perform set_config('role', 'none', true);
      v_err := v_text;
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon can read the areas (seeded, "Elsewhere in Milan" has no centre)', '16 areas, Elsewhere without a centre',
                           v_err, v_err like '16 areas, Elsewhere without a centre');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.areas set latitude = 45.0 where id = 1;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'updated ' || v_rows || ' row(s)';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Nobody changes an area through the API (not even an admin)', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, latitude, longitude, show_exact_location, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check private home job', 'other', 4, 'draft', 2, 45.47321, 9.18911, false, array['flexible'], 'hour', 10, 'recurring')
        returning id into v_loc_job;
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', stored ' || coalesce(j.latitude::text || ',' || j.longitude::text, 'nothing')
           || case when j.latitude = a.latitude and j.longitude = a.longitude then ' (the area''s centre)' else ' (not the centre)' end
      into v_text from public.jobs j join public.areas a on a.id = 2 where j.id = v_loc_job;
    results := pg_temp.res(results, '"Only show the area": the exact point sent is replaced by the area''s centre',
                           'inserted, stored 45.472,9.1868 (the area''s centre)', coalesce(v_text, v_err),
                           v_text = 'inserted, stored 45.472,9.1868 (the area''s centre)');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set area_id = 16, latitude = 45.5011, longitude = 9.1022 where id = v_loc_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', stored ' || coalesce(latitude::text || ',' || longitude::text, 'nothing') into v_text from public.jobs where id = v_loc_job;
    results := pg_temp.res(results, '"Only show the area" with "Elsewhere in Milan": no point is stored at all',
                           'updated, stored nothing', v_text, v_text = 'updated, stored nothing');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set area_id = 3, latitude = 45.47612, longitude = 9.20734, show_exact_location = true where id = v_loc_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', stored ' || coalesce(latitude::text || ',' || longitude::text, 'nothing') into v_text from public.jobs where id = v_loc_job;
    results := pg_temp.res(results, 'An exact location is stored as sent (control)', 'updated, stored 45.47612,9.20734', v_text,
                           v_text = 'updated, stored 45.47612,9.20734');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set show_exact_location = false where id = v_loc_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', stored ' || coalesce(latitude::text || ',' || longitude::text, 'nothing') into v_text from public.jobs where id = v_loc_job;
    results := pg_temp.res(results, 'Switching a job to "only show the area" also replaces the point already stored',
                           'updated, stored 45.4745,9.205', v_text, v_text = 'updated, stored 45.4745,9.205');

    foreach v_text in array array['Rome', 'half a pair'] loop
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        if v_text = 'Rome' then
          update public.jobs set show_exact_location = true, latitude = 41.9028, longitude = 12.4964 where id = v_loc_job;
        else
          update public.jobs set show_exact_location = true, latitude = 45.47, longitude = null where id = v_loc_job;
        end if;
        perform set_config('role', 'none', true);
        v_err := 'updated';
      exception when others then v_err := 'error: ' || sqlerrm;
      end;
      results := pg_temp.res(results, 'Coordinates are refused: ' || case when v_text = 'Rome' then 'outside the Milan metro area' else 'latitude without longitude' end,
                             'error', v_err, v_err like 'error:%');
    end loop;

    update public.jobs set area_id = 3, latitude = 45.47612, longitude = 9.20734, show_exact_location = true where id = v_emp_live;
    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select a.name || ' ' || j.latitude || ',' || j.longitude || ' exact ' || j.show_exact_location into v_text
      from public.jobs j join public.areas a on a.id = j.area_id where j.id = v_emp_live;
      perform set_config('role', 'none', true);
      v_err := coalesce(v_text, 'nothing');
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon can read a live job''s area and location (the map needs them)', 'Porta Venezia 45.47612,9.20734 exact true',
                           v_err, v_err = 'Porta Venezia 45.47612,9.20734 exact true');

    -- ----------------------------------------------------------------------
    -- Metro stations, categories, publication date
    -- ----------------------------------------------------------------------
    select string_agg(x, ', ') into v_err from (
      select r || ':' || p from unnest(array['anon', 'authenticated']) r,
             unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
      where has_table_privilege(r, 'public.metro_stations', p)
      union all
      select r || ':column ' || p from unnest(array['anon', 'authenticated']) r, unnest(array['INSERT', 'UPDATE']) p
      where has_any_column_privilege(r, 'public.metro_stations', p)
    ) s(x);
    results := pg_temp.res(results, 'anon and authenticated can only read public.metro_stations', 'SELECT only',
                           coalesce('also: ' || v_err, 'SELECT only'), v_err is null);

    select string_agg(x, ', ') into v_err from (
      select r || ':' || p || ' ' || c from unnest(array['anon', 'authenticated']) r, unnest(array['INSERT', 'UPDATE']) p,
             unnest(array['nearest_station_id', 'nearest_station_m', 'published_at']) c
      where has_column_privilege(r, 'public.jobs', c, p)
    ) s(x);
    results := pg_temp.res(results, 'Only the database sets a job''s nearest station and publication date (no write grants)', 'none',
                           coalesce(v_err, 'none'), v_err is null);

    -- Two test stations: one about 300 m from the test point, one further away.
    -- The test point (45.30, 8.80) is inside the allowed box but far from every
    -- real station, so the real stations never come nearer than the test ones.
    insert into public.metro_stations (name, lines, latitude, longitude)
      values ('Check Station Near', array['M1'], 45.30 + 0.0027, 8.80) returning id into v_st_a;
    insert into public.metro_stations (name, lines, latitude, longitude)
      values ('Check Station Far', array['M2', 'M3'], 45.30 - 0.0100, 8.80) returning id into v_st_b;

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set area_id = 16, latitude = 45.30, longitude = 8.80, show_exact_location = true, category = 'hospitality'
        where id = v_loc_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || coalesce((select name from public.metro_stations where id = nearest_station_id), 'no station')
           || ' ' || case when nearest_station_m between 290 and 310 then 'about 300 m' else coalesce(nearest_station_m::text, '?') || ' m' end
      into v_text from public.jobs where id = v_loc_job;
    results := pg_temp.res(results, 'An exact location gets its nearest station and the distance', 'updated, Check Station Near about 300 m',
                           v_text, v_text = 'updated, Check Station Near about 300 m');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set show_exact_location = false where id = v_loc_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || coalesce(nearest_station_id::text, 'no station') || ', ' || coalesce(nearest_station_m::text, 'no distance')
      into v_text from public.jobs where id = v_loc_job;
    results := pg_temp.res(results, 'A job that shows only its area gets no station', 'updated, no station, no distance', v_text,
                           v_text = 'updated, no station, no distance');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set nearest_station_id = v_st_b, nearest_station_m = 5 where id = v_loc_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An owner cannot set the nearest station themselves', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set category = 'gambling' where id = v_loc_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A job category outside the list is refused', 'error', v_err, v_err like 'error:%');

    -- The categories (20261210120000): the eight first ones plus childcare,
    -- pet_care and home_help, nothing else.
    select string_agg(v, ', ' order by v) into v_text
    from (select (regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g'))[1] as v
          from pg_constraint c where c.conname = 'jobs_category_check' and c.conrelid = 'public.jobs'::regclass) x;
    results := pg_temp.res(results, 'jobs.category allows exactly the eleven categories',
      'childcare, events, home_help, hospitality, marketing_social, office_admin, other, pet_care, retail, tech, tutoring_education', coalesce(v_text, 'none'),
      v_text = 'childcare, events, home_help, hospitality, marketing_social, office_admin, other, pet_care, retail, tech, tutoring_education');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_emp_draft2, 'published', null);
      perform set_config('role', 'none', true);
      v_err := 'published';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select published_at into v_pub from public.jobs where id = v_emp_draft2;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set pay = '€15/h', status = 'pending' where id = v_emp_draft2;
      perform set_config('role', 'none', true);
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_emp_draft2, 'published', null);
      perform set_config('role', 'none', true);
    exception when others then v_err := v_err || ' then error: ' || sqlerrm;
    end;
    select v_err || ', ' || case when v_pub is null then 'no date' when published_at = v_pub then 'first date kept after republishing' else 'date changed' end
      into v_text from public.jobs where id = v_emp_draft2;
    results := pg_temp.res(results, 'Publishing sets published_at once; republishing after an edit keeps the first date',
                           'published, first date kept after republishing', v_text, v_text = 'published, first date kept after republishing');

    update public.jobs set nearest_station_id = v_st_a, nearest_station_m = 300, category = 'tutoring_education' where id = v_emp_live;
    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select j.category || ', ' || s.name || ' (' || array_to_string(s.lines, ' ') || ') ' || j.nearest_station_m || ' m, '
             || case when j.published_at is not null then 'published date' else 'no date' end
        into v_text
      from public.jobs j join public.metro_stations s on s.id = j.nearest_station_id where j.id = v_emp_live;
      perform set_config('role', 'none', true);
      v_err := coalesce(v_text, 'nothing');
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon can read a live job''s category, station and publication date',
                           'tutoring_education, Check Station Near (M1) 300 m, published date', v_err,
                           v_err = 'tutoring_education, Check Station Near (M1) 300 m, published date');

    -- ----------------------------------------------------------------------
    -- Saved jobs
    -- ----------------------------------------------------------------------
    select string_agg(x, ', ') into v_err from (
      select 'anon:' || p from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
      where has_table_privilege('anon', 'public.saved_jobs', p) or (p in ('SELECT', 'INSERT', 'UPDATE') and has_any_column_privilege('anon', 'public.saved_jobs', p))
      union all
      select 'authenticated:' || p from unnest(array['UPDATE', 'TRUNCATE']) p
      where has_table_privilege('authenticated', 'public.saved_jobs', p) or (p = 'UPDATE' and has_any_column_privilege('authenticated', 'public.saved_jobs', p))
      union all
      select 'authenticated:INSERT ' || c from unnest(array['user_id', 'created_at']) c
      where has_column_privilege('authenticated', 'public.saved_jobs', c, 'INSERT')
    ) s(x);
    results := pg_temp.res(results, 'saved_jobs: nothing for anon; logged-in users insert only job_id, never update',
                           'none', coalesce(v_err, 'none'), v_err is null);

    select coalesce(nullif(g, ''), 'nobody') into v_text from (
      select string_agg(case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, ',' order by 1) g
      from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where p.oid = 'public.my_saved_jobs()'::regprocedure and a.privilege_type = 'EXECUTE'
        and (a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated'))
    ) s;
    results := pg_temp.res(results, 'my_saved_jobs: only authenticated can execute it', 'authenticated', v_text, v_text = 'authenticated');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.saved_jobs (job_id) values (v_emp2_live);
      perform set_config('role', 'none', true);
      v_err := 'saved';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || case when exists (select 1 from public.saved_jobs where user_id = v_student and job_id = v_emp2_live) then ', as theirs' else ', not found' end
      into v_text;
    results := pg_temp.res(results, 'A student can save a live job, recorded as theirs (control)', 'saved, as theirs', v_text, v_text = 'saved, as theirs');

    foreach v_text in array array['twice', 'a draft', 'for someone else', 'as a company'] loop
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', case when v_text = 'as a company' then v_emp else v_student end,
                           'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        if v_text = 'twice' then insert into public.saved_jobs (job_id) values (v_emp2_live);
        elsif v_text = 'a draft' then insert into public.saved_jobs (job_id) values (v_job_draft);
        elsif v_text = 'for someone else' then insert into public.saved_jobs (user_id, job_id) values (v_leaver_co, v_job_live);
        else insert into public.saved_jobs (job_id) values (v_emp2_live);
        end if;
        perform set_config('role', 'none', true);
        v_err := 'saved';
      exception when others then v_err := 'error: ' || sqlerrm;
      end;
      results := pg_temp.res(results, 'Saving is refused: ' || v_text, 'error', v_err, v_err like 'error:%');
    end loop;

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_late, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.saved_jobs;
      delete from public.saved_jobs where user_id = v_student;
      get diagnostics v_rows = row_count;
      select count(*) into v_count_text from public.my_saved_jobs();
      perform set_config('role', 'none', true);
      v_err := v_count || ' visible, ' || v_rows || ' deleted, ' || v_count_text || ' from my_saved_jobs';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Another student can''t see, delete or list someone''s saved jobs', '0 visible, 0 deleted, 0 from my_saved_jobs',
                           v_err, v_err = '0 visible, 0 deleted, 0 from my_saved_jobs');

    update public.jobs set status = 'closed' where id = v_emp2_live;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select string_agg(title || ' (' || case when live then 'live' else 'no longer available' end || ')', ', ') into v_text
      from public.my_saved_jobs();
      perform set_config('role', 'none', true);
      v_err := coalesce(v_text, 'nothing');
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'my_saved_jobs shows a saved job that closed as no longer available', 'Check emp2 live (no longer available)',
                           v_err, v_err = 'Check emp2 live (no longer available)');
    update public.jobs set status = 'published' where id = v_emp2_live;

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      delete from public.saved_jobs where job_id = v_emp2_live;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'removed ' || v_rows;
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A student can remove their own saved job (control)', 'removed 1', v_err, v_err = 'removed 1');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      perform * from public.my_saved_jobs();
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot call my_saved_jobs', 'error', v_err, v_err like 'error:%');

    -- ----------------------------------------------------------------------
    -- On-site jobs need an area (job_area_required)
    -- ----------------------------------------------------------------------

    select string_agg(trg.tgname, ',') || '; ' ||
           case when exists (
             select 1 from unnest(array['public', 'anon', 'authenticated']) r
             where has_function_privilege(r, 'public.job_area_required()', 'EXECUTE')) then 'callable' else 'not callable' end
      into v_text
      from pg_trigger trg where trg.tgrelid = 'public.jobs'::regclass and trg.tgname = 'job_area_required' and not trg.tgisinternal;
    results := pg_temp.res(results, 'The area rule is a trigger on jobs, and nobody can call its function', 'job_area_required; not callable',
                           v_text, v_text = 'job_area_required; not callable');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, remote, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check on-site, submitted without an area', 'gig', 5, 'pending', false, array['flexible'], 'hour', 10, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An owner cannot submit an on-site job without an area', 'error', v_err, v_err like 'error:%area%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, remote, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check on-site draft without an area', 'gig', 5, 'draft', false, array['flexible'], 'hour', 10, 'recurring') returning id into v_area_job;
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An on-site draft can be saved without an area (control)', 'inserted', v_err, v_err = 'inserted');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set status = 'pending' where id = v_area_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_area_job;
    results := pg_temp.res(results, 'That draft cannot be submitted until it has an area', 'error, still draft',
                           v_err || ', still ' || v_text, v_err like 'error:%area%' and v_text = 'draft');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_area_job, 'published', null);
      perform set_config('role', 'none', true);
      v_err := 'published';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_area_job;
    results := pg_temp.res(results, 'An admin cannot publish an on-site job without an area either', 'error, still draft',
                           v_err || ', still ' || v_text, v_err like 'error:%area%' and v_text = 'draft');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set area_id = 5, status = 'pending' where id = v_area_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_area_job;
    results := pg_temp.res(results, 'With an area it can be submitted (the pin stays optional)', 'updated, now pending',
                           v_err || ', now ' || v_text, v_err = 'updated' and v_text = 'pending');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set area_id = null where id = v_area_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select coalesce(area_id::text, 'none') into v_text from public.jobs where id = v_area_job;
    results := pg_temp.res(results, 'A submitted on-site job cannot lose its area', 'error, area 5',
                           v_err || ', area ' || v_text, v_err like 'error:%' and v_text = '5');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, remote, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check remote job without an area', 'other', 5, 'pending', true, array['flexible'], 'hour', 10, 'recurring') returning id into v_remote_job;
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A remote job can be submitted without an area (control)', 'inserted', v_err, v_err = 'inserted');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set remote = false where id = v_remote_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select case when remote then 'remote' else 'on-site' end into v_text from public.jobs where id = v_remote_job;
    results := pg_temp.res(results, 'A submitted remote job without an area cannot become on-site', 'error, still remote',
                           v_err || ', still ' || v_text, v_err like 'error:%' and v_text = 'remote');

    -- ----------------------------------------------------------------------
    -- Schedule and languages on jobs
    -- ----------------------------------------------------------------------

    select string_agg(r || ' ' || p || ' ' || c, '; ' order by r, c, p) into v_text from (
      select r, p, c from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE']) p, unnest(array['schedule', 'languages']) c
      where has_column_privilege(r, 'public.jobs', c, p)
    ) x;
    results := pg_temp.res(results, 'Schedule and languages: everyone reads them, only logged-in users (owners, by policy) write them', 'anon SELECT languages; anon SELECT schedule; authenticated INSERT languages; authenticated SELECT languages; authenticated UPDATE languages; authenticated INSERT schedule; authenticated SELECT schedule; authenticated UPDATE schedule', coalesce(v_text, 'none'), v_text = 'anon SELECT languages; anon SELECT schedule; authenticated INSERT languages; authenticated SELECT languages; authenticated UPDATE languages; authenticated INSERT schedule; authenticated SELECT schedule; authenticated UPDATE schedule');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check bad schedule', 'gig', 5, 'draft', 1, array['brunch'], 'hour', 10, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A schedule value outside the list is refused', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, languages, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check bad language', 'gig', 5, 'draft', 1, array['klingon'], 'hour', 10, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A language outside the list is refused', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check submitted without a schedule', 'gig', 5, 'pending', 1, 'hour', 10, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An owner cannot submit a job without a schedule', 'error', v_err, v_err like 'error:%when the job happens%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, languages, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check draft without a schedule', 'gig', 5, 'draft', 1, array['it', 'en', 'it'], 'hour', 10, 'recurring') returning id into v_sched_job;
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', languages ' || coalesce(array_to_string(languages, ','), '?') into v_text from public.jobs where id = v_sched_job;
    results := pg_temp.res(results, 'A draft can be saved without a schedule; languages are stored sorted, without repeats', 'inserted, languages en,it', coalesce(v_text, v_err), v_text = 'inserted, languages en,it');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set status = 'pending' where id = v_sched_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_sched_job;
    results := pg_temp.res(results, 'That draft cannot be submitted until it has a schedule', 'error, still draft', v_err || ', still ' || v_text, v_err like 'error:%' and v_text = 'draft');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_sched_job, 'published', null);
      perform set_config('role', 'none', true);
      v_err := 'published';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_sched_job;
    results := pg_temp.res(results, 'An admin cannot publish a job without a schedule either', 'error, still draft', v_err || ', still ' || v_text, v_err like 'error:%' and v_text = 'draft');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set schedule = array['weekends', 'flexible', 'weekends'], status = 'pending' where id = v_sched_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || status || ', ' || array_to_string(schedule, ',') into v_text from public.jobs where id = v_sched_job;
    results := pg_temp.res(results, 'With a schedule it can be submitted; stored sorted, without repeats', 'updated, pending, flexible,weekends', coalesce(v_text, v_err), v_text = 'updated, pending, flexible,weekends');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set schedule = '{}' where id = v_sched_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select array_to_string(schedule, ',') into v_text from public.jobs where id = v_sched_job;
    results := pg_temp.res(results, 'A submitted job cannot lose its schedule', 'error, flexible,weekends', v_err || ', ' || v_text, v_err like 'error:%' and v_text = 'flexible,weekends');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select array_to_string(schedule, ',') into v_text from public.jobs where id = v_emp2_live;
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon can read a live job''s schedule', 'read, flexible', v_err || ', ' || coalesce(v_text, 'nothing'), v_err = 'read' and v_text = 'flexible');

    -- ----------------------------------------------------------------------
    -- How often a job happens (job_frequency_required): required to submit
    -- or publish, like the schedule; fires only when status or frequency
    -- change (tests/db/legacy-frequency.sql covers jobs live without one).
    -- ----------------------------------------------------------------------

    select string_agg(trg.tgname || ' ' || regexp_replace(pg_get_triggerdef(trg.oid), '^.* (BEFORE .*) ON .*$', '\1'), ',') || '; ' ||
           case when exists (
             select 1 from unnest(array['public', 'anon', 'authenticated']) r
             where has_function_privilege(r, 'public.job_frequency_required()', 'EXECUTE')) then 'callable' else 'not callable' end
      into v_text
      from pg_trigger trg where trg.tgrelid = 'public.jobs'::regclass and trg.tgname = 'job_frequency_required' and not trg.tgisinternal;
    results := pg_temp.res(results, 'How often: the rule is a trigger on jobs that fires only on new jobs and changes of status or frequency, and nobody can call its function',
                           'job_frequency_required BEFORE INSERT OR UPDATE OF status, frequency; not callable',
                           coalesce(v_text, 'none'), v_text = 'job_frequency_required BEFORE INSERT OR UPDATE OF status, frequency; not callable');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min)
        values (v_co_emp, 'Check submitted without how often', 'gig', 5, 'pending', 1, array['flexible'], 'hour', 10);
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'How often: an owner cannot submit a job without it', 'error', v_err, v_err like 'error:%how often the job happens%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min)
        values (v_co_emp, 'Check draft without how often', 'gig', 5, 'draft', 1, array['flexible'], 'hour', 10) returning id into v_freq_job;
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || coalesce(frequency, 'empty') into v_text from public.jobs where id = v_freq_job;
    results := pg_temp.res(results, 'How often: a draft can be saved without it', 'inserted, empty', coalesce(v_text, v_err), v_text = 'inserted, empty');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set status = 'pending' where id = v_freq_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_freq_job;
    results := pg_temp.res(results, 'How often: that draft cannot be submitted until it has it', 'error, still draft', v_err || ', still ' || v_text, v_err like 'error:%how often%' and v_text = 'draft');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_freq_job, 'published', null);
      perform set_config('role', 'none', true);
      v_err := 'published';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_freq_job;
    results := pg_temp.res(results, 'How often: an admin cannot publish a job without it either', 'error, still draft', v_err || ', still ' || v_text, v_err like 'error:%how often%' and v_text = 'draft');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set frequency = 'one_off', status = 'pending' where id = v_freq_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || status || ', ' || coalesce(frequency, 'empty') into v_text from public.jobs where id = v_freq_job;
    results := pg_temp.res(results, 'How often: with it the job can be submitted', 'updated, pending, one_off', coalesce(v_text, v_err), v_text = 'updated, pending, one_off');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set frequency = null where id = v_freq_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select coalesce(frequency, 'empty') into v_text from public.jobs where id = v_freq_job;
    results := pg_temp.res(results, 'How often: a submitted job cannot lose it', 'error, one_off', v_err || ', ' || v_text, v_err like 'error:%how often%' and v_text = 'one_off');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_freq_job, 'published', null);
      perform set_config('role', 'none', true);
    exception when others then null;
    end;
    begin
      update public.jobs set frequency = null where id = v_freq_job;  -- as the dashboard
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status || ', ' || coalesce(frequency, 'empty') into v_text from public.jobs where id = v_freq_job;
    results := pg_temp.res(results, 'How often: a published job cannot lose it, not even in the dashboard', 'error, published, one_off', v_err || ', ' || coalesce(v_text, 'nothing'), v_err like 'error:%how often%' and v_text = 'published, one_off');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set frequency = null, status = 'closed' where id = v_freq_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || status || ', ' || coalesce(frequency, 'empty') into v_text from public.jobs where id = v_freq_job;
    results := pg_temp.res(results, 'How often: a closed job doesn''t need it', 'updated, closed, empty', coalesce(v_text, v_err), v_text = 'updated, closed, empty');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select frequency into v_text from public.jobs where id = v_emp2_live;
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'How often: anon can read it on a live job', 'read, recurring', v_err || ', ' || coalesce(v_text, 'nothing'), v_err = 'read' and v_text = 'recurring');

    -- ----------------------------------------------------------------------
    -- Structured pay
    -- ----------------------------------------------------------------------

    select string_agg(r || ' ' || p || ' ' || c, '; ' order by r, c, p) into v_text from (
      select r, p, c from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE']) p,
        unnest(array['pay_unit', 'pay_min', 'pay_max', 'pay_hourly']) c
      where has_column_privilege(r, 'public.jobs', c, p)
    ) x;
    results := pg_temp.res(results, 'Structured pay: everyone reads it; owners write unit and amounts, nobody writes pay_hourly', 'anon SELECT pay_hourly; anon SELECT pay_max; anon SELECT pay_min; anon SELECT pay_unit; authenticated SELECT pay_hourly; authenticated INSERT pay_max; authenticated SELECT pay_max; authenticated UPDATE pay_max; authenticated INSERT pay_min; authenticated SELECT pay_min; authenticated UPDATE pay_min; authenticated INSERT pay_unit; authenticated SELECT pay_unit; authenticated UPDATE pay_unit', coalesce(v_text, 'none'), v_text = 'anon SELECT pay_hourly; anon SELECT pay_max; anon SELECT pay_min; anon SELECT pay_unit; authenticated SELECT pay_hourly; authenticated INSERT pay_max; authenticated SELECT pay_max; authenticated UPDATE pay_max; authenticated INSERT pay_min; authenticated SELECT pay_min; authenticated UPDATE pay_min; authenticated INSERT pay_unit; authenticated SELECT pay_unit; authenticated UPDATE pay_unit');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, frequency)
        values (v_co_emp, 'Check submitted without pay', 'gig', 12, 'pending', 1, array['flexible'], 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An owner cannot submit a job without structured pay', 'error', v_err, v_err like 'error:%Set the pay%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, frequency)
        values (v_co_emp, 'Check draft without pay', 'gig', 12, 'draft', 1, array['flexible'], 'recurring') returning id into v_pay_job;
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A draft can be saved without pay (control)', 'inserted', v_err, v_err = 'inserted');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set status = 'pending' where id = v_pay_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_pay_job;
    results := pg_temp.res(results, 'That draft cannot be submitted until it has pay', 'error, still draft', v_err || ', still ' || v_text, v_err like 'error:%' and v_text = 'draft');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_review_job(v_pay_job, 'published', null);
      perform set_config('role', 'none', true);
      v_err := 'published';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status into v_text from public.jobs where id = v_pay_job;
    results := pg_temp.res(results, 'An admin cannot publish a job without pay either', 'error, still draft', v_err || ', still ' || v_text, v_err like 'error:%' and v_text = 'draft');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, pay_max, frequency)
        values (v_co_emp, 'Check max below min', 'gig', 12, 'draft', 1, array['flexible'], 'hour', 13, 11, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'The maximum can''t be below the minimum', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check zero pay', 'gig', 12, 'draft', 1, array['flexible'], 'hour', 0, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Pay must be above €0', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, frequency)
        values (v_co_emp, 'Check unit without amount', 'gig', 12, 'draft', 1, array['flexible'], 'hour', 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A paid unit needs an amount', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_min, frequency)
        values (v_co_emp, 'Check amount without unit', 'gig', 12, 'draft', 1, array['flexible'], 12, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An amount needs a unit', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check odd unit', 'gig', 12, 'draft', 1, array['flexible'], 'week', 100, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'inserted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Only per hour, month or project', 'error', v_err, v_err like 'error:%');

    -- No internships and nothing unpaid (20261112180000_no_internships.sql).
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check internship draft', 'internship', 12, 'draft', 1, array['flexible'], 'hour', 12, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'done';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'No job can be created as an internship, not even a draft', 'error', v_err, v_err like 'error:%not internships%');
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, frequency)
        values (v_co_emp, 'Check unpaid gig', 'gig', 12, 'draft', 1, array['flexible'], 'unpaid_curricular', 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'done';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'No job can be created unpaid', 'error', v_err, v_err like 'error:%only paid jobs%');
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, frequency)
        values (v_co_emp, 'Check curricular internship', 'internship', 12, 'pending', 1, array['flexible'], 'unpaid_curricular', 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'done';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'No job can be submitted as an unpaid curricular internship', 'error', v_err, v_err like 'error:%not internships%');
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set job_type = 'internship' where id = v_pay_job;
      perform set_config('role', 'none', true);
      v_err := 'done';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An owner cannot change a job to an internship', 'error', v_err, v_err like 'error:%not internships%');
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set pay_unit = 'unpaid_curricular', pay_min = null, pay_max = null where id = v_pay_job;
      perform set_config('role', 'none', true);
      v_err := 'done';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An owner cannot change a job to unpaid', 'error', v_err, v_err like 'error:%only paid jobs%');
    select job_type || ', ' || coalesce(pay_unit, 'none') into v_text from public.jobs where id = v_pay_job;
    results := pg_temp.res(results, 'That job is unchanged', 'gig, none', coalesce(v_text, '?'), v_text = 'gig, none');
    select count(*)::text into v_text from public.jobs where title in ('Check internship draft', 'Check unpaid gig', 'Check curricular internship');
    results := pg_temp.res(results, 'None of those jobs exists', '0', v_text, v_text = '0');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set pay_unit = 'hour', pay_min = 12, pay_max = 14, status = 'pending' where id = v_pay_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || status || ', ' || coalesce(pay_hourly::text, 'none') into v_text from public.jobs where id = v_pay_job;
    results := pg_temp.res(results, '€12–14/h: submitted; hourly equivalent is the lower end', 'updated, pending, 12.00', coalesce(v_text, v_err), v_text = 'updated, pending, 12.00');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set pay_unit = 'month', pay_min = 600, pay_max = null where id = v_pay_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || coalesce(pay_hourly::text, 'none') into v_text from public.jobs where id = v_pay_job;
    results := pg_temp.res(results, '€600/month at 12 h/week: ≈ €11.54/h (600 / (12 × 52 / 12))', 'updated, 11.54', coalesce(v_text, v_err), v_text = 'updated, 11.54');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set hours_per_week = 24 where id = v_pay_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || coalesce(pay_hourly::text, 'none') into v_text from public.jobs where id = v_pay_job;
    results := pg_temp.res(results, 'Changing the hours recomputes it (24 h/week: ≈ €5.77/h)', 'updated, 5.77', coalesce(v_text, v_err), v_text = 'updated, 5.77');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set pay_unit = 'project', pay_min = 500 where id = v_pay_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || coalesce(pay_hourly::text, 'none') into v_text from public.jobs where id = v_pay_job;
    results := pg_temp.res(results, 'Per-project pay has no hourly equivalent', 'updated, none', coalesce(v_text, v_err), v_text = 'updated, none');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set pay_hourly = 99 where id = v_pay_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Nobody writes the hourly equivalent', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set pay_unit = null, pay_min = null where id = v_pay_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select coalesce(pay_unit, 'none') into v_text from public.jobs where id = v_pay_job;
    results := pg_temp.res(results, 'A submitted job cannot lose its pay', 'error, project', v_err || ', ' || v_text, v_err like 'error:%' and v_text = 'project');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select pay_unit || ' ' || pay_min || ' ' || coalesce(pay_hourly::text, 'none') into v_text from public.jobs where id = v_emp2_live;
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon can read a live job''s structured pay', 'read, hour 10.00 10.00', v_err || ', ' || coalesce(v_text, 'nothing'), v_err = 'read' and v_text = 'hour 10.00 10.00');

    -- ----------------------------------------------------------------------
    -- Saved searches
    -- ----------------------------------------------------------------------

    select relrowsecurity::text into v_text from pg_class where oid = 'public.saved_searches'::regclass;
    results := pg_temp.res(results, 'RLS is on: public.saved_searches', 'true', v_text, v_text = 'true');

    select string_agg(x, ', ') into v_err from (
      select 'anon:' || p from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
      where has_table_privilege('anon', 'public.saved_searches', p) or (p in ('SELECT', 'INSERT', 'UPDATE') and has_any_column_privilege('anon', 'public.saved_searches', p))
      union all
      select 'authenticated:TRUNCATE' where has_table_privilege('authenticated', 'public.saved_searches', 'TRUNCATE')
      union all
      select 'authenticated:INSERT ' || c from unnest(array['id', 'user_id', 'created_at', 'last_seen_at']) c
      where has_column_privilege('authenticated', 'public.saved_searches', c, 'INSERT')
      union all
      select 'authenticated:UPDATE ' || c from unnest(array['id', 'user_id', 'created_at', 'is_preferences']) c
      where has_column_privilege('authenticated', 'public.saved_searches', c, 'UPDATE')
    ) s(x);
    -- params became updatable in 20261206090100, for the preferences row only
    -- (trigger saved_search_params_locked, checked further down).
    results := pg_temp.res(results, 'saved_searches: nothing for anon; logged-in users insert only name, params and is_preferences, update only name, params and last seen', 'none', coalesce(v_err, 'none'), v_err is null);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.saved_searches (name, params) values ('Check barista search', 'q=barista&area=3&when=weekends') returning id into v_ss;
      perform set_config('role', 'none', true);
      v_err := 'saved';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A student saves a search', 'saved', v_err, v_err = 'saved');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.saved_searches (user_id, name, params) values (v_late, 'Check for someone else', 'q=x');
      perform set_config('role', 'none', true);
      v_err := 'saved';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A student cannot save a search for someone else', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.saved_searches (name, params) values ('Check company search', 'q=x');
      perform set_config('role', 'none', true);
      v_err := 'saved';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A company account cannot save searches', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.saved_searches (name, params) values ('Check odd params', 'q=<script>');
      perform set_config('role', 'none', true);
      v_err := 'saved';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A saved search''s params must look like a query string', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.saved_searches (name, params) select 'Check search ' || n, 'q=x' || n from generate_series(2, 20) n;
      perform set_config('role', 'none', true);
      v_err := 'saved';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A student can keep 20 saved searches (control)', 'saved', v_err, v_err = 'saved');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.saved_searches (name, params) values ('Check search 21', 'q=x21');
      perform set_config('role', 'none', true);
      v_err := 'saved';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select count(*) into v_count from public.saved_searches where user_id = v_student;
    results := pg_temp.res(results, 'At most 20 saved searches per student', 'error, 20 kept', v_err || ', ' || v_count || ' kept', v_err like 'error:%' and v_count = 20);

    delete from public.saved_searches where user_id = v_student and name like 'Check search %';
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_late, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.saved_searches where id = v_ss;
      update public.saved_searches set name = 'Hijacked' where id = v_ss;
      get diagnostics v_rows = row_count;
      v_n := v_rows;
      delete from public.saved_searches where id = v_ss;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Another student can''t see, rename or delete someone''s saved search', 'ran, 0 visible, 0 renamed, 0 deleted', v_err || ', ' || v_count || ' visible, ' || v_n || ' renamed, ' || v_rows || ' deleted', v_err = 'ran' and v_count = 0 and v_n = 0 and v_rows = 0);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.saved_searches set last_seen_at = '2000-01-01', name = 'Check renamed' where id = v_ss;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || name || ', ' || case when last_seen_at >= now() - interval '1 minute' then 'seen now' else 'seen ' || last_seen_at::text end into v_text from public.saved_searches where id = v_ss;
    results := pg_temp.res(results, 'The owner renames it; "last seen" is always the database''s time, not the one sent', 'updated, Check renamed, seen now', v_text, v_text = 'updated, Check renamed, seen now');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      select count(*) into v_count from public.saved_searches;
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot read saved searches', 'error', v_err, v_err like 'error:%');

    -- ----------------------------------------------------------------------
    -- Following companies
    -- ----------------------------------------------------------------------

    select relrowsecurity::text into v_text from pg_class where oid = 'public.company_follows'::regclass;
    results := pg_temp.res(results, 'RLS is on: public.company_follows', 'true', v_text, v_text = 'true');

    select string_agg(x, ', ') into v_err from (
      select 'anon:' || p from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
      where has_table_privilege('anon', 'public.company_follows', p) or (p in ('SELECT', 'INSERT', 'UPDATE') and has_any_column_privilege('anon', 'public.company_follows', p))
      union all
      select 'authenticated:' || p from unnest(array['UPDATE', 'TRUNCATE']) p
      where has_table_privilege('authenticated', 'public.company_follows', p) or (p = 'UPDATE' and has_any_column_privilege('authenticated', 'public.company_follows', p))
      union all
      select 'authenticated:INSERT ' || c from unnest(array['user_id', 'created_at']) c
      where has_column_privilege('authenticated', 'public.company_follows', c, 'INSERT')
    ) s(x);
    results := pg_temp.res(results, 'company_follows: nothing for anon; logged-in users insert only company_id, never update', 'none', coalesce(v_err, 'none'), v_err is null);

    select coalesce(nullif(g, ''), 'nobody') into v_text from (
      select string_agg(case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, ',' order by 1) g
      from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where p.oid = 'public.my_company_follower_count()'::regprocedure and a.privilege_type = 'EXECUTE'
        and (a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated'))
    ) s;
    results := pg_temp.res(results, 'my_company_follower_count: only authenticated can execute it', 'authenticated', v_text, v_text = 'authenticated');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.company_follows (company_id) values (v_co_approved);
      perform set_config('role', 'none', true);
      v_err := 'followed';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A student follows an approved company', 'followed', v_err, v_err = 'followed');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.company_follows (company_id) values (v_co_own);
      perform set_config('role', 'none', true);
      v_err := 'followed';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A student cannot follow a company that isn''t approved', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.company_follows (company_id) values (v_co_approved);
      perform set_config('role', 'none', true);
      v_err := 'followed';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A company account cannot follow companies', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.company_follows (user_id, company_id) values (v_late, v_co_emp);
      perform set_config('role', 'none', true);
      v_err := 'followed';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A student cannot follow on someone else''s behalf', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.company_follows;
      select public.my_company_follower_count() into v_n;
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'The followed company''s owner sees no followers, only the count', 'ran, 0 rows, count 1', v_err || ', ' || v_count || ' rows, count ' || coalesce(v_n::text, '?'), v_err = 'ran' and v_count = 0 and v_n = 1);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select public.my_company_follower_count() into v_n;
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Another company''s count doesn''t include it', 'ran, count 0', v_err || ', count ' || coalesce(v_n::text, '?'), v_err = 'ran' and v_n = 0);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_late, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.company_follows where user_id = v_student;
      delete from public.company_follows where user_id = v_student;
      get diagnostics v_rows = row_count;
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Another student can''t see or remove someone''s follows', 'ran, 0 visible, 0 removed', v_err || ', ' || v_count || ' visible, ' || v_rows || ' removed', v_err = 'ran' and v_count = 0 and v_rows = 0);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      perform public.my_company_follower_count();
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot call my_company_follower_count', 'error', v_err, v_err like 'error:%');

    -- ----------------------------------------------------------------------
    -- Passwords: nothing in public reads auth.users.encrypted_password
    -- (20261130120000_drop_my_has_password.sql). Hosted Supabase Auth gives
    -- every account made by an email code a random password, so it is never
    -- empty and says nothing about whether someone chose one. The site keeps
    -- its own flag in the user's metadata (src/lib/passwordRules.js).
    -- ----------------------------------------------------------------------

    select coalesce(string_agg(p.proname, ', ' order by p.proname), 'none') into v_text
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%encrypted_password%';
    results := pg_temp.res(results, 'No function in public reads encrypted_password', 'none', v_text, v_text = 'none');

    select coalesce(string_agg(p.oid::regprocedure::text, ', '), 'none') into v_text
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = 'my_has_password';
    results := pg_temp.res(results, 'my_has_password() is gone', 'none', v_text, v_text = 'none');

    -- ----------------------------------------------------------------------
    -- Jobs you opened (your own apply clicks)
    -- ----------------------------------------------------------------------

    insert into public.job_clicks (job_id, user_id) values (v_emp2_live, v_student), (v_job_closed, v_student), (v_emp2_live, v_late);
    select coalesce(nullif(g, ''), 'nobody') into v_text from (
      select string_agg(case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, ',' order by 1) g
      from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where p.oid = 'public.my_opened_jobs()'::regprocedure and a.privilege_type = 'EXECUTE'
        and (a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated'))
    ) s;
    results := pg_temp.res(results, 'my_opened_jobs: only authenticated can execute it', 'authenticated', v_text, v_text = 'authenticated');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) filter (where user_id is distinct from v_student), count(*) filter (where user_id = v_student)
        into v_count, v_n from public.job_clicks;
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A student reads only their own apply clicks', 'read, 0 of others, some of theirs', v_err || ', ' || v_count || ' of others, ' || case when v_n > 0 then 'some' else 'none' end || ' of theirs', v_err = 'read' and v_count = 0 and v_n > 0);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select string_agg(title || ' ' || case when live then 'live' else 'not live' end, '; ' order by title) into v_text
        from public.my_opened_jobs() where job_id in (v_emp2_live, v_job_closed);
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'my_opened_jobs lists the caller''s opened jobs, closed ones as not live', 'ran, Check closed job not live; Check emp2 live live', v_err || ', ' || coalesce(v_text, 'nothing'), v_text = 'Check closed job not live; Check emp2 live live');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_late, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.my_opened_jobs() where job_id = v_job_closed;
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'my_opened_jobs doesn''t show other students'' clicks', 'ran, 0', v_err || ', ' || v_count, v_err = 'ran' and v_count = 0);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.job_clicks where job_id in (v_emp_live, v_emp2_live, v_job_live, v_job_closed);
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A non-admin employer reads no apply clicks', 'read, 0', v_err || ', ' || v_count, v_err = 'read' and v_count = 0);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      perform * from public.my_opened_jobs();
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot call my_opened_jobs', 'error', v_err, v_err like 'error:%');

    -- ----------------------------------------------------------------------
    -- Launch audit: the whole API surface
    -- ----------------------------------------------------------------------

    -- One exception: Supabase's own public.rls_auto_enable() (the "Enable
    -- automatic RLS" setting; it runs only from the ensure_rls event trigger),
    -- and only while its whole config is exactly search_path=pg_catalog. The
    -- next row checks that, and that anon and authenticated can't call it.
    select string_agg(p.proname, ', ' order by p.proname) into v_err
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public' and p.prosecdef
      and not ('search_path=""' = any (coalesce(p.proconfig, '{}')))
      and not (p.oid = to_regprocedure('public.rls_auto_enable()')
               and p.proconfig = array['search_path=pg_catalog']);
    results := pg_temp.res(results, 'Every SECURITY DEFINER function uses an empty search_path (set search_path = '''')', 'all', coalesce('not empty: ' || v_err, 'all'), v_err is null);

    -- Supabase creates rls_auto_enable(), not a migration; CI and local
    -- databases don't have it, and then this row passes.
    select case when to_regprocedure('public.rls_auto_enable()') is null then 'absent'
                else coalesce(array_to_string(p.proconfig, ', '), 'no config')
                     || case when has_function_privilege('anon', p.oid, 'EXECUTE') then ', anon can call it' else '' end
                     || case when has_function_privilege('authenticated', p.oid, 'EXECUTE') then ', authenticated can call it' else '' end
           end
    into v_text
    from (select 1) one
    left join pg_proc p on p.oid = to_regprocedure('public.rls_auto_enable()');
    results := pg_temp.res(results, 'Supabase''s rls_auto_enable keeps search_path pinned to pg_catalog and anon and authenticated can''t call it',
                           'absent, or search_path=pg_catalog', v_text, v_text in ('absent', 'search_path=pg_catalog'));

    select string_agg(p.proname, ', ' order by p.proname) into v_err
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public'
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
      and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE');
    results := pg_temp.res(results, 'No function of ours can be called by everyone (PUBLIC)', 'none', coalesce(v_err, 'none'), v_err is null);

    -- The one-off snapshot of 6 December 2026 (20261206090000) was dropped by
    -- 20261206230000: deleted accounts don't live on in a copy.
    select coalesce((select 'schema ' || nspname || ' exists' from pg_namespace where nspname = 'snapshot_20261206'), 'no such schema')
      into v_text;
    results := pg_temp.res(results, 'The snapshot of 6 December 2026 is gone: no schema snapshot_20261206', 'no such schema',
      v_text, to_regnamespace('snapshot_20261206') is null);

    select string_agg(distinct p.proname, ', ' order by p.proname) into v_text
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public'
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
      and has_function_privilege('authenticated', p.oid, 'EXECUTE');
    results := pg_temp.res(results, 'Logged-in users can call exactly these functions, no others', 'accept_terms, admin_analytics, admin_company_contact, admin_job_contact, admin_list_employers, admin_list_students, admin_other_universities, admin_pending_logos, admin_resolve_report, admin_review_job, admin_review_logo, admin_set_company_logo, admin_set_company_status, admin_set_job_status, admin_stats, admin_student_counts, current_account_type, declare_student, delete_my_account, extend_my_job, get_company_contact_email, get_own_job_contact, is_admin, my_company_follower_count, my_company_logo, my_feedback, my_job_stats, my_opened_jobs, my_reports, my_saved_jobs, remove_my_company_logo, reveal_job_contact, set_job_contact, set_my_company_logo', coalesce(v_text, 'none'), v_text = 'accept_terms, admin_analytics, admin_company_contact, admin_job_contact, admin_list_employers, admin_list_students, admin_other_universities, admin_pending_logos, admin_resolve_report, admin_review_job, admin_review_logo, admin_set_company_logo, admin_set_company_status, admin_set_job_status, admin_stats, admin_student_counts, current_account_type, declare_student, delete_my_account, extend_my_job, get_company_contact_email, get_own_job_contact, is_admin, my_company_follower_count, my_company_logo, my_feedback, my_job_stats, my_opened_jobs, my_reports, my_saved_jobs, remove_my_company_logo, reveal_job_contact, set_job_contact, set_my_company_logo');

    select string_agg(c.relname || ':' || pr, ', ' order by c.relname, pr) into v_err
    from pg_class c join pg_namespace ns on ns.oid = c.relnamespace, unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) pr
    where ns.nspname = 'public' and c.relkind = 'r'
      and (has_table_privilege('anon', c.oid, pr) or (pr in ('INSERT', 'UPDATE') and has_any_column_privilege('anon', c.oid, pr)));
    results := pg_temp.res(results, 'anon can''t write to any table', 'none', coalesce(v_err, 'none'), v_err is null);

    select string_agg(tablename || ': ' || policyname, '; ') into v_err from pg_policies
    where schemaname = 'public' and 'public' = any (roles);
    results := pg_temp.res(results, 'No policy applies to every role (each names anon and/or authenticated)', 'none', coalesce(v_err, 'none'), v_err is null);

    -- ----------------------------------------------------------------------
    -- Links and emails from users: http(s) and plain addresses only
    -- ----------------------------------------------------------------------

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.companies set website = 'javascript:alert(1)' where id = v_co_own;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A javascript: website is refused', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.companies set website = 'data:text/html,<b>x</b>' where id = v_co_own;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A data: website is refused', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.companies set website = 'check-site.example' where id = v_co_own;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A website without http(s):// is refused (the site adds it)', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.companies set website = 'https://check-site.example/jobs?x=1' where id = v_co_own;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An https website is accepted (control)', 'updated', v_err, v_err = 'updated');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.companies set contact_email = 'jobs@check.example?bcc=all' where id = v_co_own;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Contact email: an address with ?bcc= is refused', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.companies set contact_email = '"x"@check.example' where id = v_co_own;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Contact email: an address with quotes is refused', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.set_job_contact(v_job_own_draft, 'javascript:alert(document.cookie)', null);
      perform set_config('role', 'none', true);
      v_err := 'set';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A javascript: apply link is refused', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.set_job_contact(v_job_own_draft, 'https://check-site.example/"onmouseover="alert(1)', null);
      perform set_config('role', 'none', true);
      v_err := 'set';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An apply link with quotes in it is refused', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.set_job_contact(v_job_own_draft, null, 'jobs@check.example?subject=x&body=y');
      perform set_config('role', 'none', true);
      v_err := 'set';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An apply email carrying ?subject=&body= is refused', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.set_job_contact(v_job_own_draft, 'https://check-site.example/apply', 'jobs@check.example');
      perform set_config('role', 'none', true);
      v_err := 'set';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A normal apply link and email are accepted (control)', 'set', v_err, v_err = 'set');

    select (select count(*) from public.companies where website !~* '^https?://[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?([/?#][^[:space:]<>"''`]*)?$')
         + (select count(*) from public.companies where contact_email !~* '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$')
         + (select count(*) from public.job_contacts where apply_url !~* '^https?://[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?([/?#][^[:space:]<>"''`]*)?$')
         + (select count(*) from public.job_contacts where apply_email !~* '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$')
      into v_count;
    results := pg_temp.res(results, 'Every saved website, apply link and email fits the rules (older ones included)', '0 that don''t', v_count || ' that don''t', v_count = 0);

    -- ----------------------------------------------------------------------
    -- Daily limits against abuse
    -- ----------------------------------------------------------------------

    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_approved, 'Check live A', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_live_a;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_approved, 'Check live B', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_live_b;

    select string_agg(tg.tgname, ',' order by tg.tgname) into v_text from pg_trigger tg
    where not tg.tgisinternal and tg.tgname in ('feedback_daily_limit', 'reports_daily_limit', 'saves_daily_limit', 'job_submission_limit');
    results := pg_temp.res(results, 'The daily-limit triggers are in place (feedback, reports, saves on three tables, job submissions)', 'feedback_daily_limit,job_submission_limit,reports_daily_limit,saves_daily_limit,saves_daily_limit,saves_daily_limit', coalesce(v_text, 'none'), v_text = 'feedback_daily_limit,job_submission_limit,reports_daily_limit,saves_daily_limit,saves_daily_limit,saves_daily_limit');

    insert into public.feedback (user_id, page, message)
      select v_late, '/check', 'Check limit ' || n
      from generate_series(1, greatest(0, 19 - (select count(*) from public.feedback where user_id = v_late and created_at > now() - interval '1 day')::int)) n;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_late, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.feedback (page, message) values ('/check', 'Check feedback 20');
      perform set_config('role', 'none', true);
      v_err := 'sent';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Feedback: the 20th message of the day goes through (control)', 'sent', v_err, v_err = 'sent');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_late, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.feedback (page, message) values ('/check', 'Check feedback 21');
      perform set_config('role', 'none', true);
      v_err := 'sent';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Feedback: the 21st message of the day is refused with a clear message', 'error: Daily limit reached…', v_err, v_err like 'error: Daily limit reached: you can send feedback up to 20 times a day.%');

    insert into public.job_reports (job_id, reporter_id, reason, status, resolved_at)
      select v_live_a, v_late, 'other', 'resolved', now()
      from generate_series(1, greatest(0, 9 - (select count(*) from public.job_reports where reporter_id = v_late and created_at > now() - interval '1 day')::int)) n;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_late, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.job_reports (job_id, reason) values (v_live_a, 'other');
      perform set_config('role', 'none', true);
      v_err := 'reported';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Reports: the 10th report of the day goes through (control)', 'reported', v_err, v_err = 'reported');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_late, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.job_reports (job_id, reason) values (v_live_b, 'other');
      perform set_config('role', 'none', true);
      v_err := 'reported';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Reports: the 11th report of the day is refused', 'error: Daily limit reached…', v_err, v_err like 'error: Daily limit reached: you can report a job up to 10 times a day.%');

    with made as (
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        select v_co_approved, 'Check bulk ' || n, 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, 'recurring' from generate_series(1, 50) n
      returning id
    )
    insert into public.saved_jobs (user_id, job_id)
      select v_late, id from made
      limit greatest(0, 49 - (
        (select count(*) from public.saved_jobs where user_id = v_late and created_at > now() - interval '1 day')
        + (select count(*) from public.saved_searches where user_id = v_late and created_at > now() - interval '1 day')
        + (select count(*) from public.company_follows where user_id = v_late and created_at > now() - interval '1 day'))::int);
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_late, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.saved_jobs (job_id) values (v_live_b);
      perform set_config('role', 'none', true);
      v_err := 'saved';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Saves: the 50th save, search or follow of the day goes through (control)', 'saved', v_err, v_err = 'saved');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_late, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.company_follows (company_id) values (v_co_emp);
      perform set_config('role', 'none', true);
      v_err := 'followed';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Saves: the 51st (a follow) is refused: saves, searches and follows count together', 'error: Daily limit reached…', v_err, v_err like 'error: Daily limit reached: you can save jobs or searches and follow companies up to 50 times a day.%');

    select count(*) into v_n from public.jobs where company_id = v_co_emp and submitted_at > now() - interval '1 day';
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        select v_co_emp, 'Check submission ' || n, 'gig', 5, 'pending', 1, array['flexible'], 'hour', 10, 'recurring' from generate_series(1, greatest(0, 10 - v_n)) n;
      perform set_config('role', 'none', true);
      v_err := 'submitted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Jobs: a company can submit 10 jobs in a day (control)', 'submitted', v_err, v_err = 'submitted');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check submission 11', 'gig', 5, 'pending', 1, array['flexible'], 'hour', 10, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'submitted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Jobs: the 11th submission of the day is refused', 'error: Daily limit reached…', v_err, v_err like 'error: Daily limit reached: you can submit jobs for review up to 10 times a day.%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_co_emp, 'Check draft after the limit', 'gig', 5, 'draft', 1, array['flexible'], 'hour', 10, 'recurring');
      perform set_config('role', 'none', true);
      v_err := 'saved';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Jobs: drafts can still be saved after the limit (control)', 'saved', v_err, v_err = 'saved');

    select string_agg(r || ' ' || pr, ', ') into v_err from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE']) pr
    where has_column_privilege(r, 'public.jobs', 'submitted_at', pr);
    results := pg_temp.res(results, 'Nobody reads or writes jobs.submitted_at through the API', 'none', coalesce(v_err, 'none'), v_err is null);

    -- ----------------------------------------------------------------------
    -- Own data ("Download my data"): my_feedback, my_reports
    -- ----------------------------------------------------------------------

    insert into public.feedback (user_id, page, message) values (v_student, '/check', 'Check own feedback');
    insert into public.job_reports (job_id, reporter_id, reason, details, status, resolution_note, resolved_at)
      values (v_live_a, v_student, 'misleading', 'Check own report', 'resolved', 'Check internal note', now());
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select string_agg(message, ',') into v_text from public.my_feedback() where message like 'Check %';
      select v_text || ' | ' || string_agg(details || ' ' || status, ',') into v_text from public.my_reports() where details like 'Check %';
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'my_feedback and my_reports return the caller''s own rows', 'read: Check own feedback | Check own report resolved', v_err || ': ' || coalesce(v_text, 'nothing'), v_err = 'read' and v_text = 'Check own feedback | Check own report resolved');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_late, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into v_count from public.my_feedback() where message = 'Check own feedback';
      select v_count + count(*) into v_count from public.my_reports() where details = 'Check own report';
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'They never return someone else''s', 'read, 0', v_err || ', ' || v_count, v_err = 'read' and v_count = 0);

    select string_agg(a, ',') into v_text from (select unnest(proargnames) a from pg_proc where oid = 'public.my_reports()'::regprocedure) x
      where a in ('resolution_note', 'resolved_by', 'reporter_id');
    results := pg_temp.res(results, 'my_reports leaves out the admin''s note and who resolved it', 'none', coalesce(v_text, 'none'), v_text is null);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      perform * from public.my_feedback();
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot call my_feedback', 'error', v_err, v_err like 'error:%');

    -- ----------------------------------------------------------------------
    -- Retention (prepared, off until periods are set)
    -- ----------------------------------------------------------------------

    select string_agg(r || ':' || pr, ', ') into v_err from unnest(array['anon', 'authenticated']) r,
      unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) pr
    where has_table_privilege(r, 'public.retention_settings', pr) or (pr in ('SELECT', 'INSERT', 'UPDATE') and has_any_column_privilege(r, 'public.retention_settings', pr));
    results := pg_temp.res(results, 'No API privileges at all on public.retention_settings', 'none', coalesce(v_err, 'none'), v_err is null);

    select case when has_function_privilege('anon', 'public.run_retention()', 'EXECUTE') or has_function_privilege('authenticated', 'public.run_retention()', 'EXECUTE')
                then 'callable' else 'not callable' end into v_text;
    results := pg_temp.res(results, 'run_retention can''t be called through the API', 'not callable', v_text, v_text = 'not callable');

    if to_regclass('cron.job') is null then
      v_text := 'pg_cron not installed here';
    else
      execute $q$select case when exists (select 1 from cron.job where jobname = 'gigome-retention' and command like '%run_retention%')
                          then 'scheduled' else 'not scheduled' end$q$ into v_text;
    end if;
    results := pg_temp.res(results, 'The daily retention job is scheduled (where pg_cron exists)', 'scheduled', v_text, v_text in ('scheduled', 'pg_cron not installed here'));

    select coalesce(incomplete_signups_days::text, 'empty') || ', ' || coalesce(ended_job_details_days::text, 'empty') || ', '
           || coalesce(click_anonymize_days::text, 'empty') || '; older periods: '
           || coalesce(ended_jobs_days::text, 'empty') || ', ' || coalesce(feedback_days::text, 'empty') || ', '
           || coalesce(resolved_reports_days::text, 'empty') || ', ' || coalesce(inactive_accounts_days::text, 'empty')
           || '; moderation decisions: ' || coalesce(moderation_log_days::text, 'empty')
      into v_text from public.retention_settings where id = 1;
    results := pg_temp.res(results, 'Retention periods (Privacy Notice section 9): incomplete sign-ups 29 days, ended listings 89, apply clicks 179, feedback 364, resolved reports 730, moderation decisions 729; ended jobs and inactive accounts empty',
                           '29, 89, 179; older periods: empty, 364, 730, empty; moderation decisions: 729', v_text, v_text = '29, 89, 179; older periods: empty, 364, 730, empty; moderation decisions: 729');

    -- Old and recent test rows, then run it with every period empty, then set.
    insert into auth.users (id, email, created_at, last_sign_in_at) values
      (v_old_user, 'old.user@check-uni.example', now() - interval '3 years', now() - interval '400 days'),
      (v_old_admin, 'old.admin@check-uni.example', now() - interval '3 years', now() - interval '400 days');
    insert into public.admins (user_id) values (v_old_admin);
    insert into public.feedback (user_id, page, message, created_at) values
      (null, '/check', 'Check old feedback', now() - interval '400 days'),
      (null, '/check', 'Check recent feedback', now() - interval '5 days');
    insert into public.job_reports (job_id, reporter_id, reason, details, status, resolved_at, created_at) values
      (v_live_b, null, 'other', 'Check old resolved report', 'resolved', now() - interval '400 days', now() - interval '401 days'),
      (v_live_b, null, 'other', 'Check old open report', 'open', null, now() - interval '401 days');
    insert into public.moderation_log (admin_id, action, note, created_at) values
      (null, 'company_approved', 'Check old decision', now() - interval '800 days'),
      (null, 'company_approved', 'Check recent decision', now() - interval '5 days');
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, created_at, expires_at, frequency)
      values (v_co_approved, 'Check long expired', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, now() - interval '500 days', now() - interval '400 days', 'recurring');
    update public.retention_settings set ended_jobs_days = null, feedback_days = null, resolved_reports_days = null, inactive_accounts_days = null,
                                         incomplete_signups_days = null, ended_job_details_days = null, click_anonymize_days = null,
                                         moderation_log_days = null where id = 1;
    select public.run_retention() into v_json;
    select case when count(*) = 10 and bool_and(value = '0') then 'all 0' else v_json::text end into v_text from jsonb_each_text(v_json);
    results := pg_temp.res(results, 'With every period empty, retention deletes nothing', 'all 0', v_text, v_text = 'all 0');

    update public.retention_settings set ended_jobs_days = 365, feedback_days = 365, resolved_reports_days = 365, inactive_accounts_days = 365,
                                         moderation_log_days = 365 where id = 1;
    perform public.run_retention();
    select (select count(*) from public.moderation_log where note = 'Check old decision') || ' old/'
           || (select count(*) from public.moderation_log where note = 'Check recent decision') || ' recent decision'
      into v_text;
    results := pg_temp.res(results, 'With a period set, retention deletes only older moderation decisions', '0 old/1 recent decision', v_text, v_text = '0 old/1 recent decision');
    select (select count(*) from public.feedback where message = 'Check old feedback') || ' old/'
           || (select count(*) from public.feedback where message = 'Check recent feedback') || ' recent feedback, '
           || (select count(*) from public.jobs where title = 'Check long expired') || ' long-expired job, '
           || (select count(*) from public.job_reports where details = 'Check old resolved report') || ' old resolved/'
           || (select count(*) from public.job_reports where details = 'Check old open report') || ' old open report, '
           || (select count(*) from auth.users where id = v_old_user) || ' inactive user, '
           || (select count(*) from auth.users where id = v_old_admin) || ' inactive admin, '
           || (select count(*) from auth.users where id = v_student) || ' active student'
      into v_text;
    results := pg_temp.res(results, 'With periods set, retention deletes only what''s older (never admins, never active users)', '0 old/1 recent feedback, 0 long-expired job, 0 old resolved/1 old open report, 0 inactive user, 1 inactive admin, 1 active student', v_text, v_text = '0 old/1 recent feedback, 0 long-expired job, 0 old resolved/1 old open report, 0 inactive user, 1 inactive admin, 1 active student');

    update public.retention_settings set ended_jobs_days = null, feedback_days = null, resolved_reports_days = null, inactive_accounts_days = null,
                                         moderation_log_days = null where id = 1;

    -- ----------------------------------------------------------------------
    -- Job expiry: owners at most 60 days ahead; "Extend by 60 days"
    -- ----------------------------------------------------------------------

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set expires_at = now() + interval '90 days' where id = v_area_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'An owner can''t set a job to show for more than 60 days', 'error', v_err, v_err like 'error:%60 days%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set expires_at = now() + interval '30 days' where id = v_area_job;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, '30 days is fine (control)', 'updated', v_err, v_err = 'updated');

    select reviewed_at into v_ts from public.jobs where id = v_emp_live;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.extend_my_job(v_emp_live);
      perform set_config('role', 'none', true);
      v_err := 'extended';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || status || ', ' || case when expires_at between now() + interval '59 days' and now() + interval '61 days' then '60 days ahead' else expires_at::text end
           || case when reviewed_at is not distinct from v_ts then ', no new review' else ', reviewed again' end into v_text
    from public.jobs where id = v_emp_live;
    results := pg_temp.res(results, 'extend_my_job: a published job of your own goes to 60 days from now, still published, no new review', 'extended, published, 60 days ahead, no new review', v_text, v_text = 'extended, published, 60 days ahead, no new review');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.extend_my_job(v_area_job);
      perform set_config('role', 'none', true);
      v_err := 'extended';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'extend_my_job refuses a job that isn''t published', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.extend_my_job(v_live_a);
      perform set_config('role', 'none', true);
      v_err := 'extended';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'extend_my_job refuses another company''s job', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      perform public.extend_my_job(v_emp_live);
      perform set_config('role', 'none', true);
      v_err := 'extended';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot call extend_my_job', 'error', v_err, v_err like 'error:%');

    -- Extending only within 14 days of expiry; older expired jobs go back to review.
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, expires_at, frequency)
      values (v_co_emp2, 'Check expired 10 days ago', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, now() - interval '10 days', 'recurring')
      returning id into v_exp_recent;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, expires_at, frequency)
      values (v_co_emp2, 'Check expired 20 days ago', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, now() - interval '20 days', 'recurring')
      returning id into v_exp_old;

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp2, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.extend_my_job(v_exp_recent);
      perform set_config('role', 'none', true);
      v_err := 'extended';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || status || ', ' || case when expires_at between now() + interval '59 days' and now() + interval '61 days' then '60 days ahead' else expires_at::text end
      into v_text from public.jobs where id = v_exp_recent;
    results := pg_temp.res(results, 'extend_my_job: a job that expired 10 days ago can still be extended (60 days from now, no review)', 'extended, published, 60 days ahead', v_text, v_text = 'extended, published, 60 days ahead');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp2, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.extend_my_job(v_exp_old);
      perform set_config('role', 'none', true);
      v_err := 'extended';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'extend_my_job refuses a job that expired more than 14 days ago, with a clear message',
                           'error: This job expired more than 14 days ago. Edit it and submit it again for review.', v_err,
                           v_err = 'error: This job expired more than 14 days ago. Edit it and submit it again for review.');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp2, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set expires_at = now() + interval '30 days' where id = v_exp_old;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select status || ', ' || case when expires_at < now() - interval '19 days' then 'still expired' else 'moved to ' || expires_at::text end
      into v_text from public.jobs where id = v_exp_old;
    results := pg_temp.res(results, 'The owner can''t revive it by changing the date while it stays published', 'published, still expired', v_text, v_text = 'published, still expired');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp2, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set status = 'pending', expires_at = now() + interval '30 days' where id = v_exp_old;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || status || case when expires_at > now() then ', new date' else ', old date' end into v_text from public.jobs where id = v_exp_old;
    results := pg_temp.res(results, 'Instead the owner resubmits it: back to review with a new date', 'updated, pending, new date', v_text, v_text = 'updated, pending, new date');

    -- A company that isn't approved (still pending, or rejected after a scam) can't extend.
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, expires_at, frequency)
      values (v_co_own, 'Check job of a company not approved', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, now() + interval '5 days', 'recurring')
      returning id into v_unapproved_job;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_company, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.extend_my_job(v_unapproved_job);
      perform set_config('role', 'none', true);
      v_err := 'extended';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || case when expires_at < now() + interval '6 days' then ', unchanged' else ', moved' end into v_text from public.jobs where id = v_unapproved_job;
    results := pg_temp.res(results, 'extend_my_job refuses a company that isn''t approved', 'error, unchanged', v_text, v_text like 'error:%, unchanged');

    -- ----------------------------------------------------------------------
    -- Admin numbers: admin_stats()
    -- ----------------------------------------------------------------------

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select students || ',' || live_jobs into v_text from public.admin_stats();
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    -- Example listings (supabase/seed/examples.sql) are left out, as in kpis.sql.
    select (select count(*) from public.profiles p join auth.users u on u.id = p.id
             where p.account_type = 'student' and u.email_confirmed_at is not null) || ','
           || (select count(*) from public.jobs j join public.companies c on c.id = j.company_id
               where j.status = 'published' and j.expires_at > now() and c.status = 'approved'
                 and not j.is_example and not c.is_example)
      into v_count_text;
    results := pg_temp.res(results, 'admin_stats gives an admin the same numbers as kpis.sql', v_count_text, v_err || ': ' || coalesce(v_text, '?'), v_err = 'read' and v_text = v_count_text);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform * from public.admin_stats();
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'admin_stats refuses anyone who isn''t an admin', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      perform * from public.admin_stats();
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot call admin_stats', 'error', v_err, v_err like 'error:%');

    -- ----------------------------------------------------------------------
    -- Analytics (20261210190000): /admin/analytics
    -- ----------------------------------------------------------------------

    -- Cloudflare's answer for the last three days (UTC), stored as the
    -- daily job stores it, then read back by an admin. Rolled back with the
    -- rest, so the real numbers come back.
    declare
      v_day date := (now() at time zone 'UTC')::date;
      v_body jsonb;
    begin
      v_body := jsonb_build_object('errors', null, 'data', jsonb_build_object('viewer', jsonb_build_object(
        'accounts', jsonb_build_array(jsonb_build_object(
          'days', jsonb_build_array(
            jsonb_build_object('count', 12, 'sum', jsonb_build_object('visits', 9), 'avg', jsonb_build_object('sampleInterval', 1), 'dimensions', jsonb_build_object('date', v_day - 1)),
            jsonb_build_object('count', 30, 'sum', jsonb_build_object('visits', 20), 'avg', jsonb_build_object('sampleInterval', 10), 'dimensions', jsonb_build_object('date', v_day))),
          'paths', jsonb_build_array(
            jsonb_build_object('count', 8, 'sum', jsonb_build_object('visits', 6), 'dimensions', jsonb_build_object('date', v_day - 1, 'requestPath', '/jobs/' || v_job_live)),
            jsonb_build_object('count', 4, 'sum', jsonb_build_object('visits', 3), 'dimensions', jsonb_build_object('date', v_day - 1, 'requestPath', '/')),
            jsonb_build_object('count', 30, 'sum', jsonb_build_object('visits', 20), 'dimensions', jsonb_build_object('date', v_day, 'requestPath', '/admin'))),
          'places', jsonb_build_array(
            jsonb_build_object('count', 12, 'sum', jsonb_build_object('visits', 9), 'dimensions', jsonb_build_object('date', v_day - 1, 'refererHost', 'L.Instagram.com', 'countryName', 'it')),
            jsonb_build_object('count', 30, 'sum', jsonb_build_object('visits', 0), 'dimensions', jsonb_build_object('date', v_day, 'refererHost', 'gigome.org', 'countryName', 'IT'))),
          'devices', jsonb_build_array(
            jsonb_build_object('count', 42, 'sum', jsonb_build_object('visits', 29), 'dimensions', jsonb_build_object('date', v_day, 'deviceType', 'mobile', 'userAgentBrowser', 'MobileSafari'))))),
        'zones', jsonb_build_array(jsonb_build_object('edge', jsonb_build_array(
          jsonb_build_object('dimensions', jsonb_build_object('date', v_day), 'sum', jsonb_build_object('requests', 500, 'pageViews', 120, 'bytes', 1000, 'threats', 2), 'uniq', jsonb_build_object('uniques', 77))))))));
      -- Only these numbers in the tables (the real ones come back with the rollback).
      delete from public.analytics_breakdown;
      delete from public.analytics_days;
      perform public.analytics_store(v_body, v_day - 2, v_day);
      select string_agg(day - v_day || ':' || page_views || '/' || visits || '/' || coalesce(edge_requests::text, '-') || '/' || sampled, ', ' order by day)
        into v_text from public.analytics_days where day between v_day - 2 and v_day;
      select v_text || '; ' || string_agg(kind || ' ' || value || ' ' || n, ', ' order by kind, value) into v_text
      from (select kind, value, sum(page_views) as n from public.analytics_breakdown
            where day between v_day - 2 and v_day and kind in ('referrer', 'country', 'device') group by kind, value) b;
      v_err := 'stored';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Analytics: Cloudflare''s answer is stored per day (zeros on days without visits) and per kind',
      '-2:0/0/-/false, -1:12/9/-/false, 0:30/20/500/true; country IT 42, device mobile 42, referrer gigome.org 30, referrer l.instagram.com 12',
      v_err || ': ' || coalesce(v_text, '?'),
      v_err = 'stored' and v_text = '-2:0/0/-/false, -1:12/9/-/false, 0:30/20/500/true; country IT 42, device mobile 42, referrer gigome.org 30, referrer l.instagram.com 12');

    begin
      perform public.analytics_store('{"data": null, "errors": [{"message": "authentication error"}]}'::jsonb,
        (now() at time zone 'UTC')::date - 2, (now() at time zone 'UTC')::date);
      v_err := 'stored';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || '; ' || sum(page_views) into v_text from public.analytics_days
    where day between (now() at time zone 'UTC')::date - 2 and (now() at time zone 'UTC')::date;
    results := pg_temp.res(results, 'Analytics: an answer without Web Analytics data is refused and changes nothing', 'error, 42 page views kept',
      v_text, v_text like 'error:%' and v_text like '%; 42');


    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select (a #>> '{totals,page_views}') || '/' || (a #>> '{totals,visits}') || '/' || (a #>> '{totals,job_page_views}')
             || '; days ' || jsonb_array_length(a -> 'daily')
             || '; pages ' || coalesce((select string_agg(x ->> 'value', ', ') from jsonb_array_elements(a -> 'pages') x), '')
             || '; referrers ' || coalesce((select string_agg(x ->> 'value', ', ') from jsonb_array_elements(a -> 'referrers') x), '')
             || '; job listed ' || exists (select 1 from jsonb_array_elements(a -> 'listings') x where x ->> 'id' = v_job_live::text and (x ->> 'views')::int = 8)
        into v_text
      from (select public.admin_analytics(7) as a) q;
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'admin_analytics gives an admin the stored visits, pages (not /admin), outside referrers and views per listing',
      'read: 42/29/8; days 7; pages /jobs/<live job>, /; referrers l.instagram.com; job listed true',
      v_err || ': ' || coalesce(replace(v_text, v_job_live::text, '<live job>'), '?'),
      v_err = 'read' and v_text = '42/29/8; days 7; pages /jobs/' || v_job_live || ', /; referrers l.instagram.com; job listed true');

    -- A token without Zone Analytics: Cloudflare refuses the zone part only.
    -- The visits are stored; the edge columns stay empty.
    begin
      perform public.analytics_store(jsonb_build_object(
        'errors', jsonb_build_array(jsonb_build_object('message', 'not authorized for that zone', 'path', jsonb_build_array('viewer', 'zones', 0))),
        'data', jsonb_build_object('viewer', jsonb_build_object(
          'accounts', jsonb_build_array(jsonb_build_object('days', jsonb_build_array(
            jsonb_build_object('count', 5, 'sum', jsonb_build_object('visits', 4), 'dimensions', jsonb_build_object('date', (now() at time zone 'UTC')::date))))),
          'zones', null))),
        (now() at time zone 'UTC')::date, (now() at time zone 'UTC')::date);
      select 'stored: ' || page_views || '/' || visits || '/' || coalesce(edge_requests::text, '-')
        into v_text from public.analytics_days where day = (now() at time zone 'UTC')::date;
    exception when others then v_text := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Analytics: without Zone Analytics the visits are still stored, the edge totals left empty', 'stored: 5/4/-',
      v_text, v_text = 'stored: 5/4/-');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.admin_analytics(30);
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'admin_analytics refuses anyone who isn''t an admin', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      perform public.admin_analytics(30);
      perform set_config('role', 'none', true);
      v_err := 'read';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot call admin_analytics', 'error', v_err, v_err like 'error:%');

    select string_agg(f || case when has_function_privilege('anon', f, 'EXECUTE') then ' anon' else '' end
                         || case when has_function_privilege('authenticated', f, 'EXECUTE') then ' authenticated' else '' end, ', ')
      into v_text
    from unnest(array['public.analytics_store(jsonb,date,date)', 'public.analytics_daily_job()']) f;
    results := pg_temp.res(results, 'Analytics: the daily job and the store can''t be called through the API',
      'public.analytics_store(jsonb,date,date), public.analytics_daily_job()', v_text,
      v_text = 'public.analytics_store(jsonb,date,date), public.analytics_daily_job()');

    if to_regclass('cron.job') is null then
      v_text := 'pg_cron not installed here';
    else
      execute $q$select case when exists (select 1 from cron.job where jobname = 'gigome-analytics' and command like '%analytics_daily_job%')
                          then 'scheduled' else 'not scheduled' end$q$ into v_text;
    end if;
    results := pg_temp.res(results, 'The daily analytics job is scheduled (where pg_cron exists)', 'scheduled', v_text, v_text in ('scheduled', 'pg_cron not installed here'));

    -- ----------------------------------------------------------------------
    -- Students with any email (migration 20261119130000): how each student
    -- account came about, set only by the database
    -- ----------------------------------------------------------------------

    -- Helper: run one statement as a user; 'ok' or the error.
    create function pg_temp.try_as(p_uid uuid, p_sql text)
    returns text language plpgsql as $f$
    begin
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        execute p_sql;
        perform set_config('role', 'none', true);
        return 'ok';
      exception when others then
        perform set_config('role', 'none', true);
        return 'error: ' || sqlerrm;
      end;
    end;
    $f$;

    declare
      v_sd      uuid := gen_random_uuid();  -- any email, student login: self-declared
      v_sd2     uuid := gen_random_uuid();  -- another, who picks a listed university
      v_sd3     uuid := gen_random_uuid();  -- another, "Other" spelled differently
      v_sd_up   uuid := gen_random_uuid();  -- self-declared; their university is added later
      v_ue      uuid := gen_random_uuid();  -- university email through the student login
      v_co_meta uuid := gen_random_uuid();  -- any email, metadata other than student
      v_co_none uuid := gen_random_uuid();  -- any email, no metadata (employer login)
      v_ue_co   uuid := gen_random_uuid();  -- university email claiming to be a company
      v_hand    uuid := gen_random_uuid();  -- changed by hand in the Table Editor
      v_uni_up  uuid;
      v_live    uuid;
      v_who     uuid;
      v_perm    text[] := '{}';
      v_brera   text;               -- "Accademia di Brera": all / entered their code
      v_cat     text;               -- the live job's category, put back after the childcare checks
      v_cat2    text;
    begin
      insert into auth.users (id, email, raw_user_meta_data) values
        (v_sd,      'sd.check@gmail.example',      '{"signup_as":"student"}'),
        (v_sd2,     'sd2.check@gmail.example',     '{"signup_as":"student"}'),
        -- v_sd, v_sd2 and v_ue entered their code (email_confirmed_at below);
        -- the others never did, so the /admin numbers leave them out.
        (v_sd3,     'sd3.check@gmail.example',     '{"signup_as":"student"}'),
        (v_sd_up,   'sd.later@check-later.example', '{"signup_as":"student"}'),
        (v_ue,      'ue.check@studbocconi.it',     '{"signup_as":"student"}'),
        (v_co_meta, 'co.meta@gmail.example',       '{"signup_as":"admin","account_type":"student","student_verification":"university_email"}'),
        (v_co_none, 'co.none@gmail.example',       null),
        (v_ue_co,   'ue.co@studbocconi.it',        '{"signup_as":"company"}'),
        (v_hand,    'hand.check@gmail.example',    '{"signup_as":"student"}');
      update auth.users set email_confirmed_at = now() where id in (v_sd, v_sd2, v_ue);

      select string_agg(p.account_type || '/' || coalesce(p.student_verification, '-') || '/' || coalesce(u.name, '-'), ', ' order by x.n)
        into v_text
      from unnest(array[v_sd, v_ue, v_student, v_co_meta, v_co_none, v_ue_co]) with ordinality as x(id, n)
      join public.profiles p on p.id = x.id left join public.universities u on u.id = p.university_id;
      results := pg_temp.res(results, 'Sign-up: the database decides the role and the verification method (any email at the student login: self_declared; a listed domain: university_email, whatever the metadata says; anything else: company)',
        'student/self_declared/-, student/university_email/Bocconi University, student/university_email/Bocconi University, company/-/-, company/-/-, student/university_email/Bocconi University',
        v_text, v_text = 'student/self_declared/-, student/university_email/Bocconi University, student/university_email/Bocconi University, company/-/-, company/-/-, student/university_email/Bocconi University');

      -- Nobody sets their own role, method, university or answers from the browser.
      select string_agg(c || ': ' || pg_temp.try_as(v_sd, format('update public.profiles set %s where id = %L', c, v_sd)), '; ' order by c)
        into v_text
      from unnest(array['account_type = ''company''', 'student_verification = ''university_email''',
                        'university_id = ' || quote_literal(v_bocconi), 'other_university = ''Somewhere''',
                        'student_declared_at = now()']) as c;
      select v_text || ' | now ' || account_type || '/' || student_verification || '/' || coalesce(university_id::text, '-') || '/'
             || coalesce(other_university, '-') || '/' || coalesce(student_declared_at::text, '-')
        into v_text from public.profiles where id = v_sd;
      results := pg_temp.res(results, 'A self-declared student cannot change their role, verification method, university or answers directly',
        'every update refused, unchanged', v_text, v_text not like '%: ok%' and v_text like '% | now student/self_declared/-/-/-');

      select pg_temp.try_as(v_student, 'update public.profiles set student_verification = ''self_declared'', account_type = ''company'' where id = auth.uid()')
             || ' | now ' || account_type || '/' || student_verification
        into v_text from public.profiles where id = v_student;
      results := pg_temp.res(results, 'A university-email student cannot change their role or verification method', 'error, unchanged',
        v_text, v_text like 'error:%' and v_text like '% | now student/university_email');

      select pg_temp.try_as(v_co_none, 'update public.profiles set account_type = ''student'' where id = auth.uid()')
             || ' | now ' || account_type into v_text from public.profiles where id = v_co_none;
      results := pg_temp.res(results, 'A company account cannot make itself a student (one email, one role)', 'error, still company',
        v_text, v_text like 'error:%' and v_text like '% | now company');

      -- declare_student: "Which university?", once, self-declared students only.
      v_text := 'company: ' || pg_temp.try_as(v_co_none, format('select public.declare_student(%L, null)', v_bocconi))
             || '; university email: ' || pg_temp.try_as(v_student, format('select public.declare_student(%L, null)', v_bocconi))
             || '; neither: ' || pg_temp.try_as(v_sd, 'select public.declare_student(null, ''   '')')
             || '; both: ' || pg_temp.try_as(v_sd, format('select public.declare_student(%L, ''Somewhere'')', v_bocconi))
             || '; unknown university: ' || pg_temp.try_as(v_sd, format('select public.declare_student(%L, null)', gen_random_uuid()))
             || '; one letter: ' || pg_temp.try_as(v_sd, 'select public.declare_student(null, ''X'')')
             || '; control character: ' || pg_temp.try_as(v_sd, 'select public.declare_student(null, E''Bad\nName'')');
      select v_text || ' | ' || coalesce(other_university, '-') || '/' || coalesce(student_declared_at::text, '-')
        into v_text from public.profiles where id = v_sd;
      results := pg_temp.res(results, 'declare_student refuses companies, university-email students and bad answers', 'every call refused, nothing recorded',
        v_text, v_text not like '%: ok%' and v_text like '% | -/-');

      v_text := pg_temp.try_as(v_sd, 'select public.declare_student(null, ''  Accademia   di  Brera '')')
             || ', again: ' || pg_temp.try_as(v_sd, format('select public.declare_student(%L, null)', v_bocconi));
      select v_text || ' | ' || account_type || '/' || student_verification || '/' || coalesce(university_id::text, '-') || '/'
             || coalesce(other_university, '-') || '/' || case when student_declared_at is null then 'not declared' else 'declared' end
        into v_text from public.profiles where id = v_sd;
      results := pg_temp.res(results, 'declare_student records "Other" (spaces tidied) once; a second call is refused',
        'ok, again: error | student/self_declared/-/Accademia di Brera/declared', v_text,
        v_text like 'ok, again: error:% | student/self_declared/-/Accademia di Brera/declared');

      v_text := pg_temp.try_as(v_sd2, format('select public.declare_student(%L, null)', v_bocconi));
      select v_text || ' | ' || student_verification || '/' || coalesce((select name from public.universities where id = university_id), '-')
        into v_text from public.profiles where id = v_sd2;
      results := pg_temp.res(results, 'declare_student with a listed university: that university, still self-declared (not verified)',
        'ok | self_declared/Bocconi University', v_text, v_text = 'ok | self_declared/Bocconi University');
      perform pg_temp.try_as(v_sd3, 'select public.declare_student(null, ''accademia di brera'')');

      -- Both kinds of students: exactly the same permissions.
      select j.id into v_live from public.jobs j join public.companies c on c.id = j.company_id
      where j.status = 'published' and j.expires_at > now() and c.status = 'approved' and not j.is_example
        and exists (select 1 from public.job_contacts jc where jc.job_id = j.id)
      order by j.created_at limit 1;
      foreach v_who in array array[v_ue, v_sd] loop
        v_text := 'reveal: ' || pg_temp.try_as(v_who, format('select * from public.reveal_job_contact(%L)', v_live))
               || '; save: ' || pg_temp.try_as(v_who, format('insert into public.saved_jobs (job_id) values (%L)', v_live))
               || '; my_saved_jobs: ' || pg_temp.try_as(v_who, 'select * from public.my_saved_jobs()')
               || '; report: ' || pg_temp.try_as(v_who, format('insert into public.job_reports (job_id, reason, details) values (%L, ''other'', ''check'')', v_live))
               || '; follow: ' || pg_temp.try_as(v_who, format('insert into public.company_follows (company_id) values ((select company_id from public.jobs where id = %L))', v_live))
               || '; save a search: ' || pg_temp.try_as(v_who, 'insert into public.saved_searches (name, params) values (''Check'', ''q=check'')')
               || '; create a company: ' || pg_temp.try_as(v_who, 'insert into public.companies (name, terms_accepted_at) values (''Check SD Co'', now())')
               || '; add a job: ' || pg_temp.try_as(v_who, format('insert into public.jobs (company_id, title) values (%L, ''Check'')', v_co_approved))
               || '; reveal a draft: ' || pg_temp.try_as(v_who, format('select * from public.reveal_job_contact(%L)', v_job_draft))
               || '; admin_stats: ' || pg_temp.try_as(v_who, 'select * from public.admin_stats()');
        select v_text || ' | clicks ' || count(*) into v_text from public.job_clicks where user_id = v_who and job_id = v_live;
        v_perm := v_perm || v_text;
      end loop;
      results := pg_temp.res(results, 'A self-declared student has exactly the permissions of a university-email student (same result for every action)',
        'same, and reveal, save, report, follow, saved search ok; company, jobs, a draft and admin refused; 1 click', v_perm[2],
        v_perm[1] = v_perm[2]
        and v_perm[2] like 'reveal: ok; save: ok; my_saved_jobs: ok; report: ok; follow: ok; save a search: ok; create a company: error:%; add a job: error:%; reveal a draft: error:%; admin_stats: error:% | clicks 1');
      -- Leave the live job as it was for the checks below.
      delete from public.job_reports where reporter_id in (v_ue, v_sd);
      delete from public.job_clicks where user_id in (v_ue, v_sd);

      -- Childcare (20261210120000): only students with a university email get
      -- the contact; a self-declared student is refused before any click is
      -- recorded. Other categories: the same for both kinds of students.
      select category into v_cat from public.jobs where id = v_live;
      update public.jobs set category = 'childcare' where id = v_live;
      v_text := 'self-declared: ' || pg_temp.try_as(v_sd, format('select * from public.reveal_job_contact(%L)', v_live));
      select v_text || ' | clicks ' || count(*) into v_text from public.job_clicks where user_id = v_sd and job_id = v_live;
      results := pg_temp.res(results, 'Childcare: a self-declared student cannot reveal the contact, and no click is recorded',
        'self-declared: error: Childcare jobs are open only to students who signed up with their university email. | clicks 0', v_text,
        v_text = 'self-declared: error: Childcare jobs are open only to students who signed up with their university email. | clicks 0');

      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', v_sd, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        perform * from public.reveal_job_contact(v_live);
        perform set_config('role', 'none', true);
        v_text := 'revealed';
      exception when others then
        perform set_config('role', 'none', true);
        get stacked diagnostics v_text = returned_sqlstate;
      end;
      results := pg_temp.res(results, 'Childcare: the refusal has errcode 42501', '42501', v_text, v_text = '42501');

      select pg_temp.try_as(v_ue, format('select * from public.reveal_job_contact(%L)', v_live)) || ' | ' ||
             coalesce((select apply_url from public.job_contacts where job_id = v_live), '-') into v_text;
      select v_text || ' | clicks ' || count(*) into v_text from public.job_clicks where user_id = v_ue and job_id = v_live;
      results := pg_temp.res(results, 'Childcare: a student with a university email reveals the contact, and the click is recorded',
        'ok | clicks 1', v_text, v_text like 'ok | % | clicks 1');
      delete from public.job_clicks where user_id in (v_ue, v_sd);

      v_text := null;
      foreach v_cat2 in array array['pet_care', 'home_help', 'events', 'tutoring_education', 'other'] loop
        update public.jobs set category = v_cat2 where id = v_live;
        v_text := coalesce(v_text || '; ', '') || v_cat2 || ': ' || pg_temp.try_as(v_sd, format('select * from public.reveal_job_contact(%L)', v_live));
      end loop;
      select v_text || ' | clicks ' || count(*) into v_text from public.job_clicks where user_id = v_sd and job_id = v_live;
      results := pg_temp.res(results, 'Other categories, the new ones included, work as before for a self-declared student',
        'pet_care: ok; home_help: ok; events: ok; tutoring_education: ok; other: ok | clicks 5', v_text,
        v_text = 'pet_care: ok; home_help: ok; events: ok; tutoring_education: ok; other: ok | clicks 5');
      delete from public.job_clicks where user_id in (v_ue, v_sd);
      update public.jobs set category = v_cat where id = v_live;

      select count(*) into v_count from information_schema.column_privileges
      where table_schema = 'public' and table_name = 'profiles'
        and column_name in ('account_type', 'student_verification', 'university_id', 'other_university', 'student_declared_at')
        and grantee in ('anon', 'authenticated', 'PUBLIC') and privilege_type in ('INSERT', 'UPDATE');
      results := pg_temp.res(results, 'No insert or update grants on profiles'' role, verification method, university or answers', '0', v_count::text, v_count = 0);

      -- A self-declared student's email domain becomes a university's: verified.
      insert into public.universities (name, email_domains) values ('Check Later University', array['check-later.example']) returning id into v_uni_up;
      select account_type || '/' || student_verification || '/' || coalesce((select name from public.universities where id = university_id), '-')
        into v_text from public.profiles where id = v_sd_up;
      results := pg_temp.res(results, 'Adding a university upgrades a self-declared student with that email domain to university_email',
        'student/university_email/Check Later University', v_text, v_text = 'student/university_email/Check Later University');

      -- By hand in the Table Editor: to company empties the student fields; to student, the email decides.
      update public.profiles set account_type = 'company' where id = v_sd;
      select account_type || '/' || coalesce(student_verification, '-') || '/' || coalesce(other_university, '-') into v_text from public.profiles where id = v_sd;
      update public.profiles set account_type = 'student' where id = v_co_none;
      select v_text || ', ' || account_type || '/' || coalesce(student_verification, '-') into v_text from public.profiles where id = v_co_none;
      results := pg_temp.res(results, 'Changing account_type by hand keeps the student fields consistent', 'company/-/-, student/self_declared',
        v_text, v_text = 'company/-/-, student/self_declared');
      update public.profiles set account_type = 'student' where id = v_sd;  -- back, for the admin numbers below
      perform pg_temp.try_as(v_sd, 'select public.declare_student(null, ''Accademia di Brera'')');

      -- /admin: students by method and university, and the "Other" names.
      v_text := pg_temp.try_as(v_student, 'select * from public.admin_student_counts()')
             || '; ' || pg_temp.try_as(v_sd, 'select * from public.admin_other_universities()');
      results := pg_temp.res(results, 'admin_student_counts and admin_other_universities refuse anyone who isn''t an admin', 'error; error',
        v_text, v_text like 'error:%; error:%');

      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select coalesce(string_agg(name || ' ' || students, ', '), 'none') into v_text from public.admin_other_universities() where name ilike 'accademia di brera';
      select v_text || ' | ' || string_agg(verification || '/' || coalesce(university, '-') || ' ' || students, ', ' order by verification, university)
        into v_text from public.admin_student_counts() where university in ('Other', 'Bocconi University', 'Check Later University');
      perform set_config('role', 'none', true);
      -- Counted independently, as admin_stats() counts: only students who
      -- entered their code (v_sd3 typed the same "Other" name but never did).
      select count(*) || '/' || count(*) filter (where u.email_confirmed_at is not null) into v_brera
      from public.profiles p join auth.users u on u.id = p.id
      where p.account_type = 'student' and lower(p.other_university) = 'accademia di brera';
      select string_agg(student_verification || '/' || u || ' ' || n, ', ' order by student_verification, u) into v_count_text
      from (select p.student_verification, coalesce(un.name, case when p.other_university is not null then 'Other' end) as u, count(*) as n
            from public.profiles p join auth.users au on au.id = p.id left join public.universities un on un.id = p.university_id
            where p.account_type = 'student' and au.email_confirmed_at is not null group by 1, 2) x
      where u in ('Other', 'Bocconi University', 'Check Later University');
      results := pg_temp.res(results, 'admin_other_universities groups the "Other" names (capitals ignored); admin_student_counts splits students by method and university; both count only students who entered their code',
        'Accademia di Brera ' || split_part(v_brera, '/', 2) || ' | ' || v_count_text, v_text,
        v_text = 'Accademia di Brera ' || split_part(v_brera, '/', 2) || ' | ' || v_count_text
          and split_part(v_brera, '/', 1)::int > split_part(v_brera, '/', 2)::int
          and v_count_text like '%self_declared/Other %' and v_count_text like '%self_declared/Bocconi University %');

      -- /admin: the student and employer account lists (migration 20261127120000).
      -- Read only, admins only.
      select string_agg(p.proname || ': ' || coalesce((
               select string_agg(case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, ',' order by 1)
               from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
               where a.privilege_type = 'EXECUTE' and (a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated'))), 'nobody')
             || ', ' || case p.provolatile when 's' then 'stable' when 'i' then 'immutable' else 'volatile' end
             || case when p.prosecdef then ', definer' else ', invoker' end
             || case when 'search_path=""' = any (coalesce(p.proconfig, '{}')) then ', empty search_path' else ', other search_path' end
             || case when p.prosrc ~* '\m(insert|update|delete|truncate|perform|execute)\M' then ', writes' else ', reads only' end,
             '; ' order by p.proname)
        into v_text
      from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
      where ns.nspname = 'public' and p.proname in ('admin_list_students', 'admin_list_employers');
      results := pg_temp.res(results, 'admin_list_students and admin_list_employers: only logged-in users may call them, stable, SECURITY DEFINER with an empty search_path, no writes',
        'admin_list_employers: authenticated, stable, definer, empty search_path, reads only; admin_list_students: authenticated, stable, definer, empty search_path, reads only',
        coalesce(v_text, 'missing'),
        v_text = 'admin_list_employers: authenticated, stable, definer, empty search_path, reads only; admin_list_students: authenticated, stable, definer, empty search_path, reads only');

      v_text := 'student: ' || pg_temp.try_as(v_student, 'select * from public.admin_list_students()')
             || '; ' || pg_temp.try_as(v_student, 'select * from public.admin_list_employers()')
             || ' | self-declared: ' || pg_temp.try_as(v_sd, 'select * from public.admin_list_students()')
             || ' | company owner: ' || pg_temp.try_as(v_company, 'select * from public.admin_list_students()')
             || '; ' || pg_temp.try_as(v_company, 'select * from public.admin_list_employers()');
      begin
        perform set_config('request.jwt.claims', '{"role":"anon"}', true);
        perform set_config('role', 'anon', true);
        perform * from public.admin_list_students();
        perform set_config('role', 'none', true);
        v_text := v_text || ' | anon: ran';
      exception when others then
        perform set_config('role', 'none', true);
        v_text := v_text || ' | anon: error';
      end;
      begin
        perform set_config('request.jwt.claims', '{"role":"anon"}', true);
        perform set_config('role', 'anon', true);
        perform * from public.admin_list_employers();
        perform set_config('role', 'none', true);
        v_text := v_text || '; ran';
      exception when others then
        perform set_config('role', 'none', true);
        v_text := v_text || '; error';
      end;
      results := pg_temp.res(results, 'admin_list_students and admin_list_employers refuse students, company owners and logged-out visitors',
        'every call refused', v_text,
        v_text like 'student: error:%; error:% | self-declared: error:% | company owner: error:%; error:% | anon: error; error');

      -- Independent counts, as the SQL Editor's role.
      select count(*) into v_count from public.profiles where account_type = 'student';
      select count(*) || '/' || count(*) filter (where j.status = 'published' and j.expires_at > now() and c.status = 'approved')
        into v_count_text
      from public.jobs j join public.companies c on c.id = j.company_id where c.id = v_co_approved;

      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      -- A self-declared student who chose "Other", found by part of the email (capitals ignored).
      select string_agg(email || ' | ' || coalesce(university, '-') || ' | ' || coalesce(other_university, '-') || ' | ' || verification
                        || ' | ' || case when signed_up_at is not null then 'signed up' else 'no date' end || ' | total ' || total, ', ')
        into v_text from public.admin_list_students('  SD.Check@Gmail ');
      -- Students found by their university's name (both ways of signing up).
      select v_text || ' || ' || coalesce(max(total)::text, '0') || ' at Bocconi, all of Bocconi: '
             || coalesce(bool_and(university = 'Bocconi University')::text, 'none')
             || ', both methods: ' || (count(distinct verification) = 2)::text
        into v_text from public.admin_list_students('bocconi univ', 0, 100);
      -- Employers: a company owner with a company, and one without.
      select v_text || ' || ' || string_agg(email || ' | ' || coalesce(company_name, '-') || ' | ' || coalesce(company_status, '-')
                        || ' | ' || jobs || '/' || live_jobs || ' | total ' || total, ', ')
        into v_text from public.admin_list_employers('CHECK-APPROVED.example');
      select v_text || ' || ' || string_agg(email || ' | ' || coalesce(company_name, '-') || ' | ' || coalesce(company_status, '-')
                        || ' | ' || jobs || '/' || live_jobs, ', ')
        into v_text from public.admin_list_employers('co.meta@gmail');
      -- Each list holds only its own kind of account.
      select v_text || ' || students matching an employer: ' || count(*) into v_text from public.admin_list_students('check-approved');
      select v_text || ', employers matching a student: ' || count(*) into v_text from public.admin_list_employers('sd.check@gmail');
      perform set_config('role', 'none', true);
      select count(*) into v_rows from public.profiles p join public.universities u on u.id = p.university_id
      where p.account_type = 'student' and u.name = 'Bocconi University';
      results := pg_temp.res(results, 'admin_list_students and admin_list_employers: an admin sees the right rows, found by email, name or university (capitals and spaces ignored), each list only its own accounts',
        'sd.check@gmail.example | - | Accademia di Brera | self_declared | signed up | total 1 || ' || v_rows || ' at Bocconi, all of Bocconi: true, both methods: true || owner@check-approved.example | Check Co (approved) | approved | '
          || v_count_text || ' | total 1 || co.meta@gmail.example | - | - | 0/0 || students matching an employer: 0, employers matching a student: 0',
        v_text,
        v_text = 'sd.check@gmail.example | - | Accademia di Brera | self_declared | signed up | total 1 || ' || v_rows || ' at Bocconi, all of Bocconi: true, both methods: true || owner@check-approved.example | Check Co (approved) | approved | '
          || v_count_text || ' | total 1 || co.meta@gmail.example | - | - | 0/0 || students matching an employer: 0, employers matching a student: 0'
        and v_rows > 1);

      -- Pagination, order, the 100-row cap, and no wildcards in the search.
      select count(*) into v_rows from public.profiles where account_type = 'company';
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select 'students total ' || (select max(total) from public.admin_list_students(null, 0, 2))
          || ', employers total ' || (select max(total) from public.admin_list_employers(null, 0, 2))
          || ', pages overlap: ' || (select count(*) from public.admin_list_students(null, 0, 3) a join public.admin_list_students(null, 3, 3) b on a.id = b.id)
          || ', newest first: ' || (select bool_and(prev is null or signed_up_at <= prev)
                                    from (select signed_up_at, lag(signed_up_at) over (order by ordinality) as prev
                                          from public.admin_list_students(null, 0, 100) with ordinality) x)::text
          || ', rows for limit 1000: ' || (select count(*) from public.admin_list_students(null, 0, 1000))
          || ', for limit 0: ' || (select count(*) from public.admin_list_employers(null, 0, 0))
          || ', "%" and "_" as wildcards: ' || (select count(*) from public.admin_list_students('%')) || '/' || (select count(*) from public.admin_list_employers('_'))
        into v_text;
      perform set_config('role', 'none', true);
      results := pg_temp.res(results, 'admin_list_students and admin_list_employers: total before paging, pages don''t overlap, newest first, at most 100 rows, at least 1, no wildcards',
        'students total ' || v_count || ', employers total ' || v_rows || ', pages overlap: 0, newest first: true, rows for limit 1000: ' || least(v_count, 100)
          || ', for limit 0: 1, "%" and "_" as wildcards: 0/0',
        v_text,
        v_text = 'students total ' || v_count || ', employers total ' || v_rows || ', pages overlap: 0, newest first: true, rows for limit 1000: ' || least(v_count, 100)
          || ', for limit 0: 1, "%" and "_" as wildcards: 0/0'
        and v_count > 6);

      -- Sign-ups that never entered their code stay listed, marked, and aren't
      -- counted (migration 20261207120000): total is every match (for
      -- paging), counted only those who entered their code, as admin_stats().
      select count(*) filter (where u.email_confirmed_at is not null) into v_rows
      from public.profiles p join auth.users u on u.id = p.id where p.account_type = 'student';
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select string_agg(email || ' ' || case when entered_code then 'entered the code' else 'didn''t finish sign-up' end
                        || ', total ' || total || ', counted ' || counted, '; ' order by email collate "C")
        into v_text from public.admin_list_students('check@gmail.example');
      select v_text || ' | all: total ' || max(total) || ', counted ' || max(counted) || ', ' || count(*) filter (where not entered_code) || ' marked on the first page'
        into v_text from public.admin_list_students(null, 0, 100);
      perform set_config('role', 'none', true);
      results := pg_temp.res(results, 'admin_list_students lists sign-ups that never entered their code, marked, and counts only students who entered it',
        'hand.check@gmail.example didn''t finish sign-up, total 4, counted 2; sd.check@gmail.example entered the code, total 4, counted 2; sd2.check@gmail.example entered the code, total 4, counted 2; sd3.check@gmail.example didn''t finish sign-up, total 4, counted 2 | all: total '
          || v_count || ', counted ' || v_rows || ', (some) marked on the first page',
        v_text,
        v_text like 'hand.check@gmail.example didn''t finish sign-up, total 4, counted 2; sd.check@gmail.example entered the code, total 4, counted 2; sd2.check@gmail.example entered the code, total 4, counted 2; sd3.check@gmail.example didn''t finish sign-up, total 4, counted 2 | all: total '
          || v_count || ', counted ' || v_rows || ', % marked on the first page'
        and v_text not like '%, 0 marked on the first page' and v_rows < v_count);
    end;

    -- ----------------------------------------------------------------------
    -- Deleting your own account (delete_my_account)
    -- ----------------------------------------------------------------------
    select coalesce(string_agg(case when grantee = 0 then 'PUBLIC' else grantee::regrole::text end, ', ' order by 1), 'nobody')
      into v_text
    from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.delete_my_account()'::regprocedure and a.privilege_type = 'EXECUTE'
      and (a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated'));
    results := pg_temp.res(results, 'delete_my_account: only authenticated can execute it (not anon, not PUBLIC)',
                           'authenticated', v_text, v_text = 'authenticated');

    select case when p.prosecdef then 'security definer' else 'security invoker' end || ', '
           || coalesce((select c from unnest(p.proconfig) c where c like 'search_path=%'), 'no search_path') || ', '
           || p.pronargs || ' arguments'
      into v_text
    from pg_proc p where p.oid = 'public.delete_my_account()'::regprocedure;
    results := pg_temp.res(results, 'delete_my_account: SECURITY DEFINER, empty search_path, no arguments (it can only act on the caller)',
                           'security definer, search_path="", 0 arguments', v_text,
                           v_text = 'security definer, search_path="", 0 arguments');

    -- A student with feedback and clicks, and a company account with a company, a job, a contact.
    insert into auth.users (id, email) values
      (v_leaver,    'leaver@studbocconi.it'),
      (v_leaver_co, 'owner@check-leaving.example');
    insert into public.feedback (user_id, page, message) values (v_leaver, '/check', 'leaver feedback 1'), (v_leaver, '/check', 'leaver feedback 2');
    insert into public.job_reports (job_id, reporter_id, reason, details) values (v_emp2_live, v_leaver, 'other', 'check leaver report');
    insert into public.saved_jobs (user_id, job_id) values (v_leaver, v_emp2_live), (v_leaver, v_job_live);
    insert into public.saved_searches (user_id, name, params) values (v_leaver, 'Check leaver search', 'q=x');
    insert into public.company_follows (user_id, company_id) values (v_leaver, v_co_approved);
    with c as (
      insert into public.job_clicks (job_id, user_id) values (v_job_live, v_leaver), (v_job_live, v_leaver) returning id
    ) select array_agg(id) into v_clicks from c;
    insert into public.companies (owner_id, name, status) values (v_leaver_co, 'Check Co (leaving)', 'approved') returning id into v_leaver_company;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_leaver_company, 'Check job of a leaving company', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_leaver_job;
    insert into public.job_contacts (job_id, apply_url) values (v_leaver_job, 'https://check.example/leaving');
    insert into public.company_follows (user_id, company_id) values (v_student, v_leaver_company);
    insert into public.job_clicks (job_id, user_id) values (v_leaver_job, v_student);

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      perform public.delete_my_account();
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select count(*) into v_count from auth.users where id in (v_student, v_company, v_other, v_leaver, v_leaver_co);
    results := pg_temp.res(results, 'anon cannot call delete_my_account', 'error, nobody deleted',
                           v_err || ', ' || (5 - v_count) || ' test user(s) deleted', v_err like 'error:%' and v_count = 5);

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_leaver, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.delete_my_account();
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', user ' || case when exists (select 1 from auth.users where id = v_leaver) then 'still there' else 'gone' end
           || ', profile ' || case when exists (select 1 from public.profiles where id = v_leaver) then 'still there' else 'gone' end
      into v_text;
    results := pg_temp.res(results, 'Student can delete their own account: user and profile are gone',
                           'ran, user gone, profile gone', v_text, v_text = 'ran, user gone, profile gone');

    select count(*) into v_count from auth.users where id in (v_student, v_company, v_other, v_lookalike, v_leaver_co);
    select count(*) into v_rows from public.profiles where id in (v_student, v_company, v_other, v_lookalike, v_leaver_co);
    results := pg_temp.res(results, 'delete_my_account deletes only the caller: every other test user and profile is still there',
                           '5 users, 5 profiles', v_count || ' users, ' || v_rows || ' profiles', v_count = 5 and v_rows = 5);

    select count(*) into v_count from public.feedback where message like 'leaver feedback%';
    select count(*) into v_rows from public.feedback where user_id = v_other;
    results := pg_temp.res(results, 'delete_my_account deletes the caller''s feedback, not anyone else''s',
                           '0 of theirs left, 1 other kept', v_count || ' of theirs left, ' || v_rows || ' other kept', v_count = 0 and v_rows = 1);

    select count(*) into v_count from public.saved_jobs where user_id = v_leaver;
    results := pg_temp.res(results, 'delete_my_account deletes the caller''s saved jobs', '0 left', v_count || ' left', v_count = 0);

    select (select count(*) from public.saved_searches where user_id = v_leaver) || ' searches, '
           || (select count(*) from public.company_follows where user_id = v_leaver) || ' follows left' into v_text;
    results := pg_temp.res(results, 'delete_my_account deletes the caller''s saved searches and follows', '0 searches, 0 follows left',
                           v_text, v_text = '0 searches, 0 follows left');

    select count(*) || ' kept, ' || count(reporter_id) || ' with a reporter' into v_text
    from public.job_reports where details = 'check leaver report';
    results := pg_temp.res(results, 'delete_my_account keeps the caller''s job reports, without a reporter',
                           '1 kept, 0 with a reporter', v_text, v_text = '1 kept, 0 with a reporter');

    select count(*) || ' kept, ' || count(user_id) || ' with a user_id' into v_text
    from public.job_clicks where id = any (v_clicks);
    results := pg_temp.res(results, 'delete_my_account keeps the caller''s clicks, without a user_id',
                           '2 kept, 0 with a user_id', v_text, v_text = '2 kept, 0 with a user_id');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_leaver_co, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.delete_my_account();
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', '
           || (select count(*) from auth.users where id = v_leaver_co) + (select count(*) from public.profiles where id = v_leaver_co) || ' user/profile, '
           || (select count(*) from public.companies where id = v_leaver_company) || ' company, '
           || (select count(*) from public.jobs where id = v_leaver_job) || ' job, '
           || (select count(*) from public.job_contacts where job_id = v_leaver_job) || ' contact left'
      into v_text;
    results := pg_temp.res(results, 'Company account can delete itself: its company, jobs and job contacts go with it',
                           'ran, 0 user/profile, 0 company, 0 job, 0 contact left', v_text,
                           v_text = 'ran, 0 user/profile, 0 company, 0 job, 0 contact left');

    select count(*) into v_count from public.company_follows where company_id = v_leaver_company;
    results := pg_temp.res(results, 'Follows of a deleted company go with it', '0 left', v_count || ' left', v_count = 0);

    select count(*) into v_count from public.companies where id in (v_co_own, v_co_approved);
    select count(*) into v_rows from public.jobs where id = any (test_jobs);
    results := pg_temp.res(results, 'Deleting a company account leaves other companies and jobs alone',
                           '2 companies, 7 jobs', v_count || ' companies, ' || v_rows || ' jobs', v_count = 2 and v_rows = 7);

    -- ----------------------------------------------------------------------
    -- Data protection: accepting the Terms, what the Privacy Notice promises
    -- about who sees what, deleting a user in the dashboard, retention
    -- ----------------------------------------------------------------------

    -- Helper: run one count as a user (null = logged out). 'no access' when
    -- the role may not read the table at all.
    create function pg_temp.seen_as(p_uid uuid, p_sql text)
    returns text language plpgsql as $f$
    declare v bigint;
    begin
      begin
        if p_uid is null then
          perform set_config('request.jwt.claims', '{"role":"anon"}', true);
          perform set_config('role', 'anon', true);
        else
          perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
          perform set_config('role', 'authenticated', true);
        end if;
        execute p_sql into v;
        perform set_config('role', 'none', true);
        return coalesce(v::text, 'nothing');
      exception
        when insufficient_privilege then return 'no access';
        when others then return 'error: ' || sqlerrm;
      end;
    end
    $f$;

    -- A student who used v_emp's listing: clicked Apply, saved it, followed
    -- the company, saved a search, sent feedback and reported the listing.
    insert into auth.users (id, email) values (v_dp_student, 'dp.student@studbocconi.it');
    insert into public.job_clicks (job_id, user_id) values (v_emp_live, v_dp_student);
    insert into public.saved_jobs (user_id, job_id) values (v_dp_student, v_emp_live);
    insert into public.saved_searches (user_id, name, params) values (v_dp_student, 'Check dp search', 'q=dp');
    insert into public.company_follows (user_id, company_id) values (v_dp_student, v_co_emp);
    insert into public.feedback (user_id, page, message) values (v_dp_student, '/check', 'Check dp feedback');
    insert into public.job_reports (job_id, reporter_id, reason, details) values (v_emp_live, v_dp_student, 'other', 'Check dp report');

    -- Accepting the Terms ---------------------------------------------------

    select coalesce(string_agg(r || ':' || pr || ' ' || col, ', '), 'none') into v_text
    from unnest(array['anon', 'authenticated']) r, unnest(array['INSERT', 'UPDATE']) pr,
         unnest(array['terms_version', 'terms_accepted_at']) col
    where has_column_privilege(r, 'public.profiles', col, pr);
    results := pg_temp.res(results, 'Terms acceptance: nobody writes profiles.terms_version or terms_accepted_at through the API',
                           'none', v_text, v_text = 'none');

    select coalesce(string_agg(case when grantee = 0 then 'PUBLIC' else grantee::regrole::text end, ', ' order by 1), 'nobody')
      into v_text
    from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.accept_terms(text)'::regprocedure and a.privilege_type = 'EXECUTE'
      and (a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated'));
    results := pg_temp.res(results, 'accept_terms: only authenticated can execute it (not anon, not PUBLIC)',
                           'authenticated', v_text, v_text = 'authenticated');

    select coalesce(terms_version, 'no version') || ', ' || coalesce(terms_accepted_at::text, 'never') into v_text
    from public.profiles where id = v_dp_student;
    results := pg_temp.res(results, 'A new account has not accepted the Terms yet (it is asked on its first visit)',
                           'no version, never', v_text, v_text = 'no version, never');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_dp_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.profiles set terms_version = '2.0', terms_accepted_at = now() - interval '1 year' where id = v_dp_student;
      perform set_config('role', 'none', true);
      v_err := 'updated';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'A user cannot write their acceptance (or its date) directly', 'error', v_err, v_err like 'error:%');

    v_ts := null;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_dp_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select public.accept_terms('2.0') into v_ts;
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || coalesce(terms_version, 'no version') || ', '
           || case when terms_accepted_at = now() and v_ts = now() then 'the database''s time' else coalesce(terms_accepted_at::text, 'never') end
      into v_text from public.profiles where id = v_dp_student;
    results := pg_temp.res(results, 'accept_terms records the version and the database''s time, for the caller',
                           'ran, 2.0, the database''s time', v_text, v_text = 'ran, 2.0, the database''s time');

    v_n := 0;
    foreach v_text in array array['2.0 or 1=1', '', 'latest', null] loop
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', v_dp_student, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        perform public.accept_terms(v_text);
        perform set_config('role', 'none', true);
      exception when others then v_n := v_n + 1;
      end;
    end loop;
    select v_n || ' refused, still ' || coalesce(terms_version, 'no version') into v_text from public.profiles where id = v_dp_student;
    results := pg_temp.res(results, 'accept_terms refuses anything but a version number', '4 refused, still 2.0', v_text, v_text = '4 refused, still 2.0');

    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
      perform public.accept_terms('2.0');
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'anon cannot call accept_terms', 'error', v_err, v_err like 'error:%');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.accept_terms('2.0');
      perform set_config('role', 'none', true);
      v_err := 'ran';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', ' || coalesce(terms_version, 'no version') into v_text from public.profiles where id = v_emp;
    results := pg_temp.res(results, 'A company account records its acceptance the same way', 'ran, 2.0', v_text, v_text = 'ran, 2.0');

    -- Who sees what (Privacy Notice sections 4 and 5) ----------------------

    -- Control: the student has one row in each table, so the checks below
    -- can't pass by finding nothing.
    select string_agg(x.tbl || ' ' || x.n, ', ' order by x.tbl) into v_text from (
      select 'profiles' tbl, count(*) n from public.profiles where id = v_dp_student
      union all select 'job_clicks', count(*) from public.job_clicks where user_id = v_dp_student
      union all select 'saved_jobs', count(*) from public.saved_jobs where user_id = v_dp_student
      union all select 'saved_searches', count(*) from public.saved_searches where user_id = v_dp_student
      union all select 'company_follows', count(*) from public.company_follows where user_id = v_dp_student
      union all select 'feedback', count(*) from public.feedback where user_id = v_dp_student
      union all select 'job_reports', count(*) from public.job_reports where reporter_id = v_dp_student) x;
    results := pg_temp.res(results, 'Who sees what: the student has a row in each personal table (control)',
                           'company_follows 1, feedback 1, job_clicks 1, job_reports 1, profiles 1, saved_jobs 1, saved_searches 1', v_text,
                           v_text = 'company_follows 1, feedback 1, job_clicks 1, job_reports 1, profiles 1, saved_jobs 1, saved_searches 1');

    -- As an employer whose listing the student used, as another student, and
    -- logged out: none of the student's rows may be visible.
    for t in select * from (values ('an employer whose listing the student used', v_emp),
                                   ('another student', v_student),
                                   ('a logged-out visitor', null::uuid)) w(who, uid) loop
      select string_agg(x.tbl || ': ' || x.seen, ', ' order by x.tbl) into v_text from (
        select y.tbl, pg_temp.seen_as(t.uid, format('select count(*) from public.%I where %I = %L', y.tbl, y.col, v_dp_student)) seen
        from (values ('profiles', 'id'), ('job_clicks', 'user_id'), ('saved_jobs', 'user_id'), ('saved_searches', 'user_id'),
                     ('company_follows', 'user_id'), ('feedback', 'user_id'), ('job_reports', 'reporter_id')) y(tbl, col)) x
      where x.seen not in ('0', 'no access');
      results := pg_temp.res(results, 'Privacy Notice: ' || t.who || ' sees none of a student''s profile, apply clicks, saved jobs, searches, follows, feedback or reports',
                             'none', coalesce(v_text, 'none'), v_text is null);
    end loop;

    select count(*) into v_n from public.job_clicks where job_id = v_emp_live;
    v_text := pg_temp.seen_as(v_emp, format('select apply_clicks from public.my_job_stats() where job_id = %L', v_emp_live));
    select v_text || ' (of ' || v_n || '), columns: ' || string_agg(a, ', ' order by o) into v_text
    from unnest((select proargnames from pg_proc where oid = 'public.my_job_stats()'::regprocedure)) with ordinality u(a, o);
    results := pg_temp.res(results, 'Privacy Notice: the employer gets only the number of apply clicks on its listing, not who',
                           v_n || ' (of ' || v_n || '), columns: job_id, apply_clicks', v_text,
                           v_text = v_n || ' (of ' || v_n || '), columns: job_id, apply_clicks');

    select 'admin ' || pg_temp.seen_as(v_other, format('select count(*) from public.job_clicks where user_id = %L', v_dp_student))
           || ', the student themself ' || pg_temp.seen_as(v_dp_student, format('select count(*) from public.job_clicks where user_id = %L', v_dp_student))
           || ', of anyone else ' || pg_temp.seen_as(v_dp_student, format('select count(*) from public.job_clicks where user_id is distinct from %L', v_dp_student))
      into v_text;
    results := pg_temp.res(results, 'Privacy Notice: only admins read the apply-click log; a student reads only their own',
                           'admin 1, the student themself 1, of anyone else 0', v_text, v_text = 'admin 1, the student themself 1, of anyone else 0');

    select 'admin: feedback ' || pg_temp.seen_as(v_other, format('select count(*) from public.feedback where user_id = %L', v_dp_student))
           || ', reports ' || pg_temp.seen_as(v_other, format('select count(*) from public.job_reports where reporter_id = %L', v_dp_student))
           || ', log ' || case when pg_temp.seen_as(v_other, 'select count(*) from public.moderation_log') ~ '^[0-9]+$' then 'readable' else 'not readable' end
           || '; employer: log ' || pg_temp.seen_as(v_emp, 'select count(*) from public.moderation_log')
           || '; student: log ' || pg_temp.seen_as(v_dp_student, 'select count(*) from public.moderation_log')
      into v_text;
    results := pg_temp.res(results, 'Privacy Notice: only admins read feedback, reports and the moderation log',
                           'admin: feedback 1, reports 1, log readable; employer: log 0 or no access; student: log 0 or no access', v_text,
                           v_text ~ '^admin: feedback 1, reports 1, log readable; employer: log (0|no access); student: log (0|no access)$');

    -- Deleting users in the dashboard (Authentication > Users > Delete) -----
    -- The dashboard deletes the auth.users row directly, without
    -- delete_my_account(): everything must follow from the foreign keys.

    insert into auth.users (id, email) values
      (v_dp_gone,       'dp.gone@studbocconi.it'),
      (v_dp_gone_owner, 'owner@check-dp-gone.example'),
      (v_dp_gone_admin, 'admin@check-dp-gone.example');
    insert into public.admins (user_id) values (v_dp_gone_admin);
    update public.profiles set full_name = 'Check Gone', terms_version = '2.0', terms_accepted_at = now() where id = v_dp_gone;
    insert into public.feedback (user_id, page, message) values (v_dp_gone, '/check', 'Check dp gone feedback');
    insert into public.saved_jobs (user_id, job_id) values (v_dp_gone, v_emp_live);
    insert into public.saved_searches (user_id, name, params) values (v_dp_gone, 'Check dp gone search', 'q=gone');
    insert into public.company_follows (user_id, company_id) values (v_dp_gone, v_co_emp);
    insert into public.job_clicks (job_id, user_id) values (v_emp_live, v_dp_gone) returning id into v_dp_click;
    insert into public.job_reports (job_id, reporter_id, reason, details) values (v_emp_live, v_dp_gone, 'other', 'Check dp gone report');

    insert into public.companies (owner_id, name, status) values (v_dp_gone_owner, 'Check Co (deleted in the dashboard)', 'approved')
      returning id into v_dp_gone_company;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_dp_gone_company, 'Check job of a company deleted in the dashboard', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, 'recurring')
      returning id into v_dp_gone_job;
    insert into public.job_contacts (job_id, apply_email) values (v_dp_gone_job, 'jobs@check-dp-gone.example');
    insert into public.job_clicks (job_id, user_id) values (v_dp_gone_job, v_dp_student);
    insert into public.saved_jobs (user_id, job_id) values (v_dp_student, v_dp_gone_job);
    insert into public.company_follows (user_id, company_id) values (v_dp_student, v_dp_gone_company);
    insert into public.job_reports (job_id, reporter_id, reason, details) values (v_dp_gone_job, v_dp_student, 'scam', 'Check dp report on a deleted company');

    -- The admin's work: a decision on the company, a review, a resolved report.
    insert into public.moderation_log (admin_id, action, company_id, note) values
      (v_dp_gone_admin, 'company_approved', v_dp_gone_company, 'Check dp decision on a deleted company'),
      (v_dp_gone_admin, 'job_published', null, 'Check dp decision by a deleted admin');
    update public.jobs set reviewed_by = v_dp_gone_admin, reviewed_at = now() where id = v_emp_live;
    update public.job_reports set status = 'resolved', resolved_by = v_dp_gone_admin, resolved_at = now(), resolution_note = 'Check dp resolution'
      where details = 'Check dp report';

    -- One at a time, as the dashboard does.
    delete from auth.users where id = v_dp_gone_owner;
    delete from auth.users where id = v_dp_gone_admin;
    delete from auth.users where id = v_dp_gone;

    select (select count(*) from public.profiles where id = v_dp_gone) || ' profile, '
           || (select count(*) from public.feedback where user_id = v_dp_gone or message = 'Check dp gone feedback') || ' feedback, '
           || (select count(*) from public.saved_jobs where user_id = v_dp_gone) || ' saved jobs, '
           || (select count(*) from public.saved_searches where user_id = v_dp_gone or name = 'Check dp gone search') || ' searches, '
           || (select count(*) from public.company_follows where user_id = v_dp_gone) || ' follows'
      into v_text;
    results := pg_temp.res(results, 'Deleting a student in the dashboard: profile (with the Terms acceptance), feedback, saved jobs, searches and follows go with them',
                           '0 profile, 0 feedback, 0 saved jobs, 0 searches, 0 follows', v_text,
                           v_text = '0 profile, 0 feedback, 0 saved jobs, 0 searches, 0 follows');

    select (select count(*) || ' click, ' || count(user_id) || ' with a user' from public.job_clicks where id = v_dp_click) || '; '
           || (select count(*) || ' report, ' || count(reporter_id) || ' with a reporter' from public.job_reports where details = 'Check dp gone report')
      into v_text;
    results := pg_temp.res(results, 'Deleting a student in the dashboard: their apply clicks and reports stay, without them',
                           '1 click, 0 with a user; 1 report, 0 with a reporter', v_text, v_text = '1 click, 0 with a user; 1 report, 0 with a reporter');

    select (select count(*) from public.companies where id = v_dp_gone_company) || ' company, '
           || (select count(*) from public.jobs where id = v_dp_gone_job) || ' job, '
           || (select count(*) from public.job_contacts where job_id = v_dp_gone_job) || ' contact, '
           || (select count(*) from public.job_clicks where job_id = v_dp_gone_job) || ' clicks, '
           || (select count(*) from public.saved_jobs where job_id = v_dp_gone_job) || ' saves, '
           || (select count(*) from public.company_follows where company_id = v_dp_gone_company) || ' follows'
      into v_text;
    results := pg_temp.res(results, 'Deleting a company account in the dashboard: company, listing, contact, and the clicks, saves and follows on it go too',
                           '0 company, 0 job, 0 contact, 0 clicks, 0 saves, 0 follows', v_text,
                           v_text = '0 company, 0 job, 0 contact, 0 clicks, 0 saves, 0 follows');

    select count(*) || ' kept; job: ' || coalesce(string_agg(coalesce(job_id::text, 'empty'), ','), 'none')
           || '; title: ' || coalesce(string_agg(job_title, ','), 'none') || '; company: ' || coalesce(string_agg(company_name, ','), 'none')
           || '; reason: ' || coalesce(string_agg(reason, ','), 'none') || '; reporter: ' || coalesce(string_agg(case when reporter_id = v_dp_student then 'kept' else 'other' end, ','), 'none')
      into v_text from public.job_reports where details = 'Check dp report on a deleted company';
    results := pg_temp.res(results, 'Deleting a company account in the dashboard: the reports on its jobs stay as evidence, with only the job title and company name',
                           '1 kept; job: empty; title: Check job of a company deleted in the dashboard; company: Check Co (deleted in the dashboard); reason: scam; reporter: kept', v_text,
                           v_text = '1 kept; job: empty; title: Check job of a company deleted in the dashboard; company: Check Co (deleted in the dashboard); reason: scam; reporter: kept');

    select (select count(*) || ' decision(s), ' || count(admin_id) || ' with an admin, ' || count(company_id) || ' with a company'
              from public.moderation_log where note in ('Check dp decision on a deleted company', 'Check dp decision by a deleted admin')) || '; review: '
           || (select case when reviewed_by is null and reviewed_at is not null then 'kept without the reviewer' else 'other' end from public.jobs where id = v_emp_live) || '; resolution: '
           || (select case when resolved_by is null and status = 'resolved' and resolution_note is not null then 'kept without the resolver' else 'other' end
                 from public.job_reports where details = 'Check dp report')
      into v_text;
    results := pg_temp.res(results, 'Deleting an admin or a company in the dashboard: moderation decisions, reviews and resolutions stay, without them',
                           '2 decision(s), 0 with an admin, 0 with a company; review: kept without the reviewer; resolution: kept without the resolver', v_text,
                           v_text = '2 decision(s), 0 with an admin, 0 with a company; review: kept without the reviewer; resolution: kept without the resolver');

    -- Every column in public that points at an account, and how many rows
    -- still point at the three deleted ones.
    v_n := 0;
    for t in
      select c.conrelid::regclass::text tbl, a.attname::text col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
    loop
      execute format('select count(*) from %s where %I = any ($1)', t.tbl, t.col)
        into v_count using array[v_dp_gone, v_dp_gone_owner, v_dp_gone_admin];
      v_n := v_n + v_count;
    end loop;
    results := pg_temp.res(results, 'Nothing in public still points at a user deleted in the dashboard', '0 rows', v_n || ' rows', v_n = 0);

    select 'emptied: ' || coalesce(string_agg(x.ref, ', ' order by x.ref) filter (where x.rule = 'n'), 'none')
           || '; blocking: ' || coalesce(string_agg(x.ref, ', ' order by x.ref) filter (where x.rule not in ('c', 'n')), 'none')
      into v_text
    from (
      select c.conrelid::regclass::text || '.' || a.attname as ref, c.confdeltype::text as rule
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
    ) x;
    results := pg_temp.res(results, 'Every reference to an account is deleted with it, except these kept without the person; nothing blocks deleting a user',
                           'emptied: job_clicks.user_id, job_reports.reporter_id, job_reports.resolved_by, jobs.reviewed_by, moderation_log.admin_id; blocking: none',
                           v_text, v_text = 'emptied: job_clicks.user_id, job_reports.reporter_id, job_reports.resolved_by, jobs.reviewed_by, moderation_log.admin_id; blocking: none');

    -- Reports outlive the job -----------------------------------------------

    select case when has_function_privilege('anon', 'public.job_reports_keep_job()', 'EXECUTE')
                  or has_function_privilege('authenticated', 'public.job_reports_keep_job()', 'EXECUTE')
                  or has_function_privilege('anon', 'public.job_reports_keep_company()', 'EXECUTE')
                  or has_function_privilege('authenticated', 'public.job_reports_keep_company()', 'EXECUTE')
                then 'callable' else 'not callable' end
           || ', ' || (select count(*) from pg_trigger where not tgisinternal
                         and tgname in ('job_reports_keep_job', 'job_reports_keep_company')) || ' triggers'
      into v_text;
    results := pg_temp.res(results, 'Reports are kept by two triggers whose functions nobody can call',
                           'not callable, 2 triggers', v_text, v_text = 'not callable, 2 triggers');

    -- A live job of v_emp's company, reported by the student, then taken back
    -- to draft and deleted by its owner through the API.
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, description, frequency)
      values (v_co_emp, 'Check reported then deleted', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, 'Check description', 'recurring')
      returning id into v_kr_job;
    insert into public.job_reports (job_id, reporter_id, reason, details) values (v_kr_job, v_dp_student, 'misleading', 'Check report on a deleted job');
    update public.jobs set status = 'draft' where id = v_kr_job;
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      delete from public.jobs where id = v_kr_job;
      perform set_config('role', 'none', true);
      v_err := 'deleted';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || ', job ' || case when exists (select 1 from public.jobs where id = v_kr_job) then 'still there' else 'gone' end
           || '; report: ' || coalesce((select coalesce(job_id::text, 'no job') || ', ' || coalesce(job_title, 'no title') || ', ' || coalesce(company_name, 'no company')
                                          || ', ' || reason || ', ' || status
                                        from public.job_reports where details = 'Check report on a deleted job'), 'gone')
      into v_text;
    results := pg_temp.res(results, 'An owner deletes a reported job: the report stays, with only the job title and company name',
                           'deleted, job gone; report: no job, Check reported then deleted, Check Emp, misleading, open', v_text,
                           v_text = 'deleted, job gone; report: no job, Check reported then deleted, Check Emp, misleading, open');

    v_text := pg_temp.seen_as(v_dp_student, 'select count(*) from public.my_reports() where job_id is null and job_title = ''Check reported then deleted''');
    results := pg_temp.res(results, 'my_reports still lists the student''s report on a deleted job, with its title', '1', v_text, v_text = '1');

    select count(*) into v_n from public.job_reports where job_id is null and status = 'open' and details = 'Check report on a deleted job';
    v_text := pg_temp.seen_as(v_other, 'select count(*) from public.job_reports where job_id is null and details = ''Check report on a deleted job''');
    results := pg_temp.res(results, 'An admin still reads the report on a deleted job (it stays open until resolved)',
                           '1', v_text, v_text = '1' and v_n = 1);

    -- When a job ended ------------------------------------------------------

    select coalesce(string_agg(r || ':' || pr, ', '), 'none') into v_text
    from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE']) pr
    where has_column_privilege(r, 'public.jobs', 'ended_at', pr);
    results := pg_temp.res(results, 'Nobody reads or writes jobs.ended_at through the API', 'none', v_text, v_text = 'none');

    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
      values (v_co_emp, 'Check dp draft', 'gig', 5, 'draft', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_rt_draft;
    v_text := '';
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set status = 'closed' where id = v_rt_draft;
      perform set_config('role', 'none', true);
      select 'closed: ' || case when ended_at = now() then 'now' else coalesce(ended_at::text, 'empty') end into v_text from public.jobs where id = v_rt_draft;
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_emp, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      update public.jobs set status = 'draft' where id = v_rt_draft;
      perform set_config('role', 'none', true);
      select v_text || ', back to draft: ' || coalesce(ended_at::text, 'empty') into v_text from public.jobs where id = v_rt_draft;
    exception when others then v_text := v_text || ' error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'Closing a job records when it ended; reopening it clears that',
                           'closed: now, back to draft: empty', v_text, v_text = 'closed: now, back to draft: empty');

    -- Retention: the three periods ------------------------------------------

    -- Accounts: 1, 2 never finished signing up (no login for 40 days);
    -- 3 logged in 10 days ago; 4 has a name; 5 accepted the Terms; 6 owns a
    -- company; 7 is an admin; 8 signed up 5 days ago.
    insert into auth.users (id, email, created_at, last_sign_in_at) values
      (v_su[1], 'su.never@check-signup.example', now() - interval '40 days', null),
      (v_su[2], 'su.old@studbocconi.it',         now() - interval '45 days', now() - interval '40 days'),
      (v_su[3], 'su.recent@studbocconi.it',      now() - interval '60 days', now() - interval '10 days'),
      (v_su[4], 'su.named@studbocconi.it',       now() - interval '40 days', now() - interval '40 days'),
      (v_su[5], 'su.terms@check-signup.example', now() - interval '40 days', now() - interval '40 days'),
      (v_su[6], 'su.owner@check-signup.example', now() - interval '40 days', now() - interval '40 days'),
      (v_su[7], 'su.admin@check-signup.example', now() - interval '40 days', now() - interval '40 days'),
      (v_su[8], 'su.new@check-signup.example',   now() - interval '5 days',  null);
    update public.profiles set full_name = 'Check Named' where id = v_su[4];
    update public.profiles set terms_version = '2.0', terms_accepted_at = now() - interval '40 days' where id = v_su[5];
    insert into public.companies (owner_id, name) values (v_su[6], 'Check Co (signed up 40 days ago)');
    insert into public.admins (user_id) values (v_su[7]);

    -- Retention is based on activity, never on verification: 1 a self-declared
    -- student who completed /welcome and 2 a university-email student who did,
    -- both without a login for 400 days; 3 a self-declared student with a name
    -- and the Terms who never answered "Which university?"; 4 a self-declared
    -- sign-up that stopped right after the code. 3 and 4: no login for 40 days.
    insert into auth.users (id, email, created_at, last_sign_in_at, raw_user_meta_data) values
      (v_sr[1], 'sr.done@check-signup.example',   now() - interval '420 days', now() - interval '400 days', '{"signup_as":"student"}'),
      (v_sr[2], 'sr.verified@studbocconi.it',     now() - interval '420 days', now() - interval '400 days', '{"signup_as":"student"}'),
      (v_sr[3], 'sr.noanswer@check-signup.example', now() - interval '45 days', now() - interval '40 days', '{"signup_as":"student"}'),
      (v_sr[4], 'sr.stopped@check-signup.example',  now() - interval '45 days', now() - interval '40 days', '{"signup_as":"student"}');
    update public.profiles set full_name = 'Check Done', terms_version = '2.0', terms_accepted_at = now() - interval '420 days'
      where id in (v_sr[1], v_sr[2], v_sr[3]);
    update public.profiles set other_university = 'Check Academy', student_declared_at = now() - interval '420 days' where id = v_sr[1];

    -- Listings: closed 100 days ago, expired 100 days ago, closed 100 days
    -- ago but reported, closed 10 days ago. Each with a contact; the first
    -- two saved, the first with an apply click and an exact pin.
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min,
                             description, pay, location, latitude, longitude, show_exact_location, frequency)
      values (v_co_emp, 'Check dp closed long ago', 'gig', 5, 'closed', 1, array['flexible'], 'hour', 10,
              'Check description', 'Check pay note', 'Via Check 1', 45.4601, 9.1901, true, 'recurring') returning id into v_rt_closed;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, description, expires_at, frequency)
      values (v_co_emp, 'Check dp expired long ago', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, 'Check description', now() - interval '100 days', 'recurring')
      returning id into v_rt_expired;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, description, frequency)
      values (v_co_emp, 'Check dp reported, closed long ago', 'gig', 5, 'closed', 1, array['flexible'], 'hour', 10, 'Check description', 'recurring')
      returning id into v_rt_reported;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, description, frequency)
      values (v_co_emp, 'Check dp closed recently', 'gig', 5, 'closed', 1, array['flexible'], 'hour', 10, 'Check description', 'recurring')
      returning id into v_rt_recent;
    update public.jobs set ended_at = now() - interval '100 days' where id in (v_rt_closed, v_rt_reported);
    update public.jobs set ended_at = now() - interval '10 days' where id = v_rt_recent;
    insert into public.job_contacts (job_id, apply_url) values
      (v_rt_closed, 'https://check.example/rt1'), (v_rt_expired, 'https://check.example/rt2'),
      (v_rt_reported, 'https://check.example/rt3'), (v_rt_recent, 'https://check.example/rt4');
    insert into public.saved_jobs (user_id, job_id) values (v_dp_student, v_rt_closed), (v_dp_student, v_rt_expired);
    insert into public.job_clicks (job_id, user_id) values (v_rt_closed, v_dp_student);
    insert into public.job_reports (job_id, reporter_id, reason, details) values (v_rt_reported, v_dp_student, 'scam', 'Check dp retention report');

    -- Apply clicks on the live job: 200 days old, 10 days old, and 200 days
    -- old from an account already deleted.
    insert into public.job_clicks (job_id, user_id, created_at) values (v_job_live, v_dp_student, now() - interval '200 days') returning id into v_rt_click_old;
    insert into public.job_clicks (job_id, user_id, created_at) values (v_job_live, v_dp_student, now() - interval '10 days') returning id into v_rt_click_new;
    insert into public.job_clicks (job_id, user_id, created_at) values (v_job_live, null, now() - interval '199 days 3 hours') returning id into v_rt_click_orphan;
    select count(*) into v_n from public.job_clicks where job_id = v_job_live;

    -- Reports resolved 731 and 700 days ago.
    insert into public.job_reports (job_id, reporter_id, reason, details, status, resolution_note, resolved_at, created_at) values
      (v_job_live, null, 'other', 'Check rt resolved 731 days ago', 'resolved', 'Check note', now() - interval '731 days', now() - interval '740 days'),
      (v_job_live, null, 'other', 'Check rt resolved 700 days ago', 'resolved', 'Check note', now() - interval '700 days', now() - interval '710 days');

    -- Feedback sent 365 and 363 days ago; moderation decisions made 730 and
    -- 728 days ago.
    insert into public.feedback (user_id, page, message, created_at) values
      (null, '/check', 'Check rt feedback 365 days ago', now() - interval '365 days'),
      (null, '/check', 'Check rt feedback 363 days ago', now() - interval '363 days');
    insert into public.moderation_log (admin_id, action, note, created_at) values
      (null, 'job_published', 'Check rt decision 730 days ago', now() - interval '730 days'),
      (null, 'job_published', 'Check rt decision 728 days ago', now() - interval '728 days');

    -- The periods as the migrations set them.
    update public.retention_settings set incomplete_signups_days = 29, ended_job_details_days = 89, click_anonymize_days = 179,
                                         resolved_reports_days = 730, ended_jobs_days = null, feedback_days = 364, inactive_accounts_days = null,
                                         moderation_log_days = 729
      where id = 1;
    perform public.run_retention();

    select (select count(*) from public.feedback where message = 'Check rt feedback 365 days ago') || ' feedback over 364 days old, '
           || (select count(*) from public.feedback where message = 'Check rt feedback 363 days ago') || ' feedback 363 days old, '
           || (select count(*) from public.moderation_log where note = 'Check rt decision 730 days ago') || ' decision over 729 days old, '
           || (select count(*) from public.moderation_log where note = 'Check rt decision 728 days ago') || ' decision 728 days old'
      into v_text;
    results := pg_temp.res(results, 'Retention: feedback is deleted after 364 days (inside 12 months), moderation decisions after 729 (inside 24 months); newer ones stay',
                           '0 feedback over 364 days old, 1 feedback 363 days old, 0 decision over 729 days old, 1 decision 728 days old', v_text,
                           v_text = '0 feedback over 364 days old, 1 feedback 363 days old, 0 decision over 729 days old, 1 decision 728 days old');

    select (select count(*) from public.job_reports where details = 'Check rt resolved 731 days ago') || ' resolved over 730 days ago, '
           || (select count(*) from public.job_reports where details = 'Check rt resolved 700 days ago') || ' resolved 700 days ago, '
           || (select count(*) from public.job_reports where details = 'Check dp retention report' and status = 'open') || ' open'
      into v_text;
    results := pg_temp.res(results, 'Retention: resolved reports are deleted 730 days (24 months) after resolution; newer and open ones stay',
                           '0 resolved over 730 days ago, 1 resolved 700 days ago, 1 open', v_text,
                           v_text = '0 resolved over 730 days ago, 1 resolved 700 days ago, 1 open');

    select (select count(*) from auth.users where id in (v_su[1], v_su[2])) || ' users, '
           || (select count(*) from public.profiles where id in (v_su[1], v_su[2])) || ' profiles left'
      into v_text;
    results := pg_temp.res(results, 'Retention: unfinished sign-ups (no Terms, no name, no company), with no login for 29 days, are deleted',
                           '0 users, 0 profiles left', v_text, v_text = '0 users, 0 profiles left');

    select string_agg(p.student_verification || ' ' || case when p.id = v_sr[1] then 'self-declared, finished' else 'verified, finished' end, ', ' order by p.student_verification)
           || ' | ' || (select count(*) from auth.users where id in (v_sr[1], v_sr[2])) || ' of 2 logins kept'
      into v_text from public.profiles p where p.id in (v_sr[1], v_sr[2]) and p.account_type = 'student';
    results := pg_temp.res(results, 'Retention: a self-declared student who completed /welcome is never deleted by the nightly job, exactly like a verified one (400 days without a login)',
                           'self_declared self-declared, finished, university_email verified, finished | 2 of 2 logins kept', coalesce(v_text, 'deleted'),
                           v_text = 'self_declared self-declared, finished, university_email verified, finished | 2 of 2 logins kept');

    select (select count(*) from auth.users where id in (v_sr[3], v_sr[4])) || ' users, '
           || (select count(*) from public.profiles where id in (v_sr[3], v_sr[4])) || ' profiles left'
      into v_text;
    results := pg_temp.res(results, 'Retention: unfinished sign-ups are deleted after 29 days whether verified or not (self-declared who never answered "Which university?", even with a name and the Terms)',
                           '0 users, 0 profiles left', v_text, v_text = '0 users, 0 profiles left');

    select count(*) || ' of 6 kept' into v_text from auth.users where id = any (v_su[3:8]);
    results := pg_temp.res(results, 'Retention: kept if logged in within 29 days, named, Terms accepted, owning a company, admin, or newer than 29 days',
                           '6 of 6 kept', v_text, v_text = '6 of 6 kept');

    select (select count(*) from public.job_contacts where job_id in (v_rt_closed, v_rt_expired)) || ' contacts, '
           || (select count(*) from public.saved_jobs where job_id in (v_rt_closed, v_rt_expired)) || ' saves, '
           || (select count(*) from public.jobs where id in (v_rt_closed, v_rt_expired)
                 and description is null and pay is null and location is null and not show_exact_location
                 and nearest_station_id is null and latitude is distinct from 45.4601) || ' of 2 without details'
      into v_text;
    results := pg_temp.res(results, 'Retention: a listing closed or expired over 89 days ago loses its contact, saves, description, pay note, free-text location and pin',
                           '0 contacts, 0 saves, 2 of 2 without details', v_text, v_text = '0 contacts, 0 saves, 2 of 2 without details');

    select (select count(*) from public.jobs where id in (v_rt_closed, v_rt_expired) and title like 'Check dp % long ago') || ' listings with their title, '
           || (select count(*) from public.job_clicks where job_id = v_rt_closed) || ' apply click'
      into v_text;
    results := pg_temp.res(results, 'Retention: the listing itself stays (title, company, status, dates, pay, area) with its apply clicks',
                           '2 listings with their title, 1 apply click', v_text, v_text = '2 listings with their title, 1 apply click');

    select (select count(*) from public.job_contacts where job_id in (v_rt_reported, v_rt_recent, v_job_live)) || ' contacts, '
           || (select count(*) from public.jobs where id in (v_rt_reported, v_rt_recent) and description = 'Check description') || ' descriptions kept'
      into v_text;
    results := pg_temp.res(results, 'Retention: reported listings, listings ended under 89 days ago and live listings are left alone',
                           '3 contacts, 2 descriptions kept', v_text, v_text = '3 contacts, 2 descriptions kept');

    select string_agg(case when user_id is null then 'no student' else 'student' end || ', '
                      || case when created_at = date_trunc('day', created_at) then 'day only' else 'exact time' end,
                      '; ' order by array_position(array[v_rt_click_old, v_rt_click_orphan, v_rt_click_new], id))
      into v_text from public.job_clicks where id in (v_rt_click_old, v_rt_click_orphan, v_rt_click_new);
    results := pg_temp.res(results, 'Retention: apply clicks older than 179 days lose the student for good and keep only the day; newer ones are untouched',
                           'no student, day only; no student, day only; student, exact time', v_text,
                           v_text = 'no student, day only; no student, day only; student, exact time');

    select (select count(*) from public.job_clicks where job_id = v_job_live) || ' (was ' || v_n || '), owner sees '
           || pg_temp.seen_as(v_other, format('select apply_clicks from public.my_job_stats() where job_id = %L', v_job_live))
      into v_text;
    results := pg_temp.res(results, 'Retention: the number of apply clicks employers see doesn''t change',
                           v_n || ' (was ' || v_n || '), owner sees ' || v_n, v_text, v_text = v_n || ' (was ' || v_n || '), owner sees ' || v_n);

    select public.run_retention() into v_json;
    select case when count(*) = 10 and bool_and(value = '0') then 'all 0' else v_json::text end into v_text from jsonb_each_text(v_json);
    results := pg_temp.res(results, 'Retention: running it again changes nothing', 'all 0', v_text, v_text = 'all 0');

    -- ----------------------------------------------------------------------
    -- Example listings (is_example, supabase/seed/examples.sql)
    -- ----------------------------------------------------------------------
    select string_agg(x, ', ' order by x) into v_err from (
      select r || ':' || p || ' ' || tbl
      from unnest(array['anon', 'authenticated']) r, unnest(array['INSERT', 'UPDATE']) p,
           unnest(array['public.jobs', 'public.companies']) tbl
      where has_column_privilege(r, tbl, 'is_example', p)
      union all
      select r || ':no SELECT ' || tbl
      from unnest(array['anon', 'authenticated']) r, unnest(array['public.jobs', 'public.companies']) tbl
      where not has_column_privilege(r, tbl, 'is_example', 'SELECT')
    ) s(x);
    results := pg_temp.res(results, 'is_example: everyone reads it on jobs and companies; nobody writes it through the API', 'read only',
                           coalesce(v_err, 'read only'), v_err is null);

    begin
      insert into public.companies (owner_id, name, status) values (null, 'Check company without an owner', 'approved');
      v_err := 'created';
    exception when others then v_err := 'refused';
    end;
    results := pg_temp.res(results, 'A company needs an owner unless it is an example', 'refused', v_err, v_err = 'refused');

    -- The admin numbers before an example company and a live example job exist.
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select row(s.*)::text into v_ex_before from public.admin_stats() s;
      perform set_config('role', 'none', true);
    exception when others then v_ex_before := 'error: ' || sqlerrm;
    end;

    insert into public.companies (owner_id, name, status, is_example)
      values (null, 'Check example company', 'approved', true) returning id into v_ex_co;
    insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, is_example, frequency)
      values (v_ex_co, 'Check example job', 'gig', 10, 'published', 1, array['flexible'], 'hour', 10, true, 'recurring') returning id into v_ex_job;
    insert into public.job_contacts (job_id, apply_email) values (v_ex_job, 'hello@gigome.org');

    select pg_temp.seen_as(null, format('select count(*) from public.jobs where id = %L and is_example', v_ex_job)) || ' job, '
           || pg_temp.seen_as(null, format('select count(*) from public.companies where id = %L and is_example', v_ex_co)) || ' company'
      into v_text;
    results := pg_temp.res(results, 'Logged-out visitors see example jobs and companies, marked as examples', '1 job, 1 company',
                           v_text, v_text = '1 job, 1 company');

    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      perform * from public.reveal_job_contact(v_ex_job);
      perform set_config('role', 'none', true);
      v_err := 'revealed';
    exception when others then v_err := 'error: ' || sqlerrm;
    end;
    select v_err || '; ' || count(*) || ' clicks' into v_text from public.job_clicks where job_id = v_ex_job;
    results := pg_temp.res(results, 'reveal_job_contact refuses an example job and records no apply click',
                           'error: This is an example listing, not a real job: there is nobody to apply to.; 0 clicks', v_text,
                           v_text = 'error: This is an example listing, not a real job: there is nobody to apply to.; 0 clicks');

    -- An owner and a student try to change it; the RLS lets nobody through.
    v_n := 0;
    foreach v_text in array array[v_emp::text, v_student::text] loop
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', v_text, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        update public.jobs set title = 'Changed' where id = v_ex_job;
        get diagnostics v_rows = row_count;
        v_n := v_n + v_rows;
        update public.companies set description = 'Changed' where id = v_ex_co;
        get diagnostics v_rows = row_count;
        v_n := v_n + v_rows;
        perform set_config('role', 'none', true);
      exception when others then perform set_config('role', 'none', true);
      end;
    end loop;
    results := pg_temp.res(results, 'Nobody can change an example company or its jobs through the API (they have no owner)', '0 rows changed',
                           v_n || ' rows changed', v_n = 0);


    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select row(s.*)::text into v_text from public.admin_stats() s;
      perform set_config('role', 'none', true);
    exception when others then v_text := 'error: ' || sqlerrm;
    end;
    -- A click on the example job (only possible from the SQL Editor) mustn't count either.
    insert into public.job_clicks (job_id, user_id) values (v_ex_job, v_student);
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select v_text || ' / ' || row(s.*)::text into v_text from public.admin_stats() s;
      perform set_config('role', 'none', true);
    exception when others then v_text := 'error: ' || sqlerrm;
    end;
    results := pg_temp.res(results, 'admin_stats leaves example companies, jobs and their clicks out', v_ex_before || ' / ' || v_ex_before,
                           v_text, v_text = v_ex_before || ' / ' || v_ex_before and v_ex_before like '(%');

    -- A student who saved a real job and the example one: /saved lists the
    -- example after the real ones and badges it, also once it's no longer live.
    insert into auth.users (id, email) values (v_ex_student, 'examples.check@studbocconi.it');
    insert into public.saved_jobs (user_id, job_id) values (v_ex_student, v_job_live), (v_ex_student, v_ex_job);
    select pg_temp.seen_as(v_ex_student, 'select count(*) from public.my_saved_jobs()') || ' saved, '
           || pg_temp.seen_as(v_ex_student, format('select count(*) from public.my_saved_jobs() where job_id = %L and is_example', v_ex_job)) || ' marked as example, '
           || pg_temp.seen_as(v_ex_student, 'select count(*) from public.my_saved_jobs() where not is_example') || ' real'
      into v_text;
    results := pg_temp.res(results, 'my_saved_jobs says which saved jobs are examples', '2 saved, 1 marked as example, 1 real',
                           v_text, v_text = '2 saved, 1 marked as example, 1 real');

    -- ----------------------------------------------------------------------
    -- Company logos (20261201120000): the approved logo is public, a logo
    -- waiting for review only reaches its owner and admins, WebP of at most
    -- 12 KB only, owners change theirs through functions (10 a day), admins
    -- review and set them, every admin decision is logged.
    -- ----------------------------------------------------------------------
    declare
      v_lg_owner   uuid := gen_random_uuid();  -- owner of an approved company
      v_lg_owner2  uuid := gen_random_uuid();  -- owner of another approved company
      v_lg_powner  uuid := gen_random_uuid();  -- owner of a pending company
      v_lg_admin   uuid := gen_random_uuid();
      v_lg_student uuid := gen_random_uuid();
      v_lg_co      uuid;
      v_lg_co2     uuid;
      v_lg_pco     uuid;
      -- Two real 2x2 WebP files (lossy and lossless), as the site sends them.
      v_a  bytea := '\x524946463600000057454250565038202a000000b001009d012a0200020001402625a00274ba0005d40000fea4d7ff3347f247e81741ff923bcf65f00000';
      v_b  bytea := '\x524946461e000000574542505650384c110000002f0140000007d0b592d6baff8188e87f0000';
      v_a64 text;
      v_b64 text;
      v_res text;
      v_s   text;
      v_i   int;
    begin
      v_a64 := translate(encode(v_a, 'base64'), E'\n', '');
      v_b64 := translate(encode(v_b, 'base64'), E'\n', '');

      -- Run p_sql as a user (null: a logged-out visitor); its single value as
      -- text, or 'error: ...'. A refused call changes nothing.
      create function pg_temp.lg(p_uid uuid, p_sql text) returns text language plpgsql as $f$
      declare v text;
      begin
        begin
          if p_uid is null then
            perform set_config('request.jwt.claims', '{"role":"anon"}', true);
            perform set_config('role', 'anon', true);
          else
            perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
            perform set_config('role', 'authenticated', true);
          end if;
          execute p_sql into v;
          perform set_config('role', 'none', true);
          return coalesce(v, 'nothing');
        exception when others then
          perform set_config('role', 'none', true);
          return 'error: ' || sqlerrm;
        end;
      end $f$;
      -- A file with a WebP header, n bytes long (the columns check the header
      -- and the size, not the picture).
      create function pg_temp.fake_webp(n int) returns bytea language plpgsql as $f$
      declare b bytea := decode(repeat('00', n), 'hex');
      begin
        b := overlay(b placing '\x52494646'::bytea from 1);
        b := set_byte(b, 4, (n - 8) & 255); b := set_byte(b, 5, ((n - 8) >> 8) & 255);
        b := set_byte(b, 6, ((n - 8) >> 16) & 255); b := set_byte(b, 7, ((n - 8) >> 24) & 255);
        return overlay(b placing '\x5745425056503820'::bytea from 9);
      end $f$;

      insert into auth.users (id, email) values
        (v_lg_owner, 'logo-owner@check-logo.example'), (v_lg_owner2, 'logo-owner2@check-logo.example'),
        (v_lg_powner, 'logo-pending@check-logo.example'), (v_lg_admin, 'logo-admin@check-logo.example'),
        (v_lg_student, 'logo.check@studbocconi.it');
      insert into public.admins (user_id) values (v_lg_admin);
      insert into public.companies (owner_id, name, status) values (v_lg_owner, 'Check Logo Co', 'approved') returning id into v_lg_co;
      insert into public.companies (owner_id, name, status) values (v_lg_owner2, 'Check Logo Co 2', 'approved') returning id into v_lg_co2;
      insert into public.companies (owner_id, name, status) values (v_lg_powner, 'Check Logo Co (pending)', 'pending') returning id into v_lg_pco;

      -- Privileges
      select string_agg(r, ', ' order by r) into v_text from unnest(array['anon', 'authenticated']) r
      where has_column_privilege(r, 'public.companies', 'logo', 'SELECT');
      results := pg_temp.res(results, 'Company logos: logged-out visitors and logged-in users can read the approved logo',
                             'anon, authenticated', coalesce(v_text, 'nobody'), v_text = 'anon, authenticated');

      select string_agg(r || ':' || c, ', ' order by r, c) into v_err
      from unnest(array['anon', 'authenticated']) r, unnest(array['logo_pending', 'logo_pending_at', 'logo_review_note', 'logo_changes']) c
      where has_column_privilege(r, 'public.companies', c, 'SELECT');
      results := pg_temp.res(results, 'Company logos: nobody reads a logo waiting for review, its date, note or change times through the API',
                             'none', coalesce(v_err, 'none'), v_err is null);

      select string_agg(r || ':' || c || ':' || p, ', ' order by r, c, p) into v_err
      from unnest(array['anon', 'authenticated']) r,
           unnest(array['logo', 'logo_pending', 'logo_pending_at', 'logo_review_note', 'logo_changes']) c,
           unnest(array['INSERT', 'UPDATE']) p
      where has_column_privilege(r, 'public.companies', c, p);
      results := pg_temp.res(results, 'Company logos: nobody writes a logo column through the API', 'none', coalesce(v_err, 'none'), v_err is null);

      v_res := pg_temp.lg(v_lg_owner, format('update public.companies set logo = %L::bytea where id = %L returning ''updated''', v_a, v_lg_co));
      select coalesce(encode(logo, 'hex'), 'none') into v_s from public.companies where id = v_lg_co;
      results := pg_temp.res(results, 'Company logos: an owner can''t make a logo live without review by updating the company',
                             'error, no logo', v_res || ', ' || v_s, v_res like 'error:%' and v_s = 'none');

      -- The columns themselves: WebP of at most 12 KB only (the SQL Editor's
      -- own role, which has every privilege).
      foreach v_s in array array['logo', 'logo_pending'] loop
        v_res := '';
        for t in
          select * from (values
            ('png', '\x89504e470d0a1a0a0000000d49484452000000020000000208020000'::bytea),
            ('svg', convert_to('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'UTF8')),
            ('RIFF WAVE', '\x524946462400000057415645666d74201000000001000100'::bytea),
            ('wrong size in the header', overlay(v_a placing '\x00'::bytea from 5)),
            ('12289 bytes', pg_temp.fake_webp(12289)),
            ('12288 bytes', pg_temp.fake_webp(12288)),
            ('a real WebP', v_a)
          ) x(label, bytes)
        loop
          begin
            if v_s = 'logo' then
              update public.companies set logo = t.bytes where id = v_lg_co2;
            else
              update public.companies set logo_pending = t.bytes, logo_pending_at = now() where id = v_lg_co2;
            end if;
            v_res := v_res || t.label || ': ok; ';
          exception when others then
            v_res := v_res || t.label || ': refused; ';
          end;
        end loop;
        update public.companies set logo = null, logo_pending = null, logo_pending_at = null where id = v_lg_co2;
        results := pg_temp.res(results, 'Company logos: ' || v_s || ' takes only WebP files of at most 12 KB',
                               'png: refused; svg: refused; RIFF WAVE: refused; wrong size in the header: refused; 12289 bytes: refused; 12288 bytes: ok; a real WebP: ok; ',
                               v_res, v_res = 'png: refused; svg: refused; RIFF WAVE: refused; wrong size in the header: refused; 12289 bytes: refused; 12288 bytes: ok; a real WebP: ok; ');
      end loop;

      -- Owners send one for review; the live one stays until it's approved.
      perform pg_temp.lg(v_lg_admin, format('select ''ok'' from public.admin_set_company_logo(%L, %L)', v_lg_co, v_a64));
      v_res := pg_temp.lg(v_lg_owner, format('select ''ok'' from public.set_my_company_logo(%L)', v_b64));
      v_s := v_res
        || ', live: ' || pg_temp.lg(v_lg_owner, 'select case logo when ''' || v_a64 || ''' then ''A'' else coalesce(logo, ''none'') end from public.my_company_logo()')
        || ', waiting: ' || pg_temp.lg(v_lg_owner, 'select case logo_pending when ''' || v_b64 || ''' then ''B'' else coalesce(logo_pending, ''none'') end from public.my_company_logo()')
        || ', public: ' || pg_temp.lg(null, format('select case logo when %L::bytea then ''A'' else coalesce(encode(logo, ''hex''), ''none'') end from public.companies where id = %L', v_a, v_lg_co));
      results := pg_temp.res(results, 'Company logos: the owner sends a logo for review; the live one stays public until it''s approved',
                             'ok, live: A, waiting: B, public: A', v_s, v_s = 'ok, live: A, waiting: B, public: A');

      v_s := pg_temp.lg(v_lg_owner, 'select count(*)::text from public.companies where logo_pending is not null')
        || ' / ' || pg_temp.lg(v_lg_owner2, 'select count(*)::text || '' row, waiting: '' || coalesce(max(logo_pending), ''none'') from public.my_company_logo()')
        || ' / ' || pg_temp.lg(v_lg_student, 'select count(*)::text from public.my_company_logo()')
        || ' / ' || pg_temp.lg(null, 'select count(*)::text from public.my_company_logo()');
      results := pg_temp.res(results, 'Company logos: a logo waiting for review reaches only its owner (another owner, a student and anon see nothing)',
                             'error / 1 row, waiting: none / 0 / error', v_s,
                             v_s like 'error:% / 1 row, waiting: none / 0 / error:%');

      v_s := pg_temp.lg(v_lg_student, format('select ''ok'' from public.set_my_company_logo(%L)', v_a64))
        || ' / ' || pg_temp.lg(v_lg_student, 'select ''ok'' from public.remove_my_company_logo()')
        || ' / ' || pg_temp.lg(null, format('select ''ok'' from public.set_my_company_logo(%L)', v_a64));
      results := pg_temp.res(results, 'Company logos: students and logged-out visitors can''t send or remove logos',
                             'error: Only a company''s owner can change its logo. (twice) / error: permission denied', v_s,
                             v_s like 'error: Only a company''s owner can change its logo. / error: Only a company''s owner can change its logo. / error: permission denied%');

      v_res := '';
      foreach v_s in array array[
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          translate(encode(convert_to('<svg xmlns="http://www.w3.org/2000/svg"/>', 'UTF8'), 'base64'), E'\n', ''),
          'not base64!',
          translate(encode(pg_temp.fake_webp(12289), 'base64'), E'\n', '')] loop
        v_res := v_res || case when pg_temp.lg(v_lg_owner2, format('select ''ok'' from public.set_my_company_logo(%L)', v_s)) like 'error: The logo must be a WebP image of at most 12 KB.%'
                               then 'refused; ' else 'accepted; ' end;
      end loop;
      select v_res || coalesce(encode(logo_pending, 'hex'), 'nothing waiting') into v_res from public.companies where id = v_lg_co2;
      results := pg_temp.res(results, 'Company logos: set_my_company_logo refuses a PNG, an SVG, text that isn''t base64 and a file over 12 KB',
                             'refused; refused; refused; refused; nothing waiting', v_res, v_res = 'refused; refused; refused; refused; nothing waiting');

      -- Only admins review, list and set logos
      v_s := pg_temp.lg(v_lg_owner, 'select count(*)::text from public.admin_pending_logos()')
        || ' / ' || pg_temp.lg(v_lg_owner, format('select ''ok'' from public.admin_review_logo(%L, true, null)', v_lg_co))
        || ' / ' || pg_temp.lg(v_lg_owner, format('select ''ok'' from public.admin_set_company_logo(%L, %L)', v_lg_co, v_b64))
        || ' / ' || pg_temp.lg(v_lg_student, format('select ''ok'' from public.admin_review_logo(%L, true, null)', v_lg_co));
      select v_s || ' / ' || case when logo = v_a and logo_pending = v_b then 'unchanged' else 'changed' end into v_s from public.companies where id = v_lg_co;
      results := pg_temp.res(results, 'Company logos: only admins list, approve, reject or set logos',
                             'error / error / error / error / unchanged', v_s,
                             v_s like 'error: Only admins can review logos.% / error: Only admins can review logos.% / error: Only admins can set a company''s logo.% / error: Only admins can review logos.% / unchanged');

      -- Rejecting: a note is required; the owner sees it; the live logo stays; logged.
      select count(*) into v_log_before from public.moderation_log where company_id = v_lg_co;
      v_s := pg_temp.lg(v_lg_admin, format('select ''ok'' from public.admin_review_logo(%L, false, %L)', v_lg_co, '  '))
        || ' / ' || pg_temp.lg(v_lg_admin, format('select ''ok'' from public.admin_review_logo(%L, false, %L)', v_lg_co, 'Blurry: please send a sharper one.'))
        || ' / ' || pg_temp.lg(v_lg_owner, 'select coalesce(logo_pending, ''nothing waiting'') || '', note: '' || coalesce(review_note, ''none'') from public.my_company_logo()');
      select v_s || ' / live: ' || case when logo = v_a then 'A' else 'changed' end into v_s from public.companies where id = v_lg_co;
      select v_s || ' / log: ' || string_agg(action || ' by the admin: ' || note, ', ') into v_s
      from public.moderation_log where company_id = v_lg_co and admin_id = v_lg_admin and action = 'logo_rejected';
      results := pg_temp.res(results, 'Company logos: rejecting needs a note, which the owner sees; the live logo stays; logged',
                             'error / ok / nothing waiting, note: Blurry: please send a sharper one. / live: A / log: logo_rejected by the admin: Blurry: please send a sharper one.',
                             v_s, v_s like 'error: Add a note for the company when rejecting a logo.% / ok / nothing waiting, note: Blurry: please send a sharper one. / live: A / log: logo_rejected by the admin: Blurry: please send a sharper one.');

      -- Approving: the waiting logo goes live; logged.
      perform pg_temp.lg(v_lg_owner, format('select ''ok'' from public.set_my_company_logo(%L)', v_b64));
      v_s := pg_temp.lg(v_lg_owner, 'select coalesce(review_note, ''note cleared'') from public.my_company_logo()')
        || ' / ' || pg_temp.lg(v_lg_admin, format('select ''ok'' from public.admin_review_logo(%L, true, null)', v_lg_co))
        || ' / public: ' || pg_temp.lg(null, format('select case logo when %L::bytea then ''B'' else ''other'' end from public.companies where id = %L', v_b, v_lg_co))
        || ' / waiting: ' || pg_temp.lg(v_lg_owner, 'select coalesce(logo_pending, ''none'') from public.my_company_logo()')
        || ' / ' || pg_temp.lg(v_lg_admin, format('select ''ok'' from public.admin_review_logo(%L, true, null)', v_lg_co));
      select v_s || ' / log: ' || count(*) into v_s from public.moderation_log
      where company_id = v_lg_co and admin_id = v_lg_admin and action = 'logo_approved' and note is null;
      results := pg_temp.res(results, 'Company logos: approving makes the waiting logo live, once, and is logged',
                             'note cleared / ok / public: B / waiting: none / error: nothing to approve / log: 1', v_s,
                             v_s like 'note cleared / ok / public: B / waiting: none / error: No logo waiting for review for this company.% / log: 1');

      -- A pending company: its logo waits with it, is listed for the admin
      -- with the company's status, and nobody else sees the company.
      perform pg_temp.lg(v_lg_powner, format('select ''ok'' from public.set_my_company_logo(%L)', v_a64));
      v_s := pg_temp.lg(v_lg_admin, format('select status || '', '' || case logo_pending when %L then ''A'' else ''other'' end from public.admin_pending_logos() where company_id = %L', v_a64, v_lg_pco))
        || ' / anon: ' || pg_temp.lg(null, format('select count(*)::text from public.companies where id = %L', v_lg_pco))
        || ' / student: ' || pg_temp.lg(v_lg_student, format('select count(*)::text from public.companies where id = %L', v_lg_pco));
      results := pg_temp.res(results, 'Company logos: a pending company''s logo is listed for review with the company, and stays private',
                             'pending, A / anon: 0 / student: 0', v_s, v_s = 'pending, A / anon: 0 / student: 0');

      -- Admins set a logo for any company (onboarding) and remove it; logged.
      v_s := pg_temp.lg(v_lg_admin, format('select ''ok'' from public.admin_set_company_logo(%L, %L)', v_lg_pco, v_b64))
        || ' / ' || pg_temp.lg(v_lg_powner, format('select case logo when %L then ''B'' else ''other'' end || '', waiting: '' || coalesce(logo_pending, ''none'') from public.my_company_logo()', v_b64))
        || ' / ' || pg_temp.lg(v_lg_admin, format('select ''ok'' from public.admin_set_company_logo(%L, null)', v_lg_pco))
        || ' / ' || pg_temp.lg(v_lg_powner, 'select coalesce(logo, ''no logo'') from public.my_company_logo()')
        || ' / ' || pg_temp.lg(v_lg_admin, format('select ''ok'' from public.admin_set_company_logo(%L, %L)', v_lg_pco, 'bm90IGEgbG9nbw=='));
      select v_s || ' / log: ' || string_agg(action, ', ' order by id) into v_s from public.moderation_log
      where company_id = v_lg_pco and admin_id = v_lg_admin;
      results := pg_temp.res(results, 'Company logos: admins set a logo for any company (it replaces one waiting) and remove it; logged',
                             'ok / B, waiting: none / ok / no logo / error / log: logo_set, logo_removed', v_s,
                             v_s like 'ok / B, waiting: none / ok / no logo / error: The logo must be a WebP image of at most 12 KB.% / log: logo_set, logo_removed');

      -- Owners take their logo down without review.
      v_s := pg_temp.lg(v_lg_owner, 'select ''ok'' from public.remove_my_company_logo()')
        || ' / public: ' || pg_temp.lg(null, format('select coalesce(encode(logo, ''hex''), ''no logo'') from public.companies where id = %L', v_lg_co));
      results := pg_temp.res(results, 'Company logos: owners remove their live logo without review', 'ok / public: no logo', v_s, v_s = 'ok / public: no logo');

      -- 10 changes a day per company (sent, withdrawn or removed).
      update public.companies set logo_changes = '{}' where id = v_lg_co2;
      v_s := '';
      for v_i in 1..11 loop
        v_res := pg_temp.lg(v_lg_owner2, format('select ''ok'' from public.set_my_company_logo(%L)', case when v_i % 2 = 1 then v_a64 end));
        if v_res <> 'ok' then v_s := v_s || 'call ' || v_i || ': ' || v_res; end if;
      end loop;
      results := pg_temp.res(results, 'Company logos: at most 10 logo changes a day per company',
                             'call 11: error: Daily limit reached: you can change your company logo up to 10 times a day. Try again tomorrow.',
                             coalesce(nullif(v_s, ''), 'all 11 accepted'),
                             v_s = 'call 11: error: Daily limit reached: you can change your company logo up to 10 times a day. Try again tomorrow.');
      update public.companies set logo_changes = array[now() - interval '25 hours'] || array_fill(now() - interval '2 days', array[20]) where id = v_lg_co2;
      v_s := pg_temp.lg(v_lg_owner2, format('select ''ok'' from public.set_my_company_logo(%L)', v_a64));
      select v_s || ', ' || cardinality(logo_changes) || ' kept' into v_s from public.companies where id = v_lg_co2;
      results := pg_temp.res(results, 'Company logos: changes older than a day don''t count, and aren''t kept', 'ok, 1 kept', v_s, v_s = 'ok, 1 kept');

      -- No images in the log, and the company's deletion takes its logos.
      select string_agg(column_name, ', ') into v_err from information_schema.columns
      where table_schema = 'public' and table_name = 'moderation_log' and data_type = 'bytea';
      results := pg_temp.res(results, 'Company logos: the moderation log never holds an image', 'no bytea column', coalesce(v_err, 'no bytea column'), v_err is null);

      update public.companies set logo = v_a, logo_pending = v_b, logo_pending_at = now() where id = v_lg_co;
      select count(*) into v_n from public.moderation_log where company_id = v_lg_co;
      delete from auth.users where id = v_lg_owner;
      select (select count(*) from public.companies where id = v_lg_co) || ' companies, '
             || (select count(*) from public.companies where logo = v_a or logo_pending = v_b) || ' with its logos, log: '
             || (select count(*) from public.moderation_log where company_id = v_lg_co) || ' about it, '
             || (select count(*) from public.moderation_log where admin_id = v_lg_admin and company_id is null and action like 'logo_%') || ' kept without it'
        into v_s;
      results := pg_temp.res(results, 'Company logos: deleting the account deletes the company with its logos; the log keeps the decisions without it',
                             '0 companies, 0 with its logos, log: 0 about it, ' || v_n || ' kept without it', v_s,
                             v_s = '0 companies, 0 with its logos, log: 0 about it, ' || v_n || ' kept without it');
    end;

    -- ----------------------------------------------------------------------
    -- December 2026 (20261206090100): jobs.frequency, the preferences saved
    -- search, admin_stats() counting only students who entered their code.
    -- ----------------------------------------------------------------------
    declare
      v_pf_plain uuid;
      v_job_draft_nofreq uuid;
      v_a text;
      v_b text;
      v_c text;
    begin
      -- jobs.frequency
      select string_agg(r || ' ' || p, '; ' order by r, p) into v_text from (
        select r, p from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE']) p
        where has_column_privilege(r, 'public.jobs', 'frequency', p)
      ) x;
      results := pg_temp.res(results, 'Frequency: everyone reads it, only logged-in users (owners, by policy) write it',
                             'anon SELECT; authenticated INSERT; authenticated SELECT; authenticated UPDATE', coalesce(v_text, 'none'),
                             v_text = 'anon SELECT; authenticated INSERT; authenticated SELECT; authenticated UPDATE');

      begin
        update public.jobs set frequency = 'weekly' where id = v_job_draft;
        v_err := 'updated';
      exception when others then v_err := 'error: ' || sqlerrm;
      end;
      results := pg_temp.res(results, 'Frequency: a value other than one_off or recurring is refused', 'error', v_err, v_err like 'error:%');

      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id)
        values (v_co_approved, 'Check draft saved without a frequency', 'gig', 5, 'draft', 1) returning id into v_job_draft_nofreq;
      -- Live jobs now need a frequency (job_frequency_required), so every live
      -- test job has one: "existing jobs keep it empty" is checked as the
      -- column having no default (nothing fills it in for jobs saved without
      -- one), plus a draft saved without one that stays empty.
      v_text := pg_temp.lg(null, format('select ''read, '' || coalesce(frequency, ''empty'') from public.jobs where id = %L', v_emp2_live))
                || ', ' || coalesce((select 'default ' || column_default from information_schema.columns
                                     where table_schema = 'public' and table_name = 'jobs' and column_name = 'frequency'), 'no default')
                || ', draft ' || coalesce((select coalesce(frequency, 'empty') from public.jobs where id = v_job_draft_nofreq), 'missing');
      results := pg_temp.res(results, 'Frequency: anon reads it on the jobs it can see; existing jobs keep it empty', 'read, recurring, no default, draft empty', v_text, v_text = 'read, recurring, no default, draft empty');

      -- The preferences saved search
      v_a := pg_temp.lg(v_student, 'insert into public.saved_searches (name, params, is_preferences) values (''Check preferences'', ''area=3'', true) returning ''saved''');
      v_b := pg_temp.lg(v_student, 'insert into public.saved_searches (name, params, is_preferences) values (''Check preferences 2'', ''area=4'', true) returning ''saved''');
      results := pg_temp.res(results, 'Preferences: a student saves one preferences row, never a second', 'saved, error',
                             v_a || ', ' || v_b, v_a = 'saved' and v_b like 'error:%');

      v_a := pg_temp.lg(v_student, 'update public.saved_searches set params = ''area=4&when=weekends'' where is_preferences returning params');
      results := pg_temp.res(results, 'Preferences: the student updates the filters of their preferences row', 'area=4&when=weekends', v_a, v_a = 'area=4&when=weekends');

      insert into public.saved_searches (user_id, name, params) values (v_student, 'Check plain search', 'q=barista') returning id into v_pf_plain;
      v_a := pg_temp.lg(v_student, format('update public.saved_searches set params = ''q=waiter'' where id = %L returning params', v_pf_plain));
      begin
        update public.saved_searches set params = 'q=waiter' where id = v_pf_plain;
        v_b := 'updated';
      exception when others then v_b := 'error: ' || sqlerrm;
      end;
      select params into v_c from public.saved_searches where id = v_pf_plain;
      results := pg_temp.res(results, 'Preferences: the filters of any other saved search can''t be changed, not even in the dashboard', 'error, error, q=barista',
                             v_a || ', ' || v_b || ', ' || v_c, v_a like 'error:%' and v_b like 'error:%' and v_c = 'q=barista');

      v_a := pg_temp.lg(v_student, format('update public.saved_searches set is_preferences = true where id = %L returning ''changed''', v_pf_plain));
      begin
        update public.saved_searches set is_preferences = false where user_id = v_student and is_preferences;
        v_b := 'changed';
      exception when others then v_b := 'error: ' || sqlerrm;
      end;
      select count(*)::text into v_c from public.saved_searches where user_id = v_student and is_preferences;
      results := pg_temp.res(results, 'Preferences: is_preferences never changes after insert, not even in the dashboard', 'error, error, 1 preferences row',
                             v_a || ', ' || v_b || ', ' || v_c || ' preferences row', v_a like 'error:%' and v_b like 'error:%' and v_c = '1');

      v_a := pg_temp.lg(v_company, 'insert into public.saved_searches (name, params, is_preferences) values (''Check company prefs'', ''area=3'', true) returning ''saved''');
      v_b := pg_temp.lg(v_lookalike, 'select count(*)::text from public.saved_searches where is_preferences');
      results := pg_temp.res(results, 'Preferences: a company account can''t save any; nobody else sees a student''s', 'error, 0',
                             v_a || ', ' || v_b, v_a like 'error:%' and v_b = '0');

      -- admin_stats(): students who never entered their code are left out.
      v_a := pg_temp.lg(v_other, 'select students::text from public.admin_stats()');
      select count(*)::text into v_b from public.profiles p join auth.users u on u.id = p.id
      where p.account_type = 'student' and u.email_confirmed_at is not null;
      select count(*)::text into v_c from public.profiles p join auth.users u on u.id = p.id
      where p.account_type = 'student' and u.email_confirmed_at is null;
      results := pg_temp.res(results, 'admin_stats counts only students who entered their code (most test students never did)',
                             v_b || ', leaving out ' || v_c, v_a || ', leaving out ' || v_c, v_a = v_b and v_c::int > 0);
    end;

    -- ----------------------------------------------------------------------
    -- Private advertisers (20261207130000): companies.advertiser_type,
    -- changed by the owner only while pending; private advertisers' jobs
    -- show the area only.
    -- ----------------------------------------------------------------------
    declare
      v_pa_owner  uuid := gen_random_uuid();  -- owner of a pending private profile
      v_pa_owner2 uuid := gen_random_uuid();  -- owner of an approved private profile
      v_pa_biz    uuid := gen_random_uuid();  -- owner of an approved business
      v_pa_co     uuid;
      v_pa_co2    uuid;
      v_pa_bco    uuid;
      v_pa_job    uuid;
      v_pa_bjob   uuid;
      v_a text;
      v_b text;
      v_c text;
    begin
      select string_agg(r || ' ' || p, '; ' order by r, p) into v_text from (
        select r, p from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE']) p
        where has_column_privilege(r, 'public.companies', 'advertiser_type', p)
      ) x;
      results := pg_temp.res(results, 'Advertiser type: everyone reads it, only logged-in users (owners, by policy) write it',
                             'anon SELECT; authenticated INSERT; authenticated SELECT; authenticated UPDATE', coalesce(v_text, 'none'),
                             v_text = 'anon SELECT; authenticated INSERT; authenticated SELECT; authenticated UPDATE');

      insert into auth.users (id, email) values
        (v_pa_owner, 'parent@check-private.example'), (v_pa_owner2, 'parent2@check-private.example'),
        (v_pa_biz, 'shop@check-private.example');
      update public.profiles set terms_version = '2.3', terms_accepted_at = now() where id in (v_pa_owner, v_pa_owner2, v_pa_biz);

      -- The owner creates a private profile through the API; a business keeps the default.
      v_a := pg_temp.lg(v_pa_owner, 'insert into public.companies (name, contact_email, terms_accepted_at, advertiser_type)
                                     values (''Giulia, Città Studi'', ''giulia@check-private.example'', now(), ''private'') returning advertiser_type');
      select id into v_pa_co from public.companies where owner_id = v_pa_owner;
      insert into public.companies (owner_id, name, status) values (v_pa_biz, 'Check Private Shop', 'approved') returning id into v_pa_bco;
      select advertiser_type into v_b from public.companies where id = v_pa_bco;
      results := pg_temp.res(results, 'Advertiser type: the owner creates a private profile; a company created without it is a business',
                             'private, business', v_a || ', ' || coalesce(v_b, 'none'), v_a = 'private' and v_b = 'business');

      begin
        update public.companies set advertiser_type = 'family' where id = v_pa_bco;
        v_err := 'updated';
      exception when others then v_err := 'error: ' || sqlerrm;
      end;
      results := pg_temp.res(results, 'Advertiser type: a value other than business or private is refused', 'error', v_err, v_err like 'error:%');

      -- Changed by the owner only while pending; the dashboard still can.
      v_a := pg_temp.lg(v_pa_owner, format('update public.companies set advertiser_type = ''business'' where id = %L returning advertiser_type', v_pa_co));
      perform pg_temp.lg(v_pa_owner, format('update public.companies set advertiser_type = ''private'' where id = %L returning advertiser_type', v_pa_co));
      insert into public.companies (owner_id, name, status, advertiser_type) values (v_pa_owner2, 'Marco, Isola', 'approved', 'private') returning id into v_pa_co2;
      v_b := pg_temp.lg(v_pa_owner2, format('update public.companies set advertiser_type = ''business'' where id = %L returning advertiser_type', v_pa_co2));
      v_c := pg_temp.lg(v_pa_biz, format('update public.companies set advertiser_type = ''private'' where id = %L returning advertiser_type', v_pa_bco));
      v_b := case when v_b like 'error:%' then 'error' else v_b end || ' (' || (select advertiser_type from public.companies where id = v_pa_co2) || ')'
             || ', ' || case when v_c like 'error:%' then 'error' else v_c end || ' (' || (select advertiser_type from public.companies where id = v_pa_bco) || ')';
      update public.companies set advertiser_type = 'business' where id = v_pa_co2;
      select advertiser_type into v_c from public.companies where id = v_pa_co2;
      update public.companies set advertiser_type = 'private' where id = v_pa_co2;
      results := pg_temp.res(results, 'Advertiser type: the owner changes it while pending, never once approved (either way); the dashboard still can',
                             'pending: business; approved: error (private), error (business); dashboard: business',
                             'pending: ' || v_a || '; approved: ' || v_b || '; dashboard: ' || v_c,
                             v_a = 'business' and v_b = 'error (private), error (business)' and v_c = 'business');

      -- Private advertisers' jobs: the area only, whatever is sent.
      v_a := pg_temp.lg(v_pa_owner, format(
        'insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, frequency, pay_unit, pay_min,
                                  location, show_exact_location, latitude, longitude, category)
         values (%L, ''Maths tutor for my son'', ''part_time'', 3, ''draft'', 1, array[''weekday_afternoons''], ''recurring'', ''hour'', 15,
                 ''Via Golgi 12'', true, 45.4790, 9.2260, ''tutoring_education'') returning ''saved''', v_pa_co));
      select id into v_pa_job from public.jobs where company_id = v_pa_co;
      select v_a || ', place ' || coalesce(location, 'none') || ', exact ' || show_exact_location
             || ', point ' || case when latitude is not distinct from (select latitude from public.areas where id = 1)
                                    and longitude is not distinct from (select longitude from public.areas where id = 1) then 'area centre' else coalesce(latitude::text, 'none') end
             || ', station ' || coalesce(nearest_station_m::text, 'none')
        into v_text from public.jobs where id = v_pa_job;
      -- A job saved with a pin while the profile was a business, then the
      -- profile becomes private: the next save, even of the status alone,
      -- drops the place.
      update public.companies set advertiser_type = 'business' where id = v_pa_co;
      update public.jobs set location = 'Via Golgi 12', show_exact_location = true, latitude = 45.4790, longitude = 9.2260 where id = v_pa_job;
      update public.companies set advertiser_type = 'private' where id = v_pa_co;
      select case when location is null or not show_exact_location or nearest_station_m is null then 'not set up: ' else '' end || v_text
        into v_text from public.jobs where id = v_pa_job;
      update public.jobs set status = 'pending' where id = v_pa_job;
      select v_text || '; after a status change: place ' || coalesce(location, 'none') || ', station ' || coalesce(nearest_station_m::text, 'none')
        into v_text from public.jobs where id = v_pa_job;
      -- A business keeps its exact place.
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, frequency, pay_unit, pay_min,
                               location, show_exact_location, latitude, longitude)
        values (v_pa_bco, 'Check shop assistant', 'part_time', 10, 'draft', 1, array['weekends'], 'recurring', 'hour', 11,
                'Corso Buenos Aires 1', true, 45.4790, 9.2260) returning id into v_pa_bjob;
      select v_text || '; business: place ' || coalesce(location, 'none') || ', exact ' || show_exact_location || ', point ' || coalesce(latitude::text, 'none')
        into v_text from public.jobs where id = v_pa_bjob;
      results := pg_temp.res(results, 'Private advertisers'' jobs show only the area (no place, pin or station), on every save; a business keeps its exact place',
        'saved, place none, exact false, point area centre, station none; after a status change: place none, station none; business: place Corso Buenos Aires 1, exact true, point 45.479',
        v_text,
        v_text = 'saved, place none, exact false, point area centre, station none; after a status change: place none, station none; business: place Corso Buenos Aires 1, exact true, point 45.479');

      select string_agg(p.proname || case when has_function_privilege(r, p.oid, 'EXECUTE') then ':' || r else '' end, ', ' order by p.proname, r) into v_text
      from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace, unnest(array['anon', 'authenticated']) r
      where ns.nspname = 'public' and p.proname in ('lock_advertiser_type', 'job_area_only_private');
      select v_text || '; ' || string_agg(tgname, ', ' order by tgname) into v_text from pg_trigger
      where not tgisinternal and tgname in ('companies_advertiser_type_locked', 'job_area_only_private');
      results := pg_temp.res(results, 'Advertiser type: both rules are triggers, and nobody can call their functions',
        'job_area_only_private, job_area_only_private, lock_advertiser_type, lock_advertiser_type; companies_advertiser_type_locked, job_area_only_private', coalesce(v_text, 'missing'),
        v_text = 'job_area_only_private, job_area_only_private, lock_advertiser_type, lock_advertiser_type; companies_advertiser_type_locked, job_area_only_private');

      delete from auth.users where id in (v_pa_owner, v_pa_owner2, v_pa_biz);
    end;

    -- ----------------------------------------------------------------------
    -- How to apply (20261227150000): a live job's changes only by editing the
    -- job, which sends it back to review; a student opens how to apply for at
    -- most 30 different jobs a day.
    -- ----------------------------------------------------------------------
    declare
      v_ha_owner uuid := gen_random_uuid();  -- owner of an approved company
      v_ha_admin uuid := gen_random_uuid();
      v_ha_st    uuid := gen_random_uuid();  -- student who reaches the daily limit
      v_ha_st2   uuid := gen_random_uuid();  -- another student
      v_ha_co    uuid;
      v_ha_job   uuid;
      v_ha_rej   uuid;
      v_ha_jobs  uuid[];                     -- 32 live jobs
      v_ha_before text;
      v_s text;
      v_a text;
      v_b text;
    begin
      insert into auth.users (id, email) values
        (v_ha_owner, 'owner@check-apply.example'), (v_ha_admin, 'admin@check-apply.example'),
        (v_ha_st, 'apply.one@studbocconi.it'), (v_ha_st2, 'apply.two@studbocconi.it');
      insert into public.admins (user_id) values (v_ha_admin);
      insert into public.companies (owner_id, name, status) values (v_ha_owner, 'Check Apply Srl', 'approved') returning id into v_ha_co;

      -- The site's own calls (saveJob in src/lib/employer.js). A new job:
      -- draft, how to apply, submit. Then an admin publishes it and a student
      -- gets the link.
      v_ha_job := pg_temp.lg(v_ha_owner, format(
        'insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, frequency, pay_unit, pay_min)
         values (%L, ''Check how to apply'', ''gig'', 5, ''draft'', 1, array[''flexible''], ''recurring'', ''hour'', 10) returning id', v_ha_co))::uuid;
      v_a := 'how to apply ' || pg_temp.try_as(v_ha_owner, format('select public.set_job_contact(%L, ''https://check-apply.example/one'', null)', v_ha_job))
          || ', submit ' || pg_temp.try_as(v_ha_owner, format('update public.jobs set status = ''pending'' where id = %L', v_ha_job))
          || ', publish ' || pg_temp.try_as(v_ha_admin, format('select public.admin_review_job(%L, ''published'', null)', v_ha_job));
      v_a := v_a || ': ' || (select status from public.jobs where id = v_ha_job) || ', a student gets '
          || pg_temp.lg(v_ha_st2, format('select apply_url from public.reveal_job_contact(%L)', v_ha_job));
      results := pg_temp.res(results, 'How to apply: an employer writes and submits a job with the site''s calls, an admin publishes it, a student gets the link',
        'how to apply ok, submit ok, publish ok: published, a student gets https://check-apply.example/one', v_a,
        v_a = 'how to apply ok, submit ok, publish ok: published, a student gets https://check-apply.example/one');

      -- A live job with a new link, as the site saves it: back to review with
      -- its fields in one update, then how to apply, then an admin publishes.
      v_a := 'edit ' || pg_temp.lg(v_ha_owner, format('update public.jobs set title = ''Check how to apply, edited'', status = ''pending'' where id = %L returning status', v_ha_job))
          || ', how to apply ' || pg_temp.try_as(v_ha_owner, format('select public.set_job_contact(%L, ''https://check-apply.example/two'', ''jobs@check-apply.example'')', v_ha_job))
          || ', owner reads ' || pg_temp.lg(v_ha_owner, format('select apply_url || '' '' || apply_email from public.get_own_job_contact(%L)', v_ha_job))
          || ', publish ' || pg_temp.try_as(v_ha_admin, format('select public.admin_review_job(%L, ''published'', null)', v_ha_job));
      v_a := v_a || ': ' || (select status || ' ' || title from public.jobs where id = v_ha_job) || ', a student gets '
          || pg_temp.lg(v_ha_st2, format('select apply_url from public.reveal_job_contact(%L)', v_ha_job));
      results := pg_temp.res(results, 'How to apply: an employer edits a live job and gives it a new link with the site''s calls; it is reviewed and published with it',
        'edit pending, how to apply ok, owner reads https://check-apply.example/two jobs@check-apply.example, publish ok: published Check how to apply, edited, a student gets https://check-apply.example/two', v_a,
        v_a = 'edit pending, how to apply ok, owner reads https://check-apply.example/two jobs@check-apply.example, publish ok: published Check how to apply, edited, a student gets https://check-apply.example/two');

      -- Every other job the site lets an employer edit: to draft with its
      -- fields, then how to apply, then submit.
      v_a := null;
      foreach v_s in array array['draft', 'pending', 'changes_requested', 'closed'] loop
        update public.jobs set status = v_s where id = v_ha_job;
        v_a := coalesce(v_a || '; ', '') || v_s || ': '
            || pg_temp.lg(v_ha_owner, format('update public.jobs set title = ''Check how to apply'', status = ''draft'' where id = %L returning status', v_ha_job)) || ', '
            || pg_temp.try_as(v_ha_owner, format('select public.set_job_contact(%L, %L, null)', v_ha_job, 'https://check-apply.example/' || v_s)) || ', '
            || pg_temp.lg(v_ha_owner, format('update public.jobs set status = ''pending'' where id = %L returning status', v_ha_job)) || ', ';
        v_a := v_a || coalesce((select replace(apply_url, 'https://check-apply.example/', '') from public.job_contacts where job_id = v_ha_job), 'no link');
      end loop;
      results := pg_temp.res(results, 'How to apply: a draft, a job in review, one with changes requested and a closed one can all be edited, given a new link and submitted',
        'draft: draft, ok, pending, draft; pending: draft, ok, pending, pending; changes_requested: draft, ok, pending, changes_requested; closed: draft, ok, pending, closed', v_a,
        v_a = 'draft: draft, ok, pending, draft; pending: draft, ok, pending, pending; changes_requested: draft, ok, pending, changes_requested; closed: draft, ok, pending, closed');

      -- A live job and a rejected one keep theirs.
      update public.jobs set status = 'published' where id = v_ha_job;
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, frequency, pay_unit, pay_min, review_note)
        values (v_ha_co, 'Check how to apply, rejected', 'gig', 5, 'rejected', 1, array['flexible'], 'recurring', 'hour', 10, 'Check note') returning id into v_ha_rej;
      insert into public.job_contacts (job_id, apply_url) values (v_ha_rej, 'https://check-apply.example/rejected');
      foreach v_s in array array['published', 'rejected'] loop
        select jsonb_agg(to_jsonb(jc) order by jc.job_id)::text into v_ha_before from public.job_contacts jc where jc.job_id in (v_ha_job, v_ha_rej);
        v_a := 'new link: ' || pg_temp.try_as(v_ha_owner, format('select public.set_job_contact(%L, ''https://check-apply.example/new'', null)', case v_s when 'published' then v_ha_job else v_ha_rej end))
            || ' | new email: ' || pg_temp.try_as(v_ha_owner, format('select public.set_job_contact(%L, null, ''new@check-apply.example'')', case v_s when 'published' then v_ha_job else v_ha_rej end))
            || ' | removed: ' || pg_temp.try_as(v_ha_owner, format('select public.set_job_contact(%L, null, null)', case v_s when 'published' then v_ha_job else v_ha_rej end));
        select v_a || ' | ' || case when jsonb_agg(to_jsonb(jc) order by jc.job_id)::text = v_ha_before then 'unchanged' else 'CHANGED' end
          into v_a from public.job_contacts jc where jc.job_id in (v_ha_job, v_ha_rej);
        results := pg_temp.res(results,
          case v_s when 'published' then 'How to apply: a live job''s link stays as it was unless the job is edited and reviewed'
                   else 'How to apply: a rejected job''s link stays as it was' end,
          'all three refused, unchanged', v_a,
          v_a = replace('new link: # | new email: # | removed: # | unchanged', '#', 'error: How to apply can only be changed by editing the job, which sends it back to review.'));
      end loop;

      -- The refusal's code, and someone else's live job: the answer it always gave.
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', v_ha_owner, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        perform public.set_job_contact(v_ha_job, 'https://check-apply.example/new', null);
        perform set_config('role', 'none', true);
        v_a := 'set';
      exception when others then
        perform set_config('role', 'none', true);
        get stacked diagnostics v_a = returned_sqlstate;
      end;
      v_b := pg_temp.try_as(v_emp, format('select public.set_job_contact(%L, ''https://check-apply.example/new'', null)', v_ha_job));
      results := pg_temp.res(results, 'How to apply: the refusal has errcode 42501; another employer''s job gives "your own jobs" only',
        '42501; error: You can only set the contact for your own jobs.', v_a || '; ' || v_b,
        v_a = '42501' and v_b = 'error: You can only set the contact for your own jobs.');

      -- The daily limit: 30 different jobs. 32 live jobs, 29 of them opened
      -- today (the first one three times).
      with made as (
        insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, frequency, pay_unit, pay_min)
          select v_ha_co, 'Check apply limit ' || n, 'gig', 5, 'published', 1, array['flexible'], 'recurring', 'hour', 10 from generate_series(1, 32) n
        returning id
      ) select array_agg(id) into v_ha_jobs from made;
      insert into public.job_contacts (job_id, apply_url) select id, 'https://check-apply.example/limit' from unnest(v_ha_jobs) id;
      insert into public.job_clicks (job_id, user_id) select v_ha_jobs[n], v_ha_st from generate_series(1, 29) n;
      insert into public.job_clicks (job_id, user_id) select v_ha_jobs[1], v_ha_st from generate_series(1, 2);
      v_a := pg_temp.lg(v_ha_st, format('select apply_url from public.reveal_job_contact(%L)', v_ha_jobs[30]));
      select v_a || ', ' || count(*) || ' click' into v_a from public.job_clicks where user_id = v_ha_st and job_id = v_ha_jobs[30];
      results := pg_temp.res(results, 'How to apply: the 30th different job of the day opens (control; the same job opened again counts once)',
        'https://check-apply.example/limit, 1 click', v_a, v_a = 'https://check-apply.example/limit, 1 click');

      v_a := pg_temp.lg(v_ha_st, format('select apply_url from public.reveal_job_contact(%L)', v_ha_jobs[31]));
      select v_a || ' | ' || count(*) || ' clicks' into v_a from public.job_clicks where user_id = v_ha_st and job_id = v_ha_jobs[31];
      results := pg_temp.res(results, 'How to apply: a student opens at most 30 different jobs a day; the 31st is refused and no click is recorded',
        'error: Daily limit reached: you can open how to apply for new jobs up to 30 times a day. Try again tomorrow. | 0 clicks', v_a,
        v_a = 'error: Daily limit reached: you can open how to apply for new jobs up to 30 times a day. Try again tomorrow. | 0 clicks');

      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', v_ha_st, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        perform * from public.reveal_job_contact(v_ha_jobs[31]);
        perform set_config('role', 'none', true);
        v_a := 'opened';
      exception when others then
        perform set_config('role', 'none', true);
        get stacked diagnostics v_a = returned_sqlstate;
      end;
      results := pg_temp.res(results, 'How to apply: the daily limit''s refusal has errcode 54000, like the other daily limits', '54000', v_a, v_a = '54000');

      v_a := pg_temp.lg(v_ha_st, format('select apply_url from public.reveal_job_contact(%L)', v_ha_jobs[5]));
      select v_a || ', ' || count(*) || ' clicks' into v_a from public.job_clicks where user_id = v_ha_st and job_id = v_ha_jobs[5];
      v_b := pg_temp.lg(v_ha_st2, format('select apply_url from public.reveal_job_contact(%L)', v_ha_jobs[31]));
      results := pg_temp.res(results, 'How to apply: after 30 jobs, one already opened today still opens (and counts as a click), and other students aren''t affected',
        'https://check-apply.example/limit, 2 clicks; another student: https://check-apply.example/limit', v_a || '; another student: ' || v_b,
        v_a = 'https://check-apply.example/limit, 2 clicks' and v_b = 'https://check-apply.example/limit');

      update public.job_clicks set created_at = now() - interval '25 hours' where user_id = v_ha_st and job_id = v_ha_jobs[2];
      v_a := pg_temp.lg(v_ha_st, format('select apply_url from public.reveal_job_contact(%L)', v_ha_jobs[31]));
      v_b := pg_temp.lg(v_ha_st, format('select apply_url from public.reveal_job_contact(%L)', v_ha_jobs[32]));
      results := pg_temp.res(results, 'How to apply: jobs opened more than 24 hours ago don''t count toward the 30',
        'one more opens, then refused', v_a || ', then ' || v_b, v_a = 'https://check-apply.example/limit' and v_b like 'error: Daily limit reached: %');

      delete from auth.users where id = v_ha_admin;
      delete from auth.users where id in (v_ha_owner, v_ha_st, v_ha_st2);
    end;

    -- ----------------------------------------------------------------------
    -- The texts a report keeps, and jobs that were never published (20261227190000)
    -- ----------------------------------------------------------------------
    declare
      v_nj_owner  uuid := gen_random_uuid();
      v_nj_owner2 uuid := gen_random_uuid();
      v_nj_st     uuid := gen_random_uuid();
      v_nj_co     uuid;
      v_nj_co2    uuid;
      v_nj_job    uuid;
      v_nj_job2   uuid;
      v_nj_insert text := 'insert into public.jobs (company_id, title, job_type, hours_per_week, status) values (%L, ''Check one more draft'', ''gig'', 5, ''draft'')';
      v_a text;
      v_b text;
    begin
      insert into auth.users (id, email) values
        (v_nj_owner, 'owner@check-never.example'), (v_nj_owner2, 'two@check-never.example'), (v_nj_st, 'never.one@studbocconi.it');
      insert into public.companies (owner_id, name, status) values
        (v_nj_owner, rpad('Check Never Srl', 260), 'approved') returning id into v_nj_co;
      insert into public.companies (owner_id, name, status) values
        (v_nj_owner2, rpad('Check Never Two', 260), 'approved') returning id into v_nj_co2;

      -- A reported job with spaces after its title and its company's name,
      -- taken back to draft and deleted by its owner; then a company with
      -- such a job, deleted with its account.
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_nj_co, rpad('Check kept title', 160), 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_nj_job;
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_nj_co2, rpad('Check kept title two', 160), 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, 'recurring') returning id into v_nj_job2;
      insert into public.job_reports (job_id, reporter_id, reason, details) values
        (v_nj_job, v_nj_st, 'other', 'Check kept texts, job'), (v_nj_job2, v_nj_st, 'other', 'Check kept texts, company');
      v_a := 'draft ' || pg_temp.try_as(v_nj_owner, format('update public.jobs set status = ''draft'' where id = %L', v_nj_job))
          || ', delete ' || pg_temp.try_as(v_nj_owner, format('delete from public.jobs where id = %L', v_nj_job));
      select v_a || ': [' || coalesce(job_title, 'no title') || '] at [' || coalesce(company_name, 'no company') || ']' into v_a
        from public.job_reports where details = 'Check kept texts, job';
      results := pg_temp.res(results, 'Reports: a deleted job''s report keeps its title and company name, trimmed',
        'draft ok, delete ok: [Check kept title] at [Check Never Srl]', v_a, v_a = 'draft ok, delete ok: [Check kept title] at [Check Never Srl]');

      v_a := 'delete account ' || pg_temp.try_as(v_nj_owner2, 'select public.delete_my_account()');
      select v_a || ': [' || coalesce(job_title, 'no title') || '] at [' || coalesce(company_name, 'no company') || ']' into v_a
        from public.job_reports where details = 'Check kept texts, company';
      results := pg_temp.res(results, 'Reports: a deleted company''s reports keep its name and the job title, trimmed',
        'delete account ok: [Check kept title two] at [Check Never Two]', v_a, v_a = 'delete account ok: [Check kept title two] at [Check Never Two]');

      -- 99 jobs that were never published (drafts, in review, closed,
      -- rejected) and one published: the 100th is accepted, the 101st isn't.
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        select v_nj_co, 'Check never published ' || n, 'gig', 5, case when n <= 96 then 'draft' when n = 97 then 'closed' when n = 98 then 'rejected' else 'pending' end,
               1, array['flexible'], 'hour', 10, 'recurring' from generate_series(1, 99) n;
      insert into public.jobs (company_id, title, job_type, hours_per_week, status, area_id, schedule, pay_unit, pay_min, frequency)
        values (v_nj_co, 'Check published', 'gig', 5, 'published', 1, array['flexible'], 'hour', 10, 'recurring');
      v_a := 'the 100th: ' || pg_temp.try_as(v_nj_owner, format(v_nj_insert, v_nj_co));
      begin
        perform set_config('request.jwt.claims', jsonb_build_object('sub', v_nj_owner, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        execute format(v_nj_insert, v_nj_co);
        perform set_config('role', 'none', true);
        v_b := 'added';
      exception when others then
        perform set_config('role', 'none', true);
        get stacked diagnostics v_b = returned_sqlstate;
        v_b := v_b || ' ' || sqlerrm;
      end;
      v_a := v_a || '; the 101st: ' || v_b || '; ' || (select count(*) from public.jobs where company_id = v_nj_co and published_at is null) || ' in all';
      results := pg_temp.res(results, 'Never published jobs: a company has at most 100; the next one is refused with errcode 54000',
        'the 100th: ok; the 101st: 54000 You have 100 jobs that were never published. Delete some drafts first.; 100 in all', v_a,
        v_a = 'the 100th: ok; the 101st: 54000 You have 100 jobs that were never published. Delete some drafts first.; 100 in all');

      -- Editing still works at 100; a deleted draft or a published job makes room.
      v_a := 'edit ' || pg_temp.try_as(v_nj_owner, format('update public.jobs set title = ''Check edited'' where company_id = %L and title = ''Check never published 1''', v_nj_co))
          || ', delete ' || pg_temp.try_as(v_nj_owner, format('delete from public.jobs where company_id = %L and title = ''Check edited''', v_nj_co))
          || ', add ' || pg_temp.try_as(v_nj_owner, format(v_nj_insert, v_nj_co));
      update public.jobs set status = 'published' where company_id = v_nj_co and title = 'Check never published 99';
      v_a := v_a || ', publish one, add ' || pg_temp.try_as(v_nj_owner, format(v_nj_insert, v_nj_co))
          || ', add another ' || case when pg_temp.try_as(v_nj_owner, format(v_nj_insert, v_nj_co)) like 'error: You have 100 jobs %' then 'refused' else 'NOT refused' end
          || ', another company ' || pg_temp.try_as(v_emp, format(v_nj_insert, v_co_emp));
      results := pg_temp.res(results, 'Never published jobs: at 100, editing works, deleting a draft or publishing a job makes room, other companies aren''t affected',
        'edit ok, delete ok, add ok, publish one, add ok, add another refused, another company ok', v_a,
        v_a = 'edit ok, delete ok, add ok, publish one, add ok, add another refused, another company ok');

      delete from auth.users where id in (v_nj_owner, v_nj_owner2, v_nj_st);
    end;

    -- ----------------------------------------------------------------------
    -- Undo everything above
    -- ----------------------------------------------------------------------
    raise exception 'gigome_security_check_rollback';
  exception when others then
    perform set_config('role', 'none', true);
    if sqlerrm <> 'gigome_security_check_rollback' then
      results := results || jsonb_build_array(jsonb_build_object(
        'n', jsonb_array_length(results) + 1, 'check_name', 'Script ran to the end',
        'expected', 'no error', 'actual', 'error: ' || sqlerrm, 'passed', false));
    end if;
  end;

  perform set_config('gigome.security_check', results::text, false);
end
$check$;

select r ->> 'check_name'           as check_name,
       r ->> 'expected'             as expected,
       r ->> 'actual'               as actual,
       (r ->> 'passed')::boolean    as passed
from jsonb_array_elements(current_setting('gigome.security_check')::jsonb) as r
order by (r ->> 'n')::int;
