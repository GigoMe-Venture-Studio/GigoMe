import { useEffect, useState } from 'react';

// Whether a CSS media query matches now, updated when it changes (a window
// resized or a phone turned). False where matchMedia doesn't exist.
export const matches = (query) => typeof window !== 'undefined' && Boolean(window.matchMedia) && window.matchMedia(query).matches;

export function useMedia(query) {
  const [match, setMatch] = useState(() => matches(query));
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}
