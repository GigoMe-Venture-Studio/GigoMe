// The number on "Saved jobs" in the header: new jobs for the logged-in
// student's saved searches, that is live jobs published after each search's
// last_seen_at (which opening the search from /saved resets), each job
// counted once however many searches it matches. Followed companies aren't
// counted: they have no "last looked" time (their new jobs are listed on
// /saved for 14 days).
//
// Loaded once per page load, for students only: the searches, then one
// count for all of them (searchMatch.js). Again after /saved and after a
// search is saved or deleted (refreshNewMatches()). Nothing is stored in the
// browser. It also tells /jobs whether its filters are already a saved
// search (the "Save this search" hint).
import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from './supabase.js';
import { useSession } from './useSession.js';
import { countLiveJobs, fetchJobs, filtersToParams, readFilters } from './jobs.js';
import { newMatchesFilter } from './searchMatch.js';

const EMPTY = { userId: null, loaded: false, error: false, count: 0, keys: new Set() };
let state = EMPTY;
let running = null;
let again = false;
const listeners = new Set();
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const set = (patch) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

// The same search whatever the order of its link or the older names in it
// (readFilters() reads those); sorting isn't part of a search.
export const searchKey = (filters) => new URLSearchParams(filtersToParams({ ...filters, sort: '' })).toString();

// New jobs for these saved searches, each counted once.
export async function countNewMatches(searches) {
  if (!searches.length) return 0;
  const list = searches.map((s) => ({ filters: readFilters(new URLSearchParams(s.params || '')), since: s.last_seen_at }));
  const filter = newMatchesFilter(list);
  if (filter) {
    try {
      return await countLiveJobs(filter);
    } catch {
      // Asked another way below.
    }
  }
  // If the database didn't take the combined question: each search as /saved
  // asks it (fetchSavedSearches() in student.js), the jobs counted once.
  const ids = new Set();
  await Promise.all(
    list.map(async ({ filters, since }) => {
      const after = new Date(since).getTime();
      for (const j of await fetchJobs(filters)) {
        if (j.published_at && new Date(j.published_at).getTime() > after) ids.add(j.id);
      }
    })
  );
  return ids.size;
}

// The student's preferences (is_preferences, myPreferences.js) are left out:
// they aren't counted, and "Save this search" doesn't treat them as saved.
async function load() {
  const { data, error } = await supabase.from('saved_searches').select('id, params, last_seen_at').eq('is_preferences', false);
  if (error) throw error;
  const searches = data || [];
  const count = await countNewMatches(searches);
  return { count, keys: new Set(searches.map((s) => searchKey(readFilters(new URLSearchParams(s.params || ''))))) };
}

function start(userId) {
  if (running) {
    again = true;
    return;
  }
  running = load()
    .then((r) => state.userId === userId && set({ loaded: true, error: false, ...r }))
    .catch(() => state.userId === userId && set({ loaded: true, error: true }))
    .finally(() => {
      running = null;
      const rerun = again;
      again = false;
      if (rerun && state.userId) start(state.userId);
    });
}

// enabled: the account is a student's. Nothing is asked for anyone else.
function ensure(userId, enabled) {
  if (!userId) {
    if (state.userId) set(EMPTY);
    return;
  }
  if (!enabled || !supabase || state.userId === userId) return;
  set({ ...EMPTY, userId });
  start(userId);
}

// Load it again (after /saved, or a search saved or deleted).
export function refreshNewMatches() {
  if (state.userId) start(state.userId);
}

// { loaded, count, isSaved(filters) } for the logged-in student; count 0 and
// nothing saved for anyone else.
export function useNewMatches(enabled) {
  const { session, loading } = useSession();
  const userId = session ? session.user.id : null;
  useEffect(() => {
    if (!loading) ensure(userId, enabled);
  }, [userId, loading, enabled]);
  const snap = useSyncExternalStore(subscribe, () => state);
  const mine = Boolean(enabled) && snap.userId === userId;
  return {
    loaded: mine && snap.loaded && !snap.error,
    count: mine ? snap.count : 0,
    isSaved: (filters) => mine && snap.keys.has(searchKey(filters))
  };
}
