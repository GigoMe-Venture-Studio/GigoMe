import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import JobCard from '../components/JobCard.jsx';
import RouteSteps from '../components/RouteSteps.jsx';
import { SectionErrorBoundary } from '../components/ErrorBoundary.jsx';
import { supabase } from '../lib/supabase.js';
import { CONTACT_EMAIL } from '../lib/contact.js';
import { cleanKeyword, fetchJobs, fetchMapJobs, filtersToParams, readFilters } from '../lib/jobs.js';
import { forYou } from '../lib/ranking.js';
import { fetchAreas } from '../lib/areas.js';
import { useT } from '../lib/useLang.js';
import { useSession } from '../lib/useSession.js';
import { fetchProfile } from '../lib/auth.js';
import { useMyPreferences } from '../lib/myPreferences.js';
import { completeness, hasPreferences, toJobsParams } from '../lib/preferences.js';
import ProfileProgress from '../components/ProfileProgress.jsx';
import { useMedia } from '../lib/useMedia.js';

// The map code (MapLibre) is only downloaded once the map is about to scroll
// into view: see HomeMap.
const JobsMap = lazy(() => import('../components/JobsMap.jsx'));

// The headline's accent word ("Your" / "Il tuo", "Le tue"): plum, inside a
// <line> of home.title. The home hero is the only heading with one.
function withAccent(s) {
  return s.split(/<accent>(.*?)<\/accent>/).map((part, i) => (i % 2 ? <span key={i} className="hero-accent">{part}</span> : part));
}

export default function Home() {
  // The map waits until the newest jobs are on the page: before that it would
  // sit right under the hero, near enough to start loading on its own.
  const [newestShown, setNewestShown] = useState(false);
  const t = useT();
  const email = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  // Logged-in students: the invitation sits above "Newest jobs" from 768px
  // and under them on phones, so the first job is on the first screen there.
  const { nudge, forYou } = useStudentHome();
  const wide = useMedia(WIDE);
  // Only rendered where it shows, so phones never download it.
  const heroPicture = useMedia(HERO_PICTURE);
  return (
    <main>
      <DeletedNotice />
      <div className="hero-band">
        <section className="wrap hero" aria-labelledby="home-title">
          <div className="hero-text">
            <h1 id="home-title">{t('home.title', { line: (s) => <span className="hero-line">{withAccent(s)}</span> })}</h1>
            <p className="hero-lead">{t('home.subline')}</p>
            <p className="hero-note">{t('home.lead')}</p>
            <HeroSearch />
          </div>
        </section>
        {heroPicture && <img className="hero-picture" src="/home/hero.webp" alt="" width="1600" height="1200" />}
      </div>

      {wide && nudge}
      {forYou}

      <section className="wrap home-newest" aria-labelledby="newest-title">
        <div className="newest-head">
          <h2 className="section-title" id="newest-title">{t('home.newestTitle')}</h2>
        </div>
        <NewestJobs onShown={setNewestShown} />
      </section>

      {!wide && nudge}

      {newestShown && <HomeMap />}

      <WhoCanPost />

      <div className="band how-band">
        <section className="wrap how" aria-labelledby="how-title">
          <h2 className="section-title how-head" id="how-title">{t('home.howTitle')}</h2>
          <div className="how-students">
            <h3>{t('home.forStudents')}</h3>
            <RouteSteps
              steps={[
                t('home.step1', { link: (s) => <Link to="/jobs">{s}</Link> }),
                t('home.step2'),
                t('home.step3'),
              ]}
            />
          </div>
          <div className="how-employers">
            <h3>{t('home.forEmployers')}</h3>
            <p>{t('home.employers', { link: (s) => <Link to="/employers">{s}</Link> })}</p>
            <p className="how-questions">{t('home.questions', { email })}</p>
            <p className="how-more">
              <Link to="/how-it-works">{t('home.moreHow')}</Link> · <Link to="/safety">{t('home.safety')}</Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}

// "Who can post on GigoMe": businesses, then families and private people, each
// a picture and a short text with a link to where they sign up. From 768px the
// picture is beside its text, on the other side in the second row; on phones
// it is above. The pictures are decoration (alt="") and load when near.
function WhoCanPost() {
  const t = useT();
  return (
    <section className="wrap posters" aria-labelledby="posters-title">
      <h2 className="section-title" id="posters-title">{t('home.postersTitle')}</h2>
      <div className="posters-row">
        <img src="/home/businesses.webp" alt="" width="1600" height="1200" loading="lazy" />
        <div className="posters-text">
          <h3>{t('home.businessTitle')}</h3>
          <p>{t('home.businessText')}</p>
          <Link className="posters-link" to="/employers">{t('home.businessLink')}</Link>
        </div>
      </div>
      <div className="posters-row posters-row-flip">
        <img src="/home/families.webp" alt="" width="1600" height="1200" loading="lazy" />
        <div className="posters-text">
          <h3>{t('home.familyTitle')}</h3>
          <p>{t('home.familyText')}</p>
          <Link className="posters-link" to="/private">{t('home.familyLink')}</Link>
        </div>
      </div>
    </section>
  );
}

// "Your account has been deleted", once, after /account deleted it. The flag
// comes in the navigation state and is cleared right away, so a reload
// doesn't show it again.
function DeletedNotice() {
  const location = useLocation();
  const navigate = useNavigate();
  const [show] = useState(() => Boolean(location.state && location.state.accountDeleted));
  const t = useT();

  useEffect(() => {
    if (location.state && location.state.accountDeleted) navigate('/', { replace: true, state: null });
  }, [location.state, navigate]);

  if (!show) return null;
  return (
    <div className="wrap">
      <p className="home-notice" role="status">{t('home.deleted')}</p>
    </div>
  );
}

// Opens /jobs with the keyword, area and "No Italian needed" applied.
function HeroSearch() {
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState('');
  const [noItalian, setNoItalian] = useState(true);
  const [area, setArea] = useState('');
  const [areas, setAreas] = useState([]);
  const t = useT();
  useEffect(() => {
    fetchAreas().then(setAreas).catch(() => setAreas([]));
  }, []);

  function onSubmit(e) {
    e.preventDefault();
    const params = new URLSearchParams(
      filtersToParams({ q: cleanKeyword(keyword), area, italian: noItalian ? 'none' : '' })
    ).toString();
    navigate('/jobs' + (params ? '?' + params : ''));
  }

  return (
    <form className="hero-search" role="search" onSubmit={onSubmit}>
      <label className="sr-only" htmlFor="home-q">{t('home.keywordLabel')}</label>
      <input
        className="input q"
        id="home-q"
        type="search"
        placeholder={t('home.keywordPlaceholder')}
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        enterKeyHint="search"
      />
      {areas.length > 0 && (
        <>
          <label className="sr-only" htmlFor="home-area">{t('home.areaLabel')}</label>
          <select className="select area" id="home-area" value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">{t('home.allAreas')}</option>
            {areas.map((a) => (
              <option key={a.id} value={String(a.id)}>{a.name}</option>
            ))}
          </select>
        </>
      )}
      <label className="check">
        <input type="checkbox" checked={noItalian} onChange={(e) => setNoItalian(e.target.checked)} /> {t('italian.none')}
      </label>
      <button type="submit" className="btn btn-primary btn-lg">{t('home.search')}</button>
    </form>
  );
}

// Logged-in students only (never in the hero, so the first screen is the
// same for everyone): how complete their profile is, with "Add preferences"
// while it's under 100% (above "Newest jobs" from 768px, under them on
// phones), and "For you", up to 3 live jobs matching their preferences, when
// they have one with a value (above "Newest jobs"). Logged out and company
// accounts get nothing here, and nothing is asked for them.
const WIDE = '(min-width: 768px)';
const HERO_PICTURE = '(min-width: 1024px)';
function useStudentHome() {
  const { session } = useSession();
  const userId = session ? session.user.id : null;
  const [profile, setProfile] = useState(null);
  useEffect(() => {
    setProfile(null);
    if (!userId) return undefined;
    let active = true;
    fetchProfile(userId)
      .then((p) => active && setProfile(p && p.account_type === 'student' ? p : null))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId]);
  const { loaded, prefs } = useMyPreferences(Boolean(profile));
  if (!profile || !loaded) return { nudge: null, forYou: null };
  const percent = completeness(profile, prefs);
  return {
    nudge: percent < 100 ? <PreferencesNudge percent={percent} /> : null,
    forYou: hasPreferences(prefs) ? <ForYou prefs={prefs} /> : null
  };
}

function PreferencesNudge({ percent }) {
  const t = useT();
  return (
    <div className="wrap home-prefs">
      <div className="prefs-nudge">
        <ProfileProgress percent={percent} text={t('prefs.homeNudge', { n: percent })} />
        <Link className="btn btn-secondary prefs-nudge-btn" to="/account#preferences">{t('prefs.add')}</Link>
      </div>
    </div>
  );
}

// The /jobs list with the student's preferences as its filters, first 3
// (real listings first, as fetchJobs() orders them), newest first but spread
// out, so one poster's batch doesn't fill all three: at most 2 from one
// poster while another has a match (forYou() in src/lib/ranking.js; "Newest
// jobs" below stays newest first).
const FOR_YOU_SHOWN = 3;
function ForYou({ prefs }) {
  const t = useT();
  const params = toJobsParams(prefs);
  const key = new URLSearchParams(params).toString();
  const [state, setState] = useState({ status: 'loading', jobs: [] });
  useEffect(() => {
    let active = true;
    setState({ status: 'loading', jobs: [] });
    // Every match, as /jobs asks for them (up to 200): the spread's "no more
    // than 2 from one poster in a row" looks at every job left.
    fetchJobs(readFilters(new URLSearchParams(key)))
      .then((jobs) => active && setState({ status: 'ready', jobs: forYou(jobs).slice(0, FOR_YOU_SHOWN) }))
      .catch(() => active && setState({ status: 'error', jobs: [] }));
    return () => {
      active = false;
    };
  }, [key]);
  const link = '/jobs?' + new URLSearchParams(filtersToParams(readFilters(new URLSearchParams(key)))).toString();
  const { status, jobs } = state;
  // Can't be loaded: "Newest jobs" is right under it.
  if (status === 'error') return null;
  return (
    <section className="wrap home-for-you" aria-labelledby="for-you-title">
      <div className="newest-head">
        <h2 className="section-title" id="for-you-title">{t('prefs.forYou')}</h2>
      </div>
      {status === 'loading' ? (
        <p className="muted home-jobs-note">{t('home.loadingJobs')}</p>
      ) : jobs.length ? (
        <>
          <ul className="role-list job-list">
            {jobs.map((job) => (
              // No Save buttons, as under "Newest jobs".
              <JobCard key={job.id} job={job} save={false} />
            ))}
          </ul>
          <Link className="see-all" to={link}>{t('prefs.seeAll')}</Link>
        </>
      ) : (
        <div className="empty-state">
          <p>{t('prefs.noMatch')}</p>
          <Link className="see-all" to="/jobs">{t('home.seeAll')}</Link>
        </div>
      )}
    </section>
  );
}

// onShown: called once there are jobs on the page (not when there are none
// or they can't be loaded: then there is nothing to show on a map either).
function NewestJobs({ onShown }) {
  const [state, setState] = useState({ status: supabase ? 'loading' : 'unavailable', jobs: [] });
  const shown = state.status === 'ready' && state.jobs.length > 0;
  const t = useT();
  useEffect(() => {
    if (shown) onShown(true);
  }, [shown, onShown]);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;
    fetchJobs({}, { limit: 5 })
      .then((jobs) => active && setState({ status: 'ready', jobs }))
      .catch(() => active && setState({ status: 'error', jobs: [] }));
    return () => {
      active = false;
    };
  }, []);

  const { status, jobs } = state;
  if (status === 'loading') return <p className="muted home-jobs-note">{t('home.loadingJobs')}</p>;
  if (status === 'unavailable' || status === 'error') {
    return (
      <div className="empty-state">
        <p><strong>{t('home.loadErrorTitle')}</strong></p>
        <p className="muted">{t('home.loadErrorText', { link: (s) => <Link to="/jobs">{s}</Link> })}</p>
      </div>
    );
  }
  if (!jobs.length) {
    return (
      <div className="empty-state">
        <p><strong>{t('home.emptyTitle')}</strong></p>
        <p className="muted">
          {t('home.emptyText', { email: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> })}
        </p>
      </div>
    );
  }
  return (
    <>
      <ul className="role-list job-list">
        {jobs.map((job) => (
          // No Save buttons here, for anyone: one would sit under the
          // Feedback button at first load, which then steps aside, and the
          // button must be fully visible on the home page. Students save from
          // /jobs and job pages.
          <JobCard key={job.id} job={job} save={false} />
        ))}
      </ul>
      <Link className="see-all" to="/jobs">{t('home.seeAll')}</Link>
    </>
  );
}

// "Map of current jobs", under "Newest jobs". Nothing for it (the jobs it shows,
// the map code, tiles, the metro file) is downloaded until it is within 300px
// of the screen, as on job pages, so a visitor who never scrolls down gets
// nothing extra. One finger scrolls the page over it; two fingers move it.
// Only jobs with an exact location get a pin: an area-only job's point is
// just its area's centre. If the map can't load, the rest of the page works
// as before.
// Room around the pins when the map fits them: the zoom and "Metro" buttons
// are on the right, the credits at the bottom.
const HOME_MAP_PADDING = { top: 40, right: 96, bottom: 72, left: 40 };

function HomeMap() {
  const navigate = useNavigate();
  const spot = useRef(null);
  const [near, setNear] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [state, setState] = useState({ status: 'waiting', jobs: [] });
  const t = useT();

  // Until the visitor scrolls, the map loads only if it is already on the
  // screen (a tall desktop screen); after any scroll, from 300px away, like
  // the job pages' map.
  useEffect(() => {
    if (scrolled || near) return undefined;
    const on = () => setScrolled(true);
    window.addEventListener('scroll', on, { passive: true, once: true });
    return () => window.removeEventListener('scroll', on);
  }, [scrolled, near]);

  useEffect(() => {
    if (near || !spot.current) return undefined;
    if (!('IntersectionObserver' in window)) {
      setNear(true);
      return undefined;
    }
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), {
      rootMargin: scrolled ? '300px' : '0px'
    });
    io.observe(spot.current);
    return () => io.disconnect();
  }, [near, scrolled]);

  useEffect(() => {
    if (!near) return undefined;
    let active = true;
    fetchMapJobs()
      .then((jobs) => active && setState({ status: 'ready', jobs }))
      .catch(() => active && setState({ status: 'error', jobs: [] }));
    return () => {
      active = false;
    };
  }, [near]);

  const { status, jobs } = state;
  let body;
  const failed = (
    <p className="home-map-note" role="alert">
      {t('home.mapFailed', { link: (s) => <Link to="/jobs">{s}</Link> })}
    </p>
  );
  if (status === 'error') {
    body = failed;
  } else if (status === 'ready' && !jobs.length) {
    body = (
      <p className="home-map-note">{t('home.mapNone', { link: (s) => <Link to="/jobs">{s}</Link> })}</p>
    );
  } else if (status === 'ready') {
    body = (
      <SectionErrorBoundary fallback={failed}>
        <Suspense fallback={<div className="jobs-map jobs-map-loading" role="status">{t('home.mapLoading')}</div>}>
          <JobsMap
            jobs={jobs}
            cooperative
            fitPadding={HOME_MAP_PADDING}
            label={t('home.mapTitle')}
            errorNote={t('home.mapErrorNote')}
            onOpenJob={(id) => navigate(`/jobs/${id}`)}
          />
        </Suspense>
      </SectionErrorBoundary>
    );
  } else {
    body = <div className="jobs-map jobs-map-loading" aria-hidden="true" />;
  }

  return (
    <section className="wrap home-map" aria-labelledby="map-title">
      <h2 className="section-title" id="map-title">{t('home.mapTitle')}</h2>
      <p className="muted home-map-lead">
        {t('home.mapLead', { link: (s) => <Link to="/jobs">{s}</Link> })}
      </p>
      <div ref={spot} className="home-map-box">{body}</div>
    </section>
  );
}
