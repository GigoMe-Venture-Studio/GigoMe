import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import PageShell from '../components/PageShell.jsx';
import JobCard from '../components/JobCard.jsx';
import ConfigError from '../components/ConfigError.jsx';
import { supabase } from '../lib/supabase.js';
import { CONTACT_EMAIL } from '../lib/contact.js';
import { fetchAreas } from '../lib/areas.js';
import { distanceLabel, inBounds, inLimits, mapParam, metresBetween, readMapParam } from '../lib/geo.js';
import { useSavedJobs } from '../lib/saved.js';
import { useNewMatches } from '../lib/newMatches.js';
import { useMyPreferences } from '../lib/myPreferences.js';
import { matches, useMedia } from '../lib/useMedia.js';
import { hasPreferences, toJobsParams } from '../lib/preferences.js';
import { useT } from '../lib/useLang.js';
import { labelMap } from '../lib/i18n.js';
import { saveSearch, searchParamsText, searchSummary } from '../lib/student.js';
import { recommended } from '../lib/ranking.js';
import {
  CATEGORIES,
  FREQUENCIES,
  JOB_TYPES,
  LANGUAGES,
  MAX_HOURS_OPTIONS,
  MAX_MIN_PAY,
  SCHEDULES,
  SCHEDULE_HOURS,
  scheduleHoursLine,
  cleanKeyword,
  fetchHiddenByPay,
  fetchJobs,
  filtersToParams,
  hasFilters,
  hiddenKinds,
  readFilters,
  realFirst
} from '../lib/jobs.js';

// MapLibre is only downloaded when the map is shown.
const JobsMap = lazy(() => import('../components/JobsMap.jsx'));
const isMappable = (j) => !j.remote && j.latitude != null && j.longitude != null;
// Every filter but the keyword. Behind the "Filters" button: all of them on
// phones; from 768px the area sits next to the keyword, so all but the area.
const FOLDED_FILTERS = ['area', 'category', 'type', 'italian', 'remote', 'hours', 'freq', 'when', 'lang', 'minpay'];
const DESKTOP = '(min-width: 900px)'; // list and map side by side
const WIDE = '(min-width: 768px)'; // the area next to the keyword
const isSet = (filters, name) => (Array.isArray(filters[name]) ? filters[name].length > 0 : Boolean(filters[name]));
const behindButton = (wide) => (wide ? FOLDED_FILTERS.filter((name) => name !== 'area') : FOLDED_FILTERS);

export default function Jobs() {
  const t = useT();
  return (
    <PageShell className="jobs-main jobs-board">
      {supabase ? <JobBoard /> : <ConfigError title={t('jobs.configError')} />}
    </PageShell>
  );
}

function JobBoard() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const filters = readFilters(params);
  // List or map: in the URL too, but not a filter.
  const view = params.get('view') === 'map' ? 'map' : 'list';
  // The map position (?map=zoom/lat/lng) is kept with the view, so a map
  // view can be shared.
  const withView = (p, v = view) => {
    const out = v === 'map' ? { ...p, view: 'map' } : { ...p };
    if (params.get('map')) out.map = params.get('map');
    return out;
  };
  const [areas, setAreas] = useState([]);
  useEffect(() => {
    fetchAreas().then(setAreas).catch(() => setAreas([]));
  }, []);
  const key = JSON.stringify(filters);
  const [state, setState] = useState({ status: 'loading', jobs: [] });
  const [retry, setRetry] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    // Only the newest request may update the list, so quick filter changes
    // can't show stale results.
    const request = ++latest.current;
    setState((s) => ({ status: 'loading', jobs: s.jobs }));
    const asked = JSON.parse(key);
    // "Recommended" (no ?sort=): every job matching the filters, loaded newest
    // first, then ranked here (src/lib/ranking.js); the map shows the same jobs.
    fetchJobs(asked)
      .then((jobs) => request === latest.current && setState({ status: 'ready', jobs: asked.sort ? jobs : recommended(jobs, Date.now()) }))
      .catch(() => request === latest.current && setState({ status: 'error', jobs: [] }));
  }, [key, retry]);

  function setFilter(name, value) {
    setParams(withView(filtersToParams({ ...filters, [name]: value })), { replace: true });
  }
  function setView(next) {
    setParams(withView(filtersToParams(filters), next), { replace: true });
  }

  // The keyword updates the list 300 ms after typing stops (Enter applies it
  // at once). Typed text is kept as it is unless the URL changes elsewhere
  // (Clear filters, back button), so a trailing space isn't eaten mid-word.
  const [keyword, setKeyword] = useState(filters.q);
  useEffect(() => {
    setKeyword((typed) => (cleanKeyword(typed) === filters.q ? typed : filters.q));
  }, [filters.q]);
  useEffect(() => {
    const clean = cleanKeyword(keyword);
    if (clean === filters.q) return undefined;
    const timer = setTimeout(() => setFilter('q', clean), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyword]);
  function clearFilters() {
    setBox(null);
    // The order isn't a filter: "Newest" or "Highest pay" stays.
    setParams(withView(filters.sort ? { sort: filters.sort } : {}), { replace: true });
  }

  const filtered = hasFilters(filters);
  // The filters are folded behind "Filters", so the first jobs show without
  // scrolling: on phones all but the keyword, from 768px all but the keyword
  // and the area. The button shows how many of them are set. From 768px the
  // panel starts open when the address already sets one of them (a shared
  // link, a saved search); phones always start folded.
  const wide = useMedia(WIDE);
  const [filtersOpen, setFiltersOpen] = useState(() => matches(WIDE) && behindButton(true).some((name) => isSet(filters, name)));
  const folded = behindButton(wide).filter((name) => isSet(filters, name)).length;
  const toggleIn = (name, value) =>
    setFilter(name, filters[name].includes(value) ? filters[name].filter((x) => x !== value) : [...filters[name], value]);
  const { status, jobs } = state;

  // "Minimum pay" hides every job without an hourly equivalent (paid per
  // project, pay not specified): say how many and why, with a way back.
  const [hidden, setHidden] = useState(null);
  useEffect(() => {
    if (!filters.minpay || filters.nohourly) {
      setHidden(null);
      return undefined;
    }
    let active = true;
    fetchHiddenByPay(JSON.parse(key)).then((h) => active && setHidden(h)).catch(() => active && setHidden(null));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const { canSave } = useSavedJobs(); // students only
  const savedSearches = useNewMatches(canSave);
  // "Match my preferences": the student's preferences (/account) as the
  // filters, the order kept. Only when one of them has a value.
  const myPrefs = useMyPreferences(canSave);
  const withPrefs = myPrefs.loaded && hasPreferences(myPrefs.prefs);
  function matchPreferences() {
    setBox(null);
    const prefs = readFilters(new URLSearchParams(toJobsParams(myPrefs.prefs)));
    setParams(withView(filtersToParams({ ...prefs, sort: filters.sort })), { replace: true });
  }

  // ---- The map: where it looks, and searching the area it shows.
  const desktop = useMedia(DESKTOP);
  // Where the map starts: the shared position in the URL, if any, read once.
  const [startView] = useState(() => readMapParam(params.get('map')));
  // Once the person has chosen a view (a shared link, or moving the map),
  // changing filters no longer moves the map.
  const [kept, setKept] = useState(Boolean(startView));
  // Desktop: "Search as I move the map" (on by default) keeps the list to the
  // jobs inside the map. Phones: "Search this area" does it once, on request.
  const [follow, setFollow] = useState(true);
  const [box, setBox] = useState(null); // [west, south, east, north] the list is limited to
  const lastBounds = useRef(null);
  const [movedSinceSearch, setMovedSinceSearch] = useState(false);

  // ---- "Use my location": only in this tab's memory. Never put in the URL,
  // never stored, never sent to GigoMe or anyone else.
  const [you, setYou] = useState(null); // [lng, lat]
  const [loc, setLoc] = useState('off'); // off | asking | on | denied | error | unavailable
  const [byDistance, setByDistance] = useState(false);
  function locate() {
    if (!navigator.geolocation) {
      setLoc('unavailable');
      return;
    }
    setLoc('asking');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setYou([p.coords.longitude, p.coords.latitude]);
        setLoc('on');
        setKept(true);
      },
      (e) => setLoc(e && e.code === 1 ? 'denied' : 'error'),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }
    );
  }
  function forgetLocation() {
    setYou(null);
    setByDistance(false);
    setLoc('off');
  }

  function onViewChange(v) {
    lastBounds.current = v.bounds;
    if (v.byUser) {
      setKept(true);
      setMovedSinceSearch(true);
    }
    if (desktop && follow) setBox(v.bounds);
    // Keep the position in the URL, except while "You are here" is shown:
    // the map is then centred on the person, and that mustn't be saved.
    if (!you && (v.byUser || params.get('map'))) {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('map', mapParam(v));
          return next;
        },
        { replace: true }
      );
    }
  }
  function searchThisArea() {
    if (lastBounds.current) setBox(lastBounds.current);
    setMovedSinceSearch(false);
  }
  // Desktop: following the map applies only while the map is shown and the
  // option is on.
  useEffect(() => {
    if (desktop && (view !== 'map' || !follow)) setBox(null);
    if (desktop && view === 'map' && follow && lastBounds.current) setBox(lastBounds.current);
  }, [desktop, view, follow]);

  const distances = useMemo(() => {
    if (!you) return null;
    return new Map(jobs.filter(isMappable).map((j) => [j.id, metresBetween(you, [j.longitude, j.latitude])]));
  }, [you, jobs]);
  const inArea = box ? jobs.filter((j) => isMappable(j) && inBounds(j, box)) : jobs;
  const elsewhere = box ? jobs.filter((j) => !isMappable(j)) : [];
  // Sorted by distance on the page: real listings still come first.
  const listed = byDistance && distances
    ? realFirst([...inArea].sort((a, b) => (distances.has(a.id) ? distances.get(a.id) : Infinity) - (distances.has(b.id) ? distances.get(b.id) : Infinity)))
    : inArea;
  const outside = you && !inLimits(you);

  // The area: next to the keyword from 768px (its label then only for screen
  // readers: "All areas" says what it is), in the folded panel on phones.
  const areaField = (
    <label className="field job-area">
      <span className={wide ? 'sr-only' : undefined}>{t('jobs.area')}</span>
      <select className="select" name="area" value={filters.area} onChange={(e) => setFilter('area', e.target.value)}>
        <option value="">{t('jobs.allAreas')}</option>
        {areas.map((a) => (
          <option key={a.id} value={String(a.id)}>{a.name}</option>
        ))}
        {filters.area && !areas.some((a) => String(a.id) === filters.area) && (
          <option value={filters.area}>{t('jobs.chosenArea')}</option>
        )}
      </select>
    </label>
  );

  return (
    <>
      <div className="jobs-head page-head">
        <h1 className="page-title">{t('jobs.title')}</h1>
        <p className="muted jobs-lead">{t('jobs.lead')}</p>
      </div>

      <form
        className={'job-filters' + (filtersOpen ? ' is-open' : '')}
        aria-label={t('jobs.filtersLabel')}
        onSubmit={(e) => {
          e.preventDefault();
          setFilter('q', cleanKeyword(keyword));
        }}
      >
        {/* From 768px the keyword and the area are a search bar: labelled for
            screen readers (as in the home page's search), the search icon and
            "All areas" say what they are. Phones show the "Keyword" label. */}
        <label className="field job-keyword">
          <span className="job-keyword-label">{t('jobs.keyword')}</span>
          <svg className="icon job-keyword-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
          <input
            className="input"
            type="search"
            name="q"
            placeholder={t('jobs.keywordPlaceholder')}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            enterKeyHint="search"
          />
        </label>
        {wide && areaField}
        <button
          type="button"
          className="btn btn-secondary job-filters-toggle"
          aria-expanded={filtersOpen}
          aria-controls="job-filters-more"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          {t('jobs.filters')}
          {folded > 0 && (
            <>
              <span className="filter-count" aria-hidden="true">{folded}</span>
              <span className="sr-only">{t('jobs.filtersActive', { count: folded })}</span>
            </>
          )}
        </button>
        <div className="job-filters-more" id="job-filters-more">
        {!wide && areaField}
        <label className="field">
          {t('jobs.category')}
          <select className="select" name="category" value={filters.category} onChange={(e) => setFilter('category', e.target.value)}>
            <option value="">{t('jobs.any')}</option>
            {CATEGORIES.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="field">
          {t('jobs.type')}
          <select className="select" name="type" value={filters.type} onChange={(e) => setFilter('type', e.target.value)}>
            <option value="">{t('jobs.anyType')}</option>
            {JOB_TYPES.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="field">
          {t('jobs.italian')}
          <select className="select" name="italian" value={filters.italian} onChange={(e) => setFilter('italian', e.target.value)}>
            <option value="">{t('jobs.anyLevel')}</option>
            <option value="none">{t('italian.none')}</option>
            <option value="basic">{t('jobs.basicAtMost')}</option>
          </select>
        </label>
        <label className="field">
          {t('jobs.remote')}
          <select className="select" name="remote" value={filters.remote} onChange={(e) => setFilter('remote', e.target.value)}>
            <option value="">{t('jobs.any')}</option>
            <option value="yes">{t('jobs.remoteYes')}</option>
            <option value="no">{t('jobs.onSite')}</option>
          </select>
        </label>
        <label className="field">
          {t('jobs.hours')}
          <select className="select" name="hours" value={filters.hours} onChange={(e) => setFilter('hours', e.target.value)}>
            <option value="">{t('jobs.anyHours')}</option>
            {MAX_HOURS_OPTIONS.map((h) => (
              <option key={h} value={String(h)}>{t('jobs.upToHours', { hours: h })}</option>
            ))}
          </select>
        </label>
        <label className="field">
          {t('jobs.freq.label')}
          <select className="select" name="freq" value={filters.freq} onChange={(e) => setFilter('freq', e.target.value)}>
            <option value="">{t('jobs.any')}</option>
            {FREQUENCIES.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <MinPay value={filters.minpay} onChange={(v) => setFilter('minpay', v)} />
        <fieldset className="chip-filter">
          <legend>
            {t('jobs.when')} <span className="chip-filter-note">{t('jobs.whenNote')}</span>
            <span className="chip-filter-sep" aria-hidden="true"> · </span>
            <span className="chip-filter-hint" id="when-hint">{scheduleHoursLine()}</span>
          </legend>
          <div className="chips">
            {SCHEDULES.filter(([v]) => v !== 'flexible').map(([value, label]) => (
              <button key={value} type="button" className="chip" aria-pressed={filters.when.includes(value)} onClick={() => toggleIn('when', value)}>
                {label}<span className="sr-only">, {SCHEDULE_HOURS[value]}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="chip-filter">
          <legend>{t('jobs.languages')}</legend>
          <div className="chips">
            {LANGUAGES.map(([value, label]) => (
              <button key={value} type="button" className="chip" aria-pressed={filters.lang.includes(value)} onClick={() => toggleIn('lang', value)}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        </div>
      </form>

      <div className={withPrefs ? 'jobs-status with-prefs' : 'jobs-status'}>
        <span className="muted tnum" aria-live="polite">
          {status === 'ready'
            ? box
              ? t('jobs.inArea', { count: inArea.length }) +
                (elsewhere.length ? ' · ' + t('jobs.elsewhereCount', { count: elsewhere.length }) : '')
              : t('jobs.count', { count: jobs.length })
            : status === 'loading' ? t('jobs.loading') : ''}
        </span>
        {withPrefs && (
          <>
            <div className="prefs-match">
              <button type="button" className="btn btn-secondary btn-sm" onClick={matchPreferences}>{t('prefs.match')}</button>
            </div>
            {/* Phones: the count and the button on one line, the rest under them (preferences.css). */}
            <span className="jobs-status-break" aria-hidden="true" />
          </>
        )}
        {box && !desktop && (
          <button type="button" className="btn-link" onClick={() => setBox(null)}>{t('jobs.showAll')}</button>
        )}
        {filtered && (
          <button type="button" className="btn-link tap-44" onClick={clearFilters}>{t('jobs.clearFilters')}</button>
        )}
        <label className="sort-select">
          <span className="muted sort-word">{t('jobs.sort')}</span>
          <select className="select" name="sort" value={filters.sort} onChange={(e) => setFilter('sort', e.target.value)}>
            <option value="">{t('jobs.sortRecommended')}</option>
            <option value="newest">{t('jobs.sortNewest')}</option>
            <option value="pay">{t('jobs.sortPay')}</option>
          </select>
        </label>
        <div className="view-toggle" role="group" aria-label={t('jobs.viewLabel')}>
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>{t('jobs.list')}</button>
          <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}>{t('jobs.map')}</button>
        </div>
      </div>

      {filters.minpay && !filters.nohourly && hidden && hidden.total > 0 && (
        <p className="pay-note-hidden" role="status">
          {t('jobs.hidden', { count: hidden.total, kinds: hiddenKinds(hidden) })}{' '}
          <button type="button" className="btn-link" onClick={() => setFilter('nohourly', 'yes')}>
            {t('jobs.showHidden', { count: hidden.total })}
          </button>
        </p>
      )}
      {filters.minpay && filters.nohourly && (
        <p className="pay-note-hidden">
          {t('jobs.alsoShowing')}{' '}
          <button type="button" className="btn-link" onClick={() => setFilter('nohourly', '')}>{t('jobs.hideThem')}</button>
        </p>
      )}

      {canSave && filtered && (
        <SaveSearch key={searchParamsText(filters)} filters={filters} areas={areas}
          hint={savedSearches.loaded && !savedSearches.isSaved(filters)} />
      )}

      {(view === 'map' || you) && (
        <div className="locate-row">
          {loc !== 'on' ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={locate} disabled={loc === 'asking'}>
              <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="7" /></svg>
              {loc === 'asking' ? t('jobs.findingYou') : t('jobs.useLocation')}
            </button>
          ) : (
            <>
              <label className="check locate-sort">
                <input type="checkbox" checked={byDistance} onChange={(e) => setByDistance(e.target.checked)} /> {t('jobs.sortDistance')}
              </label>
              <button type="button" className="btn-link" onClick={forgetLocation}>{t('jobs.stopLocation')}</button>
            </>
          )}
          <span className="locate-note muted">{t('jobs.locationNote')}</span>
          {loc === 'denied' && <span className="err locate-msg" role="alert">{t('jobs.locDenied')}</span>}
          {loc === 'error' && <span className="err locate-msg" role="alert">{t('jobs.locError')}</span>}
          {loc === 'unavailable' && <span className="err locate-msg" role="alert">{t('jobs.locUnavailable')}</span>}
          {outside && <span className="muted locate-msg">{t('jobs.locOutside')}</span>}
        </div>
      )}

      <div className={'jobs-results' + (view === 'map' ? ' with-map' : '')}>
      <div className="jobs-list-col">

      {status === 'error' && (
        <div className="empty-state" role="alert">
          <p><strong>{t('jobs.loadError')}</strong></p>
          <p className="muted">{t('jobs.checkConnection')}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRetry((n) => n + 1)}>{t('common.tryAgain')}</button>
        </div>
      )}

      {status === 'ready' && jobs.length === 0 && !filtered && (
        <div className="empty-state">
          <p><strong>{t('jobs.noneTitle')}</strong></p>
          <p className="muted">{t('jobs.noneText', { email: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> })}</p>
        </div>
      )}

      {status === 'ready' && jobs.length === 0 && filtered && <NoMatch filters={filters} onClear={clearFilters} />}

      {box && status === 'ready' && jobs.length > 0 && inArea.length === 0 && (
        <div className="empty-state">
          <p><strong>{t('jobs.noneInAreaTitle')}</strong></p>
          <p className="muted">{elsewhere.length ? t('jobs.noneInAreaTextRemote') : t('jobs.noneInAreaText')}</p>
        </div>
      )}

      {listed.length > 0 && status !== 'error' && (
        <ul className={'role-list job-list' + (status === 'loading' ? ' is-loading' : '')}>
          {listed.map((job) => (
            <JobCard key={job.id} job={job} distance={distances && distances.has(job.id) ? distanceLabel(distances.get(job.id)) : null} />
          ))}
        </ul>
      )}

      {elsewhere.length > 0 && status !== 'error' && (
        <section className="jobs-elsewhere" aria-labelledby="elsewhere-title">
          <h2 id="elsewhere-title" className="jobs-elsewhere-title">{t('jobs.elsewhereTitle')}</h2>
          <p className="muted jobs-elsewhere-note">{t('jobs.elsewhereNote')}</p>
          <ul className="role-list job-list">
            {elsewhere.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </ul>
        </section>
      )}
      </div>
      {view === 'map' && status !== 'error' && (
        <div className="jobs-map-col">
          <Suspense fallback={<div className="jobs-map jobs-map-loading" role="status">{t('map.loading')}</div>}>
            <JobsMap jobs={jobs} onOpenJob={(id) => navigate(`/jobs/${id}`)} view={startView} autoFit={!kept} onViewChange={onViewChange} you={inLimits(you || [0, 0]) ? you : null}>
              {desktop ? (
                <label className="map-follow">
                  <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> {t('map.followSearch')}
                </label>
              ) : (
                movedSinceSearch && (
                  <button type="button" className="map-search-area" onClick={searchThisArea}>{t('map.searchArea')}</button>
                )
              )}
            </JobsMap>
          </Suspense>
          {status === 'ready' && jobs.length > 0 && jobs.some((j) => !isMappable(j)) && (
            <p className="jobs-map-aside muted">
              {t('jobs.mapAside', { count: jobs.filter((j) => !isMappable(j)).length })}
            </p>
          )}
        </div>
      )}
      </div>
    </>
  );
}

// The filters other than the keyword, as named in the advice below.
const FILTER_WORDS = labelMap('jobs.filterWord', FOLDED_FILTERS);
const orList = (t, words) => (words.length > 1 ? t('jobs.orList', { first: words.slice(0, -1).join(', '), last: words[words.length - 1] }) : words[0]);

// No job matches: advice for what is actually set (the keyword, other
// filters, or both).
function NoMatch({ filters, onClear }) {
  const t = useT();
  const set = FOLDED_FILTERS.filter((name) => isSet(filters, name)).map((name) => FILTER_WORDS[name]);
  const q = filters.q;
  let title, advice;
  if (q && !set.length) {
    title = t('jobs.noMatchQ', { q });
    advice = t('jobs.noMatchQAdvice');
  } else if (q) {
    title = t('jobs.noMatchQFilters', { q });
    advice = t('jobs.noMatchQFiltersAdvice', { filters: orList(t, set) });
  } else {
    title = t('jobs.noMatch');
    advice = set.length > 1 ? t('jobs.removeOne', { filters: orList(t, set) }) : t('jobs.removeThe', { filter: set[0] });
  }
  return (
    <div className="empty-state">
      <p><strong>{title}</strong></p>
      <p className="muted">{advice}</p>
      <button type="button" className="btn btn-secondary btn-sm tap-44" onClick={onClear}>
        {q && !set.length ? t('jobs.clearKeyword') : t('jobs.clearFilters')}
      </button>
    </div>
  );
}

// "Save this search": students keep the current filters under a name, on
// /saved. Only they can see it; nothing is emailed. hint: these filters
// aren't one of their saved searches yet, so the button is part of the line
// "Save this search to see new matches in Saved jobs." (the number on
// "Saved jobs" in the header counts them, newMatches.js).
function SaveSearch({ filters, areas, hint }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [state, setState] = useState({ busy: false, error: '', done: false });
  // Focus follows the form (its name field, back to the button on Cancel, the
  // confirmation once saved), so keyboard users don't land at the top.
  const focusNext = useRef(false);
  const target = useRef(null);
  useEffect(() => {
    if (focusNext.current && target.current) target.current.focus();
    focusNext.current = false;
  }, [open, state.done]);
  if (state.done) {
    return (
      <p className="save-search-done" role="status" tabIndex={-1} ref={target}>
        {t('jobs.searchSaved', { link: (s) => <Link to="/saved#saved-searches">{s}</Link> })}
      </p>
    );
  }
  if (!open) {
    const button = (words) => (
      <button type="button" className="btn-link" ref={target} onClick={() => { setName(searchSummary(filters, areas).slice(0, 60)); focusNext.current = true; setOpen(true); }}>
        {words}
      </button>
    );
    return (
      <p className={hint ? 'save-search-open save-search-hint-line' : 'save-search-open'}>
        {hint ? t('jobs.saveSearchHint', { button }) : button(t('jobs.saveSearch'))}
      </p>
    );
  }
  return (
    <form className="save-search" onSubmit={async (e) => {
      e.preventDefault();
      if (!name.trim()) {
        setState({ busy: false, error: t('jobs.searchNameRequired'), done: false });
        return;
      }
      setState({ busy: true, error: '', done: false });
      try {
        await saveSearch(name, filters);
        focusNext.current = true;
        setState({ busy: false, error: '', done: true });
      } catch (err) {
        setState({ busy: false, error: err.message, done: false });
      }
    }}>
      <label className="field save-search-name">
        {t('jobs.searchName')}
        <input className="input" name="search_name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} ref={target} />
      </label>
      <div className="save-search-buttons">
        <button type="submit" className="btn btn-primary btn-sm" disabled={state.busy}>{state.busy ? t('jobs.saving') : t('common.save')}</button>
        <button type="button" className="btn btn-tertiary btn-sm" onClick={() => { focusNext.current = true; setOpen(false); }}>{t('common.cancel')}</button>
      </div>
      <p className="field-hint save-search-hint">{t('jobs.searchHint')}</p>
      {state.error && <p className="err" role="alert">{state.error}</p>}
    </form>
  );
}

// "Minimum pay": a slider in € an hour (by the hourly equivalent, which
// hourly and monthly pay have). The list follows once the slider rests.
function MinPay({ value, onChange }) {
  const t = useT();
  const [v, setV] = useState(Number(value) || 0);
  useEffect(() => setV(Number(value) || 0), [value]);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  function move(next) {
    setV(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange(next > 0 ? String(next) : ''), 350);
  }
  return (
    <label className="field min-pay">
      <span className="min-pay-label">
        {t('jobs.minPay')} <output className="min-pay-value tnum" htmlFor="min-pay">{v > 0 ? t('pay.hour', { amount: v }) : t('jobs.any')}</output>
      </span>
      <input id="min-pay" className="min-pay-range" type="range" name="minpay" min={0} max={MAX_MIN_PAY} step={1} value={v}
        onChange={(e) => move(Number(e.target.value))} aria-valuetext={v > 0 ? t('jobs.minPayValue', { amount: v }) : t('jobs.anyPay')} />
      <span className="field-hint min-pay-hint">{t('jobs.minPayHint')}</span>
    </label>
  );
}
