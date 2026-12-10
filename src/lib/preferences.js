// A student's preferences ("What you're looking for" on /account): what
// kind of job they want, kept as one saved search with is_preferences set,
// its params in the same format as the /jobs address (area, category, when,
// freq, italian, minpay, lang), so toJobsParams() is a /jobs query as it
// stands. Only /jobs filters are stored, nothing else.
//
// Each of the seven can be:
//   not answered     the key isn't there
//   "No preference"  the key is there with an empty value (area=)
//   a choice         area=3, when=weekends%2Cweekday_evenings ...
// "No preference" counts as answered for completeness() but filters
// nothing. No imports, so it is unit-tested (tests/unit/preferences.test.mjs,
// which also checks the values below match the /jobs filters in jobs.js and
// schedules.js).

export const PREF_KEYS = ['area', 'category', 'when', 'freq', 'italian', 'minpay', 'lang'];
// Several choices each, written as a comma list in list order, as on /jobs.
export const LIST_KEYS = ['when', 'lang'];
export const MAX_MIN_PAY = 30; // € an hour, as the /jobs slider

// The values each one takes, in the order the /jobs filters show them.
// "When" offers the four times /jobs offers: flexible jobs always match.
export const PREF_VALUES = {
  category: ['hospitality', 'retail', 'tutoring_education', 'office_admin', 'marketing_social', 'events', 'tech', 'childcare', 'pet_care', 'home_help', 'other'],
  when: ['weekday_mornings', 'weekday_afternoons', 'weekday_evenings', 'weekends'],
  freq: ['one_off', 'recurring'],
  italian: ['none', 'basic'],
  lang: ['en', 'it', 'es', 'fr', 'de', 'zh', 'ar', 'other']
};

const isList = (key) => LIST_KEYS.includes(key);
const whole = (s, min, max) => (/^\d{1,5}$/.test(s) && Number(s) >= min && Number(s) <= max ? String(Number(s)) : null);

// One answer, cleaned: '' or [] for "No preference", the value(s), or null
// when it isn't a value /jobs knows (then it counts as not answered).
function cleanValue(key, value) {
  if (isList(key)) {
    const asked = Array.isArray(value) ? value.map(String) : String(value ?? '').split(',');
    const wanted = asked.map((v) => v.trim()).filter(Boolean);
    if (!wanted.length) return [];
    const kept = PREF_VALUES[key].filter((v) => wanted.includes(v));
    return kept.length ? kept : null;
  }
  const v = String(value ?? '').trim();
  if (v === '') return '';
  if (key === 'area') return whole(v, 1, 32767);
  if (key === 'minpay') return whole(v, 1, MAX_MIN_PAY);
  return PREF_VALUES[key].includes(v) ? v : null;
}

// Only the seven keys, each cleaned; anything else is dropped.
export function cleanPreferences(prefs) {
  const out = {};
  for (const key of PREF_KEYS) {
    if (!prefs || !Object.prototype.hasOwnProperty.call(prefs, key) || prefs[key] == null) continue;
    const v = cleanValue(key, prefs[key]);
    if (v !== null) out[key] = v;
  }
  return out;
}

// The stored params (a query string) as { key: value }: lists as arrays.
export function parsePreferences(text) {
  const params = new URLSearchParams(String(text || ''));
  const raw = {};
  for (const key of PREF_KEYS) if (params.has(key)) raw[key] = params.get(key);
  return cleanPreferences(raw);
}

// The params to store, keys in PREF_KEYS order. Empty keys are kept
// ("area="): they are the "No preference" answers.
export function serializePreferences(prefs) {
  const clean = cleanPreferences(prefs);
  const out = new URLSearchParams();
  for (const key of PREF_KEYS) {
    if (!(key in clean)) continue;
    out.append(key, isList(key) ? clean[key].join(',') : clean[key]);
  }
  return out.toString();
}

// The /jobs filters they make: the answers with a value only, as /jobs
// writes them ({ area: '3', when: 'weekday_evenings,weekends' }).
export function toJobsParams(prefs) {
  const clean = cleanPreferences(prefs);
  const out = {};
  for (const key of PREF_KEYS) {
    const v = clean[key];
    if (isList(key) ? v && v.length : v) out[key] = isList(key) ? v.join(',') : v;
  }
  return out;
}

// At least one answer that filters something.
export const hasPreferences = (prefs) => Object.keys(toJobsParams(prefs)).length > 0;

// "Your profile is 60% complete": ten items, 10% each. Full name, degree
// level and graduation year when set; each of the seven preferences when
// answered, "No preference" included.
export const COMPLETENESS_ITEMS = 10;
export function completeness(profile, prefs) {
  const p = profile || {};
  const answered = cleanPreferences(prefs);
  const done = [String(p.full_name || '').trim(), p.degree_level, p.graduation_year].filter(Boolean).length
    + PREF_KEYS.filter((key) => key in answered).length;
  return Math.round((done * 100) / COMPLETENESS_ITEMS);
}
