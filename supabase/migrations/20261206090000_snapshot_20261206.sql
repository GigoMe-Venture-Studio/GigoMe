-- A one-off snapshot of every table in public, taken before the changes of
-- December 2026, so a table can be restored if one of them goes wrong
-- (SUPABASE.md, "Snapshot of 6 December 2026").
--
--   * It only reads the live tables: create table ... as select * changes
--     nothing in them. auth.users is left out (it holds password hashes).
--   * Every base table in public is copied, whatever its name, so none can
--     be missing; the tables the migrations create are then checked by name.
--   * Locked down: nobody but the postgres role can reach the schema or its
--     tables (no usage, no grants), RLS is on for every copy with no
--     policies, and the schema is never added to the API's exposed schemas.
--   * The copies have no keys, defaults, triggers or foreign keys, so they
--     never block a delete in public. Deleted accounts live on in it until it
--     is dropped: it must be dropped within 7 days (a separate migration).

create schema snapshot_20261206;
revoke all on schema snapshot_20261206 from public, anon, authenticated;

do $snap$
declare
  t text;
  missing text;
begin
  for t in
    select c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
    order by c.relname
  loop
    execute format('create table snapshot_20261206.%I as select * from public.%I', t, t);
    execute format('alter table snapshot_20261206.%I enable row level security', t);
    execute format('revoke all on table snapshot_20261206.%I from public, anon, authenticated', t);
  end loop;

  -- Every table the migrations create in public (none is ever dropped).
  select string_agg(x, ', ') into missing
  from unnest(array['admins', 'areas', 'companies', 'company_follows', 'feedback', 'job_clicks',
                    'job_contacts', 'job_reports', 'jobs', 'metro_stations', 'moderation_log',
                    'profiles', 'retention_settings', 'saved_jobs', 'saved_searches', 'universities']) x
  where to_regclass('snapshot_20261206.' || x) is null;
  if missing is not null then
    raise exception 'snapshot_20261206: no copy of %', missing;
  end if;
end
$snap$;
