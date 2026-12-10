import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import PageShell from '../components/PageShell.jsx';
import NotFound from './NotFound.jsx';
import ExampleTag from '../components/ExampleTag.jsx';
import PrivateTag from '../components/PrivateTag.jsx';
import { supabase } from '../lib/supabase.js';
import { useSession } from '../lib/useSession.js';
import { usePageMeta } from '../lib/seo.js';
import { locale } from '../lib/i18n.js';
import { useT } from '../lib/useLang.js';
import { checkIsAdmin, fetchAnalytics } from '../lib/admin.js';
import { DEFAULT_PERIOD, PERIODS, applyRate, edgeDays, groupSources, jobIdFromPath, shares, sizeParts, total } from '../lib/analyticsView.js';
import '../styles/analytics.css';

// /admin/analytics: how GigoMe is used, for the whole team (admins only;
// everyone else gets the 404 page, and the database refuses them anyway).
// One call, admin_analytics(): visits are Cloudflare Web Analytics' daily
// counts, stored by the daily job (around 18:00 Milan time); sign-ups, jobs,
// apply clicks, saves and follows are live. Nothing here is written.
export default function AdminAnalytics() {
  const t = useT();
  const { session, loading } = useSession();
  const [admin, setAdmin] = useState(null);
  const userId = session ? session.user.id : null;

  useEffect(() => {
    if (loading) return undefined;
    if (!supabase || !userId) {
      setAdmin(false);
      return undefined;
    }
    let active = true;
    checkIsAdmin().then((yes) => active && setAdmin(yes));
    return () => {
      active = false;
    };
  }, [userId, loading]);

  usePageMeta(admin === false ? { title: t('seo.notFound.title'), index: false } : null);

  if (admin === null) return <PageShell className="admin-main"><p className="muted">{t('common.loading')}</p></PageShell>;
  if (!admin) return <NotFound />;
  return (
    <PageShell className="admin-main">
      <AnalyticsPage />
    </PageShell>
  );
}

const COL = 'col';
const ROW = 'row';
const num = (n) => (Number(n) || 0).toLocaleString(locale());
const dayLabel = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
const when = (iso) =>
  new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
const countryName = (code) => {
  const c = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(c) || c === 'XX' || c === 'T1') return null;
  try {
    return new Intl.DisplayNames([locale()], { type: 'region' }).of(c) || c;
  } catch {
    return c;
  }
};

function AnalyticsPage() {
  const t = useT();
  const [days, setDays] = useState(DEFAULT_PERIOD);
  const [data, setData] = useState({ status: 'loading' });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setData((d) => ({ ...d, status: 'loading' }));
    fetchAnalytics(days)
      .then((a) => active && setData(a ? { status: 'ready', a } : { status: 'error' }))
      .catch(() => active && setData({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [days, version]);

  const a = data.a;
  return (
    <div className="admin analytics">
      <p className="analytics-back"><Link to="/admin">{t('admin.analytics.back')}</Link></p>
      <h1 className="page-title">{t('admin.analytics.title')}</h1>
      <p className="analytics-lead">{t('admin.analytics.lead')}</p>

      <div className="analytics-period" role="group" aria-label={t('admin.analytics.period')}>
        {PERIODS.map((n) => (
          <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>
            {t('admin.analytics.periodDays', { count: n })}
          </button>
        ))}
      </div>

      {data.status === 'error' ? (
        <div className="analytics-error">
          <p className="err" role="alert">{t('admin.analytics.error')}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setVersion((v) => v + 1)}>{t('common.tryAgain')}</button>
        </div>
      ) : !a ? (
        <p className="muted">{t('common.loading')}</p>
      ) : (
        <div className={data.status === 'loading' ? 'analytics-body is-loading' : 'analytics-body'} aria-busy={data.status === 'loading'}>
          <Updated updated={a.updated} />
          <Overview a={a} />
          <PerDay a={a} />
          <Listings a={a} />
          <Sources a={a} />
          <Pages a={a} />
          <Edge a={a} />
          <HowCounted />
        </div>
      )}
    </div>
  );
}

// When the visits were last fetched from Cloudflare, or why they weren't.
function Updated({ updated }) {
  const t = useT();
  const u = updated || {};
  const failedLast = u.error && (!u.at || new Date(u.error_at) > new Date(u.at));
  return (
    <div className="analytics-updated">
      {u.at && <p>{t('admin.analytics.updated', { when: when(u.at) })}</p>}
      {!u.at && !u.error && <p>{t('admin.analytics.neverUpdated')}</p>}
      {failedLast && (
        <p className="analytics-warn" role="status">{t('admin.analytics.updateError', { when: when(u.error_at), error: u.error })}</p>
      )}
    </div>
  );
}

const TILES = [
  ['visits', 'totals'],
  ['page_views', 'totals'],
  ['job_page_views', 'totals'],
  ['students', 'totals'],
  ['employers', 'employers'],
  ['jobs_published', 'totals'],
  ['live_jobs', 'totals'],
  ['apply_clicks', 'totals'],
  ['students_clicked', 'totals'],
  ['saves', 'totals'],
  ['follows', 'totals'],
  ['saved_searches', 'totals']
];

function Overview({ a }) {
  const t = useT();
  const s = a.totals || {};
  const value = (key) => (key === 'employers' ? (Number(s.employers_business) || 0) + (Number(s.employers_private) || 0) : s[key]);
  const sub = {
    students: t('admin.analytics.studentsSplit', { uni: num(s.students_university_email), self: num(s.students_self_declared) }),
    employers: t('admin.analytics.employersSplit', { business: num(s.employers_business), private: num(s.employers_private) }),
    students_clicked: t('admin.analytics.jobsClicked', { count: Number(s.jobs_clicked) || 0 })
  };
  return (
    <section className="analytics-section" aria-labelledby="an-overview">
      <h2 id="an-overview">{t('admin.analytics.overview')}</h2>
      <dl className="admin-stats-list analytics-tiles">
        {TILES.map(([key]) => (
          <div key={key}>
            <dt>{t('admin.analytics.tile.' + key)}</dt>
            <dd className="tnum">{num(value(key))}</dd>
            {sub[key] && <dd className="analytics-tile-sub">{sub[key]}</dd>}
          </div>
        ))}
      </dl>
      <p className="field-hint">{t('admin.analytics.overviewHint')}</p>
      {s.sampled && <p className="field-hint">{t('admin.analytics.sampled')}</p>}
    </section>
  );
}

// The day-by-day charts: admin_analytics()'s daily fields.
const CHARTS = ['page_views', 'visits', 'students', 'apply_clicks'];

function PerDay({ a }) {
  const t = useT();
  const daily = a.daily || [];
  return (
    <section className="analytics-section" aria-labelledby="an-days">
      <h2 id="an-days">{t('admin.analytics.perDay')}</h2>
      <div className="analytics-charts">
        {CHARTS.map((field) => (
          <DayBars key={field} daily={daily} field={field} title={t('admin.analytics.chart.' + field)} />
        ))}
      </div>
    </section>
  );
}

// One bar per day, the tallest filling the box; the numbers are in a table
// for screen readers (and the bars' titles on hover).
function DayBars({ daily, field, title }) {
  const t = useT();
  const values = daily.map((d) => Number(d[field]) || 0);
  const heights = shares(values);
  const [first, last] = edgeDays(daily);
  return (
    <figure className="analytics-chart">
      <figcaption>
        <span className="analytics-chart-title">{title}</span>
        <span className="muted">{t('admin.analytics.chart.summary', { total: num(total(daily, field)), max: num(Math.max(0, ...values)) })}</span>
      </figcaption>
      <div className="analytics-bars" aria-hidden="true">
        {daily.map((d, i) => (
          <span key={d.day} className="analytics-bar" title={`${dayLabel(d.day)}: ${num(values[i])}`}>
            <span className={values[i] > 0 ? 'analytics-bar-fill has-value' : 'analytics-bar-fill'} style={{ height: heights[i] + '%' }} />
          </span>
        ))}
      </div>
      {first && (
        <div className="analytics-axis" aria-hidden="true">
          <span>{dayLabel(first)}</span>
          <span>{dayLabel(last)}</span>
        </div>
      )}
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr><th scope={COL}>{t('admin.analytics.col.day')}</th><th scope={COL}>{t('admin.analytics.col.number')}</th></tr>
        </thead>
        <tbody>
          {daily.map((d, i) => (
            <tr key={d.day}><th scope={ROW}>{dayLabel(d.day)}</th><td>{num(values[i])}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function Listings({ a }) {
  const t = useT();
  const rows = a.listings || [];
  return (
    <section className="analytics-section" aria-labelledby="an-listings">
      <h2 id="an-listings">{t('admin.analytics.listings')}</h2>
      <p className="field-hint">{t('admin.analytics.listingsHint')}</p>
      {rows.length === 0 ? (
        <p className="muted">{t('admin.analytics.noListings')}</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table analytics-listings">
            <caption className="sr-only">{t('admin.analytics.listings')}</caption>
            <thead>
              <tr>
                <th scope={COL}>{t('admin.analytics.col.listing')}</th>
                <th scope={COL}>{t('admin.analytics.col.views')}</th>
                <th scope={COL}>{t('admin.analytics.col.apply_clicks')}</th>
                <th scope={COL}>{t('admin.analytics.col.students')}</th>
                <th scope={COL}>{t('admin.analytics.col.rate')}</th>
                <th scope={COL}>{t('admin.analytics.col.saves')}</th>
                <th scope={COL}>{t('admin.analytics.col.allTime')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((j) => {
                const rate = applyRate(j.apply_clicks, j.views);
                return (
                  <tr key={j.id}>
                    <th scope={ROW}>
                      <Link to={'/jobs/' + j.id} className="analytics-job">{j.title}</Link>
                      <span className="analytics-job-meta">
                        {j.company}
                        {j.advertiser_type === 'private' && <PrivateTag />}
                        {j.is_example && <ExampleTag />}
                        <span className={j.live ? 'analytics-live' : 'muted'}>{t(j.live ? 'admin.analytics.status.live' : 'admin.analytics.status.ended')}</span>
                      </span>
                    </th>
                    <td className="tnum">{num(j.views)}</td>
                    <td className="tnum">{num(j.apply_clicks)}</td>
                    <td className="tnum">{num(j.students)}</td>
                    <td className="tnum">{rate === null ? '–' : t('admin.analytics.rate', { rate: rate.toLocaleString(locale()) })}</td>
                    <td className="tnum">{num(j.saves)}</td>
                    <td className="tnum">{num(j.apply_clicks_all_time)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// A small table of names and numbers with a bar for each number.
function ShareTable({ id, title, hint, nameCol, valueCol, rows, titleHidden = false }) {
  const t = useT();
  const widths = shares(rows.map((r) => r.n));
  return (
    <div className="analytics-share" aria-labelledby={id} role="group">
      <h3 id={id} className={titleHidden ? 'sr-only' : undefined}>{title}</h3>
      {hint && <p className="field-hint">{hint}</p>}
      {rows.length === 0 ? (
        <p className="muted">{t('admin.analytics.none')}</p>
      ) : (
        <table className="admin-table analytics-share-table">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr><th scope={COL}>{nameCol}</th><th scope={COL}>{valueCol}</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id}>
                <th scope={ROW}>
                  <span className="analytics-share-name">{r.name}</span>
                  <span className="analytics-share-bar" aria-hidden="true"><span style={{ width: widths[i] + '%' }} /></span>
                </th>
                <td className="tnum">{num(r.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Sources({ a }) {
  const t = useT();
  const sources = groupSources(a.referrers).slice(0, 10).map((s) => ({
    id: s.key || s.host,
    name: s.key ? t('admin.analytics.source.' + s.key) : s.host,
    n: s.visits
  }));
  const countries = (a.countries || []).map((c) => ({ id: c.value, name: countryName(c.value) || t('admin.analytics.unknownCountry'), n: c.page_views }));
  const device = (v) => (['desktop', 'mobile', 'tablet'].includes(v) ? t('admin.analytics.device.' + v) : v || t('admin.analytics.unknownDevice'));
  const devices = (a.devices || []).map((d) => ({ id: d.value, name: device(d.value), n: d.page_views }));
  const browsers = (a.browsers || []).map((b) => ({ id: b.value, name: b.value || t('admin.analytics.unknownDevice'), n: b.page_views }));
  return (
    <section className="analytics-section" aria-labelledby="an-sources">
      <h2 id="an-sources">{t('admin.analytics.audience')}</h2>
      <div className="analytics-shares">
        <ShareTable id="an-src" title={t('admin.analytics.sources')} hint={t('admin.analytics.sourcesHint')}
          nameCol={t('admin.analytics.col.source')} valueCol={t('admin.analytics.col.visits')} rows={sources} />
        <ShareTable id="an-ctry" title={t('admin.analytics.countries')}
          nameCol={t('admin.analytics.col.country')} valueCol={t('admin.analytics.col.page_views')} rows={countries} />
        <ShareTable id="an-dev" title={t('admin.analytics.devices')}
          nameCol={t('admin.analytics.col.device')} valueCol={t('admin.analytics.col.page_views')} rows={devices} />
        <ShareTable id="an-brw" title={t('admin.analytics.browsers')}
          nameCol={t('admin.analytics.col.browser')} valueCol={t('admin.analytics.col.page_views')} rows={browsers} />
      </div>
    </section>
  );
}

function Pages({ a }) {
  const t = useT();
  const titles = Object.fromEntries((a.listings || []).map((j) => [j.id, j.title]));
  const label = (path) => {
    if (path === '/') return t('admin.analytics.page.home');
    const id = jobIdFromPath(path);
    if (id && titles[id]) return t('admin.analytics.page.job', { title: titles[id] });
    return path;
  };
  const rows = (a.pages || []).map((p) => ({ id: p.value, name: label(p.value), n: p.page_views }));
  return (
    <section className="analytics-section" aria-labelledby="an-pages">
      <h2 id="an-pages">{t('admin.analytics.pages')}</h2>
      <div className="analytics-shares analytics-shares-one">
        <ShareTable id="an-pages-table" title={t('admin.analytics.pages')} titleHidden hint={t('admin.analytics.pagesHint')}
          nameCol={t('admin.analytics.col.page')} valueCol={t('admin.analytics.col.page_views')} rows={rows} />
      </div>
    </section>
  );
}

function Edge({ a }) {
  const t = useT();
  const s = a.totals || {};
  const [size, unit] = sizeParts(s.edge_bytes);
  const tiles = [
    ['requests', num(s.edge_requests)],
    ['unique_ips', num(s.edge_unique_ips)],
    ['threats', num(s.edge_threats)],
    ['bytes', t('admin.analytics.unit.' + unit, { n: size.toLocaleString(locale()) })]
  ];
  return (
    <section className="analytics-section" aria-labelledby="an-edge">
      <h2 id="an-edge">{t('admin.analytics.edge')}</h2>
      <p className="field-hint">{t('admin.analytics.edgeHint')}</p>
      {s.edge_requests == null ? (
        <p className="muted analytics-edge-missing">{t('admin.analytics.edgeMissing')}</p>
      ) : (
        <dl className="admin-stats-list analytics-tiles">
          {tiles.map(([key, v]) => (
            <div key={key}>
              <dt>{t('admin.analytics.edgeTile.' + key)}</dt>
              <dd className="tnum">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function HowCounted() {
  const t = useT();
  return (
    <section className="analytics-section" aria-labelledby="an-how">
      <h2 id="an-how">{t('admin.analytics.howTitle')}</h2>
      <ul className="analytics-how">
        <li>{t('admin.analytics.how.visits')}</li>
        <li>{t('admin.analytics.how.schedule')}</li>
        <li>{t('admin.analytics.how.live')}</li>
        <li>{t('admin.analytics.how.days')}</li>
      </ul>
    </section>
  );
}
