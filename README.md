# GigoMe

**Part-time jobs and gigs for students in Milan.**

GigoMe is a job discovery platform for university students in Milan, from
any university, whether or not they speak Italian. Jobs that need no
Italian are a highlighted filter ("No Italian needed"), not the limit of
the platform. Students log in with any email (a university email verifies
them) and apply directly with the employer. It is a student-run project
built by the GigoMe Venture Studio team. Free for students. No
monetisation before the platform is useful.

**Website:** https://gigome.org

## The problem

Students in Milan often struggle to find flexible, student-friendly work
that fits around their studies. Opportunities are scattered across
informal channels: group chats, word of mouth and notice boards. For
international students it's harder still, since many jobs require
Italian and the ones that don't are hard to spot. At the same time,
small businesses that would happily hire a student have no simple way to
reach them.

## What GigoMe does

- **For students:** browse paid part-time jobs, gigs and tutoring,
  filtered by keyword, area, job type, schedule, how often (one-off or
  recurring), pay, hours and how much Italian is needed (including "No Italian needed"). No internships and
  no unpaid roles.
- **For employers:** businesses and private people (a family looking for a
  tutor or a babysitter, someone who needs a dog walker or a hand at home)
  list roles for free from their
  own dashboard; a person reviews every company and job first.
- **Direct contact:** students apply on the employer's site or by email.
  Contracts and pay are agreed directly between them, outside the platform.

## Principles

- **Student-first:** free, low-friction access and flexible opportunities
  that fit around university life.
- **Trust-based:** verified student status, reviewed employer profiles and
  transparent role information.
- **Simple:** focus on discovery and direct contact rather
  than complex integrations.
- **Useful first:** free for students. No monetisation before the platform
  is useful and widely used.

## Features

What exists today:

| Students | Employers | Platform |
| --- | --- | --- |
| Sign up with any email and a 6-digit code (a university email verifies you as a student), then log in with a password or a new code | Businesses sign up at `/employers` with a work email and a 6-digit code, then a password or a code, and set up the company | The team approves companies and reviews every job (publish, request changes, reject) |
| Listings from private people show a neutral "Private" tag next to the poster's name (cards, job pages, company pages) and a safety line above "How to apply"; nobody can follow a private poster | Private people and families (a parent looking for a tutor or a babysitter, someone who needs a hand at home) sign up at `/private` with any email (Gmail included) and land on the private profile form ("Who's posting?" already set, still changeable). They post under their first name and area, with no website or logo, and get a simpler job form that first asks "What do you need help with?" (tutoring, babysitting & childcare, pet care, help at home, help at a party or event, something else). Tutoring asks subject, level, lesson language, area or online, how often, when, hours, pay per hour, description and email for replies (the title is built for them); every other kind asks a short title, area, the languages the student should speak, how often, when, hours, pay per hour, description and email for replies. They get a simpler dashboard too | Private posters must say who they are and what they're looking for when they sign up (at least 30 characters); they are reviewed like businesses, marked "Private" in `/admin` with that text first, and not contacted by default (never asked for ID: HANDOVER.md, section 5); the database keeps only the area of their jobs |
| Browse live jobs by keyword, area, category, job type, remote, Italian level, hours and how often (one-off or recurring, with the date of a one-off on its tag), in "Recommended" order by default (newest first, spread out so one poster's batch doesn't fill the top: never more than 2 from the same poster in a row while others have jobs, and jobs ending within 3 days a little higher; "Newest" and "Highest pay" too), each with its deadline ("Apply by Sun 20 Dec", "Last day to apply"), as a list or on a map with the metro lines (search as the map moves, sort by distance from your location, which stays on your device); "New" and nearest-metro badges; a small map on each job page; public company pages | Company name, description and website shown on each job | A listed university email makes a verified student account; any other email on the student login makes a self-declared one, after "Which university?" |
| "Apply" on each job once logged in: opens the employer's application page or an email to them | Dashboard: company status, jobs with their status and reviewer notes, apply clicks on live jobs | Jobs disappear from the site when they expire or are closed |
| | Write jobs (drafts while the company is in review), with the area (required for on-site jobs) and an optional pin on the map (or the area only, for a private home), how often it happens (one-off, with its date, today or later, or recurring; required to submit), submit, edit, close, delete drafts | |
| Free, always | | Apply clicks are counted per job (never "applications": GigoMe doesn't see whether anyone applied) |
| Childcare jobs ("Babysitting & childcare") are open only to students who signed up with their university email: a self-declared student sees why instead of "Apply", and the database refuses them the contact too. Every childcare job page has a babysitting safety line | Businesses and private people can post in eleven categories, including babysitting & childcare, pet care and help at home | /admin's review of a childcare job has one more checklist line: no child's name, exact age, school, photo or health details |
| Send feedback from any page (logged-in users) | | Feedback is readable only by admins |
| Save jobs, save searches (with "N new since your last visit"), follow companies, and see the jobs you opened, all under "Saved jobs" and only for you; no emails | Follower count on the dashboard (never who) | |
| Filter by minimum pay (€/h, with monthly pay counted by its hourly equivalent) and sort by highest pay; filter by when the job happens and the languages used at work; share a job (the phone's share sheet, or "Copy link") | Preview a job exactly as students will see it before submitting | |
| Report a job (scam, illegal, misleading, discriminatory, other) | | `/admin`: review companies and jobs with a checklist, handle reports; every decision logged with who and when |
| Optional preferences on `/account` ("What you're looking for": area, category, when, how often, Italian, minimum pay, languages, each with "No preference") with how complete the profile is; logged-in students then get "For you" (up to 3 matching jobs, newest first but spread out) on the home page and "Match my preferences" on `/jobs`. Only for them: employers never see it | | |
| Edit your profile, download your data (a JSON file) and delete your account on `/account` | "Listed until 20 December 2026", "Expires in N days" and "Extend by 60 days" on the dashboard; download the company's data | Deleting an account removes the profile and feedback; apply clicks stay, anonymous |
| A `/partners` page: the organisations that help GigoMe reach students and employers, and how to become a partner | Business networks can become partners too (write to hello@gigome.org) | A partner is listed only once it is marked visible, after its written permission; logos are our own files |
| | | Security headers (a strict Content-Security-Policy), daily limits against abuse, links and emails checked by the database; our numbers at the top of `/admin`; a friendly error page; titles, descriptions and job data for search engines |


## Not built on purpose

- Student profiles visible to employers.
- Applying through GigoMe.
- Employer ratings or reviews.
- A personal work calendar, or tracking which jobs a student takes.

The first two would bring GigoMe under Italian job-intermediation rules, and
reviews need moderation we can't provide. A work calendar would mean tracking
what happens after a student applies, which GigoMe doesn't do: for privacy,
and because of the same no-intermediation design. Anyone who wants to add one of these
should check with the team's legal person first.

## Goal

Launch with **100+ registered students and 10+ registered companies by
18 December 2026**.

## Roadmap

| Dates | Phase | Focus |
| --- | --- | --- |
| 5-31 Oct | Research, first version, legal clearance | Validate student interest, choose the first employer segments, build the first usable version, close legal, privacy and verification questions. |
| 1-14 Nov | Test and marketing | Test with a small group of users, fix the main friction points, start student and employer acquisition. |
| 15 Nov-10 Dec | Scale and iterate | Grow both sides in parallel and keep improving the platform from real usage. |
| 11-18 Dec | Final push and launch | Close remaining issues, intensify outreach and deliver a stable platform. |

## Open questions

- **Access scope:** decided in November 2026: open to all university
  students in Milan, with jobs that need no Italian as a highlighted filter.
- **Student verification:** university email domains plus email
  verification, unless a stronger integration turns out to be needed.
- **Legal status:** confirm whether registration or other formal steps are
  required before launch.
- **Data and GDPR:** what data is collected, privacy notice, consent,
  retention, and controller and processor responsibilities.
- **External support:** a lawyer, university office, alumnus or trusted
  professional to validate legal and privacy choices.

## How the team works

- **Weekly studio session:** about two hours together each week to review
  progress, unblock decisions and build.
- **Individual work:** outside the session, contribute alone or in small
  groups as availability allows. Team leads stay available for support.

Success means validated demand, a working product, real students, real
companies and a compliant way of operating.

## This repository

| Path | What it is |
| --- | --- |
| [`index.html`](index.html) | The page shell: `<head>` (title, link previews) and the `#root` element React mounts into. The fonts are self-hosted (`@fontsource-variable/schibsted-grotesk` for text, `@fontsource/poppins` for headings, buttons and pay, imported in `src/main.jsx`). |
| [`src/main.jsx`](src/main.jsx), [`src/App.jsx`](src/App.jsx) | React entry point and router: `/` (home), `/jobs`, `/jobs/:id`, `/companies/:id`, `/saved`, `/account`, `/employers`, `/private`, `/employers/setup`, `/dashboard` (and its job form), `/admin`, `/login`, `/welcome`, `/privacy`, `/terms`, `/how-it-works`, `/safety`, `/partners`, and a 404 page for any other path. `/about` redirects to the home page. |
| [`src/pages/`](src/pages) | `Home.jsx` (hero search, the newest jobs, the map, who can post, how it works), `Jobs.jsx` and `JobDetail.jsx` (the job board), `Company.jsx` (public company pages, with Follow), `Saved.jsx` (saved jobs, saved searches, followed companies, jobs you opened), `Login.jsx` (student login with a 6-digit email code), `Welcome.jsx` (first-time profile details), `Account.jsx` (edit your profile, delete your account), `Employers.jsx`, `EmployerSetup.jsx`, `Dashboard.jsx` and `JobEditor.jsx` (the employer side), `Admin.jsx` (moderation, admins only), `Privacy.jsx` and `Terms.jsx` (placeholders), `Partners.jsx` (the organisations that help GigoMe, and how to become one) and `NotFound.jsx`. |
| [`src/components/`](src/components) | Shared React parts: the site header and footer (every page), the feedback button and panel (every page), the page frame, the job card used on the home page and `/jobs`, the hero illustration (`HeroArt.jsx`), the numbered route of steps (`RouteSteps.jsx`), the configuration error message. |
| [`src/lib/`](src/lib) | `supabase.js` (the Supabase client), `auth.js` (login logic), `jobs.js` (job board queries), `links.js` (safe links, emails and redirects), `seo.js` (titles and search-engine data), `myData.js` ("Download my data"), `feedback.js` (sends feedback), `useSession.js`, `contact.js`, and more. |
| [`src/styles/`](src/styles) | `site.css` (tokens, base styles and shared components), `auth.css` (login, privacy and terms pages), `header.css` (the site header), `jobs.css` (the job board), `home.css` (the home page), `feedback.css` (the feedback button and panel), `account.css` (the account page), `employer.css` (the employer side) and `admin.css` (moderation and job reports). |
| [`public/`](public) | Copied into `dist/` as is. `_headers` holds the security headers and the cache rules: pages are always checked for a new version, hashed files in `/assets/` are cached for a year. `robots.txt` and `sitemap.xml` for search engines. Also the favicon (`favicon.ico` at 16, 32 and 48 px, and `favicon-192.png`), the Apple touch icon, the link preview image (`og-image.png`), `brand/`: the logo files (the original JPEGs and transparent PNGs), `home/`: the home page's three pictures, and `metro/milan-metro.geojson`: the metro lines and stations drawn on every map. |
| [`wrangler.jsonc`](wrangler.jsonc), [`vite.config.js`](vite.config.js) | Build and hosting config: Vite builds the site into `dist/`, Cloudflare Workers serves it as static assets. |
| [`worker/index.js`](worker/index.js) | A tiny Worker script for one job: a daily ping to Supabase so the free project never pauses. Pages don't run it. |
| [`scripts/fetch-metro-stations.mjs`](scripts/fetch-metro-stations.mjs), [`scripts/build-metro-map.mjs`](scripts/build-metro-map.mjs), [`.github/workflows/metro-stations.yml`](.github/workflows/metro-stations.yml) | Build the metro station data migration and the metro map file (`public/metro/milan-metro.geojson`) from the City of Milan's open data (datasets DS535 and DS533, CC BY 4.0). The workflow runs it on GitHub when started by hand from the Actions tab. See SUPABASE.md. |
| [`scripts/build-og-image.mjs`](scripts/build-og-image.mjs) | Rebuilds the link preview image (`public/og-image.png`) when the home page headline changes. |
| [`scripts/build-footer-logo.mjs`](scripts/build-footer-logo.mjs) | Rebuilds the footer's white logo (`public/brand/footer-wordmark.webp`) from `public/brand/logo-wordmark.png`. |
| [`scripts/check-packages.mjs`](scripts/check-packages.mjs) | Compares `package-lock.json` with `main` on every pull request: only packages from npm, with their hash, at least 7 days old. |
| [`scripts/backup.sh`](scripts/backup.sh), [`scripts/restore-test.sh`](scripts/restore-test.sh) | Make an encrypted backup of the database on a Mac, and test that it can be restored. See [`docs/BACKUPS.md`](docs/BACKUPS.md). |
| [`scripts/backup-auto.sh`](scripts/backup-auto.sh) | Sets up a Mac to make that backup every month by itself ([`docs/BACKUPS.md`](docs/BACKUPS.md)). The job it adds is [`scripts/backup-monthly.sh`](scripts/backup-monthly.sh). |
| [`supabase/queries/kpis.sql`](supabase/queries/kpis.sql) | The numbers (students, companies, live jobs, apply clicks per week) to paste into the Supabase SQL Editor. Read-only. |
| [`HANDOVER.md`](HANDOVER.md) | For the next CTO: the launch checklist, every account, how a change goes live, moderation, limits, backups, the domain. |
| [`tests/`](tests), [`.github/workflows/tests.yml`](.github/workflows/tests.yml) | The tests, run on every pull request without any keys: `unit/` (links and redirects), `db/` (every migration and the security check on a throwaway database) and `e2e/` (every page in a real browser with stand-ins for Supabase and the map, and the real security headers). |
| [`.github/dependabot.yml`](.github/dependabot.yml) | Weekly pull requests for dependency updates. |
| [`docs/legal/`](docs/legal) | Drafts of the privacy notice and the terms for the team's legal person. Not published. |
| [`supabase/migrations/`](supabase/migrations) | The database schema. Supabase applies new files here when they are merged into `main`. |
| [`supabase/checks/security_check.sql`](supabase/checks/security_check.sql) | Security check to paste into the Supabase SQL Editor after a migration. |
| [`.env.example`](.env.example) | The build variables: the two the Supabase client needs, and the optional Turnstile site key for the login form's bot check. |
| [`SUPABASE.md`](SUPABASE.md) | The database explained in plain English: tables, who can do what, common tasks. |
| [`CLAUDE.md`](CLAUDE.md) | Rules for AI coding assistants working in this repo. |

The site is a Vite + React app (JavaScript, React Router), hosted on
Cloudflare Workers (static assets) at https://gigome.org and built from the
`main` branch on GitHub. To work on it locally (Node 20.19 or newer):

```bash
npm install
```

```bash
npm run dev
```

`npm run dev` starts a local server with live reload. `npm run build` writes
the site to `dist/`; `npm run preview` or `npx wrangler dev` serves that
folder, the second exactly the way Cloudflare does. The site builds without
environment variables, but jobs and login only work when the two in
`.env.example` are set (copy it to `.env.local` for local work). Without them,
those pages show a clear error instead of crashing.

Everything on the site comes from the database: there is no sample data.
Businesses sign up at `/employers` and private people at `/private`, and
every company, private poster and job is reviewed on `/admin` before
students see it.
