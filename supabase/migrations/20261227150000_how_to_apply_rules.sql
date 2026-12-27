-- How to apply: two more rules.
--
--   * set_job_contact(): how to apply for a published job changes only by
--     editing the job, which sends it back to review; a rejected job keeps
--     the one it has. The site already works this way: it moves a published
--     job to "in review" first and then saves the link or email.
--   * reveal_job_contact(): a daily limit, like the ones in
--     20261109100100_abuse_limits.sql: a student opens how to apply for at
--     most 30 different jobs in 24 hours. Opening a job again that they
--     already opened in the last 24 hours always works.
--
-- Everything else in both functions is as before (20261107120000_initial_schema.sql
-- and 20261210120000_more_categories_childcare.sql). "create or replace" keeps
-- their owner and grants, so none are repeated here. No row is read or changed.

-- As in 20261107120000_initial_schema.sql, plus the check on the job's status.
create or replace function public.set_job_contact(p_job_id uuid, p_apply_url text, p_apply_email text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.jobs j
    join public.companies c on c.id = j.company_id
    where j.id = p_job_id and c.owner_id = (select auth.uid())
  ) then
    raise exception 'You can only set the contact for your own jobs.' using errcode = '42501';
  end if;
  if exists (select 1 from public.jobs j where j.id = p_job_id and j.status in ('published', 'rejected')) then
    raise exception 'How to apply can only be changed by editing the job, which sends it back to review.' using errcode = '42501';
  end if;

  if nullif(btrim(p_apply_url), '') is null and nullif(btrim(p_apply_email), '') is null then
    delete from public.job_contacts where job_id = p_job_id;
    return;
  end if;

  insert into public.job_contacts (job_id, apply_url, apply_email)
  values (p_job_id, nullif(btrim(p_apply_url), ''), nullif(btrim(p_apply_email), ''))
  on conflict (job_id) do update
    set apply_url = excluded.apply_url,
        apply_email = excluded.apply_email;
end;
$$;

-- As in 20261210120000_more_categories_childcare.sql, plus the daily limit
-- right before the apply click is recorded.
create or replace function public.reveal_job_contact(p_job_id uuid)
returns table (apply_url text, apply_email text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Sign in to see how to apply.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_user and p.account_type = 'student') then
    raise exception 'Only student accounts can see how to apply.' using errcode = '42501';
  end if;
  if exists (select 1 from public.jobs j where j.id = p_job_id and j.is_example) then
    raise exception 'This is an example listing, not a real job: there is nobody to apply to.' using errcode = 'P0002';
  end if;
  if not exists (
    select 1
    from public.jobs j
    join public.companies c on c.id = j.company_id
    where j.id = p_job_id
      and j.status = 'published'
      and j.expires_at > now()
      and c.status = 'approved'
  ) then
    raise exception 'This job is not available.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.jobs j where j.id = p_job_id and j.category = 'childcare')
     and not exists (
       select 1 from public.profiles p
       where p.id = v_user and p.student_verification = 'university_email'
     ) then
    raise exception 'Childcare jobs are open only to students who signed up with their university email.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.job_clicks k
    where k.user_id = v_user and k.job_id = p_job_id and k.created_at > now() - interval '1 day'
  ) then
    perform public.limit_per_day('open how to apply for new jobs',
      (select count(distinct k.job_id) from public.job_clicks k where k.user_id = v_user and k.created_at > now() - interval '1 day'), 30);
  end if;

  insert into public.job_clicks (job_id, user_id) values (p_job_id, v_user);

  return query
    select jc.apply_url, jc.apply_email from public.job_contacts jc where jc.job_id = p_job_id;
end;
$$;
