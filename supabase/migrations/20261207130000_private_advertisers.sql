-- Private advertisers: private people and families (for example a parent
-- looking for a tutor) can post jobs, kept apart from businesses.
--
--   * companies.advertiser_type: 'business' (default) or 'private'. Existing
--     companies become 'business' through the default; nothing else about
--     them changes. Readable wherever the other public company columns are;
--     the owner sets it on creation and can change it while the company is
--     pending (trigger companies_advertiser_type_locked: API callers who
--     aren't admins are refused once it is approved or rejected; the
--     dashboard and admins are not).
--   * Jobs of a private advertiser never show an exact place: trigger
--     job_area_only_private (it fires before job_location_privacy and
--     job_nearest_station: triggers fire in name order) keeps the area only,
--     drops the free-text place, the pin and the nearest station, on every
--     insert and update, whatever is sent.
-- Privacy Notice and Terms: section 13 ("Private advertisers and families")
-- already covers private advertisers; no change.


-- ===========================================================================
-- The column
-- ===========================================================================

alter table public.companies
  add column advertiser_type text not null default 'business'
    constraint companies_advertiser_type_check check (advertiser_type in ('business', 'private'));

-- Same pattern as name, website and description: everyone reads it, logged-in
-- users write it (RLS limits that to the owner's own company).
grant select (advertiser_type) on table public.companies to anon, authenticated;
grant insert (advertiser_type) on table public.companies to authenticated;
grant update (advertiser_type) on table public.companies to authenticated;


-- ===========================================================================
-- Changed only while the company is pending
-- ===========================================================================

create function public.lock_advertiser_type()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.advertiser_type is distinct from old.advertiser_type
     and old.status <> 'pending'
     and current_user in ('anon', 'authenticated')
     and not coalesce(public.is_admin(), false) then
    raise exception 'Who is posting can only be changed while the profile is in review. Write to hello@gigome.org to change it.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger companies_advertiser_type_locked
  before update of advertiser_type on public.companies
  for each row execute function public.lock_advertiser_type();

revoke all on function public.lock_advertiser_type() from public, anon, authenticated;
-- Trigger only, no grants.


-- ===========================================================================
-- Private advertisers' jobs: the area only
-- ===========================================================================

-- On every insert and update (not only of the location columns, so a job
-- saved before its company became private loses its pin when it is next
-- saved or submitted). The area's centre stands in for the point, as
-- job_location_privacy does for "Only show the area".
create function public.job_area_only_private()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.companies c
             where c.id = new.company_id and c.advertiser_type = 'private') then
    new.show_exact_location := false;
    new.location := null;
    new.nearest_station_id := null;
    new.nearest_station_m := null;
    if new.area_id is null then
      new.latitude := null;
      new.longitude := null;
    else
      select a.latitude, a.longitude into new.latitude, new.longitude
      from public.areas a where a.id = new.area_id;
    end if;
  end if;
  return new;
end;
$$;

create trigger job_area_only_private
  before insert or update on public.jobs
  for each row execute function public.job_area_only_private();

revoke all on function public.job_area_only_private() from public, anon, authenticated;
-- Trigger only, no grants.
