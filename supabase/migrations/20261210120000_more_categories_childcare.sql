-- More kinds of help, and childcare for verified students only.
--
-- Private posters (a parent, a family) can now post any kind of help a
-- student can give, not only tutoring; businesses get the new categories too.
--   * jobs.category allows three more values: childcare, pet_care and
--     home_help. The check is replaced by one that allows the eight values
--     it allowed before plus these three: every existing row passes it, and
--     no row is changed.
--   * reveal_job_contact() gives the contact of a childcare job only to
--     students whose student_verification is university_email. A
--     self-declared student is refused before any apply click is recorded.
--     Everything else is as in 20261112120000_example_listings.sql, grants
--     included.

-- ===========================================================================
-- Categories
-- ===========================================================================

alter table public.jobs drop constraint jobs_category_check;
alter table public.jobs add constraint jobs_category_check check (category in (
  'hospitality', 'retail', 'tutoring_education', 'office_admin', 'marketing_social', 'events', 'tech', 'other',
  'childcare', 'pet_care', 'home_help'));


-- ===========================================================================
-- Childcare: students with a university email only
-- ===========================================================================

-- As in 20261112120000_example_listings.sql, plus the childcare check after
-- the job is known to be live and before anything is recorded.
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

  insert into public.job_clicks (job_id, user_id) values (p_job_id, v_user);

  return query
    select jc.apply_url, jc.apply_email from public.job_contacts jc where jc.job_id = p_job_id;
end;
$$;

revoke all on function public.reveal_job_contact(uuid) from public, anon, authenticated;
grant execute on function public.reveal_job_contact(uuid) to authenticated;
