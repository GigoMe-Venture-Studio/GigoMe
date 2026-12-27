#!/bin/bash
# The backup that this Mac makes by itself every month. Don't start it by
# hand: backup-auto.sh sets it up, and macOS starts it at login and once a day.
#
# When this month already has a good backup, or today's try failed, it stops at
# once. Otherwise it makes the same three dumps as backup.sh, encrypts them for
# the public key (this Mac can't open them again), checks the result, deletes
# old monthly backups and shows a window that says how it went. The address and
# the password come from the Keychain.

# shellcheck source=scripts/backup-common.sh
. "$(dirname "${BASH_SOURCE[0]}")/backup-common.sh" || exit 1
[ -n "${HOME:-}" ] && [ -s "$APP/public-key" ] || exit 0

DAY=$(date +%Y-%m-%d)
MONTH=${DAY%-*}

# --- The list of monthly backups ---------------------------------------------

# Only a file that this job wrote down, still under its own name and still a
# file for a key pair, counts as one of its backups. Nothing else is touched.
ours() { # <name>
  local pattern='^gigome-monthly-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.tar\.gz\.age$'
  [[ $1 =~ $pattern ]] && [ -f "$BACKUPS/$1" ] && [ ! -L "$BACKUPS/$1" ] && is_age_key_file "$BACKUPS/$1"
}

# Fills NAMES, COUNTS and NOTES, oldest first.
read_list() {
  local name count note
  HOW_MANY=0
  [ -f "$LIST" ] || return 0
  while IFS=$'\t' read -r name count note; do
    case $count in '' | *[!0-9]*) continue ;; esac
    ours "$name" || continue
    NAMES[HOW_MANY]=$name COUNTS[HOW_MANY]=$count NOTES[HOW_MANY]=$note
    HOW_MANY=$((HOW_MANY + 1))
  done < "$LIST"
}
write_list() {
  local i=0
  while [ $i -lt $HOW_MANY ]; do
    [ -z "${NAMES[i]}" ] || printf '%s\t%s\t%s\n' "${NAMES[i]}" "${COUNTS[i]}" "${NOTES[i]}"
    i=$((i + 1))
  done > "$LIST.new" && mv -f -- "$LIST.new" "$LIST"
}
# Goes into the folder first and then uses only the checked name, so it can't
# reach anything outside that folder.
delete_backup() { # <name>
  ours "$1" && (cd "$BACKUPS" && rm -f -- "./$1")
}

# --- Is there anything to do? ------------------------------------------------

# What a try that was cut off (power cut, forced restart) could not delete.
delete_leftovers
read_list
FIRST=''   # the setup asked for this one: it is made whatever the month has
if [ -f "$APP/start-now" ]; then
  FIRST=yes
  [ "$(cat "$APP/start-now")" = close-docker ] && STARTED_DOCKER=yes
  rm -f -- "$APP/start-now"
else
  i=0
  while [ $i -lt $HOW_MANY ]; do
    case ${NAMES[i]} in gigome-monthly-$MONTH-*) exit 0 ;; esac
    i=$((i + 1))
  done
  [ -f "$APP/tried" ] && [ "$(cat "$APP/tried")" = "$DAY" ] && exit 0
fi

# --- How it ends: clean up, close Docker, say how it went --------------------

REASON='' TIMED_OUT='' CHILD='' AWAKE='' MESSAGE='' NAME='' FEWER=''

window() { # <title> <text> <seconds it stays> <critical or informational>
  # The texts are given as arguments, never as part of the AppleScript.
  osascript -e 'on run argv' \
    -e "display alert (item 1 of argv) message (item 2 of argv) as $4 buttons {\"OK\"} default button 1 giving up after ((item 3 of argv) as integer)" \
    -e 'end run' "$1" "$2" "$3" >/dev/null 2>&1 </dev/null
}

sentence() { # one plain sentence for each reason: what went wrong, what to do
  local guide='docs/BACKUPS.md on GitHub'
  case $1 in
    password) echo "The database didn't accept the saved password: start the setup again and give it the new one (\"When the database password changes\" in $guide)." ;;
    keychain) echo "The saved password couldn't be read from the Keychain: start the setup again (\"When the database password changes\" in $guide)." ;;
    network) echo "This Mac couldn't reach the database: check that it is online and that gigome.org shows jobs." ;;
    certificate) echo 'This Mac could not be sure that it was talking to the real database: use your own Wi-Fi, and if it happens again there, run "brew upgrade supabase" in the Terminal.' ;;
    docker) echo 'Docker did not start: open Docker yourself, answer what it asks and leave it open until tomorrow.' ;;
    missing) echo 'A program it needs is gone from this Mac: open the Terminal and run "brew install supabase/tap/supabase age" and "brew install --cask docker-desktop".' ;;
    old-cli) echo 'The Supabase program on this Mac is too old: open the Terminal and run "brew upgrade supabase".' ;;
    disk) echo 'The backup could not be written: make room on the disk of this Mac.' ;;
    empty) echo 'The database answered, but without accounts or tables: check now that gigome.org works, and keep every old backup.' ;;
    slow) echo 'The database took more than an hour to answer, so it was stopped: check the internet connection and restart this Mac.' ;;
    git) echo 'The folder "GigoMe backups" is inside a git repository: move that repository somewhere else.' ;;
    *) echo "It stopped with an error it doesn't know: send the file last-run.log to whoever looks after the database (\"If it fails\" in $guide says where it is)." ;;
  esac
}

result() { # <ok, failed or stopped> <text>: backup-auto.sh waits for this
  printf '%s\n%s\n' "$1" "$2" > "$APP/result.new" && mv -f -- "$APP/result.new" "$APP/result"
}

stop_child() {
  local try=0
  [ -n "$CHILD" ] || return 0
  kill "$CHILD" 2>/dev/null
  while kill -0 "$CHILD" 2>/dev/null && [ $try -lt 5 ]; do sleep 1; try=$((try + 1)); done
  kill -KILL "$CHILD" 2>/dev/null
  wait "$CHILD" 2>/dev/null
  CHILD=''
}

finish() {
  local code=$?
  trap '' INT TERM HUP
  trap - EXIT
  stop_child
  cleanup
  [ -n "$STARTED_DOCKER" ] && limited 180 stop_docker
  # From here on the Mac may sleep again, also while a window waits for an OK.
  [ -n "$AWAKE" ] && kill "$AWAKE" 2>/dev/null && wait "$AWAKE" 2>/dev/null
  trap - INT TERM HUP
  if [ "$REASON" = stopped ]; then
    # Cut off (logging out, switching off): not a try, so today counts again.
    result stopped 'It was stopped before it was ready.'
    exit $code
  fi
  if [ $code -ne 0 ]; then
    MESSAGE=$(sentence "${REASON:-other}")
    say "Failed: $MESSAGE"
    printf '%s\n' "$DAY" > "$APP/tried"
    result failed "$MESSAGE"
    window "The monthly GigoMe backup didn't work. It tries again tomorrow." "$MESSAGE" 72000 critical
    exit $code
  fi
  result ok "$NAME"
  if [ -n "$FEWER" ]; then
    window 'GigoMe has far fewer accounts than last time' "$MESSAGE" 72000 critical
  else
    window 'GigoMe backup made' "$MESSAGE" 600 informational
  fi
  exit 0
}
stopped() { REASON=stopped; exit "$1"; }
trap finish EXIT

# What went wrong, from what the Supabase CLI said.
dump_reason() {
  local log=$TMP/log
  if [ -n "$TIMED_OUT" ]; then echo slow
  elif grep -qiE 'password authentication failed|wrong password|SASL|SCRAM' "$log"; then echo password
  elif grep -qiE 'certificate' "$log"; then echo certificate
  elif grep -qiE 'no space left' "$log"; then echo disk
  elif grep -qiE 'docker daemon|docker\.sock|docker desktop' "$log"; then echo docker
  elif grep -qiE 'could not translate host|no such host|getaddrinfo|name resolution|timed? ?out|unreachable|refused|no route to host|closed the connection|connection reset|tenant or user not found' "$log"; then echo network
  else echo other
  fi
}
failed() { # <reason> <what the scripts in the Terminal say>
  REASON=$1
  [ "$1" = dump ] && REASON=$(dump_reason)
  exit 1
}
stop() { say "$*"; exit 1; }

# --- The backup --------------------------------------------------------------

rm -f -- "$APP/result"
exec > "$APP/last-run.log" 2>&1 </dev/null
say "$(date '+%Y-%m-%d %H:%M'): making the backup of this month."
caffeinate -i -w $$ &
AWAKE=$!

# Runs a command and stops it when it takes too long. Waiting this way also
# lets this script clean up at once when macOS asks it to stop.
limited() { # <seconds> <command...>
  local until=$((SECONDS + $1)) code
  shift
  "$@" &
  CHILD=$!
  while kill -0 "$CHILD" 2>/dev/null; do
    if [ $SECONDS -ge $until ]; then
      stop_child
      TIMED_OUT=yes
      return 124
    fi
    sleep 1
  done
  wait "$CHILD"
  code=$?
  CHILD=''
  return $code
}
run_cli() { limited 3600 "$@"; }
docker_answers() { limited 30 docker info >/dev/null 2>&1 </dev/null; }

for tool in supabase age docker; do
  command -v "$tool" >/dev/null 2>&1 || failed missing
done
keychain_read || failed keychain
mkdir -p -- "$BACKUPS" || failed disk
in_git_repository "$(cd "$BACKUPS" && pwd -P)" && failed git
rm -f -- "$BACKUPS"/.gigome-monthly-*.unfinished
make_temp
cd "$TMP" || failed disk
prepare_cli

# Right after waking up or logging in, the Wi-Fi isn't there yet and Docker may
# be about to start by itself. Without an answer it goes on all the same.
if [ -z "$FIRST" ]; then
  try=0
  until curl -sf -o /dev/null --max-time 10 https://gigome.org/robots.txt </dev/null || [ $try -ge 30 ]; do
    [ $try -gt 0 ] || say 'Waiting for the internet...'
    try=$((try + 1))
    sleep 10
  done
  docker_answers || docker_is_open || limited 90 sleep 60
fi
start_docker || failed docker
TIMED_OUT=''

use_environment
make_dumps
pack_dumps

NAME=gigome-monthly-$(date +%Y-%m-%d-%H%M%S).tar.gz.age
[ -e "$BACKUPS/$NAME" ] && failed other
PART=$BACKUPS/.$NAME.unfinished
say 'Encrypting'
age -r "$(cat "$APP/public-key")" -o "$PART" backup.tar.gz || failed disk
is_age_key_file "$PART" && [ "$(bytes "$PART")" -gt "$(bytes backup.tar.gz)" ] || failed disk
mv -- "$PART" "$BACKUPS/$NAME" || failed disk
PART=''

# --- The older ones ----------------------------------------------------------

# Compared with the last backup that had the usual number of accounts, so a
# second small backup doesn't make the first one look normal.
LAST='' i=$HOW_MANY
while [ $i -gt 0 ] && [ -z "$LAST" ]; do
  i=$((i - 1))
  [ -n "${NOTES[i]}" ] || LAST=${COUNTS[i]}
done
[ -n "$LAST" ] && [ $((ACCOUNTS * 100)) -lt $((LAST * 80)) ] && FEWER=fewer
NAMES[HOW_MANY]=$NAME COUNTS[HOW_MANY]=$ACCOUNTS NOTES[HOW_MANY]=$FEWER
HOW_MANY=$((HOW_MANY + 1))
write_list || failed disk

say "Done: $NAME, $ACCOUNTS accounts, $(($(bytes "$BACKUPS/$NAME") / 1024 + 1)) KB"
if [ -n "$FEWER" ]; then
  MESSAGE="The new backup has $ACCOUNTS accounts and the last good one had $LAST, so no old backup was deleted: check in /admin that nobody is missing before you delete one yourself."
  say "$MESSAGE"
else
  MESSAGE="$ACCOUNTS accounts, encrypted, in the folder \"GigoMe backups\"."
  i=$((HOW_MANY - 4))   # the newest three stay
  while [ $i -ge 0 ]; do
    delete_backup "${NAMES[i]}" && say "Deleted the old backup ${NAMES[i]}" && NAMES[i]=''
    i=$((i - 1))
  done
  write_list
fi
exit 0
