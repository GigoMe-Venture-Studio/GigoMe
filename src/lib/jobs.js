// The job board: reading live jobs and revealing how to apply.
import { safeHttpUrl } from './links.js';
import { supabase } from './supabase.js';
import { SCHEDULES } from './schedules.js';
import { labelMap, labelPairs, locale, t } from './i18n.js';
import { areaName } from './areas.js';
import { shortDateLabel } from './dates.js';

// Values allowed by the database (jobs.job_type, jobs.italian_level).
// GigoMe lists only paid part-time jobs and gigs: no internships (the
// database refuses new ones, migration 20261112180000_no_internships.sql).
// Labels: the translation files (jobType.*, italian.*, category.*, language.*, payUnit.*).
const JOB_TYPE_VALUES = ['gig', 'part_time', 'other'];
export const JOB_TYPES = labelPairs('jobType', JOB_TYPE_VALUES);
export const JOB_TYPE_LABEL = labelMap('jobType', JOB_TYPE_VALUES);
export const ITALIAN_LABEL = labelMap('italian', ['none', 'basic', 'fluent']);
export const MAX_HOURS_OPTIONS = [10, 15, 20, 25, 30];
// Values allowed by jobs.category.
const CATEGORY_VALUES = ['hospitality', 'retail', 'tutoring_education', 'office_admin', 'marketing_social', 'events', 'tech', 'childcare', 'pet_care', 'home_help', 'other'];
export const CATEGORIES = labelPairs('category', CATEGORY_VALUES);
export const CATEGORY_LABEL = labelMap('category', CATEGORY_VALUES);
// When a job happens (jobs.schedule) and what each value means: src/lib/schedules.js.
export { SCHEDULES, SCHEDULE_LABEL, SCHEDULE_HOURS, scheduleHoursLine, scheduleLabels, scheduleItems } from './schedules.js';
// Values allowed by jobs.languages (languages used at work; optional).
const LANGUAGE_VALUES = ['en', 'it', 'es', 'fr', 'de', 'zh', 'ar', 'other'];
export const LANGUAGES = labelPairs('language', LANGUAGE_VALUES);
export const LANGUAGE_LABEL = labelMap('language', LANGUAGE_VALUES);
// Values allowed by jobs.pay_unit. Every job is paid: nothing unpaid.
export const PAY_UNITS = labelPairs('payUnit', ['hour', 'month', 'project']);
export const PAY_UNIT_LABEL = labelMap('payUnit', ['hour', 'month', 'project']);
export const MAX_MIN_PAY = 30; // the "Minimum pay" slider goes from €0 to €30 an hour
// Values allowed by jobs.frequency: how often a job happens. Optional on
// drafts and on jobs that went live before it was asked; required to submit
// or publish (migration 20261206210000_job_frequency_required.sql).
// Labels: jobs.freq.* (also used by the student preferences).
const FREQUENCY_VALUES = ['one_off', 'recurring'];
export const FREQUENCIES = labelPairs('jobs.freq', FREQUENCY_VALUES);
export const FREQUENCY_LABEL = labelMap('jobs.freq', FREQUENCY_VALUES);
// In the order of the list, so labels always read the same way.
export const languageLabels = (job) => LANGUAGES.filter(([v]) => (job.languages || []).includes(v)).map(([, l]) => l);

// Columns every job list and page reads (jobs have column-level grants: list
// them, never select *).
const LIST_COLUMNS =
  'id, title, job_type, location, remote, hours_per_week, pay, pay_unit, pay_min, pay_max, pay_hourly, italian_level, created_at, ' +
  'category, published_at, expires_at, schedule, languages, frequency, start_date, is_example, ' +
  'area_id, latitude, longitude, show_exact_location, nearest_station_m, areas(name), metro_stations(name, lines)';

// A search keyword, reduced to letters, numbers, spaces, hyphens and
// apostrophes. Everything else is dropped, so the keyword can be placed
// safely inside PostgREST's or() filter below and can't change the query.
export function cleanKeyword(raw) {
  return String(raw || '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

// A comma-separated list in the URL, keeping only allowed values, in the
// list's order.
function readList(value, allowed) {
  const asked = String(value || '').split(',');
  return allowed.filter(([v]) => asked.includes(v)).map(([v]) => v);
}

// Filters live in the URL (?q=barista&area=3&type=part_time&remote=yes&italian=none&hours=20
// &when=weekends,weekday_evenings&lang=en,es&freq=one_off)
// so a filtered list can be shared. Unknown values are ignored. area is an
// areas.id (see src/lib/areas.js).
// The orders of the list (?sort=), besides "Recommended", the default (none).
export const SORTS = ['newest', 'pay'];
export function readFilters(params) {
  const area = Number(params.get('area'));
  const category = params.get('category');
  const type = params.get('type');
  const remote = params.get('remote');
  const italian = params.get('italian');
  const hours = Number(params.get('hours'));
  const minpay = Number(params.get('minpay'));
  const freq = params.get('freq');
  return {
    q: cleanKeyword(params.get('q')),
    area: Number.isInteger(area) && area >= 1 && area <= 32767 ? String(area) : '',
    category: CATEGORY_LABEL[category] ? category : '',
    type: JOB_TYPE_LABEL[type] ? type : '',
    remote: remote === 'yes' || remote === 'no' ? remote : '',
    italian: italian === 'none' || italian === 'basic' ? italian : '',
    hours: Number.isInteger(hours) && hours >= 1 && hours <= 40 ? String(hours) : '',
    when: readList(params.get('when'), SCHEDULES),
    lang: readList(params.get('lang'), LANGUAGES),
    freq: FREQUENCY_VALUES.includes(freq) ? freq : '',
    minpay: Number.isInteger(minpay) && minpay >= 1 && minpay <= MAX_MIN_PAY ? String(minpay) : '',
    // With a minimum pay, jobs without an hourly equivalent (paid per
    // project, pay not specified) are hidden unless asked for.
    // ("projects=yes" is the older name, from saved searches.)
    nohourly: (params.get('nohourly') === 'yes' || params.get('projects') === 'yes') && Number.isInteger(minpay) && minpay >= 1 ? 'yes' : '',
    // Not a filter: the order of the list. Nothing: "Recommended" (ranking.js);
    // "newest": newest first; "pay": highest pay first.
    sort: SORTS.includes(params.get('sort')) ? params.get('sort') : ''
  };
}
export function filtersToParams(filters) {
  const out = {};
  if (filters.q) out.q = filters.q;
  if (filters.area) out.area = filters.area;
  if (filters.category) out.category = filters.category;
  if (filters.type) out.type = filters.type;
  if (filters.remote) out.remote = filters.remote;
  if (filters.italian) out.italian = filters.italian;
  if (filters.hours) out.hours = filters.hours;
  // In the list's order, so the same choice always gives the same link.
  if (filters.when && filters.when.length) out.when = SCHEDULES.map(([v]) => v).filter((v) => filters.when.includes(v)).join(',');
  if (filters.lang && filters.lang.length) out.lang = LANGUAGES.map(([v]) => v).filter((v) => filters.lang.includes(v)).join(',');
  if (filters.freq) out.freq = filters.freq;
  if (filters.minpay) out.minpay = filters.minpay;
  if (filters.minpay && filters.nohourly) out.nohourly = 'yes';
  if (filters.sort) out.sort = filters.sort;
  return out;
}
export function hasFilters(filters) {
  return Boolean(
    filters.q || filters.area || filters.category || filters.type || filters.remote || filters.italian || filters.hours ||
      (filters.when && filters.when.length) || (filters.lang && filters.lang.length) || filters.freq || filters.minpay
  );
}

// The database already limits visitors and students to live jobs, but a
// company owner also sees its own drafts and admins see everything, so the
// public list asks for live jobs explicitly: published, not expired, from an
// approved company.
function liveJobs(columns, options) {
  return supabase
    .from('jobs')
    .select(columns, options)
    .eq('status', 'published')
    .gt('expires_at', new Date().toISOString())
    .eq('companies.status', 'approved');
}

// A job list that hasn't loaded after this long gives up, so the page shows
// its error and "Try again" instead of "Loading jobs…" for ever: a stalled
// connection (weak signal, a Wi-Fi login page) never fails on its own.
export const JOBS_TIMEOUT_MS = 15000;
function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController(); // Safari before 16
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

export async function fetchJobs(filters, { limit = 200, timeoutMs = JOBS_TIMEOUT_MS } = {}) {
  // The company's id lets each card ask for its logo (companyLogos.js): the
  // list itself carries no logos.
  let query = filtered(liveJobs(LIST_COLUMNS + ', companies!inner(id, name, status, is_example, advertiser_type)'), filters).abortSignal(timeoutSignal(timeoutMs));
  // Real listings always before example ones (false sorts first), whatever
  // the order below; asked of the database so a limit (the home page's 5)
  // takes real listings first. Pages that re-sort use realFirst().
  query = query.order('is_example', { ascending: true });
  // Highest pay: by the hourly equivalent; jobs without one (per project,
  // no structured pay) after the rest.
  if (filters.sort === 'pay') query = query.order('pay_hourly', { ascending: false, nullsFirst: false });
  // Newest first by when each job went live (published_at, set by the
  // database on first publication), not when its draft was started. A job
  // without one comes after, by when it was written (see postedAt()).
  // "Recommended" (/jobs without ?sort=) starts from this order too and is
  // worked out on the page from every job loaded here (recommended() in
  // src/lib/ranking.js); "Newest" is this order as it is.
  const { data, error } = await query
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

// Jobs that may get a pin: on site, with an exact location. An area-only job
// carries its area's centre as its point (the database puts it there), so it
// is never pinned as if that were its address.
export const exactlyPlaced = (jobs) =>
  jobs.filter((j) => !j.remote && j.show_exact_location && j.latitude != null && j.longitude != null);

// How many live jobs match a PostgREST logic tree (the value of or=, see
// newMatchesFilter() in src/lib/searchMatch.js), each job once. Only the
// number comes back (a HEAD request with count=exact), no rows.
export async function countLiveJobs(orFilter, { timeoutMs = JOBS_TIMEOUT_MS } = {}) {
  const { count, error } = await liveJobs('id, companies!inner(status)', { count: 'exact', head: true })
    .or(orFilter)
    .abortSignal(timeoutSignal(timeoutMs));
  if (error) throw error;
  return count || 0;
}

// The home page's map: live jobs with an exact location, real listings first,
// newest first. Asked only once the map is about to scroll into view.
export async function fetchMapJobs({ limit = 200, timeoutMs = JOBS_TIMEOUT_MS } = {}) {
  const { data, error } = await liveJobs(LIST_COLUMNS + ', companies!inner(name, status, is_example, advertiser_type)')
    .eq('remote', false)
    .eq('show_exact_location', true)
    .not('latitude', 'is', null)
    .not('longitude', 'is', null)
    .abortSignal(timeoutSignal(timeoutMs))
    .order('is_example', { ascending: true })
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return exactlyPlaced(data || []);
}

// What a minimum pay hides whatever the amount: live jobs matching the other
// filters that have no hourly equivalent. { total, project, unspecified }
// (only each job's pay unit is read).
export async function fetchHiddenByPay(filters) {
  const { data, error } = await filtered(liveJobs('pay_unit, companies!inner(status)'), { ...filters, minpay: '', nohourly: '' })
    .is('pay_hourly', null)
    .limit(1000);
  if (error) throw error;
  const rows = data || [];
  return {
    total: rows.length,
    project: rows.filter((r) => r.pay_unit === 'project').length,
    // Anything else shows as "Pay not listed" (payLabel()).
    unspecified: rows.filter((r) => r.pay_unit !== 'project').length
  };
}

// "paid per project or pay not specified": the kinds that are there.
export function hiddenKinds(h) {
  if (h.project && h.unspecified) return t('pay.hiddenBoth');
  if (h.project) return t('pay.hiddenProject');
  if (h.unspecified) return t('pay.hiddenUnspecified');
  return '';
}

function filtered(query, filters) {
  // Keyword: matches the title or the description, ignoring case.
  const q = cleanKeyword(filters.q);
  if (q) query = query.or(`title.ilike."*${q}*",description.ilike."*${q}*"`);
  if (filters.area) query = query.eq('area_id', Number(filters.area));
  if (filters.category) query = query.eq('category', filters.category);
  if (filters.companyId) query = query.eq('company_id', filters.companyId);
  if (filters.companyIds) query = query.in('company_id', filters.companyIds);
  // When: any chosen time, and flexible jobs always fit.
  if (filters.when && filters.when.length) query = query.overlaps('schedule', [...new Set([...filters.when, 'flexible'])]);
  if (filters.lang && filters.lang.length) query = query.overlaps('languages', filters.lang);
  // How often: jobs without a value don't match.
  if (filters.freq) query = query.eq('frequency', filters.freq);
  if (filters.ids) query = query.in('id', filters.ids);
  if (filters.type) query = query.eq('job_type', filters.type);
  if (filters.remote === 'yes') query = query.eq('remote', true);
  if (filters.remote === 'no') query = query.eq('remote', false);
  if (filters.italian === 'none') query = query.eq('italian_level', 'none');
  if (filters.italian === 'basic') query = query.in('italian_level', ['none', 'basic']);
  if (filters.hours) query = query.lte('hours_per_week', Number(filters.hours));
  // Minimum pay (€ an hour): the hourly equivalent, which only hourly and
  // monthly pay have; jobs without one only when asked for.
  if (filters.minpay) {
    query = filters.nohourly
      ? query.or(`pay_hourly.gte.${Number(filters.minpay)},pay_hourly.is.null`)
      : query.gte('pay_hourly', Number(filters.minpay));
  }
  return query;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One live job, or null when it doesn't exist or isn't live.
export async function fetchJob(id) {
  if (!UUID.test(id || '')) return null;
  // The job page also needs the station's position, for its small map.
  const columns = LIST_COLUMNS.replace('metro_stations(name, lines)', 'metro_stations(name, lines, latitude, longitude)');
  const { data, error } = await liveJobs(columns + ', description, companies!inner(id, name, website, description, status, is_example, advertiser_type)')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// Students only. Returns { url, email } (either may be null), or { error }.
// The database records an apply click every time this is called.
export async function revealContact(jobId) {
  const { data, error } = await supabase.rpc('reveal_job_contact', { p_job_id: jobId });
  if (error) {
    // Childcare jobs: students with a university email only (the database's message).
    if (error.code === '42501' && /^Childcare jobs/.test(error.message || '')) return { error: t('jobPage.childcareOnlyVerified') };
    if (error.code === '42501') return { error: t('apply.studentsOnly') };
    if (error.code === 'P0002') return { error: t('apply.gone') };
    // The daily limit on opening jobs (reveal_job_contact).
    if (error.code === '54000') return { error: t('apply.tooMany') };
    return { error: t('apply.loadFailed') };
  }
  const row = (data || [])[0] || {};
  // Only an http(s) link is ever opened (the database refuses anything else
  // too); the email is shown as text and linked only when it's plain.
  return { url: safeHttpUrl(row.apply_url), email: row.apply_email || null };
}

// The place as written by the employer, or else the area's name.
export function placeLabel(job) {
  const place = job.location || (job.areas && areaName(job.areas.name)) || '';
  if (job.remote) return place ? t('place.remoteOr', { place }) : t('place.remote');
  return place || t('place.notListed');
}
// "M1 Porta Venezia · 4 min walk" for an exact location within about 1 km of
// a station (walking about 80 m a minute), otherwise null.
export function metroLabel(job) {
  const s = job.metro_stations;
  const m = job.nearest_station_m;
  if (!job.show_exact_location || !s || m == null || m > 1000) return null;
  return t('place.metro', { lines: s.lines.join(' '), station: s.name, minutes: Math.max(1, Math.round(m / 80)) });
}

// Example listings (supabase/seed/examples.sql): made-up companies and jobs
// for testers, until the public launch. A small "Example" tag on every card,
// map card and page (ExampleTag.jsx; screen readers hear the whole label),
// never indexed, and Apply opens a demo instead of anything real. A job
// counts as an example when it or its company is one.
// The tag shows example.tag ("Example"); screen readers also hear the rest
// (example.jobRest: " listing, not a real job").
export const exampleJobLabel = () => t('example.tag') + t('example.jobRest');
export const exampleCompanyLabel = () => t('example.tag') + t('example.companyRest');
// A private person or family (companies.advertiser_type 'private', migration
// 20261207130000), not a business: a job (through its company) or a company.
// Their listings carry the "Private" tag (PrivateTag.jsx).
export const isPrivatePoster = (x) =>
  Boolean(x && (x.advertiser_type === 'private' || (x.companies && x.companies.advertiser_type === 'private')));
export const isExample = (job) => Boolean(job && (job.is_example || (job.companies && job.companies.is_example)));
// The made-up application link and email the Apply demo shows for an
// example job. Always under .example, a domain reserved so it can never
// belong to anyone (RFC 2606): nothing real could be reached even if copied.
export function demoContact(job) {
  const name = (job && job.companies && job.companies.name) || 'employer';
  const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'employer';
  return { url: `https://${slug}.example/jobs`, email: `jobs@${slug}.example` };
}
// Real listings first, then example ones, each group in the order it had.
// For every list sorted on the page (by distance, saved order, ...).
export const realFirst = (jobs) => [...jobs.filter((j) => !isExample(j)), ...jobs.filter(isExample)];

// Published in the last 3 days.
export function isNew(job) {
  const t = job.published_at ? new Date(job.published_at).getTime() : 0;
  return t > 0 && Date.now() - t < 3 * 86400000;
}

export function hoursLabel(job) {
  return t('job.hoursPerWeek', { hours: job.hours_per_week });
}
// "€11/h" for a map marker: the first amount in the pay text (with its "/h",
// "/day", "per month"...) when there is one, else the text, shortened.
export function shortPay(pay) {
  const s = String(pay || '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  const m = s.match(/(€\s?\d[\d.,]*(?:\s?(?:\/|per |a |an |al )\s?(?:h|hr|hour|ora|day|giorno|week|month|mese|shift|turno))?)/i);
  const out = m ? m[1].replace(/€\s/, '€').replace(/ per | a | an | al /i, '/') : s;
  return out.length > 12 ? out.slice(0, 11).trimEnd() + '…' : out;
}
// Amounts: "11", "11.50", "1,200" (Italian: "11", "11,50", "1200").
const euros = (n) => {
  const v = Number(n);
  return v.toLocaleString(locale(), { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
};
const range = (a, b) => (b != null && Number(b) !== Number(a) ? `${euros(a)}–${euros(b)}` : euros(a));
// Hours in a month at this many hours a week (52 weeks / 12 months).
export const monthlyHours = (hoursPerWeek) => (hoursPerWeek * 52) / 12;

// "€11–13/h", "€600/month (≈ €12/h)", "€500 per project". Jobs from
// before structured pay show their pay text, or "Pay not listed".
export function payLabel(job) {
  switch (job.pay_unit) {
    case 'hour':
      return t('pay.hour', { amount: range(job.pay_min, job.pay_max) });
    case 'month': {
      const h = Number(job.hours_per_week);
      const per = (x) => Math.round(Number(x) / monthlyHours(h));
      const amount = range(job.pay_min, job.pay_max);
      if (!(Number.isInteger(h) && h > 0)) return t('pay.month', { amount });
      const hourly = job.pay_max != null && per(job.pay_max) !== per(job.pay_min) ? `${per(job.pay_min)}–${per(job.pay_max)}` : String(per(job.pay_min));
      return t('pay.monthHourly', { amount, hourly });
    }
    case 'project':
      return t('pay.project', { amount: range(job.pay_min, job.pay_max) });
    default:
      return job.pay || t('pay.notListed');
  }
}
// The free-text pay is a note ("+ tips") once the pay is structured.
export const payNote = (job) => (job.pay_unit && job.pay ? job.pay : null);
// Short, for a map marker: "€11–13/h", "€600+/mo", "€500/proj".
export function markerPay(job) {
  const plus = job.pay_max != null && Number(job.pay_max) !== Number(job.pay_min) ? '+' : '';
  switch (job.pay_unit) {
    case 'hour':
      return t('pay.hour', { amount: range(job.pay_min, job.pay_max) });
    case 'month':
      return t('pay.markerMonth', { amount: euros(job.pay_min) + plus });
    case 'project':
      return t('pay.markerProject', { amount: euros(job.pay_min) + plus });
    default:
      return shortPay(job.pay);
  }
}
// When a job went live: its first publication, or when it was written for a
// job without one (and in the employer's preview, which isn't published).
export const postedAt = (job) => job.published_at || job.created_at;
export function postedLabel(iso) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return t('time.today');
  if (days === 1) return t('time.yesterday');
  return t('time.daysAgo', { count: days });
}
// start_date is a plain date (YYYY-MM-DD); read it as a local date.
export function dateLabel(isoDate) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  return longDate(new Date(y, m - 1, d));
}
// "Sat 13 Dec" / "sab 13 dic": a short date for tags (src/lib/dates.js, with
// the deadline labels: "Apply by Sat 20 Dec").
export { shortDateLabel };
export { deadline, deadlineInfo, deadlineLabel, lastListedDay, romeDay } from './dates.js';
// The "How often" tag: "One-off, Sat 13 Dec" (with its first day when it has
// one), "One-off" or "Recurring"; '' for a job without a value (no tag).
export function frequencyTag(job) {
  if (!job || !FREQUENCY_VALUES.includes(job.frequency)) return '';
  if (job.frequency === 'one_off' && job.start_date) {
    const day = shortDateLabel(job.start_date);
    if (day) return t('jobs.freq.oneOffOn', { date: day });
  }
  return FREQUENCY_LABEL[job.frequency];
}
// "3 December 2026" / "3 dicembre 2026".
export const longDate = (date) => new Date(date).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
// Company websites may be stored without https://. Only http(s) is linked.
export function websiteHref(site) {
  const s = String(site || '').trim();
  if (!s) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return safeHttpUrl(s);
  return safeHttpUrl('https://' + s.replace(/^\/+/, ''));
}
export function websiteText(site) {
  return String(site || '').trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

// One approved company for its public page (never its contact email), or null.
export async function fetchCompany(id) {
  if (!UUID.test(id || '')) return null;
  const { data, error } = await supabase
    .from('companies')
    .select('id, name, website, description, status, is_example, advertiser_type')
    .eq('id', id)
    .eq('status', 'approved')
    .maybeSingle();
  if (error) throw error;
  return data;
}

// "Open in Google Maps": a plain link, so nothing is sent to Google unless
// the person clicks it.
export function googleMapsHref(job) {
  return `https://www.google.com/maps/search/?api=1&query=${job.latitude},${job.longitude}`;
}
