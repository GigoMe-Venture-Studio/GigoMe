-- /admin and kpis.sql count students the way admin_stats() does: a student
-- counts only once they entered their code (auth.users.email_confirmed_at
-- is set). A profile is created as soon as someone asks for a code, so
-- counting profiles counted sign-ups that were never finished.
--
-- Functions only: no table, column, policy, grant or row changes.
--   * admin_student_counts() and admin_other_universities(): the same
--     columns, counting only students who entered their code. create or
--     replace keeps their grants (authenticated only).
--   * admin_list_students(): still lists every student account, newest
--     first, with two new columns: entered_code (false for a sign-up that
--     never entered its code, shown as "Didn't finish sign-up" on /admin)
--     and counted (how many of the matches entered their code; total stays
--     the number of rows matched, for paging). A new column changes the
--     return type, so the function is dropped and created again with the
--     same arguments and the same grants.

create or replace function public.admin_student_counts()
returns table (verification text, university text, students bigint)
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
  select p.student_verification,
         coalesce(u.name, case when p.other_university is not null then 'Other' end),
         count(*)
  from public.profiles p
  join auth.users au on au.id = p.id
  left join public.universities u on u.id = p.university_id
  where p.account_type = 'student' and au.email_confirmed_at is not null
  group by 1, 2
  order by 1, 3 desc, 2;
end;
$$;

create or replace function public.admin_other_universities()
returns table (name text, students bigint)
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
  select mode() within group (order by p.other_university collate "C"), count(*)
  from public.profiles p
  join auth.users au on au.id = p.id
  where p.account_type = 'student' and p.other_university is not null
    and au.email_confirmed_at is not null
  group by lower(p.other_university)
  order by 2 desc, 1;
end;
$$;

drop function public.admin_list_students(text, integer, integer);

create function public.admin_list_students(p_search text default null, p_offset integer default 0, p_limit integer default 25)
returns table (
  id               uuid,
  email            text,
  full_name        text,
  university       text,
  other_university text,
  verification     text,
  signed_up_at     timestamptz,
  last_login_at    timestamptz,
  entered_code     boolean,
  total            bigint,
  counted          bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := lower(btrim(left(coalesce(p_search, ''), 200)));
begin
  if not public.is_admin() then
    raise exception 'Only admins can read the account lists.' using errcode = '42501';
  end if;
  return query
  select p.id, u.email::text, p.full_name, un.name, p.other_university, p.student_verification,
         coalesce(u.created_at, p.created_at), u.last_sign_in_at,
         u.email_confirmed_at is not null,
         count(*) over (),
         count(*) filter (where u.email_confirmed_at is not null) over ()
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.universities un on un.id = p.university_id
  where p.account_type = 'student'
    and (v_q = ''
         or strpos(lower(coalesce(u.email::text, '')), v_q) > 0
         or strpos(lower(coalesce(p.full_name, '')), v_q) > 0
         or strpos(lower(coalesce(un.name, '')), v_q) > 0
         or strpos(lower(coalesce(p.other_university, '')), v_q) > 0)
  order by coalesce(u.created_at, p.created_at) desc, p.id
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 25), 1), 100);
end;
$$;

revoke all on function public.admin_list_students(text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_students(text, integer, integer) to authenticated;
