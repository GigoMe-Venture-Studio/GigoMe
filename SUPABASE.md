# GigoMe database (Supabase)

A plain-English guide to the GigoMe database, for whoever looks after it next.
The rules that coding assistants must follow are in `CLAUDE.md`; the exact SQL
is in `supabase/migrations/`.

## Where things live

- **Project:** one Supabase project, hosted in Frankfurt (its ID is shown in
  the Supabase dashboard; it isn't kept in this public repo).
- **Changes:** every database change is a SQL file in `supabase/migrations/`.
  When a pull request with a new file there is merged into `main`, Supabase's
  GitHub integration runs it on the live database. Nobody runs SQL by hand to
  change the structure, and nobody edits a migration once it is on `main`:
  write a new one instead.
- **Settings that are not in the repo:** login, email sending (Brevo SMTP),
  email templates and rate limits are set in the Supabase dashboard only.
  There is deliberately no `supabase/config.toml`, so the repo can't overwrite
  them.
- **Keys:** the website uses two values, `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_PUBLISHABLE_KEY`. Both are safe to show in the browser. The
  secret (service_role) key bypasses every rule below and must never be put in
  the repo or the website.

## How people get an account

Everyone signs up with a 6-digit code sent to their email, and then chooses
a password; afterwards they log in with their email and password, or with a
new code ("Email me a code instead", "Forgot your password?"). Supabase Auth
keeps the password as a bcrypt hash in `auth.users.encrypted_password`;
nothing in `public` stores, reads or returns it. That column can't tell
whether someone chose a password: Supabase fills it with a random password
for every account made by a code. So the site saves its own flag,
`has_password: true` in the user's metadata, in the same request that sets
the password, and asks for a password whenever the flag is missing
(accounts from before 30 November 2026 included, after their next code
login). The flag only decides whether to ask. The first
time someone gets a code, the database creates a **profile** for them
automatically, and records how a student account came about
(`student_verification`):

- If their email ends in a domain listed for a university (for Politecnico
  di Milano, `@mail.polimi.it`), they become a **student** of that
  university, **verified** (`university_email`), whichever login they used.
  The match is exact and ignores capital letters: `name@mail.polimi.it`
  counts; `name@notmail.polimi.it`, `name@sub.mail.polimi.it` and the staff
  domain `name@polimi.it` don't. List only the address students get, never a
  university's staff domain.
- Any other email used on the **student login** (`/login`) becomes a
  **student** too, **self-declared** (`self_declared`). The student login
  tells Supabase `signup_as: student` when it asks for the code; Supabase
  keeps that only for a brand-new user, and the database reads it only when
  it creates the profile. On `/welcome` they then answer, once: "Are you
  currently a university student?" (No deletes the account the code just
  created, so no student account exists) and "Which university?" (a listed
  one, or "Other" with its name), recorded by `declare_student`. Nobody
  checks that answer.
- Any other email used on the **employer login** (`/employers`) becomes a
  **company** account.

Both kinds of students can do exactly the same things, except apply to childcare jobs (university emails only: "Childcare jobs" below). **One email, one
role:** the role is set when the account is created and nobody can switch
their own account type, verification method or university. An email that
has a company account stays one if it is used on the student login (the
page says so and points to the employer login), and the reverse. When a
university is added (or a domain is added to an existing one), company
accounts with that domain that own no company become students, and
self-declared students with that domain become verified, automatically.
Nobody is ever downgraded automatically: removing a domain changes no one.

## The tables

| Table | What it holds | Who can see it | Who can change it |
| --- | --- | --- | --- |
| `universities` | University names and their student email domains (see "Universities" below) | Everyone, including logged-out visitors | Only the team, in the dashboard. Not even admins can change it through the website |
| `profiles` | One row per user: account type, how a student account was verified (`university_email` or `self_declared`), university (or the name typed under "Other") and when a self-declared student answered, name, degree level, graduation year, and which version of the Terms they accepted ("I'm 18 or older and I accept the Terms") and when | Each user sees only their own; admins see all | Users edit only their name, degree level and graduation year. A self-declared student's university is written once by `declare_student()`. The Terms acceptance is written only by `accept_terms()`, with the database's time |
| `admins` | The user IDs of admins | Nobody through the website or API | Only the team, in the dashboard |
| `companies` | Employers: name, website, description, contact email, who is posting (`advertiser_type`: `business`, the default, or `private` for a private person or family; see "Private advertisers" below), a status (pending, approved or rejected), when the owner accepted the terms (set by the database on creation), `is_example` (a made-up company for testers, see "Example listings" below), and its logo: the approved one (`logo`), one waiting for review (`logo_pending`, with when it was sent and the reviewer's note on the last one not approved), see "Company logos" below | Everyone sees approved companies, with their approved logo; owners see their own; admins see all. The contact email only reaches the owner and admins, through `get_company_contact_email`; a logo waiting for review only reaches them through `my_company_logo` / `admin_pending_logos` | Company accounts create one company and edit its details. Only admins change the status. Only the SQL Editor sets `is_example`. Logos change only through the logo functions (owners send one for review or remove theirs; admins review and set them) |
| `jobs` | Job listings: title, description, type (gig, part-time, other; no internships), location, remote, hours per week (1 to 40), pay (per hour, per month or per project, always paid; an amount or a range; an hourly equivalent worked out by the database; an optional pay note), Italian level, when it happens (weekday mornings, afternoons, evenings, weekends, flexible), languages used at work (optional), start date, expiry date, status (draft, pending, published, closed, changes requested, rejected), the reviewer's note, who reviewed it and when, when it was closed or rejected (`ended_at`, set by the database, not readable through the API), and `is_example` (a made-up job for testers); how often it happens (`frequency`: `one_off` or `recurring`, required to submit or publish, readable like the rest of the job) | Everyone sees published, unexpired jobs of approved companies; owners see their own (with the reviewer's note); admins see all. Who reviewed a job is not readable through the API | Owners create and edit their own jobs, but can only set draft, pending or closed, and submit (pending) only once their company is approved. Only admins publish, request changes or reject |
| `areas` | Milan areas for location search and the map: name and an approximate centre (see the list below). "Elsewhere in Milan" has no centre | Everyone, including logged-out visitors | Only the team, in the dashboard |
| `metro_stations` | Milan's M1–M5 metro stations: name, lines, coordinates, from the City of Milan's open data (see "Metro stations" below) | Everyone | Only the team: a data migration made by `scripts/fetch-metro-stations.mjs`, or the dashboard |
| `saved_jobs` | Jobs a student saved to come back to: who, which job, when | Only the student who saved them | That student only (save a live job, remove). Deleted with their account and with the job |
| `saved_searches` | A student's /jobs filters under a name, and when they last opened it (for "N new since your last visit"). A student's preferences ("What you're looking for" on /account) are one saved search with `is_preferences` set: at most one per student, set only when it is saved and never changed after; only its filters (`params`) can be updated (trigger `saved_search_params_locked`), and it counts toward the 20. The site saves it from /account (a new row the first time, then only `params`; "Clear my preferences" deletes it), leaves it out of /saved, the "Saved jobs" number and "Save this search" (they ask for `is_preferences = false`), and puts it in "Download my data" with `is_preferences` | Only the student who saved it | That student only, up to 20. Deleted with their account. Nothing is ever emailed |
| `company_follows` | Which approved companies a student follows, to see their new jobs on /saved | Only the student who follows. The company sees only how many follow it (`my_company_follower_count`), never who | That student only. Deleted with their account and with the company. Nothing is ever emailed |
| `job_contacts` | How to apply for each job: a link and/or an email address | Nobody directly | Owners, through `set_job_contact` |
| `job_clicks` | Apply clicks: one row each time a student presses "Apply" on a job. GigoMe can't see whether they then applied, so these are never "applications" | Admins; each student sees only their own ("Jobs you opened" on /saved, through `my_opened_jobs`) | Written automatically by `reveal_job_contact` |
| `feedback` | Messages users send about the site, with the page they were on | Admins only | Any logged-in user can send feedback |
| `job_reports` | Reports about a job: reason (scam or payment demanded, illegal or unsafe, misleading pay or hours, discriminatory, other), details, who reported it, status (open or resolved), and how and by whom it was resolved. When the job or its company is deleted, the report stays with only the job's title and the company's name (`job_title`, `company_name`, copied by the database just before) | Admins only | Logged-in users report jobs they can see, one open report per job each. Only admins resolve them, with `admin_resolve_report` |
| `moderation_log` | Every admin decision: company approved or rejected, job reviewed or unpublished, report resolved, logo approved, rejected, set or removed, with who, when and the note (never an image) | Admins only | Nobody directly: the admin functions write it |
| `retention_settings` | One row: the retention periods, in days (see "Data retention" below) | Nobody through the website or API | Only the team, in the dashboard |

A few details worth knowing:

- **Jobs expire** 60 days after they are created unless the owner sets an
  earlier date: owners can set at most 60 days from today. Expired jobs
  disappear from the public list automatically. On the dashboard each live
  job shows "Expires in N days" and an "Extend by 60 days" button
  (`extend_my_job`), which moves the end to 60 days from now without a new
  review, for published jobs of the owner's own approved company only, while
  they're live or up to 14 days after they expired. A job that expired
  longer ago can't be extended: its owner edits it (with a new date) and
  submits it, so it goes through review again. Admins can set any date.
- **Editing a published job** sends it back for review: an owner can't change
  a published job and keep it published, so admins see every change. That
  includes how to apply: `set_job_contact()` refuses a job that is
  published or rejected (errcode 42501), and works once the edit has sent
  the job back to review.
- **Review:** admins publish, request changes or reject a job with
  `admin_review_job`. Requesting changes or rejecting needs a note, which the
  owner sees on their dashboard. A job with changes requested can be edited
  and resubmitted; a rejected job can't be changed by its owner any more.
- **Pending companies** can prepare drafts, but their jobs can be submitted
  for review only once the company is approved.
- **Approved companies keep their name and website:** once a company is
  approved, its owner can no longer change them (the description and contact
  email stay editable). To rename a company, change it in the Table Editor.
- **Owners can delete only drafts.** Anything that went further gets closed
  instead, so the click history is kept.
- **One company per account.** Every company has an owner account, except
  example companies (below), which have none.
- **Job locations:** a job has an area and, optionally, an exact point
  (latitude and longitude) for the map. If the employer ticks "Only show the
  area" (`show_exact_location` false), the database stores the area's centre
  instead of the point they sent, so a private address is never saved. Points
  must lie inside the Milan metro area.
- **On-site jobs need an area:** a job that isn't remote can be saved as a
  draft without an area, but it can't be submitted for review or published
  until it has one (admins can't publish it either). The exact pin stays
  optional. Jobs that were already live before this rule keep working;
  /admin lists them under "Live jobs without an area" so you can ask the
  employer to add one.

- **Nearest station:** when a job is saved with an exact location, the
  database stores its nearest metro station and the distance in metres. The
  site shows a badge like "M1 Porta Venezia · 4 min walk" when it is within
  about 1 km. Jobs that show only their area get no station.
- **Category** (hospitality, retail, tutoring & education, office & admin,
  marketing & social media, events, tech, babysitting & childcare, pet
  care, help at home, other) is chosen by the employer. The last three
  arrived with migration `20261210120000_more_categories_childcare.sql`,
  which replaced the check `jobs_category_check` with one that allows the
  eight values before plus `childcare`, `pet_care` and `home_help`; no row
  was changed.
- **Childcare jobs** (`category` = `childcare`): `reveal_job_contact()`
  gives their contact only to students whose `student_verification` is
  `university_email`. A self-declared student gets "Childcare jobs are open
  only to students who signed up with their university email." (errcode
  42501), before any apply click is recorded (same migration). Everything
  else about a childcare job (saving, review, the other rules) is as for
  any job. `security_check.sql` checks it both ways, and that every other
  category works as before for self-declared students.
- **Pay:** required to submit or publish: how it's paid (per hour, per
  month or per project) and the amount, or a range. The database works out
  an hourly equivalent for hourly and monthly pay (monthly ÷ (hours per
  week × 52 ÷ 12)), from the lower end of a range; per-project jobs have
  none.
- **Paid part-time jobs and gigs only:** since November 2026 GigoMe lists no
  internships and nothing unpaid. The database refuses any new job that is
  an internship or unpaid (the old "curricular internship" option), any
  change to either, and submitting or publishing a job that still is one,
  admins and the Table Editor included. A job saved before the rule can
  still be closed, edited otherwise or deleted; to put it live again its
  owner chooses gig, part-time or other and a paid pay. To count them:
  `select status, count(*) from public.jobs where not is_example and
  (job_type = 'internship' or pay_unit = 'unpaid_curricular') group by
  status;` It drives the "Minimum pay" filter
  and "Highest pay". The old free-text pay stays as an optional note ("+
  tips"). Jobs published before this rule keep their text and don't match
  "Minimum pay" until the employer sets it (/admin lists them).
- **When it happens:** at least one of weekday mornings, weekday
  afternoons, weekday evenings, weekends or flexible is needed to submit or
  publish a job. Jobs published before this rule have none: they still show,
  but don't match the "When" filter until the employer adds it (/admin lists
  them). Languages used at work are optional.
- **How often:** one-off (once, on one day or a few days in a row) or
  recurring (regularly, e.g. every week) is needed to submit or publish a
  job, admins and the Table Editor included (trigger
  `job_frequency_required`, migration
  `20261206210000_job_frequency_required.sql`). Like the schedule, the
  rule only looks at a job when its status or its frequency changes: jobs
  that were live or in review before it have none and keep working (they
  can be edited and closed), but can't be submitted or published again
  without one. Nothing was filled in for them: their employers see "Add how
  often this job happens" on the dashboard, and /admin flags a job in review
  without one (it can't be published). The job form also asks for the date
  (or first day) of a one-off job and refuses one before today, whether
  the job is saved, submitted or edited; those are the form's rules only,
  not the database's. The dashboard flags a live one-off job whose date
  has passed. Students filter by it on /jobs (`?freq=`); jobs without one
  don't match.
- **Publication date:** set by the database the first time a job is
  published (editing and republishing keeps it). Jobs published in the last
  3 days get a "New" badge.
- **Links and emails:** a company website and a job's apply link must be
  `http://` or `https://` addresses (no `javascript:`, `data:` or other
  schemes, no spaces, quotes or angle brackets); contact and apply emails
  must be plain addresses (nothing like `?bcc=` that could ride along in an
  email link). The database refuses anything else; the site checks the same
  before saving and again before opening a link.
- **Daily limits** (the last 24 hours, per user): 20 feedback messages, 10
  reports, 50 saves, saved searches and follows together, and how to apply
  for 30 different jobs (opening the same job again doesn't count). Per company:
  10 jobs sent for review and 10 logo changes (sent,
  cancelled or removed). Over the limit the
  database refuses with a message the site shows as it is ("Daily limit
  reached: ... Try again tomorrow."). `jobs.submitted_at` records when each
  job was last sent for review, `companies.logo_changes` when the logo last
  changed (the last 24 hours only); neither is readable through the API. To
  change a limit, add a migration that replaces the function concerned
  (`feedback_daily_limit`, `reports_daily_limit`, `saves_daily_limit`,
  `job_submission_limit`, `my_logo_company_for_change`,
  `reveal_job_contact`).
- **At most 100 jobs that were never published** per company (drafts, jobs
  in review, returned or rejected ones; anything with an empty
  `published_at`). At 100 a new job is refused: "You have 100 jobs that were
  never published. Delete some drafts first." Jobs that already exist are
  never touched, and published ones don't count (trigger
  `job_unpublished_limit`).

## Private advertisers

Private people and families (for example a parent looking for a tutor or a
babysitter) post
jobs like businesses do, kept apart from them (migration
`20261207130000_private_advertisers.sql`):

- `companies.advertiser_type` is `business` (the default: every company
  from before is a business) or `private`. Everyone reads it, like the
  name. The owner chooses it in "Who's posting?", the first step of
  `/employers/setup`, and can change it from the dashboard while the
  company is pending; once it is approved (or rejected) only admins and
  the SQL Editor can (trigger `companies_advertiser_type_locked`).
- A private poster's "company" name is the name shown on their listings:
  their first name and area ("Giulia, Città Studi"). The site doesn't ask
  them for a website or a logo.
- Their `description` is "Who you are and what you're looking for": the
  site requires at least 30 characters for private posters (businesses'
  stays optional). Only the site checks it, not the database, and older
  private profiles without one were left as they are: the owner is asked
  for one the next time they save. Admins read it first in /admin.
- Their jobs never show a place: trigger `job_area_only_private` keeps the
  area only (no free-text place, no pin, no nearest station) on every
  insert and update, whatever is sent, also for a job saved before the
  company became private. The site asks them "What do you need help
  with?" and offers six categories: tutoring & education, babysitting &
  childcare, pet care, help at home, events (a party or event) and other.
  Childcare jobs are open only to students with a university email (see
  "Childcare jobs" above).
- The site shows a "Private" tag next to their name and, on their job
  pages, a safety line above "How to apply". Review works exactly as for
  businesses (HANDOVER.md, section 5).
- Privacy Notice and Terms: section 13 ("Private advertisers and
  families") covers them.

## Company logos

There is no Storage bucket: a logo is a small file kept in the company's
row (migration `20261201120000_company_logos.sql`).

- **The file:** always a 128x128 WebP image of at most 12 KB. The site makes
  it on the owner's device: they choose a PNG, JPG or WebP picture (never
  SVG; the file's own first bytes decide, not its name), see it cropped to a
  square (or the whole logo on it), and the browser redraws it and saves it
  as WebP before sending. Only the pixels are sent: no file name, no photo
  metadata such as where a photo was taken. The database checks every logo
  again (a WebP header with the right size, at most 12 KB) and refuses
  anything else, also from the Table Editor.
- **Review:** owners send a logo with `set_my_company_logo`; it waits in
  `logo_pending` (only the owner and admins can read it). A new company's
  logo is reviewed with the company on /admin; a new logo of an approved
  company under "Logos waiting for review", where the live logo stays until
  the new one is approved. Rejecting needs a note, which the owner sees.
  Every decision is in `moderation_log` (`logo_approved`, `logo_rejected`),
  without the image.
- **Removing:** owners remove their logo at once, without review
  (`remove_my_company_logo`); the company's initial (its monogram) shows
  again. Admins can set or remove any company's logo
  (`admin_set_company_logo`, logged as `logo_set` / `logo_removed`), for
  logos collected during onboarding.
- **Shown** on job cards, job pages and the company page, as data written
  into the page (`data:` URIs, which the Content-Security-Policy already
  allows): no image server, no outside service. No list or page query
  carries logos: the cards and headers on screen ask for their companies'
  approved logos together, in one small query.
- **Deleted** with the company (and so with the account): the logos are
  columns of its row. "Download my data" includes them.
- **To see one:** SQL Editor, `select name, octet_length(logo) as live_bytes,
  octet_length(logo_pending) as waiting_bytes, logo_pending_at,
  logo_review_note from public.companies where logo is not null or
  logo_pending is not null;`. To take one down by hand: /admin, "Set a
  company's logo", choose the company, "Remove logo" (logged).

## Example listings

While the site is being tested, testers need listings to try search,
filters and the map. `supabase/seed/examples.sql` loads 5 invented
companies and 10 published jobs that read like real Milan student jobs;
`supabase/seed/remove_examples.sql` deletes them again with everything that
points at them. Both are run by hand in the SQL Editor (not migrations):
remove them when testing ends, and before the public launch at the latest.

- **Load:** SQL Editor > New query > paste all of
  `supabase/seed/examples.sql` > Run. The result lists what was loaded,
  filter by filter (5 companies, 10 live jobs). It refuses to run while
  examples are already there, and before the migration that adds
  `is_example` is applied.
- **Refresh** ("New" badges and start dates count from the day they were
  loaded), or load a newer version of the file: run `remove_examples.sql`,
  then `examples.sql`.
- **Remove:** SQL Editor > paste all of `supabase/seed/remove_examples.sql`
  > Run. Every row of its result must say 0. It deletes every example
  company and job and what points at them: students' saves and follows,
  apply clicks, how to apply, reports on them (reports on real jobs outlive
  the job as evidence; made-up ones don't need to) and the moderation log's
  entries about them. Real companies and jobs and every account are left
  alone, and so are testers' saved searches (filters, not listings).
  Running it again does nothing.

What they are:

- Companies: Caffè Lumetto, Libreria Pennalunga, Centro Studi Lavagnetta,
  Brusio Eventi and Ordito Labs. Invented names, meant not to be or resemble
  real Milan businesses or brands; no website, phone or street address.
- Jobs: realistic titles, pay (about €9 to €16 an hour, as Milan cafés,
  shops, tutoring centres and events pay students), hours, schedules, how
  often (the three-day trade fair is one-off, the rest recurring) and
  descriptions in the job form's structure. Every description starts
  "Example listing: this job isn't real. It's here so you can try GigoMe
  during our test." Locations are the area only, or a pin exactly on a
  metro station (a public place), never a street address.

How they're kept apart from real listings:

- `companies.is_example` and `jobs.is_example` mark them (default false).
  Everyone can read the flag; nobody can set it through the API, so no
  employer can turn a real listing into an example or the other way round.
- Example companies have **no owner** (`owner_id` empty, allowed only for
  them by the check `companies_owner_unless_example`): no fake login
  accounts, and nobody can edit them or their jobs through the API. The
  only contact detail stored is hello@gigome.org, never shown.
- The site shows a small "Example" tag on every card, map card and job page
  (screen readers hear "Example listing, not a real job"), a line on an
  example company's page, lists them after the real listings everywhere
  (home page, /jobs, company pages, saved jobs), asks search engines not to
  index them and gives them no JobPosting data. `my_saved_jobs` says which
  saved jobs are examples, so /saved can do the same for ones that are no
  longer live.
- "Apply" on an example opens a short demo of the real step, marked "Demo",
  with a made-up link and email under `.example` (a domain that can never
  belong to anyone), as plain text. `reveal_job_contact` refuses example
  jobs anyway, so no contact is shown and no apply click is recorded.
- `admin_stats()` and `supabase/queries/kpis.sql` leave example companies,
  jobs and any clicks on them out.
- Every database rule applies to them as to real jobs: nothing is switched
  off to load them.

## Metro stations

The station list comes from the City of Milan's open data portal: dataset
DS535 "ATM - Fermate linee metropolitane", file `ds535_tpl_metrofermate.csv`,
https://dati.comune.milano.it/dataset/ds535_atm-fermate-linee-metropolitane

> Data: Comune di Milano, CC BY 4.0
> (https://creativecommons.org/licenses/by/4.0/)

The credit is shown on every map, next to the OpenStreetMap credit (the map
tiles are OpenStreetMap's; the stations are the City's). Keep both.

The file has one row per stop. Interchanges are either one row with several
lines (Centrale FS, Garibaldi FS, San Babila, Zara) or one row per line
(`DUOMO M1` + `DUOMO M3`, Cadorna FN, Loreto, Lotto, and `S.AMBROGIO` +
`SAN AMBROGIO` for Sant'Ambrogio): the script joins them into one station
and writes abbreviated names out in full (`P.TA VENEZIA` becomes Porta
Venezia). Loaded on 8 November 2026: 125 stations, M1 38, M2 35, M3 21,
M4 21, M5 19.

To load or refresh it (no terminal needed):

1. On GitHub: **Actions** tab > **Metro stations** (left column) > **Run
   workflow** > branch `main` > **Run workflow**. It runs
   `scripts/fetch-metro-stations.mjs` on GitHub's servers, which downloads
   the file.
2. It fails, and changes nothing, unless every check passes: 115 to 130
   stations, at least 15 per line, no station twice or under two names (two
   differently named stations under 200 m apart), no abbreviated name it
   doesn't know how to write out, and Duomo (M1, M3), Porta Venezia (M1),
   Garibaldi FS (M2, M5) and Centrale FS (M2, M3) with those lines, in the
   right place. Open the finished run: its summary shows the count per line,
   the interchanges it joined and every station. If it fails because the
   City added or renamed stations, the reason is in the summary; the fix is
   usually one line in `NAMES` in the script.
3. It then compares the result with main: the stations with the newest
   `*_metro_stations_data.sql` (ignoring the comment at the top, which holds
   the date) and the map file. If nothing changed, the run ends green and
   its summary says **No changes, nothing pushed**: there's nothing to do.
4. If something changed, it pushed what changed
   (`supabase/migrations/<now>_metro_stations_data.sql` and/or the map file)
   to a new branch, `data/metro-stations`. Open a pull request from it
   (the summary has the link). Merging it adds or updates the stations (by
   name) and recomputes every job's nearest station: it changes the live
   database, so the usual rules apply. Then delete the branch; when there
   are changes, the workflow stops if `data/metro-stations` already exists.

The script also runs on any computer with Node 20 or newer:
`node scripts/fetch-metro-stations.mjs` writes the same file.

The same workflow also rebuilds the metro map drawn on every map,
`public/metro/milan-metro.geojson`, with `scripts/build-metro-map.mjs`: the
stations above plus the stop order of each route from dataset DS533 "ATM -
Composizione percorsi linee metropolitane" (also Comune di Milano, CC BY
4.0). Each line is drawn as straight segments between its stations. That
file is part of the website, not the database.

Until it has run once, the table is empty and no job shows a metro badge.
Adding or moving a station in the dashboard doesn't update existing jobs:
rerun the script instead.

## Areas

Set up by the migration with these approximate centres. Change names or
centres in Table Editor > `areas` (keep "Elsewhere in Milan" without a
centre). Jobs keep their area when it is renamed. A job that shows only its
area keeps the centre it had when it was saved.

| id | Area | Centre (lat, lng) |
| --- | --- | --- |
| 1 | Duomo / Centro | 45.4642, 9.1900 |
| 2 | Brera | 45.4720, 9.1868 |
| 3 | Porta Venezia | 45.4745, 9.2050 |
| 4 | Centrale / Loreto | 45.4850, 9.2050 |
| 5 | Porta Nuova / Garibaldi | 45.4818, 9.1870 |
| 6 | Isola | 45.4885, 9.1895 |
| 7 | Sempione / Arco della Pace | 45.4760, 9.1730 |
| 8 | CityLife | 45.4775, 9.1560 |
| 9 | Navigli | 45.4510, 9.1760 |
| 10 | Porta Genova / Tortona | 45.4520, 9.1680 |
| 11 | Porta Romana / Bocconi | 45.4505, 9.1960 |
| 12 | Città Studi | 45.4780, 9.2270 |
| 13 | Lambrate | 45.4840, 9.2380 |
| 14 | NoLo | 45.4960, 9.2160 |
| 15 | Bicocca | 45.5150, 9.2110 |
| 16 | Elsewhere in Milan | (none) |

## Universities

Student accounts are open to these student email domains, added by the
migrations (`20261107120000_initial_schema.sql` for Bocconi,
`20261119120000_milan_universities.sql` for the rest). Each domain was
checked against the university's own pages in November 2026:

| University | Student domain | Not listed (staff and others) |
| --- | --- | --- |
| Bocconi University | `studbocconi.it` | `unibocconi.it` |
| Politecnico di Milano | `mail.polimi.it` | `polimi.it` |
| University of Milan (La Statale) | `studenti.unimi.it` | `unimi.it` (staff, PhD students) |
| Università Cattolica del Sacro Cuore | `icatt.it` | `unicatt.it` |
| University of Milano-Bicocca | `campus.unimib.it` | `unimib.it` |
| IULM University | `studenti.iulm.it` | `iulm.it` |
| Humanitas University | `st.hunimed.eu` | `hunimed.eu` |
| Vita-Salute San Raffaele University | `studenti.unisr.it` | `unisr.it`, `docenti.unisr.it`, `hsr.it` |

Not added, because no official source confirmed the student domain: NABA
(a third-party page says `studenti.naba.it`) and IED Milano. Add them in
the Table Editor once the school or a student confirms the domain on an
official page. Cattolica's `icatt.it` covers all its campuses (Milan, Rome,
Brescia, Piacenza-Cremona), not only Milan.

The student login shows this list under "Which emails verify you as a
student?", and /welcome's "Which university?" offers the same universities
(plus "Other"), both read from the table, so a university added in the
dashboard shows up there at once. /admin lists the names students typed
under "Other", with counts: the ones to look up next. `security_check.sql` checks that
each student domain above makes a student and that the staff domains,
look-alikes and sub-domains don't: it fails if a staff domain is ever
listed.

## When someone deletes their account

Users delete their own account on `/account` ("Delete my account", which
calls `delete_my_account()`). The team can also delete a user in the
dashboard: Authentication → Users → the user → Delete. **Both do exactly the
same**: the login (`auth.users`) row is deleted and every rule below follows
from it automatically (foreign keys), so nothing depends on which way it was
done. `security_check.sql` proves it both ways.

| Table | What happens to the person's rows |
| --- | --- |
| `auth.users` and Supabase's own login tables (sessions, identities) | Deleted |
| `profiles` | Deleted, with the name, degree, graduation year and the Terms acceptance |
| `admins` | Deleted (if they were an admin) |
| `feedback` | Deleted (otherwise deleted 364 days after it was sent, see "Data retention") |
| `saved_jobs`, `saved_searches`, `company_follows` | Deleted |
| `job_clicks` (their apply clicks) | **Kept, anonymous:** `user_id` emptied, so each job's click count stays right without pointing to anyone |
| `job_reports` they filed | **Kept, anonymous:** `reporter_id` emptied, so a report about a bad job isn't lost |
| `companies` they own | Deleted, with its logos and everything below |
| → `jobs` of that company | Deleted |
| → `job_contacts` (how to apply) | Deleted |
| → `job_clicks`, `saved_jobs` on those jobs; `company_follows` of that company | Deleted (other students' clicks, saves and follows of that company go too) |
| → `job_reports` on those jobs | **Kept as evidence:** `job_id` emptied, with only the job's title and the company's name copied in (also when a single job is deleted) |
| `moderation_log` | **Kept:** decisions they made as an admin lose `admin_id`; decisions about their company or jobs lose `company_id` / `job_id` |
| `jobs.reviewed_by`, `job_reports.resolved_by` (admins only) | **Kept, emptied:** the review or resolution stays, without who did it |

Not covered by this: Supabase's auth audit log (logins, code requests),
which Supabase keeps itself (see `HANDOVER.md`, "Data retention: who does
what"), and any copy outside the database (backups, see `docs/BACKUPS.md`).

Fraud evidence: when a job or a company is deleted (by its owner, with the
account, or in the dashboard), the reports on it stay, with only the job
title and company name, until 730 days after they are resolved.

## Functions the website calls

| Function | Who can call it | What it does |
| --- | --- | --- |
| `reveal_job_contact(job_id)` | Logged-in students | Returns how to apply for a published job and records an apply click. Anyone else gets an error, and so does an example listing (nothing recorded). The job page calls it only when a student presses "Apply", and never on an example listing. At most 30 different jobs per student in 24 hours (migration `20261227150000`): over that it refuses with errcode 54000 and records nothing; a job already opened in the last 24 hours always opens again. |
| `set_job_contact(job_id, apply_url, apply_email)` | The job's owner | Sets how students apply. Two empty values remove it. For a published job it works only once the job is back in review (the site saves an edited job in that order), and a rejected job keeps the one it has (migration `20261227150000`). |
| `get_own_job_contact(job_id)` | The job's owner | Shows the owner what they set. |
| `admin_set_company_status(company_id, status)` | Admins | Approves or rejects a company, and logs it. |
| `admin_review_job(job_id, status, note)` | Admins | Sets a job's status and records the review (note, who, when) in the job and in `moderation_log`. A note is required to request changes or reject; publishing clears an old note. Unpublishing a job is this with `closed`. |
| `admin_resolve_report(report_id, note)` | Admins | Resolves an open report with a note, and logs it. |
| `admin_job_contact(job_id)` | Admins | How to apply for any job, to check it during review. |
| `admin_company_contact(company_id)` | Admins | A company's contact email and the email its owner logs in with. |
| `admin_set_job_status(job_id, status)` | Admins | The same without a note (so it can't request changes or reject). |
| `set_my_company_logo(logo)` | Company owners | Sends a logo (base64 WebP, at most 12 KB) for review, for the caller's own company; `null` cancels the one waiting. The live logo stays until it's approved. Counts in the daily limit. |
| `remove_my_company_logo()` | Company owners | Takes the caller's logo down (and any waiting), without review. Counts in the daily limit. |
| `my_company_logo()` | Company owners | The caller's own logos (base64), when the waiting one was sent and the reviewer's note on the last one not approved. |
| `admin_pending_logos()` | Admins | Every logo waiting for review, with the company's status and its live logo. |
| `admin_review_logo(company_id, approve, note)` | Admins | Approves the logo waiting (it goes live) or rejects it with a note (required). Logged. |
| `admin_set_company_logo(company_id, logo)` | Admins | Sets any company's live logo at once (it replaces one waiting), or removes it (`null`). Logged. |
| `my_job_stats()` | Company owners | Apply clicks on each of the caller's own jobs (how often students pressed "Apply"). Never other companies' numbers. |
| `my_saved_jobs()` | Logged-in users | The caller's saved jobs with title, company, whether each is still live (so a closed job can show "No longer available") and whether it's an example listing. Never anyone else's. |
| `get_company_contact_email(company_id)` | The company's owner, admins | The company's contact email. Everyone else gets nothing. |
| `delete_my_account()` | Logged-in users | Deletes the caller's own account (it takes no arguments, so it can't touch anyone else). The account page calls it after the user types DELETE. |
| `declare_student(university_id, other_university)` | Self-declared students, once | "Which university?" on /welcome: a listed university's id, or "Other" with its name (2 to 200 characters). Only for the caller's own account, only if they signed up with a non-university email, only once. |
| `admin_student_counts()`, `admin_other_universities()` | Admins | The "Students" section of /admin: students by verification method and university, and the names typed under "Other" with counts. Like `admin_stats()`, only students who entered their code count (migration `20261207120000`). |
| `admin_list_students(search, offset, limit)`, `admin_list_employers(search, offset, limit)` | Admins | The "Accounts" section of /admin, read only: student accounts (email, name, university, how they signed up, sign-up and last login) and company accounts (login email, company name and status, number of jobs and live jobs, sign-up and last login), newest first. The search matches email, name, university or company name (plain text, capitals ignored); at most 100 rows a call, each with the total number of matches. Students: every student account is listed, each with `entered_code` (false for a sign-up that never entered its code: /admin marks it "Didn't finish sign-up") and `counted`, how many of the matches entered their code, the number /admin shows (migration `20261207120000`). |
| `accept_terms(version)` | Logged-in users | Records that the caller accepted that version of the Terms, with the database's time. `/welcome` and the employer setup call it when "I'm 18 or older and I accept the Terms" is ticked. |
| `my_opened_jobs()` | Logged-in users | The jobs the caller pressed "Apply" on, with title, company and whether each is still live ("Jobs you opened" on /saved). |
| `my_company_follower_count()` | Company owners | How many students follow the caller's company: a number, never who. |
| `my_feedback()`, `my_reports()` | Logged-in users | The caller's own feedback and the reports they filed (without the admin's note or who resolved them), for "Download my data". |
| `extend_my_job(job_id)` | Company owners | "Extend by 60 days": a published job of the caller's own approved company, live or expired at most 14 days ago, is shown until 60 days from now, without a new review. Older expired jobs are refused ("Edit it and submit it again for review"). |
| `admin_stats()` | Admins | The numbers at the top of /admin, the same definitions as `supabase/queries/kpis.sql` (example listings left out; "students" counts only student accounts that entered their code, `auth.users.email_confirmed_at`, because a profile is created as soon as someone asks for a code). |
| `admin_analytics(days)` | Admins | Everything /admin/analytics shows for the last `days` days (1 to 180, days in UTC), as one JSON: visits and page views per day, page, referring site, country, device and browser (Cloudflare Web Analytics' daily counts, stored by the daily job, "Analytics" below), and, live from the tables, sign-ups, jobs published, apply clicks, saves, follows and saved searches, and per listing its views, apply clicks, students, saves and all-time clicks. Example listings and admin accounts are left out of the totals; examples are listed, marked. Read only. |
| `is_admin()`, `current_account_type()` | Logged-in users | Small helpers used by the access rules. |

"Download my data" on /account builds its file in the browser from these
functions and the user's own rows (profile, saved jobs and searches, follows,
apply clicks, feedback, reports; for a company account its company with its
logos, jobs, how to apply and click counts). Nothing new is stored.

## Data retention

`run_retention()` runs every day at 03:37 UTC through pg_cron (job
`gigome-retention`) and applies the periods set in `retention_settings` (Table
Editor, one row; each column a number of days, empty = keep forever). It
writes when it ran and what it did to `last_run_at` and `last_result` in the
same row.

**On** (Privacy Notice, section 9). Each runs a day before the
Notice's limit, so a nightly run is never late. Set by the migrations
(`20261111120000_data_protection.sql`, then
`20261111200000_keep_reports.sql` and
`20261120120000_feedback_moderation_retention.sql`), so the values are in
git:

- `incomplete_signups_days` = **29**: **unfinished sign-ups** are deleted,
  like "Delete my account". Unfinished means the account never completed
  /welcome: no Terms accepted and no name, or a self-declared student who
  never answered "Which university?" (even with a name and the Terms); no
  company, not an admin, and no login for 29 days (counted from the last
  login, or from sign-up if they never logged in). Accounts from before
  the Terms were asked for that have a name or a company are finished and
  stay. **Based on activity, never on verification:** a self-declared
  student who completed /welcome is kept exactly like one verified by a
  university email, however long since their last login; only the
  inactive-accounts rule below (24 months, by hand) applies to them, as to
  everyone. `security_check.sql` checks both.
- `ended_job_details_days` = **89**: listings closed, rejected or expired
  89 days ago lose what isn't needed any more: how to apply
  (`job_contacts`), students' saves, the description, the pay note, the
  free-text location and the exact pin (only the area stays). The listing
  row stays (title, company, type, dates, pay, area, status) for the
  employer's dashboard, the moderation log and the counts, with its apply
  clicks. **Listings with any report are left alone** (fraud evidence).
  Closing or rejecting time is `jobs.ended_at`; expiry is `expires_at`.
- `click_anonymize_days` = **179**: apply clicks older than this lose the
  student (`user_id` emptied for good) and their time is cut to the day.
  The rows stay, so the per-listing counts employers see don't change, and
  the KPIs (last 12 weeks) aren't affected.
- `resolved_reports_days` = **730**: reports resolved 24 months ago are
  deleted. Open reports are never deleted.
- `feedback_days` = **364**: feedback messages are deleted 364 days after
  they were sent (the Notice says 12 months).
- `moderation_log_days` = **729**: admin decisions in `moderation_log` are
  deleted 729 days after they were made (the Notice says 24 months). Only
  the decision goes; the company, job or report it was about stays.

**Off** (empty; older settings, kept for later):

- `ended_jobs_days` (at least 30): deletes ended jobs outright (their
  reports stay, with the job title and company name).
- `inactive_accounts_days` (at least 180): **inactive accounts**, not logged in for this
  long, deleted without warning (company accounts with their company and
  jobs). The Privacy Notice's 24 months with a warning is done by hand
  instead: see `HANDOVER.md`, "Data retention: who does what".
- Supabase's auth audit log (`auth.audit_log_entries`) is not touched by
  the nightly job: see `HANDOVER.md` section 7d for why and what to do.

- **Check the schedule:** SQL Editor → `select jobname, schedule, command
  from cron.job;` should show `gigome-retention`. If it doesn't: Database →
  Extensions → enable `pg_cron`, then run
  `select cron.schedule('gigome-retention', '37 3 * * *', 'select public.run_retention()');`
- **Check it runs:** `select last_run_at, last_result from
  public.retention_settings;` (`last_run_at` should be from today or
  yesterday), or `select * from cron.job_run_details order by start_time
  desc limit 5;`.
- **Run it by hand:** `select public.run_retention();` in the SQL Editor. It
  deletes for real.
- **Change a period:** edit the number in the Table Editor. Never shorter
  than the Privacy Notice says, and never set a period without the owner's
  go-ahead.

## Analytics

`/admin/analytics` shows the whole team how GigoMe is used (migration
`20261210190000_admin_analytics.sql`), so nobody needs a Cloudflare or
Supabase login to see the numbers.

**Where the numbers come from.** Visits are Cloudflare Web Analytics, which
already runs on every page (no cookies; in the Privacy Notice, section 6).
The database copies its daily counts once a day; GigoMe stores nothing about
single visits or visitors, only counts per day, and per page, referring
site, country, device and browser. Sign-ups, jobs, apply clicks, saves and
follows are read live from the tables when an admin opens the page.

| Table | What it holds | Who can read it |
| --- | --- | --- |
| `analytics_days` | One row per day (UTC): page views and visits from Web Analytics; requests, HTML pages, IP addresses, threats and bytes from Cloudflare's edge (bots included) | Nobody through the API: only `admin_analytics()` |
| `analytics_breakdown` | One row per day, kind (`page`, `referrer`, `country`, `device`, `browser`) and value, with page views and visits | Same |
| `analytics_fetches` | One row: the request waiting for Cloudflare, the last success and the last error (shown on the page) | Same |

**The daily job.** pg_cron job `gigome-analytics` runs
`analytics_daily_job()` every 5 minutes from 17:00 to 17:55 UTC (18:00 in
Milan in winter, 19:00 in summer). The first run asks Cloudflare's GraphQL
API for the days since the last stored day minus two (pg_net, so the
request goes out after the run ends), the next run stores the answer with
`analytics_store()`, and the rest do nothing ("up to date"). The first time
it fetches the last 30 days. Days without visits are stored as zeros, and
the last two days are fetched again every day, so today's partial count is
replaced. Older days can be Cloudflare's estimates from a sample (the page
says so). Neither function can be called through the API.

**Setting it up (once, by hand).** Until this is done the job records "Not
set up yet" and the page shows it; nothing else changes.

1. Cloudflare dashboard → My Profile → API Tokens
   (https://dash.cloudflare.com/profile/api-tokens) → Create Token → Custom
   token. Name it "GigoMe analytics (Supabase)". Permission: Analytics &
   Logs → Account Analytics → Read, for the GigoMe account. Nothing else.
   Zone Analytics: Read is optional (only for the "Everything Cloudflare
   served" box; without it the box says it isn't available and the visits
   are stored as usual); Cloudflare's December 2026 token page doesn't list
   it. Copy the token (it's shown once).
2. Supabase → SQL Editor, with the token and the two ids (Cloudflare shows
   both on the gigome.org Overview page, in the API box):

   ```sql
   select vault.create_secret('<the token>', 'cloudflare_analytics_token');
   select vault.create_secret('<account id>', 'cloudflare_account_id');
   select vault.create_secret('<zone id>', 'cloudflare_zone_id');
   ```

   The token lives only in Vault (encrypted), never in the repo.
3. Run `select public.analytics_daily_job();` (it says "asked Cloudflare"),
   wait a few seconds and run it again ("stored"). Open /admin/analytics.

- **Check the schedule:** `select jobname, schedule, command from cron.job;`
  should show `gigome-analytics`. If it doesn't: Database → Extensions →
  enable `pg_cron` and `pg_net`, then run
  `select cron.schedule('gigome-analytics', '*/5 17 * * *', 'select public.analytics_daily_job()');`
- **Check it runs:** `select * from public.analytics_fetches;` (the last
  success and the last error), or the top of /admin/analytics.
- **A new token** (the old one expired or leaked): roll it in Cloudflare,
  then `select vault.update_secret((select id from vault.secrets where name
  = 'cloudflare_analytics_token'), '<the new token>');`.
- **Web Analytics has to cover everyone.** In Cloudflare → Analytics & Logs
  → Web Analytics → gigome.org → Manage site, "Enable" (not "Enable,
  excluding visitor data in the EU"): the EU-excluding option leaves out
  almost every GigoMe visitor.

## Why it's safe

- Every table has row level security on, which means each row is checked
  against a rule before anyone sees or changes it.
- On top of that, the website's two roles (`anon` for logged-out visitors,
  `authenticated` for logged-in users) are given only the exact table and
  column permissions they need. `admins` and `job_contacts` get none at all.
- The functions that need extra power check who is calling them first, and
  can't be tricked into using someone else's tables (`search_path` is fixed).

## Snapshot of 6 December 2026

`20261206090000_snapshot_20261206.sql` copied every table in `public` into
the schema `snapshot_20261206` (`create table ... as select *`), before the
December 2026 changes. It only read the live tables. `auth.users` is not in
it. Nobody but the `postgres` role can reach it: no usage or grants for
`public`, `anon` or `authenticated`, RLS on every copy with no policies, and
it is never added to the API's exposed schemas (Project Settings > API). The
copies have no keys, triggers or foreign keys, so they never block a delete.

**Dropped** by `20261206230000_drop_snapshot_20261206.sql` (`drop schema
snapshot_20261206 cascade`), within the 7 days it was kept: deleted accounts
no longer live on in it. The restore steps below only work while it exists.

To restore one table, in the SQL Editor (here `jobs`; match on the table's
primary key):

```sql
begin;
-- 1. Compare first.
select (select count(*) from public.jobs) as live, (select count(*) from snapshot_20261206.jobs) as snapshot;
-- 2. The columns both have, without generated ones (pay_hourly).
select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position)
from information_schema.columns c
where c.table_schema = 'public' and c.table_name = 'jobs' and c.is_generated = 'NEVER'
  and exists (select 1 from information_schema.columns s
              where s.table_schema = 'snapshot_20261206' and s.table_name = 'jobs' and s.column_name = c.column_name);
-- 3. Put back the rows that are missing, with the list from step 2 in both places.
insert into public.jobs (<columns>)
select <columns> from snapshot_20261206.jobs s
where not exists (select 1 from public.jobs t where t.id = s.id);
-- 4. Check the numbers, then commit (or rollback).
commit;
```

Triggers run on the insert and may rewrite some values (for example
`terms_accepted_at` becomes now()). Restore parents before children
(`companies` before `jobs`, `jobs` before `job_contacts`). A row whose user
was deleted from `auth.users` can't come back.

## Checking it

After a migration is merged, open the Supabase **SQL Editor**, paste in all of
`supabase/checks/security_check.sql` and press Run. It creates test users,
companies and jobs, tries everything a logged-out visitor, a company user and
a student should and shouldn't be able to do, and then removes all of it. You
get one row per check; every row should say `passed = true`. If any says
`false`, don't build on top of it until it's fixed.

One exception in "Every SECURITY DEFINER function uses an empty search_path":
`public.rls_auto_enable()`. Supabase creates it for the "Enable automatic RLS"
setting, not one of our migrations; it runs only from the `ensure_rls` event
trigger, and its `search_path` is pinned to `pg_catalog`, which normal roles
can't write to. It is skipped only while its whole config is exactly
`search_path=pg_catalog`. The next row, "Supabase's rls_auto_enable keeps
search_path pinned to pg_catalog and anon and authenticated can't call it",
checks that, and that `20261107120100_revoke_rls_auto_enable.sql` still
holds. Local and CI databases don't have the function, and that row passes
there. Every other SECURITY DEFINER function needs an empty `search_path`.

## Common tasks

- **Add a university:** Table Editor → `universities` → insert a row with the
  name and its **student** email domains, for example `{studenti.naba.it}`
  (never a staff domain like `naba.it`, and check it on the school's own
  site first). Also add it to the table under "Universities". Anyone who
  already signed up with that domain becomes a verified student right away,
  unless they own a company. To check: Table Editor → `profiles`, filter by the new
  `university_id`.
- **Move someone back to a company account:** the database never does this on
  its own. Change their `profiles` row (`account_type` and `university_id`)
  in the Table Editor; the student fields (`student_verification`, the
  "Other" name) are emptied automatically. The other way (company to
  student) sets `student_verification` from their email the same way.
- **Make someone an admin:** find their user ID under Authentication → Users,
  then insert it into the `admins` table.
- **Approve a company, review a job, handle a report:** log in on the site
  with an admin account and open `/admin` (it isn't linked anywhere). Every
  decision there is recorded in `moderation_log`. Changing a status in the
  Table Editor works too, but isn't logged.
- **Change the structure:** write a new migration file and open a pull
  request. Update the security check if you add a table, rule or function.
- **See the numbers:** paste `supabase/queries/kpis.sql` into the SQL Editor
  (read-only).
- **Bot check on login:** Authentication > Attack Protection ("Bot and Abuse
  Protection" in some dashboard versions) > CAPTCHA, with
  Cloudflare Turnstile's secret key. See `HANDOVER.md` before changing it:
  turning it on before the site sends Turnstile tokens breaks every login.
