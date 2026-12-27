// /admin: moderation. Every call here is checked again by the database
// (is_admin() in the policies and functions), so a non-admin gets nothing.
import { labelMap, t } from './i18n.js';
import { supabase } from './supabase.js';

const JOB_COLUMNS =
  'id, title, description, job_type, location, remote, hours_per_week, pay, italian_level, start_date, expires_at, ' +
  'status, created_at, review_note, reviewed_at, area_id, latitude, longitude, show_exact_location, category, schedule, languages, ' +
  'frequency, pay_unit, pay_min, pay_max, pay_hourly, is_example, areas(name), ' +
  'companies(id, name, website, description, status, is_example, advertiser_type)';

// What reviewers check, in the same words /how-it-works and /safety promise
// students and employers (change them together). Display only for
// companies; the job review's five boxes (company + job) must all be ticked
// before Publish, as before. Functions, so they follow the language switch.
export const companyChecks = () => [t('admin.check.company')];
// A private poster has no website to compare: what they told us about
// themselves, and their name (HANDOVER.md, "Private posters").
export const privateChecks = () => [t('admin.check.private'), t('admin.check.privateName')];
export const jobChecks = () => [t('admin.check.role'), t('admin.check.payHours'), t('admin.check.upFront'), t('admin.check.lawful')];
// A childcare job gets one more line: nothing that identifies a child.
export const reviewChecklist = (job) => {
  const c = companyChecks()[0];
  const list = [t('admin.check.companyItem', { check: c.charAt(0).toLowerCase() + c.slice(1) }), ...jobChecks()];
  return job && job.category === 'childcare' ? [...list, t('admin.check.childcare')] : list;
};

export const LOG_ACTION_LABEL = labelMap('admin.log', [
  'company_approved',
  'company_rejected',
  'company_pending',
  'job_published',
  'job_changes_requested',
  'job_rejected',
  'job_closed',
  'job_draft',
  'job_pending',
  'report_resolved',
  'logo_approved',
  'logo_rejected',
  'logo_set',
  'logo_removed'
]);

// ---- Texts people wrote, as /admin shows them

// Characters nobody sees (control characters, zero-width ones) or that turn
// the text around them. Emoji keep the ones they are made of.
const HIDDEN = /\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}]?[\uFE0E\uFE0F]?(?:\u200D\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}]?[\uFE0E\uFE0F]?)*|[0-9#*]\uFE0F\u20E3|([\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}])\1*/gu;
// Letters written from right to left (Hebrew, Arabic and the like).
const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
// Texts with lines of their own: their line breaks and tabs are part of them.
const LONG_TEXTS = new Set(['description', 'details', 'message', 'note', 'review_note']);

function readable(text, long) {
  const out = (long ? text.replace(/\r\n?/g, '\n') : text).replace(HIDDEN, (match, char) => {
    if (!char || (long && (char === '\n' || char === '\t'))) return match;
    const code = 'U+' + char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
    const times = Array.from(match).length;
    return t('admin.hiddenChar', { code: times > 1 ? `${code} ×${times}` : code });
  });
  // U+2068 and U+2069 keep the order of the letters inside the text. Long
  // texts have a block of their own or a <bdi>, which does the same.
  return !long && RIGHT_TO_LEFT.test(out) ? `\u2068${out}\u2069` : out;
}

// A text, or a row or list from the database with every text in it, ready to
// show: "Bar[hidden character U+200B]ista". For the page only: what goes back
// to the database, into a link or is compared stays as it was read.
export function shown(value, field) {
  if (typeof value === 'string') return readable(value, LONG_TEXTS.has(field));
  if (Array.isArray(value)) return value.map((v) => shown(v, field));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shown(v, k)]));
  return value;
}

export async function checkIsAdmin() {
  const { data, error } = await supabase.rpc('is_admin');
  return !error && data === true;
}

async function namesFor(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return {};
  const { data, error } = await supabase.from('profiles').select('id, full_name, account_type').in('id', unique);
  if (error) throw error;
  return Object.fromEntries((data || []).map((p) => [p.id, p]));
}

const COMPANY_COLUMNS = 'id, name, website, description, status, created_at, advertiser_type';

async function withCompanyContact(company) {
  const r = await supabase.rpc('admin_company_contact', { p_company_id: company.id });
  if (r.error) throw r.error;
  const row = (r.data || [])[0] || {};
  return { ...company, contact_email: row.contact_email || '', login_email: row.login_email || '' };
}

export async function fetchPendingCompanies() {
  const { data, error } = await supabase.from('companies').select(COMPANY_COLUMNS).eq('status', 'pending').order('created_at', { ascending: true });
  if (error) throw error;
  return Promise.all((data || []).map(withCompanyContact));
}

async function withContact(job) {
  const r = await supabase.rpc('admin_job_contact', { p_job_id: job.id });
  if (r.error) throw r.error;
  const row = (r.data || [])[0] || {};
  return { ...job, apply_url: row.apply_url || '', apply_email: row.apply_email || '' };
}

export async function fetchPendingJobs() {
  const { data, error } = await supabase.from('jobs').select(JOB_COLUMNS).eq('status', 'pending').order('created_at', { ascending: true });
  if (error) throw error;
  return Promise.all((data || []).map(withContact));
}

// ---- Read again right before Publish and Approve
//
// Each function below reads what an item on the page shows once more and
// returns null when it is still the same: only then is the decision sent.
// Otherwise it returns the item as it is now, for the page to show instead.

// What an item looked like, to tell two versions apart.
export const versionOf = (...rows) => JSON.stringify(rows);

// The row with this id, asked for as the queue asks for it; if it isn't
// waiting for review any more, whatever became of it, or null.
async function rowNow(table, columns, id) {
  const ask = () => supabase.from(table).select(columns).eq('id', id);
  for (const query of [() => ask().eq('status', 'pending'), ask]) {
    const { data, error } = await query();
    if (error) throw error;
    const row = (data || []).find((r) => r.id === id);
    if (row) return row;
  }
  return null;
}

// A job with how to apply. gone: it no longer exists.
export async function changedJob(seen) {
  const row = await rowNow('jobs', JOB_COLUMNS, seen.id);
  const now = row ? await withContact(row) : { ...seen, gone: true };
  return versionOf(now) === versionOf(seen) ? null : now;
}

// A company with its emails and the logo waiting with it (undefined: none):
// { company, logos }, logos being every logo waiting for review (null when
// they can't be read, which stops an approval only if the item shows one).
export async function changedCompany(seen, seenLogo) {
  const [row, logos] = await Promise.all([
    rowNow('companies', COMPANY_COLUMNS, seen.id),
    fetchPendingLogos().catch((e) => {
      if (seenLogo) throw e;
      return null;
    })
  ]);
  const company = row ? await withCompanyContact(row) : { ...seen, gone: true };
  const logo = (logos || []).find((l) => l.company_id === seen.id);
  return versionOf(company, logoVersion(logo)) === versionOf(seen, logoVersion(seenLogo)) ? null : { company, logos };
}

// What to compare of a logo waiting for review: the pictures and the name.
export const logoVersion = (logo) => (logo ? [logo.name, logo.status, logo.logo, logo.logo_pending, Boolean(logo.gone)] : null);

// A logo on its own: every logo waiting for review now, with this one marked
// gone when it no longer is, or when its company isn't approved any more.
export async function changedLogo(seen) {
  const logos = await fetchPendingLogos();
  const now = logos.find((l) => l.company_id === seen.company_id);
  if (versionOf(logoVersion(now)) === versionOf(logoVersion(seen))) return null;
  return now && now.status === seen.status ? logos : [...logos.filter((l) => l !== now), { ...seen, gone: true }];
}

// Live jobs missing what the database now requires to submit or publish: an
// area (on-site jobs), a schedule or structured pay. They were published
// before those rules. Without an area they don't show on the map or in area
// searches; without a schedule they don't match the "When" filter; without
// structured pay they don't match "Minimum pay". Ask the employer to add them.
export async function fetchLiveJobsMissingInfo() {
  const { data, error } = await supabase
    .from('jobs')
    .select('id, title, created_at, remote, area_id, schedule, frequency, pay_unit, companies!inner(name, status)')
    .eq('status', 'published')
    .or('and(remote.eq.false,area_id.is.null),schedule.eq.{},pay_unit.is.null')
    .gt('expires_at', new Date().toISOString())
    .eq('companies.status', 'approved')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

// What the database still needs before it lets a job be published, in
// words: "no area", "no schedule", "no structured pay", "not saying how often".
// (Live jobs are listed above only for the first three: no live job had how
// often when it became required, 20261206210000_job_frequency_required.sql.)
export function missingInfo(job) {
  const out = [];
  if (!job.remote && job.area_id == null) out.push(t('admin.missing.area'));
  if (!job.schedule || !job.schedule.length) out.push(t('admin.missing.schedule'));
  if (!job.pay_unit) out.push(t('admin.missing.pay'));
  if (!job.frequency) out.push(t('admin.missing.frequency'));
  return out;
}

export async function fetchOpenReports() {
  const { data, error } = await supabase
    .from('job_reports')
    .select('id, reason, details, created_at, reporter_id, job_title, company_name, jobs(' + JOB_COLUMNS + ')')
    .eq('status', 'open')
    .order('created_at', { ascending: true });
  if (error) throw error;
  const names = await namesFor((data || []).map((r) => r.reporter_id));
  return Promise.all(
    (data || []).map(async (r) => ({ ...r, reporter: names[r.reporter_id] || null, jobs: r.jobs ? await withContact(r.jobs) : null }))
  );
}

export async function fetchRecentDecisions(limit = 30) {
  const { data, error } = await supabase
    .from('moderation_log')
    .select('id, created_at, admin_id, action, note, companies(name, is_example), jobs(title, is_example)')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  const names = await namesFor((data || []).map((r) => r.admin_id));
  return (data || []).map((r) => ({ ...r, admin: names[r.admin_id] || null }));
}

export async function setCompanyStatus(id, status) {
  const { error } = await supabase.rpc('admin_set_company_status', { p_company_id: id, p_status: status });
  if (error) throw error;
}

export async function reviewJob(id, status, note) {
  const { error } = await supabase.rpc('admin_review_job', { p_job_id: id, p_status: status, p_note: note || null });
  if (error) throw error;
}

export async function resolveReport(id, note) {
  const { error } = await supabase.rpc('admin_resolve_report', { p_report_id: id, p_note: note });
  if (error) throw error;
}

// The newest feedback messages: page and time only, never who sent them.
export const FEEDBACK_SHOWN = 50;
export async function fetchRecentFeedback() {
  const { data, error } = await supabase
    .from('feedback')
    .select('id, page, message, created_at')
    .order('created_at', { ascending: false })
    .limit(FEEDBACK_SHOWN);
  if (error) throw error;
  return data || [];
}

// Students by how their account was verified and by university, and the
// university names typed under "Other" with counts (admin_student_counts(),
// admin_other_universities()). Admins only; the database refuses anyone else.
export const VERIFICATION_LABELS = labelMap('admin.verification', ['university_email', 'self_declared']);
export async function fetchStudentBreakdown() {
  const [counts, others] = await Promise.all([
    supabase.rpc('admin_student_counts'),
    supabase.rpc('admin_other_universities')
  ]);
  if (counts.error) throw counts.error;
  if (others.error) throw others.error;
  // One row per university: { university, university_email, self_declared, total }.
  const byUni = new Map();
  for (const r of counts.data || []) {
    const key = r.university || '';
    const row = byUni.get(key) || { university: r.university, university_email: 0, self_declared: 0, total: 0 };
    row[r.verification] = (row[r.verification] || 0) + Number(r.students);
    row.total += Number(r.students);
    byUni.set(key, row);
  }
  const rows = [...byUni.values()].sort((a, b) => {
    const rank = (u) => (u === null ? 2 : u === 'Other' ? 1 : 0); // listed universities, Other, not answered
    return rank(a.university) - rank(b.university) || b.total - a.total || String(a.university).localeCompare(String(b.university));
  });
  const totals = rows.reduce((t, r) => ({
    university_email: t.university_email + r.university_email,
    self_declared: t.self_declared + r.self_declared,
    total: t.total + r.total
  }), { university_email: 0, self_declared: 0, total: 0 });
  return { rows, totals, others: (others.data || []).map((o) => ({ name: o.name, students: Number(o.students) })) };
}

// The numbers at the top of /admin (admin_stats(), the same definitions as
// supabase/queries/kpis.sql). Admins only; the database refuses anyone else.
export async function fetchStats() {
  const { data, error } = await supabase.rpc('admin_stats');
  if (error) throw error;
  return (data || [])[0] || null;
}

// /admin/analytics: everything the page shows, for the last `days` days
// (admin_analytics(): admins only). Visits are Cloudflare Web Analytics'
// daily counts, stored by the daily job; the rest is live.
export async function fetchAnalytics(days) {
  const { data, error } = await supabase.rpc('admin_analytics', { p_days: days });
  if (error) throw error;
  return data || null;
}

// The student and employer account lists (admin_list_students(),
// admin_list_employers()): read only, newest sign-ups first, searched and
// paged in the database. Admins only; the database refuses anyone else.
// A student row's entered_code is false for a sign-up that never entered its
// code: listed, but not counted (as admin_stats() counts).
export const ACCOUNTS_PAGE = 25;
async function accountPage(fn, search, page) {
  const { data, error } = await supabase.rpc(fn, {
    p_search: search.trim() || null,
    p_offset: page * ACCOUNTS_PAGE,
    p_limit: ACCOUNTS_PAGE
  });
  if (error) throw error;
  const rows = shown(data || []);
  // Students also carry `counted`: how many of the matches entered their
  // code (the others are listed as "Didn't finish sign-up" and not counted).
  return {
    rows,
    total: rows.length ? Number(rows[0].total) : null,
    counted: rows.length && rows[0].counted != null ? Number(rows[0].counted) : null
  };
}
export const fetchStudentAccounts = (search, page) => accountPage('admin_list_students', search, page);
export const fetchEmployerAccounts = (search, page) => accountPage('admin_list_employers', search, page);

// ---- Company logos (migration 20261201120000)

// Every logo waiting for review: { company_id, name, status, logo,
// logo_pending, pending_since } (base64), oldest first. A pending company's
// is reviewed with the company; the others in "Logos waiting for review".
export async function fetchPendingLogos() {
  const { data, error } = await supabase.rpc('admin_pending_logos');
  if (error) throw error;
  return data || [];
}

// Approve (it replaces the live logo) or reject with a note for the company.
export async function reviewLogo(companyId, approve, note) {
  const { error } = await supabase.rpc('admin_review_logo', { p_company_id: companyId, p_approve: approve, p_note: note || null });
  if (error) throw error;
}

// Sets a company's live logo at once (base64 WebP), or removes it (null).
export async function setCompanyLogo(companyId, base64) {
  const { error } = await supabase.rpc('admin_set_company_logo', { p_company_id: companyId, p_logo: base64 });
  if (error) throw error;
}

// Every company, for "Set a company's logo": real ones first, by name.
export async function fetchAllCompanies() {
  const { data, error } = await supabase.from('companies').select('id, name, status, is_example').order('is_example').order('name');
  if (error) throw error;
  return data || [];
}
