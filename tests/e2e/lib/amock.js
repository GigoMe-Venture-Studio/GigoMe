// Admin / reports fake Supabase, layered over ../home/mock.js.
const { mock, login, ID } = require('./mock.js');
const SB = 'https://testproj.supabase.co';
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();

// What admin_analytics() returns for the last `days` days: visits on every
// third day, a sign-up and two apply clicks on the last day; three listings
// (one of them an example and one from a private poster).
function analytics(days, opts = {}) {
  const dayIso = (i) => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
  const daily = Array.from({ length: days }, (_, k) => {
    const i = days - 1 - k;
    return { day: dayIso(i), fetched: true, sampled: false, page_views: i % 3 === 0 ? 30 + i : 0, visits: i % 3 === 0 ? 12 : 0,
      students: i === 0 ? 1 : 0, employers: 0, jobs_published: 0, apply_clicks: i === 0 ? 2 : 0, saves: 0 };
  });
  const sum = (f) => daily.reduce((s, d) => s + d[f], 0);
  return {
    from: daily[0].day, to: daily[daily.length - 1].day, days,
    updated: opts.analyticsNeverUpdated ? { at: null, error: null, error_at: null }
      : opts.analyticsError ? { at: ago(30), error: 'Cloudflare answered HTTP 403: Authentication error', error_at: ago(2) }
      : { at: ago(3), error: null, error_at: null },
    daily,
    totals: { page_views: sum('page_views'), visits: sum('visits'), job_page_views: 64, sampled: days > 30, days_fetched: days,
      students: 1, students_university_email: 1, students_self_declared: 0, employers_business: 2, employers_private: 1,
      jobs_published: 3, live_jobs: 2, apply_clicks: 2, students_clicked: 1, jobs_clicked: 1, saves: 4, follows: 1, saved_searches: 2, feedback: 1,
      ...(opts.analyticsNoEdge ? { edge_requests: null, edge_unique_ips: null, edge_threats: null, edge_bytes: null }
        : { edge_requests: 33924, edge_unique_ips: 5145, edge_threats: 266, edge_bytes: 1115415806 }) },
    pages: [{ value: '/', page_views: 120, visits: 60 }, { value: '/jobs/' + ID(1), page_views: 40, visits: 4 }, { value: '/employers', page_views: 9, visits: 2 }],
    referrers: [{ value: '', visits: 50, page_views: 90 }, { value: 'l.instagram.com', visits: 20, page_views: 30 }, { value: 'www.instagram.com', visits: 5, page_views: 6 }, { value: 'blog.example', visits: 1, page_views: 1 }],
    countries: [{ value: 'IT', page_views: 150, visits: 70 }, { value: 'DE', page_views: 10, visits: 3 }, { value: 'XX', page_views: 2, visits: 1 }],
    devices: [{ value: 'mobile', page_views: 100, visits: 50 }, { value: 'desktop', page_views: 60, visits: 20 }],
    browsers: [{ value: 'MobileSafari', page_views: 70, visits: 35 }, { value: 'Chrome', page_views: 60, visits: 25 }],
    listings: [
      { id: ID(1), title: 'Weekend barista (live)', company: 'Approved Co', is_example: false, advertiser_type: 'business', status: 'published', live: true, published_at: ago(50), views: 40, apply_clicks: 2, students: 1, saves: 3, apply_clicks_all_time: 5 },
      { id: 'pj9', title: 'Christmas gift wrapping and shop help', company: 'Libreria Pennalunga', is_example: true, advertiser_type: 'business', status: 'published', live: true, published_at: ago(90), views: 24, apply_clicks: 0, students: 0, saves: 1, apply_clicks_all_time: 0 },
      { id: 'pj8', title: 'Night shift', company: 'Gone Ltd', is_example: false, advertiser_type: 'private', status: 'closed', live: false, published_at: ago(200), views: 0, apply_clicks: 0, students: 0, saves: 0, apply_clicks_all_time: 1 }
    ]
  };
}

async function amock(ctx, opts = {}) {
  const log = await mock(ctx, opts);
  const co = (id, name, status, extra = {}) => ({ id, name, status, website: null, description: null, created_at: ago(30), ...extra });
  const db = {
    companies: [co('c1', 'Nebbia Coffee Bar', 'pending', { website: 'nebbia.it', description: 'Specialty coffee.' }), co('c2', 'Fintra', 'pending'), co('c3', 'Approved Co', 'approved')],
    companyContact: { c1: ['hiring@nebbia.it', 'owner@nebbia.it'], c2: ['me@gmail.com', 'me@gmail.com'] },
    jobs: [
      { id: 'pj1', title: 'Weekend barista', description: 'Serve coffee.', job_type: 'part_time', location: 'Brera', remote: false, hours_per_week: 12, pay: '€11/h', italian_level: 'none', start_date: null, expires_at: ago(-24 * 30), status: 'pending', created_at: ago(5), review_note: null, reviewed_at: null, company_id: 'c3', area_id: 2, areas: { name: 'Brera' }, schedule: ['weekends'], frequency: 'recurring', languages: ['en'], pay_unit: 'hour', pay_min: 11, pay_max: null },
      { id: 'pj2', title: 'Promoter', description: 'Pay €30 to join.', job_type: 'gig', location: null, remote: true, hours_per_week: 25, pay: null, italian_level: 'basic', start_date: null, expires_at: ago(-24 * 30), status: 'pending', created_at: ago(4), review_note: 'Add pay.', reviewed_at: ago(10), company_id: 'c3', schedule: ['flexible'], frequency: 'one_off', pay_unit: 'hour', pay_min: 10, pay_max: null },
      { id: ID(1), title: 'Weekend barista (live)', description: 'Serve coffee.', job_type: 'part_time', location: 'Porta Venezia', remote: false, hours_per_week: 12, pay: '€11/h', italian_level: 'none', start_date: null, expires_at: ago(-24 * 30), status: 'published', created_at: ago(50), review_note: null, reviewed_at: null, company_id: 'c3' }
    ],
    jobContact: { pj1: ['https://nebbia.it/jobs', null], pj2: [null, 'promo@gmail.com'], [ID(1)]: ['https://nebbia.it/apply', null] },
    reports: [{ id: 'r1', reason: 'scam', details: 'They asked me for a €50 fee.', created_at: ago(2), reporter_id: 'u9', job_id: ID(1), status: 'open' },
      // A report whose job (and company) was deleted: only the kept title and name.
      ...(opts.goneReport ? [{ id: 'r2', reason: 'misleading', details: 'Pay was half.', created_at: ago(1), reporter_id: null, job_id: null, job_title: 'Night shift', company_name: 'Gone Ltd', status: 'open' }] : [])],
    profiles: { u1: { id: 'u1', full_name: 'Ana Rossi', account_type: 'student' }, u9: { id: 'u9', full_name: 'Marco Bianchi', account_type: 'student' } },
    log: [{ id: 1, created_at: ago(20), admin_id: 'u1', action: 'company_approved', note: null, company_id: 'c3', job_id: null }],
    myReports: [],
    pendingLogos: (opts.pendingLogos || []).map((l) => ({ ...l })),
    // 30 students (one page of 25 and one of 5), newest first; 2 employers.
    studentAccounts: Array.from({ length: 30 }, (_, i) => ({
      id: 's' + i, email: `student${i}@studbocconi.it`, full_name: i === 1 ? null : `Student ${i}`,
      university: i === 2 ? null : 'Bocconi University', other_university: i === 2 ? 'Accademia di Brera' : null,
      verification: i === 2 ? 'self_declared' : 'university_email', signed_up_at: ago(i * 24), last_login_at: i === 3 ? null : ago(i * 24 - 1),
      entered_code: i !== 4 && i !== 7  // two sign-ups that never entered their code
    })),
    employerAccounts: [
      { id: 'e1', email: 'owner@nebbia.it', company_id: 'c1', company_name: 'Nebbia Coffee Bar', company_status: 'approved', jobs: 3, live_jobs: 1, signed_up_at: ago(30), last_login_at: ago(2) },
      { id: 'e2', email: 'new@gmail.example', company_id: null, company_name: null, company_status: null, jobs: 0, live_jobs: 0, signed_up_at: ago(60), last_login_at: null }
    ]
  };
  log.rpcs = [];
  if (opts.extraJobs) db.jobs.push(...opts.extraJobs);
  // An example listing (supabase/seed/examples.sql) a tester reported, and a
  // decision about it.
  if (opts.exampleReport) {
    db.companies.push(co('cx', 'Caffè Lumetto', 'approved', { is_example: true }));
    db.jobs.push({ id: 'xj1', title: 'Barista, weekend mornings', description: "Example listing: this job isn't real.", job_type: 'part_time', location: null, remote: false, hours_per_week: 12, pay: null, italian_level: 'basic', start_date: null, expires_at: ago(-24 * 30), status: 'published', created_at: ago(30), review_note: null, reviewed_at: null, company_id: 'cx', is_example: true, area_id: 3, areas: { name: 'Porta Venezia' }, schedule: ['weekends'], frequency: 'recurring', languages: ['en'], pay_unit: 'hour', pay_min: 9, pay_max: null });
    db.reports.push({ id: 'rx', reason: 'other', details: 'Testing the report button.', created_at: ago(1), reporter_id: 'u9', job_id: 'xj1', status: 'open' });
    db.log.push({ id: 2, created_at: ago(3), admin_id: 'u1', action: 'job_closed', note: 'Testing', company_id: null, job_id: 'xj1' });
  }
  await ctx.route(SB + '/rest/v1/**', async (r) => {
    const req = r.request(), url = new URL(req.url()), path = url.pathname, method = req.method(), p = url.searchParams;
    const j = (s, b) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
    const body = () => { try { return req.postDataJSON(); } catch { return null; } };
    const eq = (k) => (p.get(k) || '').replace(/^eq\./, '');
    const jobOut = (x) => ({ ...x, companies: db.companies.find((c) => c.id === x.company_id) });
    if (path === '/rest/v1/rpc/is_admin') { log.rpcs.push(['is_admin']); return j(200, Boolean(opts.admin)); }
    if (path.startsWith('/rest/v1/rpc/admin_')) {
      const b = body(); const name = path.split('/').pop(); log.rpcs.push([name, b]);
      if (!opts.admin) return j(403, { code: '42501', message: 'Only admins.' });
      if (name === 'admin_student_counts') return j(200, opts.studentCounts || [
        { verification: 'self_declared', university: null, students: 2 }, { verification: 'self_declared', university: 'Other', students: 4 },
        { verification: 'self_declared', university: 'Politecnico di Milano', students: 3 }, { verification: 'university_email', university: 'Bocconi University', students: 20 },
        { verification: 'university_email', university: 'Politecnico di Milano', students: 12 }]);
      // The account lists: newest first, searched and paged like the database.
      if (name === 'admin_list_students' || name === 'admin_list_employers') {
        const all = name === 'admin_list_students' ? db.studentAccounts : db.employerAccounts;
        const q = (b.p_search || '').trim().toLowerCase();
        const hit = all.filter((a) => !q || [a.email, a.full_name, a.university, a.other_university, a.company_name].some((v) => (v || '').toLowerCase().includes(q)));
        // Students: counted = the matches that entered their code (admin_list_students()).
        const counted = name === 'admin_list_students' ? { counted: hit.filter((a) => a.entered_code !== false).length } : {};
        return j(200, hit.slice(b.p_offset, b.p_offset + b.p_limit).map((a) => ({ ...a, total: hit.length, ...counted })));
      }
      if (name === 'admin_other_universities') return j(200, opts.otherUniversities || [{ name: 'Accademia di Brera', students: 3 }, { name: 'NABA', students: 1 }]);
      // /admin/analytics: the period asked for, with made-up numbers.
      if (name === 'admin_analytics') {
        log.analytics = (log.analytics || []).concat([b]);
        if (opts.analyticsFail) return j(500, { message: 'boom' });
        return j(200, opts.analytics ? opts.analytics(b.p_days) : analytics(b.p_days, opts));
      }
      if (name === 'admin_stats') return j(200, [opts.stats || { students: 41, companies_approved: 7, companies_with_live_job: 5, live_jobs: 12, apply_clicks_this_week: 33, students_clicked_this_week: 19 }]);
      if (name === 'admin_company_contact') { const c = db.companyContact[b.p_company_id] || []; return j(200, [{ contact_email: c[0], login_email: c[1] }]); }
      if (name === 'admin_job_contact') { const c = db.jobContact[b.p_job_id]; return j(200, c ? [{ apply_url: c[0], apply_email: c[1] }] : []); }
      // Logos: opts.pendingLogos [{ company_id, logo_pending, logo }] (base64).
      if (name === 'admin_pending_logos') {
        if (opts.logosFail) return j(500, { message: 'boom' });
        return j(200, db.pendingLogos.map((l) => { const c = db.companies.find((x) => x.id === l.company_id); return { company_id: c.id, name: c.name, status: c.status, logo: l.logo || null, logo_pending: l.logo_pending, pending_since: ago(3) }; }));
      }
      if (name === 'admin_review_logo') {
        if (b.p_approve === false && !(b.p_note || '').trim()) return j(400, { code: '22023', message: 'Add a note for the company when rejecting a logo.' });
        const i = db.pendingLogos.findIndex((l) => l.company_id === b.p_company_id);
        if (i < 0) return j(404, { code: 'P0002', message: 'No logo waiting for review for this company.' });
        db.pendingLogos.splice(i, 1);
        db.log.unshift({ id: db.log.length + 1, created_at: new Date().toISOString(), admin_id: 'u1', action: b.p_approve ? 'logo_approved' : 'logo_rejected', note: b.p_approve ? null : b.p_note, company_id: b.p_company_id });
        return r.fulfill({ status: 204, body: '' });
      }
      if (name === 'admin_set_company_logo') {
        db.log.unshift({ id: db.log.length + 1, created_at: new Date().toISOString(), admin_id: 'u1', action: b.p_logo === null ? 'logo_removed' : 'logo_set', note: null, company_id: b.p_company_id });
        return r.fulfill({ status: 204, body: '' });
      }
      if (name === 'admin_set_company_status') { db.companies.find((c) => c.id === b.p_company_id).status = b.p_status; db.log.unshift({ id: db.log.length + 1, created_at: new Date().toISOString(), admin_id: 'u1', action: 'company_' + b.p_status, note: null, company_id: b.p_company_id }); return r.fulfill({ status: 204, body: '' }); }
      if (name === 'admin_review_job') {
        if (['changes_requested', 'rejected'].includes(b.p_status) && !(b.p_note || '').trim()) return j(400, { code: '22023', message: 'Add a note for the employer when requesting changes or rejecting.' });
        const x = db.jobs.find((y) => y.id === b.p_job_id); x.status = b.p_status; x.review_note = b.p_note;
        db.log.unshift({ id: db.log.length + 1, created_at: new Date().toISOString(), admin_id: 'u1', action: 'job_' + b.p_status, note: b.p_note, job_id: x.id }); return r.fulfill({ status: 204, body: '' });
      }
      if (name === 'admin_resolve_report') {
        if (!(b.p_note || '').trim()) return j(400, { code: '22023', message: 'Add a note.' });
        const x = db.reports.find((y) => y.id === b.p_report_id); x.status = 'resolved';
        db.log.unshift({ id: db.log.length + 1, created_at: new Date().toISOString(), admin_id: 'u1', action: 'report_resolved', note: b.p_note, job_id: x.job_id }); return r.fulfill({ status: 204, body: '' });
      }
    }
    // "Set a company's logo": every company, by name.
    if (path === '/rest/v1/companies' && method === 'GET' && /^id,\s*name,\s*status,\s*is_example$/.test(p.get('select') || '')) {
      if (!opts.admin) return j(200, []);
      log.allCompanies = url.search;
      return j(200, db.companies.map((c) => ({ id: c.id, name: c.name, status: c.status, is_example: Boolean(c.is_example) })).sort((a, b) => a.name.localeCompare(b.name)));
    }
    if (path === '/rest/v1/companies' && method === 'GET' && p.get('status') === 'eq.pending') {
      if (!opts.admin) return j(200, []);
      return j(200, db.companies.filter((c) => c.status === 'pending'));
    }
    if (path === '/rest/v1/jobs' && method === 'GET' && p.get('status') === 'eq.published' && /area_id\.is\.null/.test(p.get('or') || '')) {
      log.noAreaQuery = url.search;
      return j(200, opts.admin ? (opts.noAreaLive || []) : []);
    }
    if (path === '/rest/v1/jobs' && method === 'GET' && p.get('status') === 'eq.pending') {
      if (!opts.admin) return j(200, []);
      return j(200, db.jobs.filter((x) => x.status === 'pending').map(jobOut));
    }
    if (path === '/rest/v1/job_reports' && method === 'GET') {
      if (!opts.admin) return j(200, []);
      return j(200, db.reports.filter((x) => x.status === 'open').map((x) => { const jb = db.jobs.find((y) => y.id === x.job_id); return { ...x, jobs: jb ? jobOut(jb) : null }; }));
    }
    if (path === '/rest/v1/job_reports' && method === 'POST') {
      const b = body(); log.reportPosts = (log.reportPosts || []).concat([b]);
      if (opts.reportFail) return j(500, { message: 'boom' });
      if (db.myReports.includes(b.job_id)) return j(409, { code: '23505', message: 'duplicate key value violates unique constraint "job_reports_one_open_per_user"' });
      db.myReports.push(b.job_id); return r.fulfill({ status: 201, body: '' });
    }
    if (path === '/rest/v1/moderation_log' && method === 'GET') {
      if (!opts.admin) return j(200, []);
      return j(200, db.log.map((e) => ({ ...e,
        companies: e.company_id ? { name: db.companies.find((c) => c.id === e.company_id).name, is_example: Boolean(db.companies.find((c) => c.id === e.company_id).is_example) } : null,
        jobs: e.job_id ? { title: (db.jobs.find((x) => x.id === e.job_id) || {}).title, is_example: Boolean((db.jobs.find((x) => x.id === e.job_id) || {}).is_example) } : null })));
    }
    if (path === '/rest/v1/feedback' && method === 'GET') {
      log.feedbackReads = (log.feedbackReads || []).concat([url.search]);
      if (opts.feedbackReadFail) return j(500, { message: 'boom' });
      if (!opts.admin) return j(200, []);
      return j(200, opts.feedbackRows || [
        { id: 3, page: '/jobs?area=3&view=map', message: 'The map is great.\nBut the pins overlap.', created_at: ago(1) },
        { id: 2, page: 'javascript:alert(1)', message: '<b>bold?</b>', created_at: ago(5) },
        { id: 1, page: null, message: 'No page on this one.', created_at: ago(48) }
      ]);
    }
    if (path === '/rest/v1/profiles' && method === 'GET' && (p.get('id') || '').startsWith('in.')) {
      const ids = p.get('id').slice(4, -1).split(',');
      return j(200, ids.map((i) => db.profiles[i]).filter(Boolean));
    }
    return r.fallback();
  });
  return { log, db };
}
module.exports = { amock, login, ID };
