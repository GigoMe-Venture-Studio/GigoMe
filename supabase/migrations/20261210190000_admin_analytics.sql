-- Analytics for the team: /admin/analytics.
--
-- Everyone with admin access sees how GigoMe is used, without a Cloudflare
-- or Supabase login. Two sources, and no new data about visitors:
--
--   * Visits come from Cloudflare Web Analytics, which already runs on every
--     page (cookieless, in the Privacy Notice, section 6: page visited,
--     referring site, browser, country). Once a day, pg_cron runs
--     public.analytics_daily_job() every 5 minutes from 17:00 to 17:55 UTC
--     (18:00 in Milan in winter, 19:00 in summer): the first run asks
--     Cloudflare's GraphQL API for the last days (pg_net, with a read-only
--     token kept in Supabase Vault), a later run stores the answer, the rest
--     do nothing. Only daily counts are stored (in total, and per page,
--     referring site, country, device and browser): never anything about a
--     single visit or visitor.
--   * Everything else (sign-ups, jobs, apply clicks, saves, follows) is read
--     live from the tables when an admin opens the page: admin_analytics().
--
-- Tables, RLS on and no grants (only the functions below read or write them):
--   analytics_days       one row per day (UTC): page views and visits from
--                        Web Analytics, and Cloudflare's edge totals
--   analytics_breakdown  one row per day, kind (page, referrer, country,
--                        device, browser) and value
--   analytics_fetches    one row: the daily job's request in flight, its
--                        last success and its last error
--
-- Functions:
--   analytics_store(body, from, to)  no grants: replaces the days from..to
--                                    with Cloudflare's answer
--   analytics_daily_job()            no grants: run by pg_cron, or by hand in
--                                    the SQL Editor (twice: ask, then store)
--   admin_analytics(days)            admins only (authenticated, is_admin()):
--                                    everything the page shows, as one JSON
--
-- Set up once by hand (SUPABASE.md, "Analytics"): three Vault secrets,
-- cloudflare_analytics_token (Account Analytics: Read; Zone Analytics: Read
-- too where Cloudflare offers it, for the edge totals; nothing else),
-- cloudflare_account_id and cloudflare_zone_id. Until
-- then the job records "Not set up" and the page says so; nothing else
-- changes. Nothing here touches what the site does for visitors.

-- ===========================================================================
-- Tables
-- ===========================================================================

create table public.analytics_days (
  day             date primary key,
  -- Cloudflare Web Analytics: browsers that ran its script (most bots don't).
  page_views      integer not null default 0 check (page_views >= 0),
  visits          integer not null default 0 check (visits >= 0),
  -- Cloudflare's edge: every request it answered for gigome.org, bots included.
  edge_requests   bigint check (edge_requests >= 0),
  edge_page_views bigint check (edge_page_views >= 0),
  edge_unique_ips integer check (edge_unique_ips >= 0),
  edge_threats    integer check (edge_threats >= 0),
  edge_bytes      bigint check (edge_bytes >= 0),
  -- Cloudflare gave estimates from a sample (it keeps about 10% of older days).
  sampled         boolean not null default false,
  updated_at      timestamptz not null default now()
);
alter table public.analytics_days enable row level security;

create table public.analytics_breakdown (
  day        date not null,
  kind       text not null check (kind in ('page', 'referrer', 'country', 'device', 'browser')),
  value      text not null check (char_length(value) <= 300),
  page_views integer not null default 0 check (page_views >= 0),
  visits     integer not null default 0 check (visits >= 0),
  primary key (day, kind, value)
);
alter table public.analytics_breakdown enable row level security;

create table public.analytics_fetches (
  id              integer primary key default 1 check (id = 1),
  request_id      bigint,        -- pg_net request waiting for Cloudflare's answer
  requested_at    timestamptz,
  range_from      date,
  range_to        date,
  last_success_at timestamptz,
  last_error      text check (char_length(last_error) <= 400),
  last_error_at   timestamptz
);
alter table public.analytics_fetches enable row level security;
insert into public.analytics_fetches (id) values (1);

revoke all on table public.analytics_days, public.analytics_breakdown, public.analytics_fetches
  from public, anon, authenticated;
-- No grants: read only through admin_analytics(), written only by the job.


-- ===========================================================================
-- analytics_store(): Cloudflare's answer into the tables
-- ===========================================================================

-- p_body is the GraphQL answer to the query in analytics_daily_job(). Every
-- day from p_from to p_to is replaced: days without visits become zeros, so
-- an earlier, partial count of today never lingers. Raises (and changes
-- nothing) when the answer has no Web Analytics data. Cloudflare's edge
-- totals are optional: a token without Zone Analytics gets an error for
-- that part only, and the days are stored with empty edge columns.
create or replace function public.analytics_store(p_body jsonb, p_from date, p_to date)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  a jsonb := p_body #> '{data,viewer,accounts,0}';
  z jsonb := p_body #> '{data,viewer,zones,0}';
  v_rows integer;
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'analytics_store: no range';
  end if;
  if p_body is null or jsonb_typeof(p_body -> 'data') is distinct from 'object'
     or jsonb_typeof(a) is distinct from 'object' then
    raise exception 'Cloudflare answered without Web Analytics data (check cloudflare_account_id and the token''s Account Analytics permission): %',
      left(coalesce(p_body -> 'errors', p_body, 'null'::jsonb)::text, 300);
  end if;

  insert into public.analytics_days as t (day, page_views, visits, sampled, updated_at)
  select d::date, 0, 0, false, now()
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
  on conflict (day) do update
    set page_views = 0, visits = 0, edge_requests = null, edge_page_views = null,
        edge_unique_ips = null, edge_threats = null, edge_bytes = null,
        sampled = false, updated_at = now();

  update public.analytics_days t
     set page_views = s.page_views, visits = s.visits, sampled = s.sampled
    from (
      select (e #>> '{dimensions,date}')::date as day,
             sum((e ->> 'count')::bigint)::integer as page_views,
             sum(coalesce((e #>> '{sum,visits}')::bigint, 0))::integer as visits,
             bool_or(coalesce((e #>> '{avg,sampleInterval}')::numeric, 1) > 1) as sampled
      from jsonb_array_elements(coalesce(a -> 'days', '[]'::jsonb)) e
      group by 1
    ) s
   where t.day = s.day and s.day between p_from and p_to;

  update public.analytics_days t
     set edge_requests = s.requests, edge_page_views = s.page_views, edge_unique_ips = s.uniques,
         edge_threats = s.threats, edge_bytes = s.bytes
    from (
      select (e #>> '{dimensions,date}')::date as day,
             (e #>> '{sum,requests}')::bigint as requests,
             (e #>> '{sum,pageViews}')::bigint as page_views,
             (e #>> '{uniq,uniques}')::integer as uniques,
             (e #>> '{sum,threats}')::integer as threats,
             (e #>> '{sum,bytes}')::bigint as bytes
      from jsonb_array_elements(coalesce(z -> 'edge', '[]'::jsonb)) e
    ) s
   where t.day = s.day and s.day between p_from and p_to;

  delete from public.analytics_breakdown where day between p_from and p_to;
  insert into public.analytics_breakdown (day, kind, value, page_views, visits)
  select day, kind, value, sum(page_views)::integer, sum(visits)::integer
  from (
    select (e #>> '{dimensions,date}')::date as day, 'page' as kind,
           left(coalesce(e #>> '{dimensions,requestPath}', ''), 300) as value,
           (e ->> 'count')::bigint as page_views, coalesce((e #>> '{sum,visits}')::bigint, 0) as visits
    from jsonb_array_elements(coalesce(a -> 'paths', '[]'::jsonb)) e
    union all
    select (e #>> '{dimensions,date}')::date, 'referrer',
           left(lower(coalesce(e #>> '{dimensions,refererHost}', '')), 300),
           (e ->> 'count')::bigint, coalesce((e #>> '{sum,visits}')::bigint, 0)
    from jsonb_array_elements(coalesce(a -> 'places', '[]'::jsonb)) e
    union all
    select (e #>> '{dimensions,date}')::date, 'country',
           left(upper(coalesce(e #>> '{dimensions,countryName}', '')), 300),
           (e ->> 'count')::bigint, coalesce((e #>> '{sum,visits}')::bigint, 0)
    from jsonb_array_elements(coalesce(a -> 'places', '[]'::jsonb)) e
    union all
    select (e #>> '{dimensions,date}')::date, 'device',
           left(lower(coalesce(e #>> '{dimensions,deviceType}', '')), 300),
           (e ->> 'count')::bigint, coalesce((e #>> '{sum,visits}')::bigint, 0)
    from jsonb_array_elements(coalesce(a -> 'devices', '[]'::jsonb)) e
    union all
    select (e #>> '{dimensions,date}')::date, 'browser',
           left(coalesce(e #>> '{dimensions,userAgentBrowser}', ''), 300),
           (e ->> 'count')::bigint, coalesce((e #>> '{sum,visits}')::bigint, 0)
    from jsonb_array_elements(coalesce(a -> 'devices', '[]'::jsonb)) e
  ) x
  where day between p_from and p_to
  group by day, kind, value;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

revoke all on function public.analytics_store(jsonb, date, date) from public, anon, authenticated;
-- No grants: called by analytics_daily_job() (and the security check).


-- ===========================================================================
-- analytics_daily_job(): ask Cloudflare, then store its answer
-- ===========================================================================

-- One call does one step and returns what it did:
--   * a request is waiting: store its answer ('stored'), or record the error;
--   * stored in the last hour: nothing ('up to date');
--   * otherwise: ask Cloudflare for the days since the last stored day minus
--     two (late reports and today's partial count are replaced), the last 30
--     days the first time, at most 30 days back ('asked Cloudflare').
-- pg_net sends the request after the transaction commits and keeps the
-- answer in net._http_response for hours, so the next run (5 minutes later)
-- finds it. Errors are kept in analytics_fetches and shown on the page.
create or replace function public.analytics_daily_job()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  f public.analytics_fetches%rowtype;
  r record;
  v_token text;
  v_account text;
  v_zone text;
  v_to date := (now() at time zone 'UTC')::date;
  v_from date;
  v_id bigint;
  v_query constant text := $q$
query ($account: string!, $zone: string!, $since: Time!, $until: Time!, $sinceDate: Date!, $untilDate: Date!) {
  viewer {
    accounts(filter: {accountTag: $account}) {
      days: rumPageloadEventsAdaptiveGroups(limit: 1000, filter: {datetime_geq: $since, datetime_lt: $until, requestHost: "gigome.org"}) {
        count sum { visits } avg { sampleInterval } dimensions { date }
      }
      paths: rumPageloadEventsAdaptiveGroups(limit: 10000, filter: {datetime_geq: $since, datetime_lt: $until, requestHost: "gigome.org"}) {
        count sum { visits } dimensions { date requestPath }
      }
      places: rumPageloadEventsAdaptiveGroups(limit: 10000, filter: {datetime_geq: $since, datetime_lt: $until, requestHost: "gigome.org"}) {
        count sum { visits } dimensions { date refererHost countryName }
      }
      devices: rumPageloadEventsAdaptiveGroups(limit: 10000, filter: {datetime_geq: $since, datetime_lt: $until, requestHost: "gigome.org"}) {
        count sum { visits } dimensions { date deviceType userAgentBrowser }
      }
    }
    zones(filter: {zoneTag: $zone}) {
      edge: httpRequests1dGroups(limit: 100, filter: {date_geq: $sinceDate, date_leq: $untilDate}) {
        dimensions { date } sum { requests pageViews bytes threats } uniq { uniques }
      }
    }
  }
}$q$;
begin
  select * into f from public.analytics_fetches where id = 1 for update;
  if not found then
    insert into public.analytics_fetches (id) values (1) returning * into f;
  end if;

  -- 1. Cloudflare's answer to the request we sent.
  if f.request_id is not null then
    begin
      select status_code, content, timed_out, error_msg into r
      from net._http_response where id = f.request_id;
      if not found then
        if f.requested_at > now() - interval '20 minutes' then
          return 'waiting for Cloudflare';
        end if;
        raise exception 'No answer from Cloudflare within 20 minutes';
      end if;
      if r.timed_out then
        raise exception 'Cloudflare took too long to answer';
      end if;
      if r.status_code is distinct from 200 then
        raise exception 'Cloudflare answered HTTP %: %', coalesce(r.status_code::text, '?'),
          left(coalesce(r.error_msg, r.content, ''), 200);
      end if;
      perform public.analytics_store(r.content::jsonb, f.range_from, f.range_to);
      update public.analytics_fetches
         set request_id = null, requested_at = null, last_success_at = now(), last_error = null, last_error_at = null
       where id = 1;
      return 'stored';
    exception when others then
      update public.analytics_fetches
         set request_id = null, requested_at = null, last_error = left(sqlerrm, 400), last_error_at = now()
       where id = 1;
      return 'error: ' || sqlerrm;
    end;
  end if;

  -- 2. Already done in the last hour (this window's earlier run, or by hand).
  if f.last_success_at > now() - interval '1 hour' then
    return 'up to date';
  end if;

  -- 3. Ask Cloudflare.
  begin
    select max(decrypted_secret) filter (where name = 'cloudflare_analytics_token'),
           max(decrypted_secret) filter (where name = 'cloudflare_account_id'),
           max(decrypted_secret) filter (where name = 'cloudflare_zone_id')
      into v_token, v_account, v_zone
    from vault.decrypted_secrets
    where name in ('cloudflare_analytics_token', 'cloudflare_account_id', 'cloudflare_zone_id');
    if v_token is null or v_account is null or v_zone is null then
      raise exception 'Not set up yet: add the Vault secrets cloudflare_analytics_token, cloudflare_account_id and cloudflare_zone_id (SUPABASE.md, "Analytics")';
    end if;

    v_from := greatest(coalesce((select max(day) from public.analytics_days) - 2, v_to - 29), v_to - 29);
    v_id := net.http_post(
      url := 'https://api.cloudflare.com/client/v4/graphql',
      body := jsonb_build_object('query', v_query, 'variables', jsonb_build_object(
        'account', btrim(v_account), 'zone', btrim(v_zone),
        'since', to_char(v_from, 'YYYY-MM-DD') || 'T00:00:00Z',
        'until', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'sinceDate', to_char(v_from, 'YYYY-MM-DD'),
        'untilDate', to_char(v_to, 'YYYY-MM-DD'))),
      headers := jsonb_build_object('Authorization', 'Bearer ' || btrim(v_token), 'Content-Type', 'application/json'),
      timeout_milliseconds := 30000);
    update public.analytics_fetches
       set request_id = v_id, requested_at = now(), range_from = v_from, range_to = v_to
     where id = 1;
    return 'asked Cloudflare';
  exception when others then
    update public.analytics_fetches
       set last_error = left(sqlerrm, 400), last_error_at = now()
     where id = 1;
    return 'error: ' || sqlerrm;
  end;
end;
$$;

revoke all on function public.analytics_daily_job() from public, anon, authenticated;
-- No grants: run by pg_cron (or by hand in the SQL Editor).


-- ===========================================================================
-- admin_analytics(): everything /admin/analytics shows
-- ===========================================================================

-- The last p_days days (1 to 180, today included; days are UTC). Visits from
-- the stored Web Analytics counts; the rest live from the tables. Example
-- listings and their clicks, saves and follows are left out of the totals
-- (as in admin_stats()); the list of listings includes them, marked. Admin
-- accounts are left out of sign-ups, clicks, saves and follows: the team's
-- own testing. Their page views can't be told apart (Cloudflare doesn't know
-- who is logged in): /admin is left out of the pages list.
create or replace function public.admin_analytics(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 180);
  v_to date := (now() at time zone 'UTC')::date;
  v_from date;
  v_start timestamptz;
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only admins can read the numbers.' using errcode = '42501';
  end if;
  v_from := v_to - (v_days - 1);
  v_start := v_from::timestamp at time zone 'UTC';

  with
  days as (
    select d::date as day from generate_series(v_from::timestamp, v_to::timestamp, interval '1 day') d
  ),
  students as (
    select (p.created_at at time zone 'UTC')::date as day, p.student_verification
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.account_type = 'student' and u.email_confirmed_at is not null and p.created_at >= v_start
      and not exists (select 1 from public.admins ad where ad.user_id = p.id)
  ),
  employers as (
    select (c.created_at at time zone 'UTC')::date as day, c.advertiser_type
    from public.companies c
    where not c.is_example and c.created_at >= v_start
  ),
  published as (
    select (j.published_at at time zone 'UTC')::date as day
    from public.jobs j join public.companies c on c.id = j.company_id
    where not j.is_example and not c.is_example and j.published_at >= v_start
  ),
  clicks as (
    select (k.created_at at time zone 'UTC')::date as day, k.user_id, k.job_id
    from public.job_clicks k
    join public.jobs j on j.id = k.job_id
    join public.companies c on c.id = j.company_id
    where not j.is_example and not c.is_example and k.created_at >= v_start
      and (k.user_id is null or not exists (select 1 from public.admins ad where ad.user_id = k.user_id))
  ),
  saves as (
    select (s.created_at at time zone 'UTC')::date as day, s.job_id
    from public.saved_jobs s
    join public.jobs j on j.id = s.job_id
    where not j.is_example and s.created_at >= v_start
      and not exists (select 1 from public.admins ad where ad.user_id = s.user_id)
  ),
  follows as (
    select f.company_id
    from public.company_follows f
    join public.companies c on c.id = f.company_id
    where not c.is_example and f.created_at >= v_start
      and not exists (select 1 from public.admins ad where ad.user_id = f.user_id)
  ),
  searches as (
    select s.id
    from public.saved_searches s
    where not s.is_preferences and s.created_at >= v_start
      and not exists (select 1 from public.admins ad where ad.user_id = s.user_id)
  ),
  stored as (
    select * from public.analytics_days where day between v_from and v_to
  ),
  pieces as (
    select kind, value, sum(page_views)::bigint as page_views, sum(visits)::bigint as visits
    from public.analytics_breakdown
    where day between v_from and v_to
    group by kind, value
  ),
  job_views as (
    select rtrim(substr(value, 7), '/') as job_id, sum(page_views)::bigint as page_views
    from public.analytics_breakdown
    where day between v_from and v_to and kind = 'page'
      and value ~ '^/jobs/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/?$'
    group by 1
  ),
  listings as (
    select j.id, j.title, c.name as company, (j.is_example or c.is_example) as is_example,
           c.advertiser_type, j.status, j.published_at,
           (j.status = 'published' and j.expires_at > now() and c.status = 'approved') as live,
           coalesce((select v.page_views from job_views v where v.job_id = j.id::text), 0) as views,
           (select count(*) from public.job_clicks k
             where k.job_id = j.id and k.created_at >= v_start
               and (k.user_id is null or not exists (select 1 from public.admins ad where ad.user_id = k.user_id))) as clicks,
           (select count(distinct k.user_id) from public.job_clicks k
             where k.job_id = j.id and k.created_at >= v_start
               and not exists (select 1 from public.admins ad where ad.user_id = k.user_id)) as students,
           (select count(*) from public.saved_jobs s
             where s.job_id = j.id and s.created_at >= v_start
               and not exists (select 1 from public.admins ad where ad.user_id = s.user_id)) as saves,
           (select count(*) from public.job_clicks k
             where k.job_id = j.id
               and (k.user_id is null or not exists (select 1 from public.admins ad where ad.user_id = k.user_id))) as clicks_all_time
    from public.jobs j
    join public.companies c on c.id = j.company_id
    where j.published_at is not null
      and (j.status = 'published' or coalesce(j.ended_at, j.expires_at) >= v_start
           or exists (select 1 from job_views v where v.job_id = j.id::text))
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'days', v_days,
    'updated', (select jsonb_build_object('at', last_success_at, 'error', last_error, 'error_at', last_error_at)
                from public.analytics_fetches where id = 1),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'day', d.day,
        'fetched', s.day is not null,
        'sampled', coalesce(s.sampled, false),
        'page_views', coalesce(s.page_views, 0),
        'visits', coalesce(s.visits, 0),
        'students', (select count(*) from students x where x.day = d.day),
        'employers', (select count(*) from employers x where x.day = d.day),
        'jobs_published', (select count(*) from published x where x.day = d.day),
        'apply_clicks', (select count(*) from clicks x where x.day = d.day),
        'saves', (select count(*) from saves x where x.day = d.day)
      ) order by d.day), '[]'::jsonb)
      from days d left join stored s on s.day = d.day
    ),
    'totals', jsonb_build_object(
      'page_views', (select coalesce(sum(page_views), 0) from stored),
      'visits', (select coalesce(sum(visits), 0) from stored),
      'job_page_views', (select coalesce(sum(page_views), 0) from job_views),
      'sampled', (select coalesce(bool_or(sampled), false) from stored),
      'days_fetched', (select count(*) from stored),
      'students', (select count(*) from students),
      'students_university_email', (select count(*) from students where student_verification = 'university_email'),
      'students_self_declared', (select count(*) from students where student_verification = 'self_declared'),
      'employers_business', (select count(*) from employers where advertiser_type = 'business'),
      'employers_private', (select count(*) from employers where advertiser_type = 'private'),
      'jobs_published', (select count(*) from published),
      'live_jobs', (select count(*) from public.jobs j join public.companies c on c.id = j.company_id
                    where j.status = 'published' and j.expires_at > now() and c.status = 'approved'
                      and not j.is_example and not c.is_example),
      'apply_clicks', (select count(*) from clicks),
      'students_clicked', (select count(distinct user_id) from clicks),
      'jobs_clicked', (select count(distinct job_id) from clicks),
      'saves', (select count(*) from saves),
      'follows', (select count(*) from follows),
      'saved_searches', (select count(*) from searches),
      'feedback', (select count(*) from public.feedback fb where fb.created_at >= v_start),
      'edge_requests', (select sum(edge_requests) from stored),
      'edge_unique_ips', (select sum(edge_unique_ips) from stored),
      'edge_threats', (select sum(edge_threats) from stored),
      'edge_bytes', (select sum(edge_bytes) from stored)
    ),
    'pages', (
      select coalesce(jsonb_agg(jsonb_build_object('value', value, 'page_views', page_views, 'visits', visits)
                                order by page_views desc, value), '[]'::jsonb)
      from (select * from pieces
            where kind = 'page' and value !~ '^/admin(/|$)'
            order by page_views desc, value limit 15) p
    ),
    'referrers', (
      select coalesce(jsonb_agg(jsonb_build_object('value', value, 'visits', visits, 'page_views', page_views)
                                order by visits desc, value), '[]'::jsonb)
      from (select * from pieces
            where kind = 'referrer' and visits > 0 and value not in ('gigome.org', 'www.gigome.org')
            order by visits desc, value limit 12) p
    ),
    'countries', (
      select coalesce(jsonb_agg(jsonb_build_object('value', value, 'page_views', page_views, 'visits', visits)
                                order by page_views desc, value), '[]'::jsonb)
      from (select * from pieces where kind = 'country' order by page_views desc, value limit 12) p
    ),
    'devices', (
      select coalesce(jsonb_agg(jsonb_build_object('value', value, 'page_views', page_views, 'visits', visits)
                                order by page_views desc, value), '[]'::jsonb)
      from (select * from pieces where kind = 'device' order by page_views desc, value limit 6) p
    ),
    'browsers', (
      select coalesce(jsonb_agg(jsonb_build_object('value', value, 'page_views', page_views, 'visits', visits)
                                order by page_views desc, value), '[]'::jsonb)
      from (select * from pieces where kind = 'browser' order by page_views desc, value limit 8) p
    ),
    'listings', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'title', title, 'company', company, 'is_example', is_example,
        'advertiser_type', advertiser_type, 'status', status, 'live', live, 'published_at', published_at,
        'views', views, 'apply_clicks', clicks, 'students', students, 'saves', saves,
        'apply_clicks_all_time', clicks_all_time
      ) order by is_example, views desc, clicks desc, published_at desc), '[]'::jsonb)
      from (select * from listings order by is_example, views desc, clicks desc, published_at desc limit 100) l
    )
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.admin_analytics(integer) from public, anon, authenticated;
grant execute on function public.admin_analytics(integer) to authenticated;


-- ===========================================================================
-- The daily job
-- ===========================================================================

-- pg_net and pg_cron are available on Supabase; if either can't be set up
-- here (a plain PostgreSQL, as in the tests), the migration still succeeds
-- and SUPABASE.md says how to add the job by hand.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  else
    raise notice 'pg_net is not available: the analytics job can''t ask Cloudflare (see SUPABASE.md).';
  end if;
exception when others then
  raise notice 'Could not enable pg_net (%): enable it by hand (see SUPABASE.md).', sqlerrm;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('gigome-analytics', '*/5 17 * * *', 'select public.analytics_daily_job()');
  else
    raise notice 'pg_cron is not available: schedule public.analytics_daily_job() by hand (see SUPABASE.md).';
  end if;
exception when others then
  raise notice 'Could not schedule the analytics job (%): schedule it by hand (see SUPABASE.md).', sqlerrm;
end $$;
