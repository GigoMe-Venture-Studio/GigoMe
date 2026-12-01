-- Company logos, kept in the database (no Storage bucket).
--
--   companies.logo              the approved logo, shown on job cards, job
--                               pages and the company page. Readable like the
--                               company's other public fields.
--   companies.logo_pending      a logo the owner sent, waiting for review.
--                               Only the owner and admins read it, through
--                               my_company_logo() and admin_pending_logos().
--   companies.logo_pending_at   when it was sent.
--   companies.logo_review_note  why the last logo sent wasn't approved.
--   companies.logo_changes      when the owner last changed their logo (the
--                               last 24 hours only), for the daily limit.
--
-- Both logo columns hold a WebP file (checked from its header) of at most
-- 12 KB. The site makes it: the browser crops the picture to a square,
-- resizes it to 128x128 and re-encodes it as WebP before sending it, so no
-- photo metadata leaves the device.
--
-- Nobody writes these columns through the API. Owners use
-- set_my_company_logo() (send one for review, or withdraw it) and
-- remove_my_company_logo() (take the logo down, no review needed): together
-- at most 10 changes a day per company. Admins approve or reject a sent logo
-- with admin_review_logo() and can set or remove any company's logo with
-- admin_set_company_logo() (logos collected during onboarding); every admin
-- decision goes to moderation_log. The live logo stays while a new one
-- waits for review. Deleting the company deletes its logos with the row.


-- ===========================================================================
-- Columns
-- ===========================================================================

alter table public.companies
  add column logo bytea,
  add column logo_pending bytea,
  add column logo_pending_at timestamptz,
  add column logo_review_note text check (char_length(logo_review_note) <= 2000),
  add column logo_changes timestamptz[] not null default '{}';

-- A WebP file: "RIFF", the file size minus 8 (little-endian), "WEBP", then a
-- VP8, VP8L or VP8X chunk; at most 12 KB. The CASE keeps get_byte() from
-- reading past the end of a short value.
alter table public.companies
  add constraint companies_logo_is_webp check (
    logo is null or case
      when octet_length(logo) < 16 or octet_length(logo) > 12288 then false
      else substring(logo from 1 for 4) = '\x52494646'::bytea
       and substring(logo from 9 for 4) = '\x57454250'::bytea
       and substring(logo from 13 for 3) = '\x565038'::bytea
       and get_byte(logo, 4) + get_byte(logo, 5) * 256 + get_byte(logo, 6) * 65536 + get_byte(logo, 7) * 16777216
           = octet_length(logo) - 8
    end),
  add constraint companies_logo_pending_is_webp check (
    logo_pending is null or case
      when octet_length(logo_pending) < 16 or octet_length(logo_pending) > 12288 then false
      else substring(logo_pending from 1 for 4) = '\x52494646'::bytea
       and substring(logo_pending from 9 for 4) = '\x57454250'::bytea
       and substring(logo_pending from 13 for 3) = '\x565038'::bytea
       and get_byte(logo_pending, 4) + get_byte(logo_pending, 5) * 256 + get_byte(logo_pending, 6) * 65536
           + get_byte(logo_pending, 7) * 16777216 = octet_length(logo_pending) - 8
    end),
  add constraint companies_logo_pending_at check ((logo_pending is null) = (logo_pending_at is null));


-- ===========================================================================
-- Privileges
-- ===========================================================================

-- The approved logo is public like the name and website (RLS still decides
-- which rows: approved companies, the owner's own, all for admins). The
-- other logo columns get no grants at all: insert and update grants on
-- companies stay as they were (name, website, description, contact email,
-- terms), so nobody writes a logo through the API.
grant select (logo) on table public.companies to anon, authenticated;

-- Admin decisions about logos go to the log like the others.
alter table public.moderation_log drop constraint moderation_log_action_check;
alter table public.moderation_log add constraint moderation_log_action_check check (action in (
  'company_approved', 'company_rejected', 'company_pending',
  'job_published', 'job_changes_requested', 'job_rejected', 'job_closed', 'job_draft', 'job_pending',
  'report_resolved',
  'logo_approved', 'logo_rejected', 'logo_set', 'logo_removed'));


-- ===========================================================================
-- Functions
-- ===========================================================================

-- A logo as the site sends it (base64 text) checked and turned into bytes.
-- Used by the functions below; nobody calls it directly.
create function public.logo_from_base64(p_logo text)
returns bytea
language plpgsql
immutable
set search_path = ''
as $$
declare
  v bytea;
begin
  if p_logo is null or p_logo !~ '^[A-Za-z0-9+/]+={0,2}$' or char_length(p_logo) > 16384 then
    raise exception 'The logo must be a WebP image of at most 12 KB.' using errcode = '22023';
  end if;
  begin
    v := pg_catalog.decode(p_logo, 'base64');
  exception when others then
    raise exception 'The logo must be a WebP image of at most 12 KB.' using errcode = '22023';
  end;
  if pg_catalog.octet_length(v) < 16 or pg_catalog.octet_length(v) > 12288
     or pg_catalog.substr(v, 1, 4) <> '\x52494646'::bytea
     or pg_catalog.substr(v, 9, 4) <> '\x57454250'::bytea
     or pg_catalog.substr(v, 13, 3) <> '\x565038'::bytea then
    raise exception 'The logo must be a WebP image of at most 12 KB.' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- And back, for the functions that return logos: base64 on one line
-- (encode() breaks it every 76 characters).
create function public.logo_base64(p_logo bytea)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.translate(pg_catalog.encode(p_logo, 'base64'), E'\n', '');
$$;

revoke all on function public.logo_from_base64(text), public.logo_base64(bytea) from public, anon, authenticated;

-- The caller's own company, locked for the change, after the daily limit:
-- at most 10 logo changes (sent, withdrawn or removed) a day per company.
-- Returns the company's id; refuses callers who own no company.
create function public.my_logo_company_for_change()
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_recent timestamptz[];
begin
  select c.id, array(select x from unnest(c.logo_changes) x where x > now() - interval '1 day' order by x)
    into v_id, v_recent
  from public.companies c
  where c.owner_id = (select auth.uid())
  for update;
  if v_id is null then
    raise exception 'Only a company''s owner can change its logo.' using errcode = '42501';
  end if;
  perform public.limit_per_day('change your company logo', cardinality(v_recent), 10);
  update public.companies set logo_changes = v_recent || now() where id = v_id;
  return v_id;
end;
$$;

revoke all on function public.my_logo_company_for_change() from public, anon, authenticated;

-- Owners: send a logo for review (base64 WebP), or withdraw the one waiting
-- (null). The live logo stays until an admin approves the new one.
create function public.set_my_company_logo(p_logo text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_logo bytea := case when p_logo is null then null else public.logo_from_base64(p_logo) end;
  v_id uuid := public.my_logo_company_for_change();
begin
  update public.companies
  set logo_pending = v_logo,
      logo_pending_at = case when v_logo is null then null else now() end,
      logo_review_note = null
  where id = v_id;
end;
$$;

-- Owners: take the logo down (the live one and any waiting for review). No
-- review needed: the monogram shows again.
create function public.remove_my_company_logo()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid := public.my_logo_company_for_change();
begin
  update public.companies
  set logo = null, logo_pending = null, logo_pending_at = null, logo_review_note = null
  where id = v_id;
end;
$$;

-- Owners: their own company's logos (base64), when the waiting one was sent
-- and the reviewer's note on the last one not approved. Nothing for anyone
-- else.
create function public.my_company_logo()
returns table (logo text, logo_pending text, pending_since timestamptz, review_note text)
language sql
stable
security definer
set search_path = ''
as $$
  select public.logo_base64(c.logo), public.logo_base64(c.logo_pending), c.logo_pending_at, c.logo_review_note
  from public.companies c
  where c.owner_id = (select auth.uid());
$$;

-- Admins: every logo waiting for review, oldest first, with the company's
-- status (a pending company's logo is reviewed with the company) and the
-- live logo it would replace.
create function public.admin_pending_logos()
returns table (company_id uuid, name text, status text, logo text, logo_pending text, pending_since timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can review logos.' using errcode = '42501';
  end if;
  return query
    select c.id, c.name, c.status, public.logo_base64(c.logo), public.logo_base64(c.logo_pending), c.logo_pending_at
    from public.companies c
    where c.logo_pending is not null
    order by c.logo_pending_at;
end;
$$;

-- Admins: approve the logo waiting for review (it replaces the live one) or
-- reject it with a note for the owner (the live one stays). Logged.
create function public.admin_review_logo(p_company_id uuid, p_approve boolean, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(p_note), '');
begin
  if not public.is_admin() then
    raise exception 'Only admins can review logos.' using errcode = '42501';
  end if;
  if p_approve is null then
    raise exception 'Say whether the logo is approved.' using errcode = '22023';
  end if;
  if not p_approve and v_note is null then
    raise exception 'Add a note for the company when rejecting a logo.' using errcode = '22023';
  end if;
  if p_approve then
    update public.companies
    set logo = logo_pending, logo_pending = null, logo_pending_at = null, logo_review_note = null
    where id = p_company_id and logo_pending is not null;
  else
    update public.companies
    set logo_pending = null, logo_pending_at = null, logo_review_note = v_note
    where id = p_company_id and logo_pending is not null;
  end if;
  if not found then
    raise exception 'No logo waiting for review for this company.' using errcode = 'P0002';
  end if;
  insert into public.moderation_log (admin_id, action, company_id, note)
  values ((select auth.uid()), case when p_approve then 'logo_approved' else 'logo_rejected' end, p_company_id, v_note);
end;
$$;

-- Admins: set any company's live logo (base64 WebP; it replaces anything
-- waiting for review), or remove it (null). Logged.
create function public.admin_set_company_logo(p_company_id uuid, p_logo text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_logo bytea;
begin
  if not public.is_admin() then
    raise exception 'Only admins can set a company''s logo.' using errcode = '42501';
  end if;
  if p_logo is null then
    update public.companies set logo = null where id = p_company_id;
  else
    v_logo := public.logo_from_base64(p_logo);
    update public.companies
    set logo = v_logo, logo_pending = null, logo_pending_at = null, logo_review_note = null
    where id = p_company_id;
  end if;
  if not found then
    raise exception 'Company not found.' using errcode = 'P0002';
  end if;
  insert into public.moderation_log (admin_id, action, company_id)
  values ((select auth.uid()), case when p_logo is null then 'logo_removed' else 'logo_set' end, p_company_id);
end;
$$;

revoke all on function public.set_my_company_logo(text), public.remove_my_company_logo(), public.my_company_logo(),
  public.admin_pending_logos(), public.admin_review_logo(uuid, boolean, text), public.admin_set_company_logo(uuid, text)
  from public, anon, authenticated;
grant execute on function public.set_my_company_logo(text), public.remove_my_company_logo(), public.my_company_logo(),
  public.admin_pending_logos(), public.admin_review_logo(uuid, boolean, text), public.admin_set_company_logo(uuid, text)
  to authenticated;
