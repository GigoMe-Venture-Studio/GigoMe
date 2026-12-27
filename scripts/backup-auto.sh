#!/bin/bash
# Sets up a backup that this Mac makes by itself every month. Start it by hand
# in the Terminal. Step by step, for someone who rarely uses the Terminal:
# docs/BACKUPS.md, "A backup every month, by itself".
#
#   bash scripts/backup-auto.sh            sets it up, or replaces the old setup
#   bash scripts/backup-auto.sh --remove   takes it away, the backups stay
#
# What it does: asks for the connection string and the password (hidden) and
# tries them, makes a key pair (the public key stays on this Mac, the private
# key is shown once and never saved here), saves the address and the password
# in the Keychain, copies the scripts to "Application Support", adds a job for
# this user (backup-monthly.sh) and makes the first backup straight away.

# shellcheck source=scripts/backup-common.sh
. "$(dirname "${BASH_SOURCE[0]}")/backup-common.sh" || exit 1
HERE=$(CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P) || exit 1
SCRIPTS='backup-common.sh backup-monthly.sh backup-auto.sh'

say 'GigoMe monthly backup.'
case $#${1:-} in
  0 | 1--remove) ;;
  *) stop 'Start it without anything after it to set it up, or with --remove to take it away.' ;;
esac
[ "$(uname)" = Darwin ] || stop 'This only works on a Mac.'
[ -n "${HOME:-}" ] && [ -d "$HOME" ] || stop "Couldn't find your home folder."
ME=$(id -u)
[ "$ME" != 0 ] || stop 'Start this without "sudo", as yourself.'
JOB=gui/$ME/$LABEL

# --- The job in macOS --------------------------------------------------------

job_is_there() { launchctl print "$JOB" >/dev/null 2>&1 </dev/null; }
# Also stops a backup that is being made; it cleans up after itself first.
take_job_away() {
  local try=0
  launchctl bootout "$JOB" >/dev/null 2>&1 </dev/null
  while job_is_there; do
    try=$((try + 1))
    [ $try -le 90 ] || return 1
    sleep 1
  done
  rm -f -- "${PLIST:?}"
}
add_job() {
  local try=0 script
  mkdir -p -- "$HOME/Library/LaunchAgents" || return 1
  script=$(printf '%s' "$APP/backup-monthly.sh" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g')
  # At login and at 12:40, or as soon as the Mac wakes up after that. It stops
  # at once when this month already has a backup.
  cat > "$PLIST" <<XML || return 1
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$script</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>40</integer></dict>
  <key>ExitTimeOut</key><integer>60</integer>
</dict>
</plist>
XML
  launchctl enable "$JOB" >/dev/null 2>&1 </dev/null
  until launchctl bootstrap "gui/$ME" "$PLIST" >/dev/null 2>&1 </dev/null; do
    try=$((try + 1))
    [ $try -le 5 ] || return 1
    sleep 2
  done
}

# --- Taking it away ----------------------------------------------------------

# Only the files that the setup and the job put there, by name. The backups and
# their list stay.
remove_setup() {
  local file
  take_job_away || return 1
  keychain_delete
  [ -d "$APP" ] || return 0
  for file in $SCRIPTS public-key tried result last-run.log start-now .DS_Store; do
    rm -f -- "${APP:?}/${file:?}" "${APP:?}/${file:?}.new"
  done
  rmdir -- "$APP" 2>/dev/null || say "Note: \"$APP\" has other files in it, so that folder stays."
}
undo() { # <why>: the setup stopped halfway
  remove_setup
  stop "$1"
}

if [ $# -eq 1 ]; then
  remove_setup || stop "Couldn't stop the monthly job. Restart this Mac and try again."
  say '' 'Removed: the monthly job, its entry in the Keychain and its files.' \
    "The backups are still in \"$BACKUPS\". They only open with their private key: keep it in" \
    'Bitwarden for as long as you keep them.'
  exit 0
fi

# --- What it needs -----------------------------------------------------------

need_terminal
missing=''
command -v supabase >/dev/null 2>&1 || missing="$missing${NL}  brew install supabase/tap/supabase"
command -v age >/dev/null 2>&1 && command -v age-keygen >/dev/null 2>&1 || missing="$missing${NL}  brew install age"
command -v docker >/dev/null 2>&1 || missing="$missing${NL}  brew install --cask docker-desktop"
if [ -n "$missing" ]; then
  command -v brew >/dev/null 2>&1 || say '' 'First install Homebrew, which installs the rest: open https://brew.sh, copy the line it shows,' \
    'paste it here and press Enter. At the end it shows a few lines under "Next steps": paste those too.'
  stop "Something is missing on this Mac. Paste each of these lines here and press Enter:
$missing

If Docker was one of them, open it once from Applications and accept its questions. Then start this
script again. Nothing was set up."
fi
for file in $SCRIPTS; do
  [ -f "$HERE/$file" ] || stop "\"$file\" is missing next to this script: download the whole repository again. Nothing was set up."
done
in_git_repository "$(cd "$HOME" && pwd -P)" && stop 'Your home folder is inside a git repository. A backup must never end up in one. Nothing was set up.'

# --- The database: asked for and tried first ---------------------------------

old_tmpdir=${TMPDIR:-}
make_temp
prepare_cli
setup_end() { cleanup; stop_docker; }
trap setup_end EXIT
start_docker || stop "Docker didn't start. Open Docker from Applications, accept its questions, wait until it says it's
running, then start this script again. Nothing was set up."

say '' "$HOW_TO_FIND_IT" ''
ask_hidden 'Connection string (nothing shows while you paste it, then Enter): '
read_connection "$ANSWER"
ANSWER=''
use_environment
say '' 'Trying them out. The first time, Docker downloads what it needs (about 1 GB), which can take a few minutes.'
(cd "$TMP" && dump 'Asking the database...' roles.sql --role-only) || stop 'Nothing was set up.'
say 'They work.'
delete_temp
if [ -n "$old_tmpdir" ]; then export TMPDIR=$old_tmpdir; else unset TMPDIR; fi

# --- The key pair ------------------------------------------------------------

public_key_of() { printf '%s\n' "$1" | age-keygen -y 2>/dev/null; }
ask_key() { # <question>: into KEY, without the spaces around it
  ask_hidden "$1"
  KEY=${ANSWER//[[:space:]]/}
  ANSWER=''
}
KEY='' PUBLIC=''

if [ -s "$APP/public-key" ]; then
  say '' 'There is a setup on this Mac already; this replaces it. To go on with the same private key, copy it' \
    'from Bitwarden and paste it. For a new one, just press Enter, and keep the old one in Bitwarden too:' \
    'the backups made until now only open with the old one.'
  try=1
  while :; do
    ask_key 'Private key you already have (nothing shows), or just Enter: '
    [ -n "$KEY" ] || break
    PUBLIC=$(public_key_of "$KEY")
    [ -n "$PUBLIC" ] && [ "$PUBLIC" = "$(cat "$APP/public-key")" ] && break
    [ $try -lt 3 ] || stop "That isn't the private key of the old setup. Nothing was changed."
    try=$((try + 1))
    say "That isn't the private key of the old setup. Try again:"
  done
fi

if [ -z "$KEY" ]; then
  # -pq: the kind of key that age makes by default since 1.4.0. It warns about
  # the older kind and says that later versions won't encrypt with it.
  KEY=$(age-keygen -pq 2>/dev/null)
  KEY=${KEY##*"$NL"}
  PUBLIC=$(public_key_of "$KEY")
  case $KEY$PUBLIC in
    AGE-SECRET-KEY-PQ-1*age1pq1*) ;;
    *) stop "Couldn't make a key pair. In Terminal, run \"brew upgrade age\", then start this script again. Nothing was changed." ;;
  esac
  # On the Terminal's second screen, so that it doesn't stay in the window.
  leave_screen() { printf '\033[2J\033[H\033[?1049l'; }
  trap 'leave_screen; setup_end' EXIT
  printf '\033[?1049h\033[2J\033[H'
  say 'This is the private key. It is the only thing that opens the monthly backups, and you see it only now.' \
    '' "$KEY" '' \
    "1. In Bitwarden, make a new entry called \"GigoMe monthly backup, key of $(date +%Y-%m-%d)\"." \
    '2. Copy the whole line above, from AGE to the end, into it as the password, and save it.' ''
  ask_hidden 'Saved it? Then press Enter: the key disappears from here for good. '
  leave_screen
  trap setup_end EXIT
  shown=$KEY
  say '' 'Now prove that you have it: open that entry in Bitwarden, copy the key from there and paste it here.'
  try=1
  while :; do
    ask_key 'Private key (nothing shows while you paste it, then Enter): '
    [ "$KEY" = "$shown" ] && break
    [ $try -lt 5 ] || stop "That isn't the key. Nothing was changed. Delete that entry in Bitwarden and start this script
again: it makes a new key."
    try=$((try + 1))
    say "That isn't the key that was shown. Copy it from Bitwarden again:"
  done
  shown=''
fi
say 'Yes, that is the key.'

# --- Setting it up -----------------------------------------------------------

say '' 'Setting it up...'
take_job_away || stop "Couldn't stop the old monthly job. Restart this Mac and start this script again."
mkdir -p -- "$APP" "$BACKUPS" && chmod 700 "$APP" "$BACKUPS" || undo "Couldn't make the folders, so it isn't set up."
for file in $SCRIPTS; do
  # Under another name first: this script may be running from that folder.
  cat "$HERE/$file" > "$APP/$file.new" && mv -f -- "$APP/$file.new" "$APP/$file" ||
    undo "Couldn't copy the scripts, so it isn't set up. Is the disk full?"
done
for file in result tried last-run.log; do rm -f -- "${APP:?}/${file:?}"; done
printf '%s\n' "$PUBLIC" > "$APP/public-key" || undo "Couldn't save the public key, so it isn't set up. Is the disk full?"

wanted="$DB_HOST $DB_PORT $DB_USER $DB_PASSWORD"
keychain_save
keychain_read && [ "$wanted" = "$DB_HOST $DB_PORT $DB_USER $DB_PASSWORD" ] ||
  undo "Couldn't save the password in the Keychain, so it isn't set up. Open the app Keychain Access, check that
\"login\" isn't locked, then start this script again."
wanted='' DB_PASSWORD='' PASSWORD_AS_PASTED=''

# From here on the job looks after Docker, also closing it if this opened it.
if [ -n "$STARTED_DOCKER" ]; then echo close-docker; else echo now; fi > "$APP/start-now"
add_job || undo "macOS didn't accept the monthly job, so it isn't set up. Restart this Mac and start this script again."
STARTED_DOCKER=''

# --- The first backup, made by the job itself --------------------------------

say 'The monthly job is there. It now makes the first backup, the same way as every month:' ''
trap 'printf "\nStopped looking. The first backup goes on without this window.\n"; trap - EXIT; stty "$TTY_STATE"; exit 130' INT
shown=0
show_log() { # what is new in it since the last time
  local lines
  [ -f "$APP/last-run.log" ] || return 0
  lines=$(($(wc -l < "$APP/last-run.log")))
  [ $lines -gt $shown ] || return 0
  head -n $lines "$APP/last-run.log" | tail -n +$((shown + 1)) | sed 's/^/  /'
  shown=$lines
}
waited=0
until [ -f "$APP/result" ]; do
  sleep 2
  waited=$((waited + 2))
  show_log
  [ $waited -lt 60 ] && continue
  # Not running after a minute, and not ready in the meantime: it never will be.
  launchctl print "$JOB" 2>/dev/null </dev/null | grep 'state = running' >/dev/null || [ -f "$APP/result" ] ||
    stop "NOT done: macOS doesn't run the job. Open System Settings > General > Login Items & Extensions, switch on
\"bash\" under \"Allow in the Background\", then start this script again."
done
show_log
{ IFS= read -r how; IFS= read -r what; } < "$APP/result"
[ "$how" = ok ] || stop "NOT done: the first backup didn't work. $what
Put that right and start this script again. Otherwise the job tries once a day by itself."

# The one moment when this Mac has both: does the private key really open it?
say '' 'Opening it with your private key, to be sure...'
inside=$(set -o pipefail; printf '%s\n' "$KEY" | age -d -i - "$BACKUPS/$what" 2>/dev/null | tar -tzf - 2>/dev/null | sort | tr '\n' ' ') &&
  [ "$inside" = 'data.sql roles.sql schema.sql ' ] ||
  stop "NOT done: the first backup doesn't open with your private key. Start this script again."
KEY=''

say '' "Done. The first backup has $(tail -n 1 "$LIST" | cut -f 2) accounts and opens with your private key:" \
  "$BACKUPS/$what" \
  '' \
  'From now on this Mac makes one every month by itself, keeps the newest three and shows a small window' \
  'each time. If macOS says that "bash" can run in the background: that is this job, leave it on.' \
  'You can delete the downloaded repository. How it works: docs/BACKUPS.md, "A backup every month, by itself".'
