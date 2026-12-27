#!/bin/bash
# Checks that a backup made with backup.sh or by the monthly job
# (backup-auto.sh) can really be restored, by restoring it into a second,
# empty Supabase project. Step by step: docs/BACKUPS.md, "Test a backup".
#
#   bash scripts/restore-test.sh [backup file]
#
# It never writes to a project that is in use: it asks you to type the
# target's project id, counts the accounts there and stops if there is even
# one, or any table in "public". The same check runs once more inside the
# restore itself, before its first change. No option skips it.
#
# Everything is restored in one transaction, as in Supabase's guide: all of it
# or nothing. It shows how many rows each table has, never what is in them.

# shellcheck source=scripts/backup-common.sh
. "$(dirname "${BASH_SOURCE[0]}")/backup-common.sh" || exit 1

say 'GigoMe restore test. This fills a second, EMPTY Supabase project from a backup.'
[ $# -le 1 ] || stop 'Give one backup file at most (put quotes around it if its name has a space).'

need age 'brew install age'
need psql 'brew install libpq'

# --- Which backup ------------------------------------------------------------

if [ $# -eq 1 ]; then
  file=$1
else
  need_terminal
  say '' 'Which backup? Drag the file (its name ends in .age) from Finder into this window and press Enter.'
  ask 'File: '
  file=$ANSWER
fi
# shellcheck disable=SC2088  # a ~ that was typed at the question above
case $file in '~/'*) file=$HOME/${file#'~/'} ;; esac
[ -f "$file" ] || stop "There is no file \"$file\"."
is_age_file "$file" || is_age_key_file "$file" || stop "\"$file\" isn't a backup made with backup.sh."
file=$(CDPATH='' cd -- "$(dirname -- "$file")" && pwd -P)/$(basename -- "$file")

# --- Which project, typed by hand and compared with the connection string ----

need_terminal
say '' 'The empty test project: in its dashboard, Project Settings > General shows its project id (20 letters).' \
  "Never use GigoMe's live project here."
ask 'Type the project id of the TEST project: '
typed=$ANSWER
[[ $typed =~ ^[a-z0-9]{20}$ ]] || stop "A project id is 20 small letters. Nothing was changed."
say '' "$HOW_TO_FIND_IT" ''
ask_hidden "Connection string of the TEST project (nothing shows while you paste it, then Enter): "
read_connection "$ANSWER"
ANSWER=''
[ "$typed" = "$PROJECT_ID" ] || stop "The id you typed isn't the one in the connection string: they are two different
projects. Nothing was changed."
make_temp
cd "$TMP" || stop "Couldn't open the temporary folder."

# --- Is it empty? ------------------------------------------------------------

query() { # <psql arguments>: asks the test project, always over TLS
  PGHOST=$DB_HOST PGPORT=$DB_PORT PGUSER=$DB_USER PGPASSWORD=$DB_PASSWORD PGDATABASE=postgres \
    PGSSLMODE=require PGCONNECT_TIMEOUT=20 PGCLIENTENCODING=UTF8 \
    psql -X -q -A -t -w -v ON_ERROR_STOP=1 -v VERBOSITY=terse "$@" </dev/null 2>"$TMP/log"
}
show_error() { # only the error itself: the lines after it can quote people's data
  say '' 'The database says:' >&2
  grep -E 'ERROR|FATAL|error:|failed' "$TMP/log" | head -n 3 | cut -c1-300 | hide_secrets >&2
}

# row_security = off: the database refuses to answer rather than leave rows out.
cat > look.sql <<'SQL'
begin transaction read only;
set local row_security = off;
select 'accounts ' || count(*) from auth.users;
select 'tables ' || count(*) from pg_catalog.pg_class
 where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'f');
commit;
SQL
say '' 'Checking that the project is empty...'
found=$(query -f look.sql) || {
  show_error
  stop "Couldn't check the project, so nothing was changed. If it's about the password: copy it again."
}
if [ "$found" != 'accounts 0
tables 0' ]; then
  accounts=$(printf '%s\n' "$found" | sed -n 's/^accounts \([0-9][0-9]*\)$/\1/p')
  tables=$(printf '%s\n' "$found" | sed -n 's/^tables \([0-9][0-9]*\)$/\1/p')
  stop "STOP: this project isn't empty (accounts: ${accounts:-unknown}, tables: ${tables:-unknown}). Nothing was changed.
A restore test needs a new Supabase project that nobody has used yet."
fi
say 'It has no accounts and no tables: good.'

# --- Open the backup ---------------------------------------------------------

if is_age_key_file "$file"; then
  say '' 'Now the private key of the monthly backups, from Bitwarden. It starts with AGE-SECRET-KEY.'
  open_backup() {
    ask_hidden 'Private key (nothing shows while you paste it, then Enter): '
    # On standard input, so it isn't in a file or in the list of running programs.
    if printf '%s\n' "${ANSWER//[[:space:]]/}" | age -d -i - -o backup.tar.gz "$file" 2>/dev/null; then ANSWER=''; return 0; fi
    ANSWER=''
    say "That key doesn't open this backup. Did you copy the Bitwarden entry with the right date?"
    return 1
  }
else
  say '' 'Now the passphrase of the backup, from Bitwarden.'
  open_backup() { age -d -o backup.tar.gz "$file"; }   # age asks for it itself
fi
try=1
until open_backup; do
  [ $try -lt 3 ] || stop "Couldn't open the backup. Nothing was changed."
  try=$((try + 1))
  say 'Try again:'
done
[ "$(tar -tzf backup.tar.gz 2>/dev/null | sort | tr '\n' ' ')" = 'data.sql roles.sql schema.sql ' ] &&
  tar -xzf backup.tar.gz roles.sql schema.sql data.sql && [ -s roles.sql ] && [ -s schema.sql ] && [ -s data.sql ] ||
  stop "The backup doesn't hold the three files it should. Nothing was changed."
rm -f backup.tar.gz

# --- Restore, all of it or nothing -------------------------------------------

# Runs first, in the same transaction as everything else. After the check, it
# takes away what new projects give every new table and function by default:
# the backup holds the exact permissions of each one, and those defaults too.
cat > first.sql <<'SQL'
set local row_security = off;
do $$
begin
  if exists (select 1 from auth.users)
     or exists (select 1 from pg_catalog.pg_class
                where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'f')) then
    raise exception 'this project is not empty';
  end if;
end
$$;
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;
SQL
say '' 'Restoring...'
query --single-transaction -f first.sql -f roles.sql -f schema.sql \
  -c 'set session_replication_role = replica' -f data.sql >/dev/null || {
  show_error
  stop 'The restore failed. It is all or nothing, so nothing was changed in the test project.'
}

# --- Compare -----------------------------------------------------------------

rows_per_table data.sql > expected
awk -F '\t' '
  { name = $1; gsub(/\047/, "\047\047", name)
    printf "%sselect \047%s\047 || chr(9) || count(*) from %s", (NR > 1 ? " union all " : ""), name, $1 }
  END { print ";" }' expected > count.sql
query -f count.sql > restored || {
  show_error
  stop "The data was restored, but counting it failed. Delete the test project."
}
say '' 'Rows in the backup and in the test project:' ''
sort expected > expected.sorted
sort restored > restored.sorted
awk -F '\t' '
  NR == FNR { got[$1] = $2; next }
  { t = $1; gsub(/"/, "", t); same = (($1 in got) && got[$1] == $2)
    if (!same) bad++
    if (!same || t == "auth.users" || t ~ /^public\./)
      printf "  %-34s %8d %8s  %s\n", t, $2, (($1 in got) ? got[$1] : "none"), (same ? "ok" : "DIFFERENT")
    else others++ }
  END { printf "  %d other tables of Supabase (logins and so on): the same\n", others; exit bad > 0 }
' restored.sorted expected.sorted
same=$?
jobs=$(query -c "select count(*) from cron.job" 2>/dev/null) || jobs=0

say ''
if [ $same -eq 0 ]; then
  say 'The backup works: every table came back with the same number of rows.'
else
  say 'NOT the same: the backup did not come back complete. Tell whoever looks after the database.'
fi
[ "$jobs" = 0 ] || say "The test project now also runs $jobs scheduled job(s) of its own."
say '' 'NOW DELETE THE TEST PROJECT. It holds real people'"'"'s data. In its dashboard:' \
  'Project Settings > General > Delete project. The unencrypted files on this Mac are deleted.'
exit $same
