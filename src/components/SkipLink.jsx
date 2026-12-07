import { useT } from '../lib/useLang.js';

// "Skip to content": the first thing Tab reaches on every page, .sr-only
// until it has focus (site.css). It moves focus to the page's <main> (there is one
// per page) without touching the address, so no "#" is added to the URL and
// ScrollToTop isn't involved.
export default function SkipLink() {
  const t = useT();
  function skip(e) {
    const main = document.querySelector('main');
    if (!main) return;
    e.preventDefault();
    if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
    main.focus({ preventScroll: true });
    main.scrollIntoView({ block: 'start' });
  }
  return (
    <a className="skip-link sr-only" href="#main" onClick={skip}>
      {t('common.skipToContent')}
    </a>
  );
}
