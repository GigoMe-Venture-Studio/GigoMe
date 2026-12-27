#!/bin/bash
# Makes one encrypted backup of GigoMe's database on this Mac. It only reads
# the database. Step by step, for someone who rarely uses the Terminal:
# docs/BACKUPS.md, "Make a backup".
#
#   bash scripts/backup.sh [folder for the backup]
#
# What it does: asks for the connection string (hidden), makes the three
# dumps from Supabase's guide with the Supabase CLI (roles, tables and rules,
# data) in a temporary folder, packs them, encrypts them with age, checks the
# result and deletes everything that isn't encrypted, also when a step fails
# or you press Ctrl+C. The connection string is never shown or saved.

# shellcheck source=scripts/backup-common.sh
. "$(dirname "${BASH_SOURCE[0]}")/backup-common.sh" || exit 1

say 'GigoMe backup. This only reads the database: nothing on the site changes.'
[ $# -le 1 ] || stop 'Give one folder at most (put quotes around it if its name has a space).'

need supabase 'brew install supabase/tap/supabase'
need age 'brew install age'
need docker 'brew install --cask docker-desktop'
make_temp
prepare_cli
docker info >/dev/null 2>&1 </dev/null || stop "Docker isn't running (the Supabase CLI makes the dumps with it). Open Docker Desktop,
wait until it says it's running, then start this script again."

# --- Where the backup goes ---------------------------------------------------

if [ $# -eq 1 ]; then
  folder=$1
else
  need_terminal
  say '' 'Which folder should the backup go in? Drag it from Finder into this window and press Enter.'
  ask 'Folder: '
  folder=$ANSWER
fi
# shellcheck disable=SC2088  # a ~ that was typed at the question above
case $folder in '~') folder=$HOME ;; '~/'*) folder=$HOME/${folder#'~/'} ;; esac
[ -n "$folder" ] || stop 'No folder given.'
[ -d "$folder" ] || stop "There is no folder \"$folder\". Make it in Finder first, then start this script again."
folder=$(CDPATH='' cd -- "$folder" 2>/dev/null && pwd -P) || stop "That folder can't be opened."
in_git_repository "$folder" && stop "\"$folder\" is inside a git repository. A backup holds everyone's personal data and
must never end up in one (ours is public). Choose a folder somewhere else."
[ -w "$folder" ] || stop "This user can't write in \"$folder\"."
case $folder/ in
  *'/Library/Mobile Documents/'* | */Library/CloudStorage/* | */Dropbox/* | */'Google Drive'/* | */OneDrive/* | /Users/Shared/*)
    say '' 'Note: that folder looks synced or shared. The backup is encrypted, but keep it where only the' \
      "team's leads can open it." ;;
esac

# --- Which database ----------------------------------------------------------

need_terminal
say '' "$HOW_TO_FIND_IT" ''
ask_hidden 'Connection string (nothing shows while you paste it, then Enter): '
read_connection "$ANSWER"
ANSWER=''
cd "$TMP" || stop "Couldn't open the temporary folder."
# --- The three dumps ---------------------------------------------------------

say '' 'The first time, Docker downloads what it needs (about 1 GB), which can take a few minutes.'
make_dumps

# --- Pack, encrypt, check ----------------------------------------------------

pack_dumps
name=gigome-backup-$(date +%Y-%m-%d-%H%M%S).tar.gz.age
[ -e "$folder/$name" ] && stop "\"$name\" is already there. Start again."
say '' 'Now the passphrase. Make a long one in Bitwarden and save it there first: without it, nobody can' \
  'open the backup, not even you. Paste it twice (nothing shows).'
PART=$folder/.$name.unfinished
try=1
until age -p -o "$PART" backup.tar.gz; do
  [ $try -lt 3 ] || stop "Couldn't encrypt the backup, so nothing was written."
  try=$((try + 1))
  say 'Try again:'
done
is_age_file "$PART" && [ "$(bytes "$PART")" -gt "$(bytes backup.tar.gz)" ] ||
  stop "The encrypted file isn't complete, so it was deleted. Is the disk full?"
mv -- "$PART" "$folder/$name" || stop "Couldn't finish writing in \"$folder\"."
PART=''

say '' "Done: $folder/$name" \
  "$ACCOUNTS accounts, $(($(bytes "$folder/$name") / 1024 + 1)) KB, encrypted. The unencrypted files are deleted." \
  '' \
  'Keep the newest three backups and none older than three months; delete the others.' \
  'Once a term, check that a backup can be restored: docs/BACKUPS.md, "Test a backup".'
