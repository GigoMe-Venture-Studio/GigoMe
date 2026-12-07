import { useId } from 'react';
import { useT } from '../lib/useLang.js';

// "Your profile is 60% complete" with a native <progress> bar (purple on a
// mist track, preferences.css), on /account and the home page. text: the
// sentence, when the page says more than the percentage (the home page).
export default function ProfileProgress({ percent, text = null }) {
  const t = useT();
  const id = useId();
  return (
    <div className="profile-progress">
      <p className="profile-progress-text" id={id}>{text || t('prefs.complete', { n: percent })}</p>
      <progress className="profile-progress-bar" max={100} value={percent} aria-labelledby={id} />
    </div>
  );
}
