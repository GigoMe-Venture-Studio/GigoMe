import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { fetchAreas } from '../lib/areas.js';
import { CATEGORY_LABEL, LANGUAGE_LABEL, SCHEDULE_HOURS, SCHEDULE_LABEL } from '../lib/jobs.js';
import { clearMyPreferences, saveMyPreferences, useMyPreferences } from '../lib/myPreferences.js';
import { PREF_VALUES, completeness } from '../lib/preferences.js';
import { useT } from '../lib/useLang.js';
import ProfileProgress from './ProfileProgress.jsx';

// The pay amounts offered, € an hour (a saved amount outside them is added).
const PAY_STEPS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 25, 30];
// The select's value for "not answered yet" (the key isn't stored).
const UNSET = '-';

// "What you're looking for" on /account (#preferences), students only: the
// profile's completeness and the seven preferences, each with "No
// preference". Optional; employers never see them (myPreferences.js).
// profile: the saved full_name, degree_level and graduation_year.
export default function PreferencesSection({ profile }) {
  const t = useT();
  const saved = useMyPreferences(true);
  const [values, setValues] = useState(null); // the form, once loaded
  const [status, setStatus] = useState({ kind: 'idle', message: '' });
  const [areas, setAreas] = useState([]);
  const section = useRef(null);
  const location = useLocation();

  useEffect(() => {
    fetchAreas().then(setAreas).catch(() => setAreas([]));
  }, []);
  useEffect(() => {
    if (saved.loaded && values === null) setValues(saved.prefs);
  }, [saved.loaded, saved.prefs, values]);
  // /account#preferences ("Add preferences" on the home page): there once
  // the section is shown.
  const shown = values !== null;
  useEffect(() => {
    if (shown && location.hash === '#preferences' && section.current) section.current.scrollIntoView({ block: 'start' });
  }, [shown, location.hash]);

  const percent = completeness(profile, saved.prefs);

  function change(key, value) {
    setValues((v) => {
      const next = { ...v };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });
    if (status.kind !== 'busy') setStatus({ kind: 'idle', message: '' });
  }
  const onSelect = (key) => (e) => change(key, e.target.value === UNSET ? undefined : e.target.value);
  const selectValue = (key) => (values && key in values ? values[key] : UNSET);
  // Chips: "No preference" or any of the values; none pressed is not answered.
  function toggle(key, value) {
    const now = values && Array.isArray(values[key]) ? values[key] : null;
    if (value === null) return change(key, now && now.length === 0 ? undefined : []);
    const list = now || [];
    const next = list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
    change(key, next.length ? next : undefined);
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (status.kind === 'busy') return;
    setStatus({ kind: 'busy', message: '' });
    try {
      await saveMyPreferences(values, saved.id);
      setStatus({ kind: 'saved', message: t('prefs.saved') });
    } catch (err) {
      setStatus({ kind: 'error', message: err.message });
    }
  }
  async function onClear() {
    if (status.kind === 'busy') return;
    setStatus({ kind: 'busy', message: '' });
    try {
      await clearMyPreferences();
      setValues({});
      setStatus({ kind: 'saved', message: t('prefs.cleared') });
    } catch (err) {
      setStatus({ kind: 'error', message: err.message });
    }
  }

  const saveButton = (
    <button type="submit" className="btn btn-primary" disabled={status.kind === 'busy'}>
      {status.kind === 'busy' ? t('account.saving') : t('prefs.save')}
    </button>
  );
  const pay = values && values.minpay && !PAY_STEPS.includes(Number(values.minpay)) ? [...PAY_STEPS, Number(values.minpay)].sort((a, b) => a - b) : PAY_STEPS;
  const chips = (key, legend, labels, extra = {}) => {
    const now = values && Array.isArray(values[key]) ? values[key] : null;
    return (
      <fieldset className="prefs-chips">
        <legend>{legend}</legend>
        <div className="chips">
          <button type="button" className="chip" aria-pressed={Boolean(now && now.length === 0)} onClick={() => toggle(key, null)}>
            {t('prefs.none')}
          </button>
          {PREF_VALUES[key].map((value) => (
            <button key={value} type="button" className="chip" aria-pressed={Boolean(now && now.includes(value))} onClick={() => toggle(key, value)}>
              {labels[value]}
              {extra[value] && <span className="sr-only">, {extra[value]}</span>}
            </button>
          ))}
        </div>
      </fieldset>
    );
  };

  return (
    <section id="preferences" ref={section} className="account-section prefs" aria-labelledby="prefs-title">
      <h2 id="prefs-title">{t('prefs.title')}</h2>
      {saved.loaded && <ProfileProgress percent={percent} />}
      <p className="prefs-lead">{t('prefs.lead')}</p>
      {saved.error ? (
        <p className="err" role="alert">{t('prefs.loadError')}</p>
      ) : !shown ? (
        <p className="muted prefs-loading">{t('common.loading')}</p>
      ) : (
        <form className="auth-form prefs-form" onSubmit={onSubmit} noValidate>
          <label className="field">
            {t('jobs.area')}
            <select className="select" name="pref_area" value={selectValue('area')} onChange={onSelect('area')}>
              <option value={UNSET}>{t('profile.choose')}</option>
              <option value="">{t('prefs.none')}</option>
              {areas.map((a) => (
                <option key={a.id} value={String(a.id)}>{a.name}</option>
              ))}
              {values.area && !areas.some((a) => String(a.id) === values.area) && (
                <option value={values.area}>{t('jobs.chosenArea')}</option>
              )}
            </select>
          </label>
          <label className="field">
            {t('jobs.category')}
            <select className="select" name="pref_category" value={selectValue('category')} onChange={onSelect('category')}>
              <option value={UNSET}>{t('profile.choose')}</option>
              <option value="">{t('prefs.none')}</option>
              {PREF_VALUES.category.map((value) => (
                <option key={value} value={value}>{CATEGORY_LABEL[value]}</option>
              ))}
            </select>
          </label>
          {chips('when', t('jobs.when'), SCHEDULE_LABEL, SCHEDULE_HOURS)}
          <label className="field">
            {t('jobs.freq.label')}
            <select className="select" name="pref_freq" value={selectValue('freq')} onChange={onSelect('freq')}>
              <option value={UNSET}>{t('profile.choose')}</option>
              <option value="">{t('prefs.none')}</option>
              {PREF_VALUES.freq.map((value) => (
                <option key={value} value={value}>{t('jobs.freq.' + value)}</option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('jobs.italian')}
            <select className="select" name="pref_italian" value={selectValue('italian')} onChange={onSelect('italian')}>
              <option value={UNSET}>{t('profile.choose')}</option>
              <option value="">{t('prefs.none')}</option>
              <option value="none">{t('italian.none')}</option>
              <option value="basic">{t('jobs.basicAtMost')}</option>
            </select>
          </label>
          <label className="field">
            {t('jobs.minPay')}
            <select className="select" name="pref_minpay" value={selectValue('minpay')} onChange={onSelect('minpay')}>
              <option value={UNSET}>{t('profile.choose')}</option>
              <option value="">{t('prefs.none')}</option>
              {pay.map((amount) => (
                <option key={amount} value={String(amount)}>{t('student.summary.minPay', { amount })}</option>
              ))}
            </select>
            <span className="field-hint">{t('jobs.minPayHint')}</span>
          </label>
          {chips('lang', t('jobs.languages'), LANGUAGE_LABEL)}
          {status.kind === 'error' && <p className="err" role="alert">{status.message}</p>}
          <p className="account-saved" role="status">{status.kind === 'saved' ? status.message : ''}</p>
          {saved.id ? (
            <div className="account-choice">
              {saveButton}
              <button type="button" className="btn btn-secondary" onClick={onClear} disabled={status.kind === 'busy'}>
                {t('prefs.clear')}
              </button>
            </div>
          ) : saveButton}
        </form>
      )}
    </section>
  );
}
