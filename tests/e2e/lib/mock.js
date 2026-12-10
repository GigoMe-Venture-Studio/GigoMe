// Mock Supabase for the new React site (same answers as the real API).
const SB = 'https://testproj.supabase.co';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();
const ID = (n) => '00000000-0000-4000-8000-0000000000' + String(n).padStart(2, '0');
const NEBBIA = { id: 'c0000000-0000-4000-8000-000000000001', name: 'Nebbia Coffee Bar', status: 'approved', website: 'nebbia-example.it', description: 'Specialty coffee bar.' };
const FINTRA = { id: 'c0000000-0000-4000-8000-000000000002', name: 'Fintra', status: 'approved', website: 'https://fintra.example/', description: null };
const JOBS = [
  { id: ID(1), title: 'Weekend barista', job_type: 'part_time', location: 'Porta Venezia', remote: false, hours_per_week: 12, pay: '€11/h', italian_level: 'none', start_date: '2026-12-01', created_at: ago(3), description: 'Serve coffee and learn latte art.', companies: NEBBIA, area_id: 3, latitude: 45.47612, longitude: 9.20734, show_exact_location: true },
  { id: ID(2), title: 'Finance assistant', job_type: 'other', location: 'Porta Romana', remote: true, hours_per_week: 20, pay: null, italian_level: 'basic', start_date: null, created_at: ago(6), description: 'Spreadsheets and reporting.', companies: FINTRA, area_id: 11, latitude: 45.4505, longitude: 9.196, show_exact_location: true },
  { id: ID(3), title: 'Event host', job_type: 'gig', location: null, remote: false, hours_per_week: 8, pay: '€90/day', italian_level: 'fluent', start_date: null, created_at: ago(2.5), description: 'Welcome guests at a gallery opening.', companies: NEBBIA },
  { id: ID(4), title: 'Remote researcher', job_type: 'other', location: null, remote: true, hours_per_week: 40, pay: '€500', italian_level: 'none', start_date: null, created_at: ago(12), description: 'Desk research on cafés.', companies: FINTRA },
  { id: ID(5), title: 'English tutor', job_type: 'part_time', location: 'Brera', remote: false, hours_per_week: 6, pay: '€15/h', italian_level: 'none', start_date: null, created_at: ago(4.5), description: 'Conversation classes.', companies: NEBBIA, area_id: 2, latitude: 45.4721, longitude: 9.1871, show_exact_location: true },
  { id: ID(6), title: 'Social media helper', job_type: 'gig', location: 'Isola', remote: true, hours_per_week: 10, pay: '€300', italian_level: 'none', start_date: null, created_at: ago(7), description: 'One week of posts for a BARISTA training brand.', companies: FINTRA, area_id: 6, latitude: 45.4885, longitude: 9.1895, show_exact_location: false }
];
const AREAS = [
  { id: 1, name: 'Duomo / Centro', latitude: 45.4642, longitude: 9.19, sort_order: 10 },
  { id: 2, name: 'Brera', latitude: 45.472, longitude: 9.1868, sort_order: 20 },
  { id: 3, name: 'Porta Venezia', latitude: 45.4745, longitude: 9.205, sort_order: 30 },
  { id: 6, name: 'Isola', latitude: 45.4885, longitude: 9.1895, sort_order: 60 },
  { id: 11, name: 'Porta Romana / Bocconi', latitude: 45.4505, longitude: 9.196, sort_order: 110 },
  { id: 16, name: 'Elsewhere in Milan', latitude: null, longitude: null, sort_order: 900 }
];
const EXTRA = {
  'Weekend barista': { category: 'hospitality', published_at: ago(0.5), nearest_station_m: 201, metro_stations: { name: 'Porta Venezia', lines: ['M1'], latitude: 45.474419, longitude: 9.205046 } },
  'Finance assistant': { category: 'office_admin', published_at: ago(5), nearest_station_m: 1400, metro_stations: { name: 'Lodi T.I.B.B.', lines: ['M3'], latitude: 45.446763, longitude: 9.210816 } },
  'Event host': { category: 'events', published_at: ago(2) },
  'Remote researcher': { category: 'other', published_at: ago(10) },
  'English tutor': { category: 'tutoring_education', published_at: ago(4), nearest_station_m: 350, metro_stations: { name: 'Lanza', lines: ['M2'], latitude: 45.472229, longitude: 9.182548 } },
  'Social media helper': { category: 'marketing_social', published_at: ago(6), nearest_station_m: 500, metro_stations: { name: 'Isola', lines: ['M5'], latitude: 45.487608, longitude: 9.191263 } }
};
const WHEN = {
  'Weekend barista': [['weekends'], ['en', 'it']],
  'Finance assistant': [['weekday_afternoons', 'weekday_mornings'], ['en']],
  'Event host': [['weekday_evenings'], []],
  'Remote researcher': [['flexible'], ['en', 'es']],
  'English tutor': [['weekday_evenings', 'weekends'], ['en']]
  // 'Social media helper': published before schedules existed (none)
};
const PAY = {
  'Weekend barista': ['hour', 11, null, '+ tips'],
  'Event host': ['project', 90, null, null],
  'Remote researcher': ['month', 500, null, null],
  'English tutor': ['hour', 15, 18, null],
  'Social media helper': ['project', 300, null, null]
  // 'Finance assistant': from before structured pay (none)
};
// How often (jobs.frequency): the others have none (written before it was asked).
const FREQ = { 'Event host': 'one_off', 'English tutor': 'recurring' };
const hourly = (j) => (j.pay_unit === 'hour' ? j.pay_min : j.pay_unit === 'month' ? Math.round((j.pay_min / (j.hours_per_week * 52 / 12)) * 100) / 100 : null);
for (const j of JOBS) { const pp = PAY[j.title]; if (pp) Object.assign(j, { pay_unit: pp[0], pay_min: pp[1], pay_max: pp[2], pay: pp[3] }); else Object.assign(j, { pay_unit: null, pay_min: null, pay_max: null }); j.pay_hourly = hourly(j); }
for (const j of JOBS) { Object.assign(j, { category: 'other', published_at: null, nearest_station_m: null, metro_stations: null }, EXTRA[j.title] || {}); j.company_id = j.companies.id; j.schedule = (WHEN[j.title] || [[]])[0]; j.languages = (WHEN[j.title] || [[], ['en', 'it']])[1]; }
for (const j of JOBS) j.frequency = FREQ[j.title] || null;
for (const j of JOBS) { j.is_example = false; j.area_id = j.area_id || null; j.latitude = j.latitude ?? null; j.longitude = j.longitude ?? null; if (j.show_exact_location === undefined) j.show_exact_location = true; const a = AREAS.find((x) => x.id === j.area_id); j.areas = a ? { name: a.name } : null; }
const CONTACT = { [ID(1)]: { apply_url: 'https://nebbia-example.it/jobs', apply_email: 'jobs@nebbia-example.it' } };
// Example listings (supabase/seed/examples.sql), only with { examples: true }:
// a made-up company without an owner and two of its jobs, one on the map.
const EXAMPLE_CO = { id: 'e0000000-0000-4000-8000-0000000000c1', name: 'Caffè Lumetto', status: 'approved', website: null, description: 'A small café and bistro near Porta Venezia.', is_example: true };
const EXAMPLE_JOBS = [
  { id: 'e0000000-0000-4000-8000-000000000001', title: 'Evening waiter or waitress', job_type: 'part_time', category: 'hospitality', location: null, remote: false, hours_per_week: 16, pay: null, pay_unit: 'hour', pay_min: 9.5, pay_max: null, pay_hourly: 9.5, italian_level: 'basic', start_date: null, created_at: ago(2), published_at: ago(1), description: "Example listing: this job isn't real. It's here so you can try GigoMe during our test.\n\nWhat you'll do:\n- Take orders and serve tables", schedule: ['weekday_evenings'], languages: ['en'], area_id: 1, areas: { name: 'Duomo / Centro' }, latitude: 45.4655, longitude: 9.1885, show_exact_location: true, nearest_station_m: 145, metro_stations: { name: 'Duomo', lines: ['M1', 'M3'], latitude: 45.464, longitude: 9.1895 } },
  { id: 'e0000000-0000-4000-8000-000000000002', title: 'Online homework helper', job_type: 'part_time', category: 'tutoring_education', location: null, remote: true, hours_per_week: 10, pay: null, pay_unit: 'hour', pay_min: 12, pay_max: null, pay_hourly: 12, italian_level: 'none', start_date: null, created_at: ago(21), published_at: ago(20), description: "Example listing: this job isn't real. It's here so you can try GigoMe during our test.\n\nWhat you'll do:\n- Take orders and serve tables", schedule: ['flexible'], languages: ['en'], area_id: null, areas: null, latitude: null, longitude: null, show_exact_location: true, nearest_station_m: null, metro_stations: null }
];
for (const j of EXAMPLE_JOBS) Object.assign(j, { is_example: true, companies: EXAMPLE_CO, company_id: EXAMPLE_CO.id, expires_at: new Date(Date.now() + 40 * 86400000).toISOString() });

// Sorts rows the way PostgREST does for ?order=col.desc.nullslast,col2.desc
// (desc puts nulls first unless nullslast; asc puts them last).
function sortByOrder(rows, order) {
  const keys = String(order || '').split(',').filter(Boolean).map((k) => {
    const [col, dir, nulls] = k.split('.');
    const desc = dir === 'desc';
    return { col, desc, nullsLast: nulls ? nulls === 'nullslast' : !desc };
  });
  if (!keys.length) return rows;
  return rows.slice().sort((a, b) => {
    for (const { col, desc, nullsLast } of keys) {
      const x = a[col], y = b[col];
      if (x == null && y == null) continue;
      if (x == null) return nullsLast ? 1 : -1;
      if (y == null) return nullsLast ? -1 : 1;
      const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
      if (c) return desc ? -c : c;
    }
    return 0;
  });
}

// A PostgREST logic tree, as the "Saved jobs" badge sends it (src/lib/
// searchMatch.js): or=(and(<cond>,...),...), conditions field.op.value with
// eq, gt, gte, lte, in, ov, is and ilike "*x*", values quoted, {a,b} or (a,b).
// Anything else is refused, as PostgREST would. Returns row => boolean.
function logicTree(text) {
  let i = 0;
  const peek = (str) => text.startsWith(str, i);
  const expect = (str) => { if (!peek(str)) throw new Error('logic tree: expected ' + str + ' at ' + i + ' in ' + text); i += str.length; };
  function value() {
    if (peek('"')) { const end = text.indexOf('"', i + 1); const v = text.slice(i + 1, end); i = end + 1; return v; }
    if (peek('{') || peek('(')) { const close = peek('{') ? '}' : ')'; const end = text.indexOf(close, i); const v = text.slice(i, end + 1); i = end + 1; return v; }
    const m = text.slice(i).match(/^[^,)]*/)[0]; i += m.length; return m;
  }
  function node() {
    for (const op of ['and', 'or']) {
      if (peek(op + '(')) { i += op.length; const kids = group(); return op === 'and' ? (r) => kids.every((k) => k(r)) : (r) => kids.some((k) => k(r)); }
    }
    const m = text.slice(i).match(/^(\w+)\.(eq|gt|gte|lte|in|ov|is|ilike)\./);
    if (!m) throw new Error('logic tree: unexpected condition at ' + i + ' in ' + text);
    i += m[0].length; const [, col, op] = m; const v = value();
    const list = (x) => x.slice(1, -1).split(',');
    const num = (x) => (/_at$/.test(col) ? new Date(x).getTime() : Number(x));
    if (op === 'eq') return (r) => String(r[col]) === v;
    if (op === 'gt') return (r) => r[col] != null && num(r[col]) > num(v);
    if (op === 'gte') return (r) => r[col] != null && num(r[col]) >= num(v);
    if (op === 'lte') return (r) => r[col] != null && num(r[col]) <= num(v);
    if (op === 'in') { if (!v.startsWith('(')) throw new Error('logic tree: in needs (a,b)'); return (r) => list(v).includes(String(r[col])); }
    if (op === 'ov') { if (!v.startsWith('{')) throw new Error('logic tree: ov needs {a,b}'); return (r) => (r[col] || []).some((x) => list(v).includes(x)); }
    if (op === 'is') { if (v !== 'null') throw new Error('logic tree: is ' + v); return (r) => r[col] == null; }
    const kw = v.match(/^\*(.*)\*$/); if (!kw) throw new Error('logic tree: ilike ' + v);
    return (r) => String(r[col] || '').toLowerCase().includes(kw[1].toLowerCase());
  }
  function group() {
    expect('('); const kids = [node()];
    while (peek(',')) { i++; kids.push(node()); }
    expect(')'); return kids;
  }
  const kids = group();
  if (i !== text.length) throw new Error('logic tree: left over ' + text.slice(i));
  return (r) => kids.some((k) => k(r));
}

function apply(url, rows) {
  const p = url.searchParams; let out = rows.slice();
  const f = (k, fn) => { for (const v of p.getAll(k)) out = out.filter((r) => fn(v, r)); };
  f('status', (v) => v === 'eq.published'); f('companies.status', (v, r) => v === 'eq.approved' && r.companies.status === 'approved');
  f('expires_at', (v) => v.startsWith('gt.'));
  f('id', (v, r) => (v.startsWith('in.') ? v.slice(4, -1).split(',').includes(r.id) : r.id === v.slice(3))); f('job_type', (v, r) => r.job_type === v.slice(3)); f('remote', (v, r) => String(r.remote) === v.slice(3));
  f('italian_level', (v, r) => (v.startsWith('in.') ? v.slice(4, -1).split(',').includes(r.italian_level) : r.italian_level === v.slice(3)));
  f('hours_per_week', (v, r) => r.hours_per_week <= Number(v.slice(4)));
  f('area_id', (v, r) => String(r.area_id) === v.slice(3));
  f('category', (v, r) => r.category === v.slice(3));
  f('frequency', (v, r) => { if (!v.startsWith('eq.')) throw new Error('unexpected frequency filter: ' + v); return r.frequency === v.slice(3); });
  f('company_id', (v, r) => (v.startsWith('in.') ? v.slice(4, -1).split(',').includes(r.company_id) : r.company_id === v.slice(3)));
  const ov = (v, list) => { if (!v.startsWith('ov.{')) throw new Error('unexpected array filter: ' + v); const want = v.slice(4, -1).split(','); return list.some((x) => want.includes(x)); };
  f('schedule', (v, r) => ov(v, r.schedule)); f('languages', (v, r) => ov(v, r.languages));
  f('pay_hourly', (v, r) => { if (v === 'is.null') return r.pay_hourly == null; if (!v.startsWith('gte.')) throw new Error('unexpected pay filter: ' + v); return r.pay_hourly != null && r.pay_hourly >= Number(v.slice(4)); });
  f('pay_unit', (v, r) => r.pay_unit === v.slice(3));
  f('show_exact_location', (v, r) => String(Boolean(r.show_exact_location)) === v.slice(3));
  for (const col of ['latitude', 'longitude']) f(col, (v, r) => { if (v !== 'not.is.null') throw new Error('unexpected ' + col + ' filter: ' + v); return r[col] != null; });
  for (const v of p.getAll('or')) {
    const pm = v.match(/^\(pay_hourly\.gte\.(\d+),pay_hourly\.is\.null\)$/);
    if (pm) { out = out.filter((r) => r.pay_hourly == null || r.pay_hourly >= Number(pm[1])); continue; }
    // or=(title.ilike."*kw*",description.ilike."*kw*")
    const m = v.match(/^\(title\.ilike\."\*(.*)\*",description\.ilike\."\*(.*)\*"\)$/);
    if (!m && v.startsWith('(and(')) { const keep = logicTree(v); out = out.filter(keep); continue; }
    if (!m) throw new Error('unexpected or filter: ' + v);
    const kw = m[1].toLowerCase();
    out = out.filter((r) => r.title.toLowerCase().includes(kw) || (r.description || '').toLowerCase().includes(kw));
  }
  out = sortByOrder(out, p.get('order'));
  if (p.get('limit')) out = out.slice(0, Number(p.get('limit')));
  return out;
}

async function mock(ctx, opts = {}) {
  // userMeta: the account's user metadata. has_password is the flag the site
  // saves with a password (src/lib/passwordRules.js); opts.hasPassword false:
  // an account that never set one (every account before the fix).
  const log = { rpc: [], jobs: [], otp: [], userMeta: { ...(opts.userLanguage ? { language: opts.userLanguage } : {}), ...(opts.hasPassword === false ? {} : { has_password: true }) } };
  const terms = opts.termsVersion === undefined ? '2.3' : opts.termsVersion;
  const profile = { full_name: opts.fullName === undefined ? 'Ana Rossi' : opts.fullName, degree_level: 'master', graduation_year: 2028, account_type: opts.accountType || 'student', student_verification: (opts.accountType || 'student') === 'student' ? opts.verification || 'university_email' : null, other_university: opts.otherUniversity || null, student_declared_at: opts.verification === 'self_declared' ? '2026-11-01T10:00:00Z' : null, terms_version: terms, terms_accepted_at: terms ? '2026-11-01T10:00:00Z' : null };
  await ctx.route(SB + '/**', async (r) => {
    const req = r.request(), url = new URL(req.url()), path = url.pathname, method = req.method();
    const j = (s, b) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
    if (path === '/rest/v1/jobs') {
      log.jobs.push(url.search);
      if (opts.jobsFail) return j(500, { message: 'boom' });
      // opts.logicTreeFail: as if the database didn't take the badge's combined question.
      if (opts.logicTreeFail && url.searchParams.getAll('or').some((v) => v.startsWith('(and('))) return j(400, { code: 'PGRST100', message: '"failed to parse logic tree"' });
      // opts.jobs: other real jobs instead of JOBS.
      let rows; try { rows = apply(url, opts.noJobs ? [] : (opts.jobs || JOBS).concat(opts.examples ? EXAMPLE_JOBS : [])); } catch (e) { log.badQuery = e.message; return j(400, { message: e.message }); }
      if (method === 'HEAD') { log.counts = (log.counts || []).concat(url.search); return r.fulfill({ status: 200, headers: { 'content-range': `*/${rows.length}`, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' }, body: '' }); }
      const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
      return j(200, single ? rows[0] || null : rows);
    }
    if (path === '/rest/v1/rpc/reveal_job_contact') { log.rpc.push(req.postDataJSON()); if (profile.account_type !== 'student') return j(403, { code: '42501', message: 'x' });
      if (EXAMPLE_JOBS.some((x) => x.id === req.postDataJSON().p_job_id)) return j(404, { code: 'P0002', message: 'This is an example listing, not a real job: there is nobody to apply to.' });
      // Childcare jobs: students with a university email only (reveal_job_contact, migration 20261210120000).
      const asked = (opts.jobs || JOBS).find((x) => x.id === req.postDataJSON().p_job_id);
      if (asked && asked.category === 'childcare' && profile.student_verification !== 'university_email') return j(403, { code: '42501', message: 'Childcare jobs are open only to students who signed up with their university email.' });
      const contact = { ...CONTACT, ...(opts.contacts || {}) }[req.postDataJSON().p_job_id];
      return j(200, contact ? [contact] : []); }
    // Approved logos (opts.logos: company id -> the logo as PostgREST sends
    // binary data, "\\x" and hex): what the job cards ask for, together.
    if (path === '/rest/v1/companies' && method === 'GET' && (url.searchParams.get('id') || '').startsWith('in.') && url.searchParams.get('logo') === 'not.is.null') {
      log.logoReads = (log.logoReads || []).concat(url.search);
      const ids = url.searchParams.get('id').slice(4, -1).split(',');
      return j(200, ids.filter((id) => (opts.logos || {})[id]).map((id) => ({ id, logo: opts.logos[id] })));
    }
    if (path === '/rest/v1/companies' && method === 'GET' && url.searchParams.get('status') === 'eq.approved' && url.searchParams.get('id')) {
      const id = url.searchParams.get('id').slice(3); const c = [NEBBIA, FINTRA, ...(opts.examples ? [EXAMPLE_CO] : []), ...(opts.companies || [])].find((x) => x.id === id && x.status === 'approved');
      const row = c ? { id: c.id, name: c.name, website: c.website, description: c.description, status: c.status, is_example: Boolean(c.is_example), advertiser_type: c.advertiser_type || 'business' } : null;
      const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
      log.companyReads = (log.companyReads || []).concat(url.searchParams.get('select'));
      return single ? (row ? j(200, row) : j(406, { code: 'PGRST116' })) : j(200, row ? [row] : []);
    }
    if (path === '/rest/v1/saved_jobs') {
      log.saved = log.saved || new Set(opts.saved || []); log.savedReq = log.savedReq || [];
      log.savedReq.push({ method, search: url.search, body: method === 'POST' ? req.postDataJSON() : null });
      if (profile.account_type !== 'student' && method === 'POST') return j(403, { code: '42501', message: 'new row violates row-level security policy for table "saved_jobs"' });
      if (opts.saveFail && method !== 'GET') return j(500, { message: 'boom' });
      if (opts.saveLimit && method === 'POST') return j(400, { code: '54000', message: 'Daily limit reached: you can save jobs or searches and follow companies up to 50 times a day. Try again tomorrow.' });
      if (method === 'GET') return j(200, [...log.saved].map((id) => ({ job_id: id })));
      if (method === 'POST') { const id = req.postDataJSON().job_id; if (log.saved.has(id)) return j(409, { code: '23505', message: 'duplicate' }); log.saved.add(id); return r.fulfill({ status: 201, body: '' }); }
      if (method === 'DELETE') { log.saved.delete(url.searchParams.get('job_id').slice(3)); return r.fulfill({ status: 204, body: '' }); }
    }
    if (path === '/rest/v1/rpc/my_saved_jobs') {
      log.saved = log.saved || new Set(opts.saved || []);
      // Saved ids that aren't live jobs: closed ones, an example if its id starts like the examples'.
      return j(200, [...log.saved].map((id) => { const jb = JOBS.concat(opts.examples ? EXAMPLE_JOBS : []).find((x) => x.id === id);
        if (jb) return { job_id: id, saved_at: ago(1), title: jb.title, company_name: jb.companies.name, live: true, is_example: Boolean(jb.is_example) };
        return id.startsWith('e0000000') ? { job_id: id, saved_at: ago(2), title: 'Christmas gift wrapping and shop help', company_name: 'Libreria Pennalunga', live: false, is_example: true }
          : { job_id: id, saved_at: ago(2), title: 'Closed cafe job', company_name: 'Old Cafe', live: false, is_example: false }; }));
    }
    // ---- saved searches, follows, opened jobs (students)
    if (path === '/rest/v1/saved_searches') {
      // The student's preferences: one row with is_preferences (opts.preferences
      // = its params; log.prefs, null once deleted). Requests for it
      // (is_preferences=eq.true, or a POST with it) go to log.prefReq, not
      // log.searchReq; it's in a GET only without an is_preferences filter.
      if (log.prefs === undefined) log.prefs = opts.preferences != null ? { id: 'pref1', name: 'Preferences', params: opts.preferences, is_preferences: true, created_at: ago(3), last_seen_at: ago(3) } : null;
      const isPrefs = url.searchParams.get('is_preferences');
      const pbody = method === 'POST' || method === 'PATCH' ? req.postDataJSON() : null;
      if (isPrefs === 'eq.true' || (method === 'POST' && pbody && pbody.is_preferences)) {
        log.prefReq = log.prefReq || []; log.prefReq.push({ method, search: url.search, body: pbody });
        const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
        if (opts.prefFail && (method === 'GET' || opts.prefFail === 'all')) return j(500, { message: 'boom' });
        if (method === 'GET') { const rows = log.prefs ? [{ id: log.prefs.id, params: log.prefs.params }] : []; return single ? (rows[0] ? j(200, rows[0]) : j(406, { code: 'PGRST116' })) : j(200, rows); }
        if (method === 'POST') {
          if (profile.account_type !== 'student') return j(403, { code: '42501', message: 'rls' });
          if (opts.saveLimit) return j(400, { code: '54000', message: 'Daily limit reached: you can save jobs or searches and follow companies up to 50 times a day. Try again tomorrow.' });
          if (log.prefs) return j(409, { code: '23505', message: 'duplicate key value violates unique constraint "saved_searches_one_preferences_idx"' });
          log.prefs = { id: 'pref' + ((log.prefReq || []).length + 1), name: pbody.name, params: pbody.params, is_preferences: true, created_at: new Date().toISOString(), last_seen_at: new Date().toISOString() };
          return single ? j(201, { id: log.prefs.id }) : j(201, [{ id: log.prefs.id }]);
        }
        if (method === 'PATCH') {
          const row = log.prefs; if (row && 'params' in pbody) row.params = pbody.params;
          // .select() after the update: the changed rows (none once deleted).
          if (/return=representation/.test(req.headers()['prefer'] || '')) return j(200, row ? [{ id: row.id }] : []);
          return r.fulfill({ status: 204, body: '' });
        }
        if (method === 'DELETE') { log.prefs = null; return r.fulfill({ status: 204, body: '' }); }
      }
      log.searches = log.searches || (opts.searches || []).map((x) => ({ ...x })); log.searchReq = log.searchReq || [];
      const body = pbody;
      log.searchReq.push({ method, search: url.search, body });
      if (method === 'GET') return j(200, isPrefs === 'eq.false' || !log.prefs ? log.searches : [...log.searches, { ...log.prefs }]);
      if (method === 'POST') { if (opts.searchFail) return j(400, { code: 'P0001', message: opts.searchFail }); log.searches.unshift({ id: 'ss' + (log.searches.length + 1), created_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), ...body }); return r.fulfill({ status: 201, body: '' }); }
      if (method === 'PATCH') { const id = url.searchParams.get('id').slice(3); const row = log.searches.find((x) => x.id === id); if (row) row.last_seen_at = new Date().toISOString(); return r.fulfill({ status: 204, body: '' }); }
      if (method === 'DELETE') { const id = url.searchParams.get('id').slice(3); log.searches = log.searches.filter((x) => x.id !== id); return r.fulfill({ status: 204, body: '' }); }
    }
    if (path === '/rest/v1/company_follows') {
      log.follows = log.follows || (opts.follows || []).map((x) => ({ ...x })); log.followReq = log.followReq || [];
      const body = method === 'POST' ? req.postDataJSON() : null;
      log.followReq.push({ method, search: url.search, body });
      // opts.followDelay: ms before a follow or unfollow is answered (a slow connection).
      if (opts.followDelay && method !== 'GET') await new Promise((res) => setTimeout(res, opts.followDelay));
      const co = (id) => [NEBBIA, FINTRA, ...(opts.examples ? [EXAMPLE_CO] : [])].find((c) => c.id === id);
      if (method === 'GET') {
        let rows = log.follows; const eq = url.searchParams.get('company_id'); if (eq) rows = rows.filter((x) => x.company_id === eq.slice(3));
        rows = rows.map((x) => ({ company_id: x.company_id, created_at: x.created_at, companies: co(x.company_id) ? { id: x.company_id, name: co(x.company_id).name, is_example: Boolean(co(x.company_id).is_example) } : null }));
        const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
        return single ? (rows[0] ? j(200, rows[0]) : j(406, { code: 'PGRST116' })) : j(200, rows);
      }
      if (method === 'POST') { if (profile.account_type !== 'student') return j(403, { code: '42501', message: 'rls' }); log.follows.push({ company_id: body.company_id, created_at: new Date().toISOString() }); return r.fulfill({ status: 201, body: '' }); }
      if (method === 'DELETE') { const id = url.searchParams.get('company_id').slice(3); log.follows = log.follows.filter((x) => x.company_id !== id); return r.fulfill({ status: 204, body: '' }); }
    }
    if (path === '/rest/v1/job_clicks') return j(200, opts.clicks || []);
    if (path === '/rest/v1/rpc/my_feedback') return j(200, opts.myFeedback || []);
    if (path === '/rest/v1/rpc/my_reports') return j(200, opts.myReports || []);
    if (path === '/rest/v1/rpc/my_opened_jobs') { log.openedCalls = (log.openedCalls || 0) + 1; return j(200, opts.opened || []); }
    if (path === '/rest/v1/areas') { log.areas = (log.areas || 0) + 1; return j(200, AREAS); }
    if (path === '/rest/v1/universities') return j(200, [{ id: 'u', name: 'Bocconi University', email_domains: ['studbocconi.it'] }]);
    if (path === '/auth/v1/otp') { const b = req.postDataJSON(); log.otp.push(b); if (b.email.startsWith('ratelimit')) return j(429, { code: 429, error_code: 'over_email_send_rate_limit', msg: 'x' }); return j(200, {}); }
    // Passwords: password logins (opts.password is the right one; an account
    // without a password, opts.hasPassword false, refuses every password until
    // the site sets one, as hosted Supabase does: its own password for such an
    // account is random) and updateUser({ password, data }) (opts.passwordError:
    // Supabase refuses it). Anything else that would make Supabase send an
    // email: never called.
    if (/^\/auth\/v1\/(reauthenticate|recover|resend|magiclink)/.test(path)) { log.otherEmails = (log.otherEmails || []).concat(path); return j(200, {}); }
    // my_has_password() was dropped (20261130120000): hosted Supabase answered
    // true for every account made by an email code, which is why the site never
    // asked for a password. It still answers true here, so a site that asked
    // it would break again; the tests check it's never called.
    if (path === '/rest/v1/rpc/my_has_password') { log.hasPasswordCalls = (log.hasPasswordCalls || 0) + 1; return j(200, true); }
    if (path === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      const b = req.postDataJSON(); log.passwordLogins = (log.passwordLogins || []).concat([b]);
      const current = log.passwordSet ? log.currentPassword : opts.hasPassword === false ? null : opts.password || 'correct horse battery';
      if (current === null || b.password !== current) return j(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      const exp = Math.floor(Date.now() / 1000) + 3600; log.userEmail = b.email;
      return j(200, { access_token: b64({ alg: 'HS256' }) + '.' + b64({ sub: 'u1', exp }) + '.s', token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user: { id: 'u1', aud: 'authenticated', email: b.email, app_metadata: {}, user_metadata: { ...log.userMeta } } });
    }
    if (path === '/auth/v1/user' && method === 'PUT' && req.postDataJSON() && req.postDataJSON().password) {
      const b = req.postDataJSON(); log.passwordUpdates = (log.passwordUpdates || []).concat([b.password]); log.passwordBodies = (log.passwordBodies || []).concat([b]);
      const e = opts.passwordError;
      if (e === 'reauth') return j(400, { code: 400, error_code: 'reauthentication_needed', msg: 'Password update requires reauthentication' });
      if (e === 'pwned') return j(422, { code: 422, error_code: 'weak_password', msg: 'Password is known to be weak and easy to guess, please choose a different one.', weak_password: { reasons: ['pwned'] } });
      if (e === 'same') return j(422, { code: 422, error_code: 'same_password', msg: 'New password should be different from the old password.' });
      if (e === 'boom') return j(500, { message: 'boom' });
      // Supabase saves the password and the metadata together.
      log.passwordSet = true; log.currentPassword = b.password; Object.assign(log.userMeta, b.data || {});
      return j(200, { id: 'u1', aud: 'authenticated', email: log.userEmail, app_metadata: {}, user_metadata: { ...log.userMeta } });
    }
    // getUser(): the logged-in user as Supabase has it now (opts.userFetchFail:
    // it can't be asked).
    if (path === '/auth/v1/user' && method === 'GET') { log.userGets = (log.userGets || 0) + 1; if (opts.userFetchFail) return j(500, { message: 'boom' }); return j(200, { id: 'u1', aud: 'authenticated', email: log.userEmail, app_metadata: {}, user_metadata: { ...log.userMeta } }); }
    if (path === '/auth/v1/verify') { const b = req.postDataJSON(); if (b.token !== '123456') return j(403, { code: 403, error_code: 'otp_expired', msg: 'x' }); const exp = Math.floor(Date.now() / 1000) + 3600; log.userEmail = b.email; return j(200, { access_token: b64({ alg: 'HS256' }) + '.' + b64({ sub: 'u1', exp }) + '.s', token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user: { id: 'u1', aud: 'authenticated', email: b.email, app_metadata: {}, user_metadata: { ...log.userMeta } } }); }
    // updateUser({ data }): merged into the user's metadata, as Supabase does
    // (opts.userLanguage: the email language already saved with the account).
    if (path === '/auth/v1/user' && method === 'PUT') { const b = req.postDataJSON(); log.userUpdates = (log.userUpdates || []).concat([b]); if (opts.userUpdateFail) return j(500, { message: 'boom' }); Object.assign(log.userMeta, b.data || {}); return j(200, { id: 'u1', aud: 'authenticated', email: log.userEmail, app_metadata: {}, user_metadata: { ...log.userMeta } }); }
    if (path === '/rest/v1/profiles' && method === 'GET') {
      log.profileSelects = (log.profileSelects || []).concat(url.searchParams.get('select'));
      if (opts.accountFail && /universities/.test(url.searchParams.get('select') || '')) return j(500, { message: 'boom' });
      const row = { ...profile };
      if (/universities/.test(url.searchParams.get('select') || '')) row.universities = profile.account_type === 'student' && !profile.other_university ? { name: 'Bocconi University' } : null;
      const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || ''); return j(200, single ? row : [row]);
    }
    if (path === '/rest/v1/rpc/accept_terms') { log.acceptTerms = (log.acceptTerms || []).concat([req.postDataJSON()]); if (opts.acceptFail) return j(500, { message: 'boom' }); profile.terms_version = req.postDataJSON().p_version; profile.terms_accepted_at = new Date().toISOString(); return j(200, profile.terms_accepted_at); }
    if (path === '/rest/v1/rpc/delete_my_account') { log.deleted = (log.deleted || 0) + 1; log.deleteMethod = method; if (opts.deleteFail) return j(500, { message: 'boom' }); log.userGone = true; return r.fulfill({ status: 204, body: '' }); }
    if (path === '/rest/v1/profiles' && method === 'PATCH') { log.patches = (log.patches || []).concat([{ body: req.postDataJSON(), search: url.search }]); if (opts.saveFail) return j(500, { message: 'boom' }); Object.assign(profile, req.postDataJSON()); return r.fulfill({ status: 204, body: '' }); }
    if (path === '/rest/v1/feedback') { log.feedback = log.feedback || []; log.feedback.push({ method, body: req.postDataJSON(), prefer: req.headers()['prefer'] || '', search: url.search }); if (opts.feedbackFail) return j(500, { message: 'boom' });
      if (opts.feedbackLimit) return j(400, { code: '54000', message: 'Daily limit reached: you can send feedback up to 20 times a day. Try again tomorrow.' }); return r.fulfill({ status: 201, body: '' }); }
    if (path === '/auth/v1/logout') { log.logout = (log.logout || 0) + 1; if (log.userGone) return j(403, { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }); return r.fulfill({ status: 204, body: '' }); }
    return r.fulfill({ status: 204, body: '' });
  });
  return log;
}
async function login(p, email = 'ana@studbocconi.it') {
  await p.fill('input[name=email]', email); await p.click('.login-code-option button'); await p.waitForTimeout(300);
  await p.fill('input[name=code]', '123456'); await p.waitForTimeout(900);
}
async function passwordLogin(p, email = 'ana@studbocconi.it', password = 'correct horse battery') {
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', password); await p.click('form button[type=submit]'); await p.waitForTimeout(900);
}
module.exports = { sortByOrder, mock, login, passwordLogin, ID, JOBS, AREAS, NEBBIA, FINTRA, EXAMPLE_CO, EXAMPLE_JOBS, ago };
