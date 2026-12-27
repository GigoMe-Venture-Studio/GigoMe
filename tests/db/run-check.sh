#!/usr/bin/env bash
# Runs supabase/checks/security_check.sql against a fresh local database:
# the Supabase stand-in, every migration in order, then the check script.
# Fails if any row is false, except "Automatic RLS", which only exists on the
# real Supabase project. For tests only: never point it at the real project.
#
# Then kpis.sql with two test sign-ups (only the one who entered the code
# counts), older internships and unpaid jobs (tests/db/legacy-internships.sql),
# jobs live before "how often" was required (legacy-frequency.sql),
# and the example listings: supabase/seed/examples.sql, the security check
# again with them loaded (as on the live project while testers use them),
# what testers do with them (examples-activity.sql),
# supabase/seed/remove_examples.sql, and examples-removed.sql, which checks
# that only the example side went.
#
#   PGHOST=... PGPORT=... PGUSER=postgres tests/db/run-check.sh [database-name]
#
# PGUSER must be a superuser of a throwaway PostgreSQL 16 server (CI starts
# one in a container).
set -euo pipefail
cd "$(dirname "$0")/../.."
DB="${1:-gigome_check}"
P=(psql -v ON_ERROR_STOP=1 -q -X)
fresh_db() { # a new database: the Supabase stand-in, then every migration
  "${P[@]}" -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
  "${P[@]}" -d "$DB" -f tests/db/supabase-stand-in.sql >/dev/null 2>&1
  for m in supabase/migrations/*.sql; do
    if ! out=$("${P[@]}" -U supa -d "$DB" -f "$m" 2>&1); then
      echo "Migration failed: $m"; echo "$out"; exit 1
    fi
  done
}
fresh_db
echo "Migrations applied: $(ls supabase/migrations/*.sql | wc -l)"

# Runs a file as "supa" (Supabase's postgres) and fails on any false row
# (check_name|...|f), except Automatic RLS.
checks() { # <label> <file>
  local result total failed
  if ! result=$("${P[@]}" -U supa -d "$DB" -At -F '|' -f "$2" 2>&1); then
    echo "$1: the script failed:"; echo "$result"; exit 1
  fi
  total=$(grep -c '|[tf]$' <<<"$result" || true)
  failed=$(grep '|f$' <<<"$result" | grep -v '^Automatic RLS' || true)
  echo "$1: $total checks"
  if [ -n "$failed" ]; then echo "FAILED:"; echo "$failed"; exit 1; fi
}
left_behind() { # <when>
  local left
  left=$("${P[@]}" -U supa -d "$DB" -At -c "select (select count(*) from auth.users) + (select count(*) from public.jobs) + (select count(*) from public.companies)")
  if [ "$left" != "0" ]; then echo "$1 left $left rows behind"; exit 1; fi
}

checks "Security check" supabase/checks/security_check.sql
left_behind "The check"

# kpis.sql counts students as admin_stats() does: only those who entered
# their code. Two Bocconi sign-ups, one of whom entered it; rolled back.
if ! out=$("${P[@]}" -U supa -d "$DB" -At -F '|' 2>&1 <<'SQL'
begin;
insert into auth.users (id, email, email_confirmed_at) values
  (gen_random_uuid(), 'kpis.in@studbocconi.it', now()),
  (gen_random_uuid(), 'kpis.out@studbocconi.it', null);
\i supabase/queries/kpis.sql
rollback;
SQL
); then echo "kpis.sql failed:"; echo "$out"; exit 1; fi
for want in 'Students registered||1' 'Started sign-up, never entered the code|Students|1' 'Students per university|Bocconi University|1'; do
  if ! grep -qxF "$want" <<<"$out"; then echo "kpis.sql: expected the row \"$want\", got:"; echo "$out"; exit 1; fi
done
echo "kpis.sql: counts only students who entered their code"
left_behind "The kpis.sql test"

# Internships and unpaid jobs written before the rule against them
checks "Older internships and unpaid jobs" tests/db/legacy-internships.sql
left_behind "The older internships test"

# Jobs live or in review before "how often" was required
checks "Older jobs without how often" tests/db/legacy-frequency.sql
left_behind "The older jobs without how often test"

# Example listings ------------------------------------------------------------
if ! out=$("${P[@]}" -U supa -d "$DB" -At -F '|' -f supabase/seed/examples.sql 2>&1); then
  echo "examples.sql failed:"; echo "$out"; exit 1
fi
for want in '1|Example companies|5: Brusio Eventi, Caffè Lumetto, Centro Studi Lavagnetta, Libreria Pennalunga, Ordito Labs' \
             '2|Live example jobs|10' '3|Job types|gig, other, part_time' \
             '4|Categories|7 of 11: events, hospitality, marketing_social, office_admin, retail, tech, tutoring_education' \
             '6|Remote / on site|2 remote, 8 on site' '7|Italian|basic, fluent, none' \
             '9|Schedules|flexible, weekday_afternoons, weekday_evenings, weekday_mornings, weekends' \
             '11|Pay|hour, month, project; hourly equivalent 9.00 to 15.00' \
             '12|Exact pins (each on a metro station)|5 pins, 5 on a station: ' '13|Area only (no exact pin)|3' \
             '14|New (published in the last 3 days)|4' '15|Descriptions starting with the example line|10 of 10' \
             '16|How often|one_off, recurring; one-off with a date: 1'; do
  if ! grep -qF "$want" <<<"$out"; then echo "examples.sql: expected a row starting \"$want\", got:"; echo "$out"; exit 1; fi
done
echo "examples.sql: loaded, with the expected coverage"
if out=$("${P[@]}" -U supa -d "$DB" -f supabase/seed/examples.sql 2>&1); then
  echo "examples.sql ran twice: it should refuse while examples are loaded"; exit 1
fi
grep -q 'already loaded' <<<"$out" || { echo "examples.sql refused for another reason:"; echo "$out"; exit 1; }
n=$("${P[@]}" -U supa -d "$DB" -At -c "select count(*) from public.jobs where is_example")
[ "$n" = "10" ] || { echo "examples.sql run twice changed the example jobs: $n"; exit 1; }
echo "examples.sql: refuses to run twice"

checks "Security check with the examples loaded" supabase/checks/security_check.sql

if ! out=$("${P[@]}" -U supa -d "$DB" -f tests/db/examples-activity.sql 2>&1); then
  echo "examples-activity.sql failed:"; echo "$out"; exit 1
fi
for run in 1 2; do  # the second run finds nothing to remove
  if ! out=$("${P[@]}" -U supa -d "$DB" -At -F '|' -f supabase/seed/remove_examples.sql 2>&1); then
    echo "remove_examples.sql failed:"; echo "$out"; exit 1
  fi
  if grep -E '\|[1-9][0-9]*$' <<<"$out"; then echo "remove_examples.sql (run $run) left these behind"; exit 1; fi
done
echo "remove_examples.sql: everything removed, and running it again does nothing"
checks "After removing the examples" tests/db/examples-removed.sql
left_behind "The example listings test"

# Deliberate mistakes -----------------------------------------------------------
# Each one breaks a rule on purpose, on a fresh database, and the security
# check must catch it: the named row must say false. This proves the checks
# would notice the mistake in a real migration. (Company logos.)
#
# break_function <function> <text in its definition> <replacement>: SQL that
# rewrites a function with one change, and fails if the text isn't there.
break_function() {
  printf '%s' "do \$m\$ declare d text; b text; begin
    d := pg_get_functiondef('$1'::regprocedure); b := replace(d, \$t\$$2\$t\$, \$t\$$3\$t\$);
    if b = d then raise exception 'mistake not applied: text not found in $1'; end if; execute b; end \$m\$;"
}
mistake() { # <name of the check that must fail> <SQL that breaks the rule>
  fresh_db
  if ! out=$("${P[@]}" -U supa -d "$DB" -c "$2" 2>&1); then echo "Deliberate mistake didn't apply: $2"; echo "$out"; exit 1; fi
  local result
  result=$("${P[@]}" -U supa -d "$DB" -At -F '|' -f supabase/checks/security_check.sql 2>&1) || { echo "$result"; exit 1; }
  if ! grep -qF -- "$1|" <<<"$(grep '|f$' <<<"$result")"; then
    echo "Deliberate mistake NOT caught: $2"; echo "expected \"$1\" to fail"; exit 1
  fi
  echo "Caught: $1"
}
mistake 'Company logos: nobody reads a logo waiting for review, its date, note or change times through the API' \
  'grant select (logo_pending) on table public.companies to authenticated'
mistake "Company logos: an owner can't make a logo live without review by updating the company" \
  'grant update (logo) on table public.companies to authenticated'
mistake 'Company logos: logo takes only WebP files of at most 12 KB' \
  'alter table public.companies drop constraint companies_logo_is_webp'
mistake "Company logos: the owner sends a logo for review; the live one stays public until it's approved" \
  "$(break_function 'public.set_my_company_logo(text)' 'set logo_pending = v_logo,' 'set logo = v_logo, logo_pending = v_logo,')"
mistake 'Company logos: only admins list, approve, reject or set logos' \
  "$(break_function 'public.admin_review_logo(uuid,boolean,text)' 'if not public.is_admin() then' 'if false then')"
mistake 'Company logos: at most 10 logo changes a day per company' \
  "$(break_function 'public.my_logo_company_for_change()' 'perform public.limit_per_day(' 'perform pg_catalog.num_nulls(')"
# December 2026: the preferences row, admin_stats.
mistake "Preferences: the filters of any other saved search can't be changed, not even in the dashboard" \
  'drop trigger saved_search_params_locked on public.saved_searches'
mistake 'Preferences: a student saves one preferences row, never a second' \
  'drop index public.saved_searches_one_preferences_idx'
mistake 'admin_stats counts only students who entered their code (most test students never did)' \
  "$(break_function 'public.admin_stats()' 'and u.email_confirmed_at is not null' '')"
mistake 'How often: an owner cannot submit a job without it' \
  'drop trigger job_frequency_required on public.jobs'
# December 2026: the dropped snapshot, students who never entered their code.
mistake 'The snapshot of 6 December 2026 is gone: no schema snapshot_20261206' \
  'create schema snapshot_20261206'
mistake 'admin_other_universities groups the "Other" names (capitals ignored); admin_student_counts splits students by method and university; both count only students who entered their code' \
  "$(break_function 'public.admin_student_counts()' 'and au.email_confirmed_at is not null' '')"
mistake 'admin_list_students lists sign-ups that never entered their code, marked, and counts only students who entered it' \
  "$(break_function 'public.admin_list_students(text,integer,integer)' 'count(*) filter (where u.email_confirmed_at is not null) over ()' 'count(*) over ()')"
# December 2026: the search_path row skips only Supabase's rls_auto_enable().
mistake 'Every SECURITY DEFINER function uses an empty search_path (set search_path = '"''"')' \
  'alter function public.admin_stats() set search_path = public'
# December 2026: private advertisers (20261207130000).
mistake 'Advertiser type: everyone reads it, only logged-in users (owners, by policy) write it' \
  'revoke select (advertiser_type) on table public.companies from anon'
mistake 'Advertiser type: the owner changes it while pending, never once approved (either way); the dashboard still can' \
  'drop trigger companies_advertiser_type_locked on public.companies'
mistake "Private advertisers' jobs show only the area (no place, pin or station), on every save; a business keeps its exact place" \
  "$(break_function 'public.job_area_only_private()' 'new.location := null;' '')"
# December 2026: childcare jobs only for students with a university email (20261210120000).
mistake 'Childcare: a self-declared student cannot reveal the contact, and no click is recorded' \
  "$(break_function 'public.reveal_job_contact(uuid)' "j.category = 'childcare'" "false")"
# December 2026: analytics for the team (20261210190000).
mistake 'No API privileges at all on public.analytics_days' \
  'grant select on table public.analytics_days to authenticated'
mistake "admin_analytics refuses anyone who isn't an admin" \
  "$(break_function 'public.admin_analytics(integer)' 'if not public.is_admin() then' 'if false then')"
mistake "Analytics: the daily job and the store can't be called through the API" \
  'grant execute on function public.analytics_daily_job() to authenticated'
# December 2026: how to apply (20261227150000).
mistake "How to apply: a live job's link stays as it was unless the job is edited and reviewed" \
  "$(break_function 'public.set_job_contact(uuid,text,text)' "j.status in ('published', 'rejected')" "j.status in ('rejected')")"
mistake "How to apply: a rejected job's link stays as it was" \
  "$(break_function 'public.set_job_contact(uuid,text,text)' "j.status in ('published', 'rejected')" "j.status in ('published')")"
mistake 'How to apply: a student opens at most 30 different jobs a day; the 31st is refused and no click is recorded' \
  "$(break_function 'public.reveal_job_contact(uuid)' 'perform public.limit_per_day(' 'perform pg_catalog.num_nulls(')"
# December 2026: the texts a report keeps, never published jobs (20261227190000).
mistake "Reports: a deleted job's report keeps its title and company name, trimmed" \
  "$(break_function 'public.job_reports_keep_job()' 'left(btrim(old.title), 120)' 'old.title')"
mistake "Reports: a deleted company's reports keep its name and the job title, trimmed" \
  "$(break_function 'public.job_reports_keep_company()' 'left(btrim(old.name), 200)' 'old.name')"
mistake 'Never published jobs: a company has at most 100; the next one is refused with errcode 54000' \
  'drop trigger job_unpublished_limit on public.jobs'
echo "All checks passed (except Automatic RLS, which only exists on Supabase); nothing left behind."
