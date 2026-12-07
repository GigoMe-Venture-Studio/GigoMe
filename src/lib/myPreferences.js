// The logged-in student's preferences in the database: one saved_searches
// row with is_preferences (at most one per student, a unique index; set only
// when it's inserted). Only its params change afterwards. It counts toward
// the 20 saved searches and the daily limit on saves, but it is never listed
// on /saved, never counted in the "Saved jobs" number and never compared with
// "Save this search" (those ask for is_preferences = false). Students only:
// the database refuses everyone else, and nothing here asks for anyone else.
// What the values mean: preferences.js.
import { useEffect, useState } from 'react';
import { supabase } from './supabase.js';
import { useSession } from './useSession.js';
import { dailyLimitMessage } from './limits.js';
import { t } from './i18n.js';
import { parsePreferences, serializePreferences } from './preferences.js';

// The row's name: required by the table, never shown, the same for everyone.
const ROW_NAME = 'Preferences'; // i18n-ignore: a stored value, never shown
const MAX_SAVED_SEARCHES = 20;

// Pages that show preferences load them again when they change.
const CHANGED = 'gigome:preferences-changed';
const announce = () => window.dispatchEvent(new Event(CHANGED));

// { id, prefs }: id null and prefs {} when the student has none.
export async function fetchMyPreferences() {
  const { data, error } = await supabase.from('saved_searches').select('id, params').eq('is_preferences', true).maybeSingle();
  if (error) throw error;
  return data ? { id: data.id, prefs: parsePreferences(data.params) } : { id: null, prefs: {} };
}

function saveError(error) {
  const limit = dailyLimitMessage(error);
  if (limit) return new Error(limit);
  if (/up to 20/i.test(error.message || '')) return new Error(t('prefs.limit', { max: MAX_SAVED_SEARCHES }));
  return new Error(t('prefs.saveError'));
}

// Saves them: a new row the first time, else only its params. Returns the
// row's id (null when there was nothing to keep). Nothing answered at all is
// the same as "Clear my preferences".
export async function saveMyPreferences(prefs, id, again = false) {
  const params = serializePreferences(prefs);
  if (!params) {
    if (id) await clearMyPreferences();
    else announce();
    return null;
  }
  if (id) {
    const { data: changed, error } = await supabase.from('saved_searches').update({ params }).eq('id', id).eq('is_preferences', true).select('id');
    if (error) throw saveError(error);
    // Cleared meanwhile in another tab: nothing was changed, so save them anew.
    if (changed && changed.length) {
      announce();
      return id;
    }
  }
  const { data, error } = await supabase
    .from('saved_searches')
    .insert({ name: ROW_NAME, params, is_preferences: true })
    .select('id')
    .single();
  if (error) {
    // Saved meanwhile in another tab: change that one.
    if (error.code === '23505') {
      const mine = await fetchMyPreferences().catch(() => ({ id: null }));
      if (mine.id && !again) return saveMyPreferences(prefs, mine.id, true);
    }
    throw saveError(error);
  }
  announce();
  return data ? data.id : null;
}

// "Clear my preferences": deletes the row.
export async function clearMyPreferences() {
  const { error } = await supabase.from('saved_searches').delete().eq('is_preferences', true);
  if (error) throw new Error(t('prefs.clearError'));
  announce();
}

// { loaded, error, id, prefs } for the logged-in student. enabled: the account is
// a student's (nothing is asked for anyone else). Loaded again when they're
// saved or cleared.
export function useMyPreferences(enabled) {
  const { session, loading } = useSession();
  const userId = session ? session.user.id : null;
  const [state, setState] = useState({ key: null, loaded: false, error: false, id: null, prefs: {} });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((n) => n + 1);
    window.addEventListener(CHANGED, bump);
    return () => window.removeEventListener(CHANGED, bump);
  }, []);
  const key = !loading && enabled && userId && supabase ? userId : null;
  useEffect(() => {
    if (!key) return undefined;
    let active = true;
    fetchMyPreferences()
      .then((r) => active && setState({ key, loaded: true, error: false, ...r }))
      .catch(() => active && setState({ key, loaded: false, error: true, id: null, prefs: {} }));
    return () => {
      active = false;
    };
  }, [key, version]);
  return state.key === key && key ? state : { key, loaded: false, error: false, id: null, prefs: {} };
}
