# Backups: what we'd lose, and what to do about it

An assessment from November 2026, with three scripts added in December 2026.
Step by step: [Make a backup](#make-a-backup),
[A backup every month, by itself](#a-backup-every-month-by-itself) and
[Test a backup](#test-a-backup). Prices change: check
https://supabase.com/pricing before deciding.

**Rule that never changes:** a backup holds every user's personal data. It
never goes into this repository (it is public), a GitHub Actions artifact or
log (public too), a shared folder, a chat, or an unencrypted laptop disk.

## Today: only the backups we make ourselves

GigoMe runs on Supabase's **free plan, which makes no backups**
([Supabase](https://supabase.com/kb/faqs/platform/free-plan-backups)). If the
data is lost (a bad migration, a mistaken delete or `update` in the Table
Editor or SQL Editor, a problem at Supabase, a lost account), the only thing
to restore from is the newest file made with `scripts/backup.sh` or by the
monthly job.

### What would be lost without one

| Lost | What it means |
| --- | --- |
| Logins (`auth.users`) | Every account is gone. Students and employers can log in again with their email, which creates a **new, empty** account |
| Student profiles | Name, degree level, graduation year: asked again on `/welcome` |
| Saved jobs, saved searches, followed companies | Gone for every student |
| Companies | Every employer sets up their company again and waits for **approval again**. Approval history is gone |
| Jobs and how to apply | Every listing is gone. Employers write them again, and each one goes through review again |
| Apply clicks | Employers' "N apply clicks" and students' "Jobs you opened": gone for good |
| Reports and feedback | Open scam reports and every feedback message: gone, including evidence about bad employers |
| Moderation log | Who approved or rejected what, and why: gone |
| Admins | Nobody can open `/admin` until someone adds the admins again in the dashboard |
| Universities added in the dashboard | The universities in the migrations come back (SUPABASE.md, "Universities"). Any other university, or domain, added in the dashboard must be typed in again |
| Terms acceptances, retention settings | Gone |

### What survives anyway

- **The structure:** every table, rule, function and check is in `supabase/migrations/`, and is applied again to a new project.
- **Fixed data that's in migrations:** the areas of Milan, the universities (SUPABASE.md, "Universities"), the metro stations.
- **The website:** it is built from GitHub by Cloudflare.
- **Not in any database backup either:** the Supabase project's settings (Site URL, email templates, Brevo SMTP, rate limits, the Turnstile secret). If the whole project is lost, they must be set again by hand. Keep them written down in Bitwarden (`HANDOVER.md` sections 1, 6 and 7).

## Options

| Option | Cost | Effort | What it protects | Privacy |
| --- | --- | --- | --- | --- |
| **A. CSV export by hand** (`HANDOVER.md` section 9, "Without the CLI") | Free | ~20 min each time | Each table's rows, as they were that day. **Not** the logins, so restoring means rebuilding accounts and links by hand | A file per table with personal data: must be encrypted and stored as below |
| **B. Full dump by hand** with `scripts/backup.sh` ([Make a backup](#make-a-backup)) | Free | A few minutes each time, once set up | Everything, logins included, restorable into a new project | One encrypted file with everything. Needs the database password when it runs; the script never shows or saves it |
| **B2. The same, every month by itself** with `scripts/backup-auto.sh` ([A backup every month, by itself](#a-backup-every-month-by-itself)) | Free | Once, then nothing | As B, on one Mac | As B, but the database password stays in that Mac's Keychain. The key that opens the files isn't on the Mac |
| **C. Automatic dump from GitHub Actions** to private storage | Free (e.g. Cloudflare R2 free tier) | Half a day to build, then nothing | Everything, every night | **Not recommended.** This repository is public: the full database password would sit in its secrets, any workflow change could leak it, and a dump uploaded as an artifact would be public. A third copy of all data would sit with another provider, which the Privacy Notice would have to name |
| **D. Supabase Pro plan** | $25 a month (about €23) for the organisation | 5 minutes: upgrade in the dashboard | Daily backups kept 7 days, restored from the dashboard. Also ends the free plan's pause after a week without activity | The backups stay inside Supabase, in the same project and region (Frankfurt): no new provider. Deleted data stays in backups for up to 7 days: the Privacy Notice should say so |
| **E. Point-in-time recovery** (add-on to Pro) | About $100 a month per 7 days kept | 5 minutes | Restore to any minute in the window: undoes a bad delete without losing the rest of the day | As D |

**Encrypting a dump:** `scripts/backup.sh` does this by itself (B). For the
CSV files of option A:
- Use [age](https://age-encryption.org) (`age -p file.sql > file.sql.age`, with a long passphrase kept in Bitwarden), or a 7-Zip archive with AES-256 and an encrypted file list.
- Delete the unencrypted file straight away.
- Keep the encrypted file in **one** place that only the team's leads can open.
- Bitwarden attachments need a paid Bitwarden plan.

**Retention applies to backups too.** Delete old dumps: keep the newest
three, and none older than three months. Otherwise a deleted account lives on
in old files, against what the Privacy Notice promises.

## Recommendation

**Test phase** (few users, data easy to re-create):
- **Option B, by hand.** Take a dump:
  - **before merging any pull request with a migration**. This includes the data-protection one, whose daily job deletes data on purpose: a mistake there must be undoable;
  - and once a month, or let a Mac do that one by itself (option B2).
- The script encrypts it; store it as above, keep the newest three.
- Once a term, test that one can be restored.
- A few minutes a month, and free.
- Option A is the fallback for whoever can't run the CLI.

**Public launch** (real students and employers, data that can't be
re-created):
- **Option D, Supabase Pro.** It is the simplest real protection: no
  passwords on laptops, no new provider, restore from the dashboard, and the
  project stops pausing.
- Add one line to the Privacy Notice: backups are kept 7 days, and deleted
  data disappears from them within 7 days.
- Keep a monthly option B dump as a copy outside Supabase, in case the
  account itself is lost.
- Option E only once a lost day of changes would really hurt.

**Not recommended at any stage:** option C from this public repository.

## Make a backup

For someone who rarely uses the Terminal. The script only reads the database:
nobody on the site notices anything.

**Once, on your Mac**

1. Turn on FileVault if it's off (System Settings > Privacy & Security).
2. Have this repository on your Mac: a clone, or on GitHub "Code" > "Download
   ZIP". The scripts are in its `scripts` folder; keep them together.
3. Install Homebrew: open https://brew.sh, copy the line it shows, paste it
   into the Terminal (Cmd+Space, type "Terminal") and press Enter. At the end
   it shows two or three lines under "Next steps": paste those too.
4. Paste this and press Enter (it can ask for your Mac's password; nothing
   shows while you type it):

   ```bash
   brew install supabase/tap/supabase age libpq && brew install --cask docker-desktop
   ```

   (`supabase` makes the dumps and needs Docker for it, `age` encrypts, and
   `libpq` is only for testing a backup.)
5. Open Docker from Applications once and accept its questions. No account is
   needed.
6. Make a folder for the backups in Finder, outside this repository, in a
   place only the team's leads can open.

**Every time**

1. Make a long passphrase in Bitwarden and save it, with today's date in the
   name. **Without it nobody can ever open the backup**, not even Supabase or
   us.
2. Open Docker and wait until it says it's running.
3. In the Terminal, type `bash` and a space, drag `scripts/backup.sh` from
   Finder into the window, and press Enter.
4. Drag the folder for the backups into the window and press Enter.
5. In the Supabase dashboard, open the project, press "Connect" at the top,
   choose "Session pooler" and copy the connection string as it is, with
   `[YOUR-PASSWORD]` still in it. Paste it. Nothing shows: that's on purpose.
6. Paste the database password (from Bitwarden; if it isn't there, ask whoever
   looks after the database). Nothing shows again.
7. When it asks for the passphrase, paste the one from step 1, twice.
8. It ends with "Done", the name of the file, and how many accounts are in it.
   If that number looks wrong, tell whoever looks after the database.
9. Delete old backups: keep the newest three, none older than three months.

The first time, Docker downloads about 1 GB, so it takes a few minutes. To
stop, press Ctrl+C; it can take a few seconds.

**What it does and doesn't protect**

- It writes one file, `gigome-backup-<date>-<time>.tar.gz.age`, encrypted. The
  dumps sit unencrypted in a private temporary folder for as long as it runs
  and are always deleted, also after an error or Ctrl+C. Only a power cut or a
  forced quit can leave that folder behind: the next run deletes it.
- It refuses a folder inside a git repository.
- The connection string is never shown or saved. While the script runs, the
  address and the project's id (not the password) are in the Mac's list of
  running programs, and the password is in the environment of the CLI, where
  only programs running as you, or an administrator, could find it.

## A backup every month, by itself

You set it up once on your Mac. After that a new encrypted file appears every
month in "GigoMe backups" in your home folder. It only reads the database.
Before merging a pull request with a migration you still make one by hand
([Make a backup](#make-a-backup)).

**Set it up, once**

1. Do the first five steps of "Once, on your Mac" above: FileVault, the
   repository, Homebrew, the programs, and opening Docker once.
2. In the Terminal, type `bash` and a space, drag `scripts/backup-auto.sh`
   from Finder into the window, and press Enter. If something is missing, it
   shows the line to paste.
3. Paste the connection string (Supabase dashboard > "Connect" > "Session
   pooler", with `[YOUR-PASSWORD]` still in it), then the database password.
   Nothing shows while you paste: that's on purpose. It tries them at once.
4. It shows a **private key**, one long line that starts with
   `AGE-SECRET-KEY`. Make a new entry in Bitwarden with the name it gives you,
   and save the whole line as the password. **You see it only this once, and
   without it nobody can ever open the backups.** Then press Enter.
5. Copy the key from Bitwarden and paste it back.
6. It makes the first backup and opens it with your key. Only when it says
   **"Done"** is it set up. If it says "NOT done", it also says why.
7. macOS can say that "bash" was added and can run in the background. That's
   this job: leave it on (System Settings > General > Login Items &
   Extensions).

You can now delete the downloaded repository.

**How to see that it works**

- After each monthly backup a small window says how many accounts are in it.
  It closes by itself after ten minutes.
- Look in the folder "GigoMe backups" now and then: Finder > Go > Home. There
  should be a file `gigome-monthly-<date>-<time>.tar.gz.age` from this month.
  If macOS stops starting the job at all, nothing can warn you, so this look
  is the only way to notice.

It checks at login and once a day (at 12:40, or when the Mac wakes up after
that) whether this month has a good backup, so a Mac that was off on the 1st
makes one later. If Docker is closed, it opens it and closes it again. The Mac
stays awake while it works, unless you close the lid.

**Old backups**

It keeps the newest three it made and deletes older ones. Files from
`backup.sh` and anything else in the folder it never touches. If a new backup
has over 20% fewer accounts than the last good one, it deletes nothing and
shows a window, because then the old files may be the ones you need. Open
`/admin` and check. If the lower number is right (many people deleted their
account), delete the old files yourself, all but the newest; if it isn't, keep
everything and see [If the live project is ever
lost](#if-the-live-project-is-ever-lost).

None may be older than three months. The job can't keep to that when it
doesn't work for a while or after you remove it: delete those by hand, and
from Time Machine if you use it (or leave the folder out of Time Machine).

**If it fails**

A window says in one sentence what went wrong and what to do. It tries again
the next day. The unencrypted files are already deleted. For whoever helps
you, the file `last-run.log` has the details, without the password or the
address: in Finder, Go > Go to Folder, paste
`~/Library/Application Support/GigoMe Backup` and press Enter.

**When the database password changes**

Start the setup again; it replaces the old one. If you deleted the repository,
paste this:

```bash
bash "$HOME/Library/Application Support/GigoMe Backup/backup-auto.sh"
```

It asks for the connection string and the new password. When it asks for the
private key you already have, paste it from Bitwarden to go on with the same
one. For a new key, press Enter, and keep the old one in Bitwarden until the
files made with it are gone.

**Restore one**

[Test a backup](#test-a-backup) works with these files too: it then asks for
the private key instead of a passphrase.

**Take it away**

```bash
bash "$HOME/Library/Application Support/GigoMe Backup/backup-auto.sh" --remove
```

This removes the monthly job, the entry in the Keychain and the copied files.
The backups stay in "GigoMe backups", and so should their key in Bitwarden for
as long as you have them.

**Where the secrets are**

- The database password is in your Mac's Keychain, with the address, in the
  entry "GigoMe monthly backup". **Any program that runs as you on that Mac
  can ask the Keychain for it.** So set this up only on a Mac that you alone
  use, with FileVault on and a password on the screen lock, and remove it
  before you sell the Mac or give it away.
- The private key is only in Bitwarden. The Mac has the public key, which can
  make backups but not open them.
- Neither is in a file or a log that the scripts write, or in the Mac's list
  of running programs. While a backup is being made, the password and the
  unencrypted dumps are on the Mac for the Supabase CLI and Docker, as with
  `backup.sh`, and are deleted when it ends.

## Test a backup

Once a term, and after any change to the scripts: it's the only way to know
that a backup can be used.

1. In the Supabase dashboard, make a **new** project: "New project", any name
   (for example "restore test"), region Central EU (Frankfurt), a new
   database password. The free plan has room for two active projects. Wait
   until it's ready, and don't change anything in it.
2. Open **Project Settings > General** in the new project: that's its project
   id (20 letters).
3. In the Terminal, type `bash` and a space, drag `scripts/restore-test.sh`
   into the window, and press Enter.
4. Drag the backup file into the window and press Enter.
5. Type the project id of the **new** project, then paste its connection
   string (Connect > Session pooler) and its database password.
6. Paste the backup's passphrase or, for a file made by the monthly job
   (`gigome-monthly-...`), the private key from Bitwarden.
7. It shows a table with the number of rows of each table in the backup and in
   the new project, and says whether they're all the same.
8. **Delete the new project** (Project Settings > General > Delete project).
   It holds real people's data.

It can't touch the live project: it first counts the accounts in the project
you gave it, and stops if there is even one, or any table. It checks the same
again inside the restore, before the first change. No option turns that off.

While it exists, the test project does nothing by itself. The nightly jobs
(retention, analytics) aren't part of a dump, nor are the analytics keys and
the email settings, so it deletes nothing, asks Cloudflare nothing and emails
nobody.

## If the live project is ever lost

`scripts/restore-test.sh` into a new, empty project brings back every table,
rule, function, permission and login (its last line, about deleting the
project, doesn't count then). The rest is for someone who knows the code:

1. In the SQL Editor of the new project, add what a dump leaves out: the
   trigger that gives each new account its profile, and the two daily jobs.

   ```sql
   create trigger on_auth_user_created after insert on auth.users
     for each row execute function public.handle_new_user();
   select cron.schedule('gigome-retention', '37 3 * * *', 'select public.run_retention()');
   select cron.schedule('gigome-analytics', '*/5 17 * * *', 'select public.analytics_daily_job()');
   ```

   (From the migrations: check there that nothing newer was added.)
2. Run `supabase/checks/security_check.sql`: every row must say `passed`.
3. Set the project up again by hand: Authentication settings, email template,
   Brevo, Turnstile secret, rate limits (`HANDOVER.md`, sections 6, 6b and 7)
   and the three analytics secrets in Vault (`SUPABASE.md`, "Analytics").
4. Before connecting the GitHub integration, mark every migration as already
   applied (`supabase migration repair`), or it would try to run them all.
5. Put the new project's address and publishable key in Cloudflare (build
   variables and the Worker's), then build again.

Everyone has to log in once more, with the same email and password.
