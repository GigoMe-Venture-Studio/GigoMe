# Handover for the next CTO

Everything you need to keep GigoMe running. Read `README.md` (what GigoMe is),
`SUPABASE.md` (the database in plain English) and `CLAUDE.md` (the rules for
code changes) next. Anything marked **[fill in]** is something only the
current team knows: fill it in before you hand over again.

## Launch checklist

Everything that must be done before real users arrive. Tick each one; don't
skip any because "it worked in testing".

**Legal (the team's legal person)**
- [x] Privacy Notice v1.1 and Terms and Conditions v2.1 published on
      `/privacy` and `/terms`, word for word from `docs/legal/published/`
      (20 November 2026, approved by the legal person; everyone accepts
      v2.1 once). Updating them: CLAUDE.md, "`/privacy` and `/terms`".
- [x] The points where the texts and the app didn't match are settled
      (`docs/legal/v1.1-changes.md`, D1 to D10).
- [x] Retention periods for moderation decisions and feedback: 24 and 12
      months (decided by the owner, delegated by the legal person, D6),
      built (A5), Privacy Notice v1.2 (20 November 2026).
- [x] Who operates GigoMe: named in both texts.
- [ ] Privacy Notice v1.3 and Terms v2.2 (passwords, 25 November 2026)
      approved by the legal person, English and Italian
      (`docs/legal/v2.2-changes.md`). They are live from the merge, and
      everyone accepts v2.2 once.
- [ ] Privacy Notice v1.4 and Terms v2.3 (company logos, 2 December 2026)
      approved by the legal person (`docs/legal/v2.3-changes.md`). Live
      from the merge; acceptances of v2.2 still count (no fresh
      acceptance). The Italian of the new passages waits for the
      translator (`docs/i18n/review-legal-it.csv`).
- [ ] `privacy@gigome.org` (named in both texts) receives mail and someone
      reads it, like `hello@gigome.org`.
- [x] Retention in the database: unfinished sign-ups 29 days, ended
      listings' details 89 days, apply clicks anonymous after 179 days,
      resolved reports deleted after 730 days, feedback after 364 days,
      moderation decisions after 729 days, applied daily (SUPABASE.md,
      "Data retention").
- [x] Emil owns every manual retention task in section 7d (24-month
      inactivity, security logs, email).
- [ ] Emil has switched off writing the auth audit log to the database and
      emptied `auth.audit_log_entries` once (section 7d).

**Accounts and settings**
- [ ] Every **[fill in]** in this file is filled in.
- [ ] At least two people have admin rights (`admins` table) and can open
      `/admin`.
- [ ] Cloudflare build variables set for **both** production and preview
      (section 2).
- [x] Turnstile: site key in Cloudflare's build variables first, a new
      deploy, then the secret key in Supabase's CAPTCHA setting. Log in once
      as a student and once as an employer afterwards. Confirmed on 20 November
      2026 (widget "GigoMe login", Supabase CAPTCHA protection enabled).
      Preview logins fail unless the preview builds also have
      `VITE_TURNSTILE_SITE_KEY` and the preview's hostname is listed on the
      widget (section 2).
- [ ] Supabase Auth: Site URL `https://gigome.org`; email templates show the
      6-digit code (no links); rate limits below Brevo's 300 emails a day
      (section 7).
- [ ] Supabase Auth password settings as in section 6b (minimum length 10,
      "Password changed" email off, "Require current password" off).
- [ ] Brevo: SMTP key's creation date noted and a renewal reminder set
      (section 6); the gigome.org DNS records Brevo asked for (SPF, DKIM,
      DMARC) verified in Brevo.
- [ ] Domain auto-renew on, renewal date filled in (section 10).
- [ ] `hello@gigome.org` is read by someone, at least weekly.
- [ ] `universities` holds only student domains, no staff domains (the list is in
      SUPABASE.md, "Universities"; `security_check.sql` checks it).

**Data**
- [ ] Test users, companies and jobs made while building are deleted from
      the live database (Authentication > Users; Table Editor).
- [ ] The daily retention job runs: `select last_run_at, last_result from
      public.retention_settings;` shows today's or yesterday's date.
- [ ] A first manual backup is made and stored safely (section 9).
- [ ] The monthly backup is set up on one Mac and said "Done" (section 9).
- [ ] The last migration's security check ran on the live database with
      every row `passed = true` (section 3).

**On the live site, on a phone and a laptop**
- [ ] Open every page with the browser's console open (desktop: F12 >
      Console). No red "Content Security Policy" messages. If there are, the
      page loads something new that isn't in `public/_headers` yet.
- [ ] Student: log in with a real university email, search, open the map,
      "Use my location", save a job, press "Apply", report a job, send
      feedback, "Download my data", delete the account.
- [ ] Employer: sign up, create the company, an admin approves it, write a
      job, preview, submit, an admin publishes it, "Extend by 60 days",
      close it.
- [ ] Cookies: the browser's site settings for gigome.org show no cookies
      set by GigoMe (Cloudflare can add its own if bot protection features
      are on for the domain: list them in the privacy notice if so).
- [ ] The "Tests" check on GitHub is green on `main`.

## 1. Accounts

Every login lives in the team's **Bitwarden** vault, one item per account,
named as in the first column. Nobody keeps a password only in their head or
browser. Turn on two-factor login everywhere it's offered, and store the
recovery codes in the same Bitwarden item.

| Bitwarden item | What it's for | Notes |
| --- | --- | --- |
| Bitwarden (organisation) | The vault itself | Who can open it, and the emergency-access contact: **[fill in]** |
| GitHub: GigoMe-Venture-Studio | The code (`GigoMe-Venture-Studio/GigoMe`), pull requests | Organisation owners: **[fill in]**. Keep at least two. |
| Cloudflare | Hosting (Worker `gigome`, built from `main`), the daily Supabase ping, Turnstile (bot check on login) | Whether DNS for gigome.org is also here: **[fill in]** |
| Supabase | Database, logins, the GitHub integration that applies migrations | One project, in Frankfurt (its name and ID are on the dashboard's project list). Free plan. |
| Brevo | Sends the login-code emails (SMTP), from `GigoMe <hello@gigome.org>` | The SMTP key is pasted only in Supabase (see section 6). Free plan. |
| Domain registrar for gigome.org | The domain | Registrar and renewal date: **[fill in]**. Turn on auto-renew. |
| Mailbox hello@gigome.org | The public contact address on the site | Where it's hosted and who reads it: **[fill in]** |

Never put a password, the Supabase secret / service_role key, the Brevo SMTP
key or the Turnstile secret key in the repo or in a chat. The only values the
website itself uses are public: the Supabase URL and publishable key, and the
Turnstile site key.

## 2. How a change goes live

1. Make a branch, change the code, open a pull request against `main`.
2. Cloudflare builds the branch (check "Workers Builds: gigome" on the pull
   request) and gives it a preview URL. "Supabase Preview" shows as skipped:
   that's normal.
3. Merge into `main` (a normal merge commit). Cloudflare builds `main` and
   deploys it to https://gigome.org within a few minutes.
4. If the pull request adds a file in `supabase/migrations/`, Supabase's
   GitHub integration runs it on the **live database** when it is merged.
   Never merge such a pull request without the owner's go-ahead, and never
   edit a migration that is already on `main`: add a new one.

Every pull request runs the tests on GitHub ("Tests": unit, database and
browser checks, with stand-ins for Supabase and the other services, so no
keys are needed). A red check means something broke: open it, find the
failed step and the line starting with `FAIL`. Don't merge a red pull
request. Dependabot opens dependency-update pull requests every Monday: one
for all minor and patch updates of npm packages, one for those of GitHub
Actions, and a separate one for each major update. Merge the grouped ones
when the tests are green; read a major update's release notes first (they
can break things), and after merging an Actions major, start the hand-run
"Metro stations" workflow once to check it still works. The workflows name
each action by its full commit, with the version in a comment; Dependabot
changes both, and `tests/unit/workflows.test.mjs` checks them. Cloudflare doesn't
always post a preview check on Dependabot's pull requests; the build of
`main` is what deploys, and a failed one leaves the live site as it was. To run the
tests on your own computer: `node --test tests/unit/*.test.mjs`,
`tests/e2e/run.sh` (needs Playwright's Chromium) and `tests/db/run-check.sh`
(needs a throwaway PostgreSQL 16; never point it at the real project).

New package versions wait 7 days: Dependabot proposes them only then, and on
every pull request the "unit" check (`scripts/check-packages.mjs`) compares
`package-lock.json` with `main` and fails unless each new or changed package
comes from registry.npmjs.org, has npm's integrity hash and is at least 7
days old. Dependabot's **security** updates don't wait, so that check is red
on them when the fix is newer than 7 days. Read the advisory: if it can
wait, run the check again once the 7 days are over. If it can't, add an entry
to `.github/package-allowlist.json` on the pull request's branch (package,
exact version, today's date and the reason; an example is at the top of the
script). It lets that one version skip the 7 days, nothing else. `.npmrc`
sets the same wait for `npm install` (npm 11.10 or later) and keeps packages
from running scripts of their own while they are installed.

The "unit" check also reads new migrations (`migration-guard.test.mjs`) and
fails on statements that need the owner's yes first, such as dropping a table
or a column, changing rows, or a grant to `anon`. After that yes, a line
`-- guard-ok: <reason>` directly above the statement lets that one through.
The migration of the "Metro stations" workflow adds and updates rows, so its
pull request needs that line above each of its two statements.

The security headers (Content-Security-Policy and others) are in
`public/_headers`. They list exactly which other sites a page may load from
or talk to. Adding a new service (a font, a widget, analytics) means adding
it there, to section 7b and to the privacy notice; otherwise the browser
blocks it.

Build settings live in Cloudflare: Workers & Pages > `gigome` > Settings >
Build. The build needs `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
and (once Turnstile is on) `VITE_TURNSTILE_SITE_KEY` as **build** variables.
Production and preview builds each have their own variables (one set per
trigger): set them on both, or previews show "Jobs can't be shown right now"
and a configuration error on the login pages.

Turnstile is on (confirmed on 20 November 2026): Supabase refuses every login
without a valid Turnstile token. A preview build can only log in if it has
`VITE_TURNSTILE_SITE_KEY` too **and** its hostname (the preview URL's host,
on workers.dev) is listed under Hostnames on the "GigoMe login" widget in
Cloudflare (Turnstile). Without both, a preview shows pages and jobs but
every code request fails. The same goes for `npm run dev` against the real
project: logins there need the site key and `localhost` on the widget.
Browser tests are unaffected (they mock Supabase and Turnstile).

## 3. The check-script habit

After every merge that touches `supabase/migrations/`:

1. Wait until Supabase has applied it (Supabase dashboard > Database >
   Migrations shows the new file).
2. Open the SQL Editor, paste **all** of `supabase/checks/security_check.sql`
   and press Run.
3. Every row must say `passed = true`, and the number of rows must match the
   count the pull request said. If anything is false, stop: don't build on
   top of it until it's fixed.

The script creates test users, companies and jobs, tries everything a
logged-out visitor, a student, a company and an admin should and shouldn't be
able to do, and then undoes all of it. It leaves nothing behind.

For numbers, paste `supabase/queries/kpis.sql` into the SQL Editor:
students, students per university, approved companies, companies with a live
job, live jobs, apply clicks per week and distinct students who clicked per
week. It only reads. Students count once they entered their code, there and
everywhere on /admin; sign-ups that never did are a separate line.

## 4. Everyday tasks

- **Add a university:** Supabase > Table Editor > `universities` > insert a
  row with its name and student email domains, e.g. `{unimi.it}`. Anyone who
  already signed up with that domain becomes a student at once, unless they
  own a company. Check: Table Editor > `profiles`, filter by the new
  `university_id`.
- **Make someone an admin:** find their user ID under Authentication > Users,
  insert it into the `admins` table.
  One person per admin account, never a shared one, with a long password that isn't used anywhere else.
- **Load or refresh the metro stations:** GitHub > Actions > Metro stations >
  Run workflow. If the summary says "No changes, nothing pushed", you're
  done; otherwise open a pull request from `data/metro-stations` (SUPABASE.md,
  "Metro stations", has the steps). Merging it changes the live database.
- **Rename an approved company:** only in the Table Editor (owners can't, by
  design). It isn't recorded in the moderation log, so add a note somewhere.
- **Ban an abusive user:** first act on what they posted (reject their
  company on `/admin` if they're an employer; resolve their reports). Then, in
  the SQL Editor (replace the email):

  ```sql
  update auth.users set banned_until = 'infinity' where email = 'person@example.com';
  delete from auth.sessions where user_id = (select id from auth.users where email = 'person@example.com');
  ```

  They can't log in again with that email, and their open sessions stop
  within an hour at most. Their account and data stay (deleting them instead
  would let them sign up again with the same email). To lift the ban, set
  `banned_until` to `null`. They can still sign up with another email:
  watch for the same names, websites or apply addresses. Write down who you
  banned and why (the moderation log doesn't record it).
- **Change a company's owner** (the person leaves the company): the new
  person logs in once at `/employers` with their work email, which creates
  their account. They must not own a company already (one per account).
  Find their user ID under Authentication > Users, the company's ID in Table
  Editor > `companies`, then in the SQL Editor:

  ```sql
  update public.companies set owner_id = '<new user id>' where id = '<company id>';
  ```

  The new owner sees the company and its jobs on their dashboard; ask them
  to update the contact email. The old owner's account is then a company
  account without a company: delete it if they ask. Note the change
  somewhere (it isn't in the moderation log).
- **Show a partner on `/partners`:** only after the partner's written
  permission. In `src/lib/partners.js`, fill in its entry (`name` as they
  write it, `url` with https:// or `''` if they have no website: then the
  row has no "Visit website" link, `logo`), put the logo file in
  `public/partners/` (from them, never linked from their site; it's shown
  as is, at most 64px tall), write its one line as
  `partners.<id>` in `src/i18n/en.json` and `it.json` (then `node
  scripts/i18n-review.mjs`), and set `visible: true`. The unit tests fail
  if the logo file or a line is missing, or if a website is given that
  isn't https. To take a partner down, set `visible: false`: nothing about
  it shows any more. The repository is public: don't add a partner's
  entry, name, line or logo, even hidden, until they have agreed to be
  named. Listed now: Filiera Agroalimentare.
- **List a company under a partner ("On GigoMe:"):** a partner's optional
  `members` in `src/lib/partners.js` is a list of GigoMe company ids. To
  add one, find the company in the Table Editor (`companies`, by name),
  copy its `id` (a UUID like `d8416e92-3502-4edc-97fa-7d079b954721`) and
  add it to the list, in the order you want them shown:

  ```js
  members: ['d8416e92-3502-4edc-97fa-7d079b954721', '<next company id>']
  ```

  Under the partner's row the page then shows "On GigoMe:" and each
  company's logo (or monogram) and name, linking to its company page. The
  name is read live with the public company query, so a rename shows by
  itself; nothing about the company is written into the repository but its
  id. Only approved companies show: a pending, rejected or deleted one (or
  one that can't be read) is left out without an error, and "On GigoMe:"
  disappears if none is left. A company with no live jobs is listed all the
  same; no job count is shown. To take one off, remove its id. Ask the
  company before listing it as a partner's member, like the partner
  itself. The unit tests fail if an entry isn't a company id or appears
  twice.
- **Give a partner a link in Italian (or English):** add `?hl=it` (or
  `?hl=en`) to any page's address: https://gigome.org/?hl=it,
  https://gigome.org/employers?hl=it, or `&hl=it` after an address that
  already has a `?`, e.g. https://gigome.org/jobs?italian=none&hl=it. The
  site opens in that language, remembers it like a press on EN | IT, and
  takes `hl` out of the address bar, so a link copied from there is plain.
  `it` and `en` work in any case (`IT` too). It doesn't tell you which partner sent
  anyone: it's a language setting, not a tracking code.
- **Reports of security problems** come to `hello@gigome.org` and to GitHub
  (the repository's Security tab > Advisories, with "Private vulnerability
  reporting" switched on in its settings). What we ask of people who report:
  `SECURITY.md`. The same contacts are in `public/.well-known/security.txt`,
  which expires on 1 December 2027: renew it every November (check the
  contacts, set "Updated" to today and "Expires" to about a year later). A
  unit test turns red 30 days before the date as a reminder.
- **Someone asks for their data or its deletion:** they can do both
  themselves on `/account` ("Download my data", "Delete my account"). If
  they can't log in, check it's really them (a reply from that email
  address), then do it for them: delete under Authentication > Users (and
  their `feedback` rows, see SUPABASE.md, "When someone deletes their
  account").

## 4b. The order of the job list, and deadlines

What to tell someone who asks why a job is where it is on `/jobs`.

**"Recommended" (the default).** GigoMe takes every live job that matches
the filters and:

1. starts from newest first (the same order as "Newest");
2. moves a job that stops being listed within the next 3 days up 3 places,
   once (it can't go above the first place);
3. spreads the list out: after each job, the next one is the first of the
   following 8 that is in a different category *and* from a different
   poster. If none of those 8 is different in both, the next job comes
   anyway. A job that has already been pushed 8 places down comes next
   whatever it is, so this step moves no job more than 8 places;
4. on top of that, never more than 2 jobs from the same poster in a row, as
   long as another poster still has a job in the list. Then the next job is
   the nearest one from another poster. This rule comes first: if one poster
   publishes a big batch (more than about 8 jobs at once), jobs from others
   are brought up from further down and the batch's last jobs move further
   down than 8 places.

Nothing is random and nothing depends on who is looking: the same jobs
always come out in the same order (two jobs published at the same moment
are put in a fixed order by their ID). Real listings always come before
example listings. Nobody can pay to move up, and GigoMe doesn't move jobs
by hand. The code is `src/lib/ranking.js`.

Why: newest first alone let one poster's batch (say, six tutoring jobs
posted together) fill the top, and the one events job ended up at the
bottom.

**"Newest"** (`?sort=newest`) is newest first, as before. **"Highest pay"**
(`?sort=pay`) is by the hourly equivalent. The home page's "Newest jobs" is
always newest first; "For you" (students with preferences) is newest first,
spread out as in steps 3 and 4. Saved searches and the number on "Saved jobs" go
by when a job was published, never by its place in the list.

**Deadlines.** Each job shows when it stops being listed: "Apply by Sun 20
Dec", "Apply by tomorrow" or "Last day to apply" on cards and job pages,
and "Listed until 20 December 2026" on the employer's dashboard. It is the
job's end date (the "Show until" date the employer chose, else 60 days from
when the job was saved; "Extend by 60 days" moves it), always as a day in Milan, whatever the time zone of
the phone or computer showing it. After that day the job disappears from
the site, as before.

## 5. Moderation (`/admin`)

Log in on the site with an admin account and open https://gigome.org/admin
(it isn't linked anywhere). Everyone else gets the 404 page. Every decision
made there is recorded with who and when ("Recent decisions" at the bottom,
the `moderation_log` table).

"Publish" and "Approve" read the job, company or logo once more before
anything is sent. If it's no longer what the page showed, you see "This
changed while you were reading it. Check it again." with the new version,
and nothing has been approved. "[hidden character U+200B]" in a text stands
for a character that normally can't be seen; the code says which one.

**Analytics** (https://gigome.org/admin/analytics, linked under the title):
visits, where they come from, sign-ups, apply clicks and views per listing,
for the last 7, 30 or 90 days, for every admin. Visits come from
Cloudflare Web Analytics and are copied into the database once a day around
18:00 Milan time; the rest is live. It needs a Cloudflare token in Supabase
Vault, set up once (SUPABASE.md, "Analytics"). If the page says the last
update failed, the token is the usual suspect: make a new one there.

- **Companies waiting:** compare the login email, contact email, website and
  description. A Gmail login with no website for a "company" is a reason to
  look harder. Approve or reject. If the company sent a logo, it's shown in
  the same card and is approved with the company unless you choose "Don't
  approve the logo" and write a note (the company sees it on its
  dashboard).
- **Logos waiting for review** (approved companies that sent a new logo):
  the live logo and the new one side by side. Check it's the company's own
  logo, not a photo of a person, and nothing offensive or misleading
  (someone else's brand, "verified"-style badges). Approve, or reject with a
  note; the live logo stays until you approve a new one. Owners can remove
  their logo without review (the company's initial shows again). Under it,
  **Set a company's logo**: for logos Partnerships collects during
  onboarding (get the company's permission to show it). It goes live at
  once, replaces any logo waiting, and is logged like the other decisions;
  "Remove logo" there takes a logo down (also for one that turns out to be
  a problem after approval).
- **Private posters** (marked "Private" next to the name, in the
  companies and jobs waiting): a private person or family, for example a
  parent looking for a tutor or a babysitter, or someone who needs a hand
  with a pet, at home or at a party. They post under a first name and area
  ("Giulia, Città Studi"), with no website or logo, in one of six kinds of
  help (tutoring, babysitting & childcare, pet care, help at home, help at
  a party or event, something else), and only the area of Milan (the
  database drops any address or
  pin). Before approving, check: the name is a first name and an area, not
  a full name or a business (a business that picked "private" should be
  rejected and told to sign up as a business, or moved by hand: change
  `advertiser_type` in the Table Editor); the login and contact emails look
  like the same real person; the description names no child, age, school
  or address. For their jobs, also check the description for a child's
  name, age or school, a street address or a phone number, and that the
  pay is a real amount for that kind of work. Students see a "Private" tag and a
  safety line on these jobs; the Privacy Notice and Terms cover private
  advertisers in section 13.

  They usually sign up on https://gigome.org/private (any email, Gmail
  included), so there is no work email or website to compare. Instead, when
  they sign up they must write "Who you are and what you're looking for"
  (at least 30 characters), and that text is the first thing on their card
  in /admin. We don't write to them by default: /employers, the
  confirmation after the setup, their dashboard and /safety say a person
  reads what they told us and reviews their profile and every job, that we
  can't confirm who they are, and that we don't ask for ID. So, for every
  pending private poster:

  1. Read "Who they are and what they're looking for" and check it makes
     sense and matches their job (what they need help with, area, how
     often; for tutoring, the subject and level).
  2. Check the name is a first name and an area, and that nothing in the
     profile or the job names a child or mentions health.
  3. Check the job is in the right category and reads genuine: tutoring,
     babysitting & childcare, pet care, help at home, help at a party or
     event, or something else a student can do.
     **Childcare jobs:** the checklist has one more line, "No child's name,
     exact age, school, photo or health details." The description should
     say only roughly how old the children are ("two children,
     primary-school age"). Only students who signed up with their
     university email can apply to them (the database refuses everyone
     else), and the job page tells families' babysitters to meet the
     family first.
  4. Then approve in /admin. If anything looks off, reject with a note, or
     leave them pending and write to them from hello@gigome.org. No contact
     by default.
  5. Never ask for an ID card, a passport, a tax code or any other document.
     The pages promise "We don't ask for ID". If someone sends one anyway,
     delete it and tell them it wasn't needed. If you do write to someone,
     keep the exchange in the hello@gigome.org mailbox only; don't copy it
     into the database or a spreadsheet.
  Profiles from before this rule may have no description: their owner is
  asked for one the next time they save their profile. Nothing was filled
  in for them.
- **Jobs waiting:** tick the five checklist items honestly; Publish stays off
  until all five are ticked. Request changes or reject with a note: the
  employer sees it on their dashboard.
- **Live jobs missing an area, a schedule or structured pay:** published
  before those became required. They stay live, but don't show up in the
  map, "When" or "Minimum pay" searches. Ask the employer to edit the job
  (it goes back to review). Pending jobs missing any of them are flagged and
  can't be published.
- **How often (one-off or recurring):** required to submit or publish since
  December 2026. Jobs live before then have none and stay live (they aren't
  in the list above, which would hold every one of them); they don't match
  the "How often" filter, and their employers see "Add how often this job
  happens" on the dashboard. A job in review without it is flagged "No
  frequency" and can't be published: request changes.
- **Students:** how many signed up with a university email on the list
  (verified) and how many with another email and told us their university
  (not checked), per university, counting only students who entered their
  code (like the number at the top). In "Student accounts", people who
  asked for a code and never entered it are still listed, marked "Didn't
  finish sign-up", and not counted. Under it, the names typed under "Other",
  most common first: once a month, look up the student email domain of the
  top ones on the university's own site and add it (SUPABASE.md,
  "Universities"); those students then become verified automatically when
  their email has that domain. Self-declared students can do everything
  verified ones can: if a "student" account behaves like a spammer or an
  employer, treat it like any other report.
- **Open reports:** read the report and the job.
  - **Scam, or payment demanded from students** (registration fee, deposit,
    training paid by the student, documents up front): press **Reject the
    company**, not just "Unpublish the job". Rejecting the company hides all
    its jobs at once and stops it from submitting new ones. Then resolve the
    report with a note. A scammer can sign up again with another email: watch
    for the same names, websites or apply addresses.
  - **Something wrong with one job only:** "Unpublish the job" with a note
    the employer will see; they can fix it and resubmit (it goes through
    review again).
  - **Nothing wrong:** resolve the report with a note saying why.

## 6. Email (Brevo) and the key that expires

- Login codes are sent by Supabase Auth through Brevo's SMTP. The SMTP
  settings (host, login, key) are only in Supabase > Authentication > Emails >
  SMTP Settings. The sender is `GigoMe <hello@gigome.org>`, so replies reach
  the team's inbox.
- The email itself (subject, HTML and plain text) is in
  `docs/email/login-code.md`, with which templates it goes in (Supabase >
  Authentication > Emails > Templates: **Magic Link** and **Confirm
  signup**). To change it, edit that file, then paste it into both.
- **The Brevo SMTP key expires** after 90 days without use, and after 1 year
  at the most. When it expires, nobody can log in. Put a calendar reminder 11
  months after the key was created. To replace it: Brevo > SMTP & API > create
  a new SMTP key > paste it into Supabase's SMTP settings > log in on the site
  to check a code arrives > delete the old key in Brevo > update Bitwarden.
  Current key created on: **[fill in]**.
- Brevo's free plan sends at most 300 emails a day for the whole account.
  Each code login sends one email: signing up, "Email me a code instead"
  and "Forgot your password?". Logging in with a password sends none.
  Don't build anything that emails users in bulk.

## 6b. Passwords (Supabase settings)

The email code is needed once, at sign-up; then people log in with their
email and password (CLAUDE.md, "Passwords"). Supabase stores only a hash
of each password. GigoMe never sends a password reset link: "Forgot your
password?" is a code login followed by "Choose a new password". Setting a
password must never send an email. The site is built for these settings
(Supabase > Authentication):

| Setting | Where | Value | Why |
| --- | --- | --- | --- |
| Email provider | Sign In / Providers > Email | On (as now) | Password logins are part of it |
| Minimum password length | Sign In / Providers > Email | **10** | The site asks for 10; this makes the API refuse shorter ones too. Default 6 works, but is weaker |
| Password requirements | Sign In / Providers > Email | **No required characters** | The site asks for length only (NIST). A stricter setting works, but the site can only say "too weak" |
| Secure password change | Sign In / Providers > Email | **On** | Asks for a recent login (under 24 hours) to change a password. GigoMe only sets passwords right after a code login, so nobody gets an extra email; an older session is told to log in with a code first. GigoMe never calls Supabase's "reauthenticate", which would email a second code |
| Require current password when updating | Sign In / Providers > Email (newer dashboards) | **Off** | On, it would break "Forgot your password?": nobody who forgot it can type it |
| Prevent use of leaked passwords | Sign In / Providers > Email (Pro plan only) | On, if the plan has it | The site says so when Supabase refuses one |
| "Password changed" notification | Emails > Security notifications (or Notifications) | **Off** (Supabase's default) | On, every new password sends an email (Brevo's 300 a day) |
| "Reset password" template | Emails > Templates | Unused | GigoMe never asks Supabase for a reset email |
| CAPTCHA protection | Attack Protection | On (as now) | Covers the password login too: the site sends the Turnstile token with it |
| Rate limits | Rate Limits | As now | "Sign-ups and sign-ins" also limits password attempts per IP |

To check after a change: log in with a password on a phone; "Forgot your
password?" sends one code and nothing else; setting a new password sends no
email (Brevo > Transactional > Logs).

## 7. Limits

Numbers change: check each provider's pricing page once a term, and update
this section.

- **Supabase Auth rate limits** (Authentication > Rate Limits): how many
  emails are sent per hour, how many code checks per IP. Current values:
  **[fill in]**. They must stay below Brevo's 300 a day.
- **Turnstile** (bot check on the login form): free. Confirmed on
  20 November 2026. If it's ever turned off in Supabase, the form still works without
  it. To switch it off in an emergency (every login failing): Supabase >
  Authentication > Attack Protection > CAPTCHA protection off first; the
  site key can stay.
- **Daily limits against abuse** (the database): per user 20 feedback
  messages, 10 reports and 50 saves, searches and follows together a day;
  a student opens how to apply for at most 30 different jobs in 24 hours (a
  job already opened in that time opens again; `reveal_job_contact()`
  refuses the next one with errcode 54000, migration `20261227150000`);
  per company 10 jobs sent for review and 10 logo changes (sent, cancelled
  or removed) a day. A company can also have at most 100 jobs that were
  never published: the next one is refused until it deletes some drafts
  (migration `20261227190000`). See SUPABASE.md.
- **Supabase free plan:** a free project pauses after about a week without
  activity; the daily ping (below) prevents that. Also limited database size,
  monthly active users and egress: check the dashboard's Usage page.
- **Cloudflare Workers free plan:** static assets (every page and file of the
  site) are free and unlimited. Only requests that run the Worker script
  count against the daily request limit, and almost none do: the script only
  runs for the daily ping and for rare requests for files that don't exist.
- **The daily ping:** every day at 04:17 UTC the Worker reads one row from
  Supabase. It needs `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as runtime
  variables (Worker > Settings > Variables and Secrets). Check that it runs:
  Workers & Pages > `gigome` > Observability (or Logs): search for "Supabase
  ping" and look for "Supabase ping OK" once a day around 04:17 UTC. Workers
  Logs is switched on in `wrangler.jsonc` ("observability"). On the free plan
  logs are kept for **3 days** (200,000 log events a day; the Worker writes a
  handful), so check within 3 days of a run. A failed ping shows as an error
  there ("Supabase ping failed" or "skipped").

## 7b. Outside services a visitor's browser talks to

The privacy notice has to name these. Each one sees the visitor's IP address
and browser details when it is used.

| Service | When | What it gets |
| --- | --- | --- |
| Supabase (Frankfurt) | Every page with jobs, every login | Everything the site stores (see SUPABASE.md) |
| Cloudflare (hosting, Turnstile) | Every page; Turnstile on the login form | Page requests; Turnstile checks the browser to tell people from bots |
| Cloudflare Web Analytics (static.cloudflareinsights.com, cloudflareinsights.com) | Every page. **Active:** Cloudflare adds its beacon script to every page it serves to a browser (checked on the live site in November 2026). It's switched on in Cloudflare (Analytics & Logs > Web Analytics), not in this repo. Keep it on "Enable", not "Enable, excluding visitor data in the EU": /admin/analytics reads its numbers (SUPABASE.md, "Analytics") | Which pages are visited, how fast they load, the referring site, browser and country. No cookies or browser storage. If it's ever switched off, remove its two hosts from `public/_headers` and from the privacy notice |
| OpenFreeMap (tiles.openfreemap.org) | Only when a map is shown (`/jobs` map view, company pages, the job form) | Which map tiles are viewed, so roughly which part of Milan |
| OpenStreetMap Nominatim | Only when an employer presses "Find address" | The address typed in the job's Location field |
| Google Maps | Only when someone clicks "Open in Google Maps" on a job page (a plain link, opened without telling Google which page it came from) | The job's point (or its area's centre), as for any Google Maps visit |
| The browser's own location service | Only when someone presses "Use my location" on `/jobs` and allows it | Up to the browser (Chrome, Safari...): it may ask its maker's location service. GigoMe never receives or stores the position: it stays in the open tab, and the map then loads OpenFreeMap tiles around it, like any area someone looks at |

The font (Schibsted Grotesk) is served from gigome.org itself, so loading a
page no longer contacts Google. Keep it that way: anything new loaded from
another server belongs in this table, in the privacy notice and in
`public/_headers` (the Content-Security-Policy blocks everything that isn't
listed there).

Map data © OpenStreetMap contributors (ODbL), shown on every map. The metro
lines, stations, badges and walking distances come from the City of Milan's
open data: "Metro: Comune di Milano, CC BY 4.0", also shown on every map
(see SUPABASE.md, "Metro stations"). They're fetched by a GitHub Actions
workflow into our database and our own site
(`public/metro/milan-metro.geojson`), not by visitors' browsers. CC BY
needs that credit to stay visible: keep it if the map changes.

## 7c. What GigoMe stores about each student

**In the visitor's browser** (checked by `tests/e2e/launch.test.js` after a
login, a map and the Metro button). GigoMe sets **no cookies**.

| Where | Name | What | When | How long |
| --- | --- | --- | --- | --- |
| localStorage | `sb-<project>-auth-token` | The login session: access and refresh tokens, user ID and email | After logging in | Until "Log out", or the session expires |
| sessionStorage | `gigome.login.pending` (and `.employer`) | The email a code was just sent to, and when, and whether it was "Forgot your password?", so a reload doesn't lose it | Between "Email me a code instead" (or "Forgot your password?") and entering it | Until the code is used or the tab is closed |
| localStorage | `gigome-lang` | "en" or "it": the language chosen with the EN \| IT switch, or by a link ending in `?hl=it` / `?hl=en` | After pressing EN or IT, or opening such a link | Until changed, or the browser's site data is cleared |
| sessionStorage | `gigome.metro` | "off" when someone hides the metro lines on a map | After pressing "Metro" | Until the tab is closed |
| Turnstile's frame (challenges.cloudflare.com) | Cloudflare's own | Whatever Cloudflare's bot check keeps, inside its own frame, not readable by GigoMe | On the login forms, when Turnstile is on | Cloudflare's rules |

Everything else (filters, the map position) is in the page address or the
open page only. "Use my location" is never stored. "Download my data" builds
its file in the browser and stores nothing.

**In the database.** Also for the privacy notice. Everything is in Supabase
(Frankfurt), visible only to that student (and admins where noted), and
nothing is ever emailed. The automatic periods are in SUPABASE.md, "Data
retention"; the ones done by hand in section 7d. Supabase also keeps its own
technical logs (logins, API requests with IP addresses) for a short time on
the free plan.

| What | Kept until |
| --- | --- |
| Profile: email, university (or the name typed under "Other"), how a student was verified (university email or self-declared), name, degree level, graduation year | The account is deleted. An unfinished sign-up (never completed /welcome: no Terms and no name, or a self-declared student who never said which university; no company): 29 days after its last login. A finished account, verified or self-declared, stays until it is deleted or is an inactive account (24 months, below) |
| Terms acceptance: which version, when ("I'm 18 or older and I accept the Terms") | The account is deleted |
| Email language: "en" or "it", so the login code email comes in the language the site was used in (Supabase Auth's user metadata; set when the account is made, updated after login and when a logged-in user switches; in "Download my data") | The account is deleted |
| Saved jobs | Removed, the account is deleted, or 89 days after the job ended |
| Saved searches: a name, the filters, when last opened | Deleted, or the account is deleted |
| Preferences ("What you're looking for" on /account, optional): /jobs filters only (area, category, when, how often, Italian, minimum pay, languages), stored as one saved search marked `is_preferences`. Used only to show that student matching jobs first ("For you" on the home page, "Match my preferences" on /jobs); employers never see them. In "Download my data" | "Clear my preferences", or the account is deleted |
| Companies followed (the company sees only a count) | Unfollowed, the company is deleted, or the account is deleted |
| Apply clicks: which job and when "Apply" was pressed. The student sees their own as "Jobs you opened"; admins see all; employers see counts only | After 179 days, or when the account is deleted: kept without the user (anonymous), the day only |
| Job reports they filed (admins only) | Kept after the account is deleted, without the reporter, and after the job or company is deleted, with only the job title and company name. Deleted 730 days after the report was resolved |
| Feedback they sent (admins only) | 364 days after it was sent (the Notice says 12 months), or when the account is deleted |
| Login details kept by Supabase Auth: email, when the account was created, last login, and the password as a bcrypt hash only (nobody can read it back), and in the account's metadata the site's flag `has_password` (saved with the password; it only decides whether the site asks for one) | The account is deleted |
| For company accounts: the company (name, website, description, contact email, when the terms were accepted), its jobs, how to apply, apply-click counts, moderation notes | The account is deleted (moderation decisions stay in `moderation_log` without the job or company, until they're deleted 729 days after they were made; reports on its jobs stay with only the job title and company name). 89 days after a job is closed, rejected or expired: its contact, description, pay note, free-text location and pin (unless it was reported) |

"Share" on a job page hands the job's link to the phone's own share sheet
(the student picks the app) or copies it; GigoMe sees nothing. "Use my
location" is never stored (section 7b).

## 7d. Data retention: who does what

The Privacy Notice (section 9) promises retention periods. The database does
six of them by itself every night (SUPABASE.md, "Data retention"):
unfinished sign-ups (29 days), ended listings' details (89 days), apply
clicks made anonymous (179 days), resolved reports (730 days, 24 months),
feedback (364 days, 12 months) and moderation decisions (729 days, 24
months). Each runs a day before the Notice's limit, so a nightly run is
never late. Everything below is **done by hand by Emil**, who owns every
task in this section. Put each in the calendar and note the date each time
in the team's shared notes.

**Accounts inactive for 24 months** (with a warning first)
- **Who:** Emil.
- **When:** the first working day of every month.
- **How:** in the SQL Editor, list accounts with no login for 23 months
  (admins left out):
  ```sql
  select u.email, p.account_type, u.last_sign_in_at, u.created_at
  from auth.users u left join public.profiles p on p.id = u.id
  where coalesce(u.last_sign_in_at, u.created_at) < now() - interval '23 months'
    and not exists (select 1 from public.admins a where a.user_id = u.id)
  order by 3 nulls first;
  ```
- Write to each one **individually** from `privacy@gigome.org` (not
  through Brevo, which is for login codes): "Your GigoMe account will be
  deleted on <date, 30 days later> unless you log in." Note the date sent.
- The next month, delete the ones that still haven't logged in after their
  date: Authentication → Users → Delete (SUPABASE.md, "When someone
  deletes their account": same effect as "Delete my account"). A company
  account takes its company and jobs with it (reports on its jobs stay).
- Don't use `inactive_accounts_days` for this: it deletes without warning.

**Authentication and security logs** (normally 90 days)
- **Who:** Emil.
- **What is under our control:** Supabase's auth audit log (logins, code
  requests, with email and IP address), kept in the database table
  `auth.audit_log_entries` and, separately, in Supabase's own logs.
- **Once (recommended):** Supabase Dashboard → Authentication → the
  settings that list "Disable writing auth audit logs to project database"
  → switch it on. New entries then only go to Supabase's own logs, which
  Supabase keeps for a short time (about a day on the free plan, per
  Supabase's pricing page; check it when you switch it on) and which stay
  visible in the dashboard's Logs. Then, in the SQL Editor, delete what the
  table already holds:
  `delete from auth.audit_log_entries where created_at < now() - interval '90 days';`
  (or without the `where`, to empty it).
- **If you don't switch it off:** run that `delete` on the first working day
  of every month, with the inactivity task above.
- **Why this isn't in the nightly job:** `auth.audit_log_entries` belongs to
  Supabase's auth service, not to GigoMe. Since April 2025 Supabase
  restricts what the `postgres` role (the one our migrations and the
  nightly job run as) may do in the `auth` schema, and its documentation
  doesn't say whether deleting from that table is still allowed. A refused
  delete would make the whole nightly run fail (the other deletions
  included) without anyone noticing, and the table's layout can change with
  Supabase's updates. The dashboard switch is the supported way.
- Cloudflare Workers Logs: kept 3 days by our `wrangler.jsonc`. Nothing to do.
- **Not under our control:** Supabase's platform logs, Cloudflare's,
  Brevo's and Google's own logs. They follow those providers' terms.
  Re-check them once a year and note what you found.

**Support and privacy email** (normally 12 months after the request is closed)
- **Who:** Emil, who reads `hello@gigome.org` and `privacy@gigome.org`.
- **When:** every three months.
- **How:** in the mailbox those addresses forward to, search
  `older_than:12m`, check none of the threads is still open or part of a
  dispute, and delete them (then empty the bin).
- Brevo keeps a log of each login-code email (address, time, delivery).
  Check its retention in Brevo's settings once and note it here: **[fill in]**.

**Fraud and complaint records** (normally 24 months after resolution)
- Automatic: resolved reports are deleted 730 days after they were
  resolved. Open reports are never deleted. A report stays when its job or
  company is deleted, keeping only the job title and company name.
- **Who checks it:** Emil, once a year: no resolved report older than 24
  months in Table Editor → `job_reports`.

**Records of Terms acceptance** (up to 36 months after an account closes)
- Not kept: the acceptance is deleted with the account, as Privacy Notice
  v1.1 and v1.2 say (decided by the legal person: D2 in
  `docs/legal/v1.1-changes.md`).

**Backups:** any database dump also holds personal data; keep the newest
three, none older than three months (`docs/BACKUPS.md`). The monthly job
deletes its own old ones, but look in its folder now and then. Who: Emil.

## 8. Not built on purpose

These come up again and again. Don't add them without checking with the
team's legal person first.

- **Student profiles visible to employers** and **applying through GigoMe:**
  either would bring GigoMe under Italian job-intermediation rules.
  Applications happen directly with the employer, and GigoMe only counts
  "apply clicks" (presses of "Apply"), never "applications": it can't see
  whether anyone applied.
- **Employer ratings or reviews:** they need moderation the team can't
  provide.
- **A personal work calendar, or tracking which jobs a student takes:**
  GigoMe doesn't track what happens after a student presses "Apply"
  (privacy, and the same no-intermediation design as above: the student and
  the employer deal with each other directly).
- **Email to all users** (newsletters, alerts): Brevo's free plan allows 300
  emails a day, and those are needed for login codes.

## 8b. Planned, not built yet

- **Sign in with Google (later).** It removes the email step entirely: no
  code and no password for people who choose it, and no Brevo email. It
  needs a Google Cloud OAuth client (consent screen with the GigoMe name,
  logo and privacy link; redirect URL from Supabase), Supabase >
  Authentication > Sign In / Providers > Google with that client's ID and
  secret, `signInWithOAuth` on both logins (keeping one email, one role and
  `signup_as` for new students), `accounts.google.com` in the
  Content-Security-Policy and section 7b, another look at
  `detectSessionInUrl: false` in `src/lib/supabase.js`, and a Privacy Notice line naming
  Google as a sign-in provider (what it receives and sends back). Ask the
  legal person before building it.

## 9. Backups: only the ones we make

What would be lost, the options with cost and privacy, and the
recommendation for the test phase and for launch: `docs/BACKUPS.md`.

A one-off copy of every table, the schema `snapshot_20261206`, was taken
inside the database on 6 December 2026 (SUPABASE.md, "Snapshot of 6
December 2026"). It was not a backup (it lived in the same project) and
has been dropped.

The Supabase free plan makes **no backups**. If a bad migration, a mistaken
delete in the Table Editor or a problem at Supabase destroys data, it's gone:
every account, company and job. Paying for Supabase's Pro plan adds daily
backups; until then, a Mac makes one every month by itself, and you make one
by hand before a migration.

**Every month, by itself**

- `bash scripts/backup-auto.sh` sets it up once, on one person's Mac:
  every step is in `docs/BACKUPS.md`, "A backup every month, by itself". The
  encrypted files are in "GigoMe backups" in that person's home folder; it
  keeps the newest three.
- The database password is in that Mac's Keychain. The private key that opens
  the files is only in Bitwarden, in an entry called "GigoMe monthly backup,
  key of <date>".
- It shows a window when it made one and when it couldn't. If it isn't
  allowed to run any more, it can't say so: look in the folder once a month.
- **When the database password changes:** run the setup again on that Mac, or
  the monthly backup stops working.
- **When someone else takes over:**
  1. The new person gets the Bitwarden entries, and sets it up on their own
     Mac, with a new key.
  2. When theirs has said "Done", the previous person runs it with
     `--remove` on their Mac and deletes "GigoMe backups" there, also from
     Time Machine.
  3. Then the new person resets the database password in the Supabase
     dashboard, saves the new one in Bitwarden, and runs the setup once more
     with it. The website doesn't use this password.

**By hand**

- **When:** before merging any pull request with a migration, and once a
  month if no Mac does it by itself.
- **How:** `bash scripts/backup.sh`. It asks for a folder, the connection
  string (Connect > Session pooler; hidden), the database password (hidden)
  and a passphrase you made in Bitwarden, and writes one encrypted, dated
  file with everything, logins included. It only reads, never shows or saves
  the connection string, refuses a folder inside a git repository and always
  deletes the unencrypted files. What to install and every step, for someone
  who rarely uses the Terminal: `docs/BACKUPS.md`, "Make a backup".
- **Test one once a term:** `bash scripts/restore-test.sh` restores it into a
  second, empty Supabase project and compares the number of rows. It stops if
  that project has even one account. Delete that project afterwards
  (`docs/BACKUPS.md`, "Test a backup"). It opens the monthly files too, with
  the private key.
- **The same without the script:** Supabase's guide "Backup and Restore using
  the CLI": three times `supabase db dump --remote=<connection string>`
  (`--remote`, not `--db-url` as in older versions, since CLI 3.8.0 at the
  latest). The connection string then stays in the Terminal's history and
  the files aren't encrypted, so use the script when you can.
- **Without the CLI:** in the SQL Editor run `select * from public.<table>`
  for each table (`profiles`, `companies`, `jobs`, `job_contacts`,
  `job_clicks`, `saved_jobs`, `saved_searches`, `company_follows`,
  `feedback`, `job_reports`, `moderation_log`, `admins`, `universities`,
  `areas`, `retention_settings`) and download each result as CSV. Logins
  (`auth.users`) can't be restored from a CSV; people would simply log in
  again with their email, which recreates their account (but not their
  links to companies and saved jobs). Encrypt the files.
- **Where:** an encrypted place only the team can open (e.g. a Bitwarden
  attachment or an encrypted drive). Backups hold everyone's personal data:
  never in the repo, never in a shared folder, never on a laptop
  unencrypted. Keep the newest three, none older than three months.
- **If the live project is ever lost:** `docs/BACKUPS.md`, last section.

## 10. The domain

gigome.org must be renewed every year at the registrar (**[fill in]**). If it
lapses, the site stops working, login emails from `hello@gigome.org` stop
arriving (Brevo relies on the domain's DNS records), and anyone can buy the
name. Turn on auto-renew, check the payment card on file hasn't expired,
keep the registrar's contact email one the team reads, and put the renewal
date in a calendar a month ahead. Renewal date: **[fill in]**. Where the DNS
is managed: **[fill in]** (Cloudflare or the registrar); keep the records
Brevo asked for (SPF, DKIM, DMARC) when changing anything there.

## 11. Before you leave

- Every **[fill in]** above is filled in.
- Bitwarden access is handed over, and you are removed from GitHub,
  Cloudflare, Supabase and Brevo (or demoted) once the next person has
  logged in to each.
- With two people on the code: add the second one's GitHub username to every
  line of `.github/CODEOWNERS`, then in GitHub, Settings > Rules > Rulesets,
  create (or edit) the ruleset for `main` so that a pull request needs one
  approval, including a review from Code Owners. Not while there is only one
  person: nobody can approve their own pull request.
- The Brevo key's age is noted, and the reminder is in the next person's
  calendar.
