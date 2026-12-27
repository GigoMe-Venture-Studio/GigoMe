# Backups: what we'd lose, and what to do about it

An assessment from November 2026, with two scripts added in December 2026:
[Make a backup](#make-a-backup) and [Test a backup](#test-a-backup) say how to
use them, step by step. Prices change: check https://supabase.com/pricing
before deciding.

**Rule that never changes:** a backup holds every user's personal data. It
never goes into this repository (it is public), a GitHub Actions artifact or
log (public too), a shared folder, a chat, or an unencrypted laptop disk.

## Today: only the backups we make ourselves

GigoMe runs on Supabase's **free plan, which makes no backups**
([Supabase](https://supabase.com/kb/faqs/platform/free-plan-backups)). If the
data is lost (a bad migration, a mistaken delete or `update` in the Table
Editor or SQL Editor, a problem at Supabase, a lost account), the only thing
to restore from is the newest file made with `scripts/backup.sh`.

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
  - and once a month.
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
6. Paste the backup's passphrase.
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
