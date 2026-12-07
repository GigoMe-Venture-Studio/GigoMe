import { Link } from 'react-router';
import { CONTACT_EMAIL } from '../lib/contact.js';
import { SOCIAL_LINKS } from '../lib/social.js';
import { useOpenFeedback } from './Feedback.jsx';
import { useSession } from '../lib/useSession.js';
import { useT } from '../lib/useLang.js';

// What screen readers hear for each icon link (no visible text).
const LABEL_KEY = { linkedin: 'footer.linkedin', instagram: 'footer.instagram' };

// The footer on every page (rendered once in App.jsx).
export default function SiteFooter() {
  const t = useT();
  const openFeedback = useOpenFeedback();
  const { session, loading } = useSession();
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="brand">
          <Link className="footer-logo" to="/">
            <img src="/brand/footer-wordmark.webp" alt="GigoMe" width="132" height="30" />
          </Link>
          <span className="muted">{t('footer.tagline')}</span>
          <p className="footer-help">
            {t('footer.help')} <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
        </div>
        <nav aria-label={t('footer.nav')}>
          {!session && !loading && <Link to="/employers">{t('header.forEmployers')}</Link>}
          <Link to="/how-it-works">{t('footer.howItWorks')}</Link>
          <Link to="/safety">{t('footer.safety')}</Link>
          <Link to="/partners">{t('header.partners')}</Link>
          <Link to="/privacy">{t('footer.privacy')}</Link>
          <Link to="/terms">{t('footer.terms')}</Link>
          <button type="button" className="footer-link-btn" onClick={openFeedback}>{t('footer.feedback')}</button>
        </nav>
        <ul className="footer-social">
          {SOCIAL_LINKS.map(({ key, url }) => (
            <li key={key}>
              <a className="footer-social-link" href={url} target="_blank" rel="noopener noreferrer" aria-label={t(LABEL_KEY[key])}>
                <SocialIcon name={key} />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </footer>
  );
}

// Our own simple outline icons, drawn inline: nothing is loaded from
// LinkedIn or Instagram until someone clicks.
function SocialIcon({ name }) {
  return (
    <svg className="icon footer-social-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {name === 'linkedin' ? (
        <>
          <rect x="3" y="3" width="18" height="18" rx="3" />
          <path d="M8 10.5v6M12 16.5v-6M12 13.5a2.5 2.5 0 0 1 5 0v3" />
          <circle cx="8" cy="7.5" r="0.6" />
        </>
      ) : (
        <>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.2" cy="6.8" r="0.6" />
        </>
      )}
    </svg>
  );
}
