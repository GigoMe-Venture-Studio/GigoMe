# Shared by backup.sh and restore-test.sh, which read it in. Not a script of
# its own. Written for the bash that comes with macOS (3.2) and for its tools.
# shellcheck shell=bash

set +x +v            # never echo commands: some of them hold the password
set -u
umask 077            # every file made here can be read by this user only
ulimit -c 0 2>/dev/null
export LC_ALL=C      # bytes stay bytes, whatever the Mac's language
# Settings for other databases on this computer must not change where we connect.
for v in ${!PG@}; do unset "$v"; done
# Homebrew's and Docker's usual folders, in case the Terminal doesn't look there.
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:/opt/homebrew/opt/libpq/bin:/usr/local/opt/libpq/bin:${HOME:-}/.docker/bin"

TMP='' PART='' TTY_STATE=''
DB_USER='' DB_HOST='' DB_PORT='' DB_PASSWORD='' PASSWORD_AS_PASTED='' PROJECT_ID=''

say() { printf '%s\n' "$@"; }   # one line for each argument
stop() { printf '\n%s\n' "$*" >&2; exit 1; }

# --- The temporary folder, which always goes ---------------------------------

cleanup() {
  trap '' INT TERM HUP
  trap - EXIT
  [ -n "$TTY_STATE" ] && stty "$TTY_STATE" 2>/dev/null
  cd /
  [ -n "$PART" ] && rm -f -- "$PART"
  if [ -n "$TMP" ]; then
    rm -rf -- "$TMP"
    [ -e "$TMP" ] && say "WARNING: could not delete $TMP. It holds unencrypted data: delete it by hand." >&2
  fi
  return 0
}
stopped() { # <exit code>
  printf '\n%s\n' 'Stopped. The unencrypted files are deleted.' >&2
  exit "$1"
}
trap cleanup EXIT
trap 'stopped 130' INT
trap 'stopped 143' TERM
trap 'stopped 129' HUP

# A folder only this user can open. A run that was cut off (power cut, forced
# quit) can't clean up, so the next one deletes what it left behind.
make_temp() {
  local base=${TMPDIR:-/tmp} old pid
  base=${base%/}
  for old in "$base"/gigome-unencrypted.*; do
    [ -d "$old" ] && [ -O "$old" ] || continue
    pid=''
    [ -f "$old/pid" ] && IFS= read -r pid < "$old/pid"
    case $pid in *[!0-9]*) pid='' ;; esac
    [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && continue
    rm -rf -- "$old" && say 'Deleted what an earlier run that was cut off had left behind.'
  done
  TMP=$(mktemp -d "$base/gigome-unencrypted.XXXXXX") || stop "Couldn't make a temporary folder."
  in_git_repository "$(cd "$TMP" && pwd -P)" && stop 'This computer keeps its temporary files inside a git repository. Stopped.'
  echo $$ > "$TMP/pid"
}

# --- Checks ------------------------------------------------------------------

need() { # <command> <how to install it>
  command -v "$1" >/dev/null 2>&1 || stop "This needs \"$1\", which isn't installed. In Terminal, run:
  $2
Then start this script again."
}

# Is this folder, or any folder above it, a git repository? Give it the real
# path (pwd -P), so a link into a repository counts too. ".git" is a file in
# a worktree and in a submodule.
in_git_repository() {
  local d=$1
  while :; do
    if [ -e "$d/.git" ] || [ -L "$d/.git" ]; then return 0; fi
    if [ -f "$d/HEAD" ] && [ -d "$d/objects" ] && [ -d "$d/refs" ]; then return 0; fi
    [ "$d" = / ] || [ -z "$d" ] && return 1
    d=${d%/*}
    [ -n "$d" ] || d=/
  done
}

bytes() { echo $(($(wc -c < "$1"))); }

# Does it start the way a file made with "age -p" starts?
is_age_file() {
  local one='' two=''
  { IFS= read -r one; IFS= read -r two; } < "$1" 2>/dev/null
  [ "$one" = 'age-encryption.org/v1' ] || return 1
  case $two in '-> scrypt '*) return 0 ;; esac
  return 1
}

# Rows of each table in a data dump: "schema"."table"<TAB>number. Text that
# people typed can't confuse it: inside a table, only a line with \. ends it.
rows_per_table() {
  awk '
    !inside && /^COPY ".*\) FROM stdin;$/ {
      name = substr($0, 6); name = substr(name, 1, index(name, " (") - 1); n = 0; inside = 1; next }
    inside && $0 == "\\." { printf "%s\t%d\n", name, n; inside = 0; next }
    inside { n++ }' "$1"
}

# --- The connection string ---------------------------------------------------

need_terminal() {
  [ -t 0 ] || stop 'Start this script by hand in the Terminal: it asks you questions.'
  TTY_STATE=$(stty -g)
}

ask() { # <question>; the answer goes into ANSWER
  printf '%s' "$1"
  ANSWER=''
  # Without -r on purpose: dragging a file into the Terminal types a "\"
  # before each space, and read takes it out again.
  # shellcheck disable=SC2162
  read ANSWER || stop 'No answer.'
}

ask_hidden() { # <question>; the answer goes into ANSWER and never on the screen
  printf '%s' "$1"
  ANSWER=''
  IFS= read -r -s ANSWER || stop 'No answer.'
  printf '\n'
  ANSWER=${ANSWER%$'\r'}
}

HOW_TO_FIND_IT='In the Supabase dashboard, open the project, press "Connect" at the top, choose
"Session pooler" and copy the connection string as it is, with [YOUR-PASSWORD]
still in it. This script asks for the password by itself.'

# Takes the string apart into DB_USER, DB_HOST, DB_PORT, PROJECT_ID and, if
# there is one, DB_PASSWORD. Stops with a reason that never repeats it.
read_connection() { # <connection string>
  local s=$1 login place password encoded
  s=${s#"${s%%[![:space:]]*}"}
  s=${s%"${s##*[![:space:]]}"}
  case $s in
    postgresql://*@* | postgres://*@*) ;;
    *) stop "That isn't a connection string: it should start with postgresql:// and have an @ in it.
$HOW_TO_FIND_IT" ;;
  esac
  s=${s#*://}
  login=${s%@*}
  place=${s##*@}
  DB_USER=${login%%:*}
  password=''
  [ "$login" = "$DB_USER" ] || password=${login#*:}

  local pooler='^([a-z0-9-]+\.pooler\.supabase\.com):([0-9]+)/postgres(\?.*)?$'
  local direct='^(db\.([a-z0-9]{20})\.supabase\.co):([0-9]+)/postgres(\?.*)?$'
  local pooler_user='^postgres\.([a-z0-9]{20})$'
  if [[ $place =~ $pooler ]]; then
    DB_HOST=${BASH_REMATCH[1]} DB_PORT=${BASH_REMATCH[2]}
    [[ $DB_USER =~ $pooler_user ]] || stop "The user in that string isn't \"postgres.\" and the project's id.
$HOW_TO_FIND_IT"
    PROJECT_ID=${BASH_REMATCH[1]}
  elif [[ $place =~ $direct ]] && [ "$DB_USER" = postgres ]; then
    DB_HOST=${BASH_REMATCH[1]} PROJECT_ID=${BASH_REMATCH[2]} DB_PORT=${BASH_REMATCH[3]}
  else
    # An @, / ? or # typed as it is in the password ends up here or below.
    stop "That connection string can't be read. If it has the password in it, take it out:
$HOW_TO_FIND_IT"
  fi
  [ "$DB_PORT" = 5432 ] || stop "That's the Transaction pooler's string (port $DB_PORT). This needs the Session pooler.
$HOW_TO_FIND_IT"

  case $password in
    '' | '['*']')
      ask_hidden 'Database password (nothing shows while you paste it, then Enter): '
      [ -n "$ANSWER" ] || stop 'No password given.'
      DB_PASSWORD=$ANSWER
      ;;
    *[@/?#[:space:]]*)
      stop "The password in that string has a special character that must be written differently
there (@ as %40, / as %2F, ? as %3F, # as %23). It's easier to leave it out:
$HOW_TO_FIND_IT" ;;
    *%*)
      encoded='^([^%]|%[0-9A-Fa-f][0-9A-Fa-f])*$'
      [[ $password =~ $encoded ]] || stop "The password in that string has a % in it, which must be written as %25 there.
It's easier to leave the password out:
$HOW_TO_FIND_IT"
      PASSWORD_AS_PASTED=$password
      password=${password//\\/\\\\}
      printf -v DB_PASSWORD '%b' "${password//%/\\x}"
      ;;
    *) DB_PASSWORD=$password ;;
  esac
  case $DB_PASSWORD in *[[:cntrl:]]*) stop 'That password has a character in it that a password cannot have. Copy it again.' ;; esac
}

# Prints a log without the password, the project's id or any connection string.
hide_secrets() {
  local line
  while IFS= read -r line || [ -n "$line" ]; do
    [ -n "$PASSWORD_AS_PASTED" ] && line=${line//"$PASSWORD_AS_PASTED"/[hidden]}
    [ -n "$DB_PASSWORD" ] && line=${line//"$DB_PASSWORD"/[hidden]}
    [ -n "$PROJECT_ID" ] && line=${line//"$PROJECT_ID"/[hidden]}
    printf '%s\n' "$line"
  done | sed -E 's#postgres(ql)?://[^[:space:]"]*#[connection string hidden]#g'
}
