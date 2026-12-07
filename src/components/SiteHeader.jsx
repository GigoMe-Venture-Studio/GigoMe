import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useSession } from '../lib/useSession.js';
import { fetchProfile } from '../lib/auth.js';
import LogOutButton from './LogOutButton.jsx';
import { fetchMyCompany } from '../lib/employer.js';
import LangSwitch from './LangSwitch.jsx';
import { useT } from '../lib/useLang.js';
import { useNewMatches } from '../lib/newMatches.js';
import { badgeText } from '../lib/searchMatch.js';

// The site header on every page: the GigoMe logo (the G alone on narrow
// phones), Jobs, Partners, then
//   logged out: "For employers" and "Student login" (a white pill on the
//   plum bar; on /employers outlined, like Menu: there the only filled
//   button is the one to the employer login);
//   student: "Saved jobs" (with the number of new jobs for their saved
//   searches, newMatches.js: none at 0, "9+" above 9), their name (a link
//   to /account) and "Log out";
//   company account: "Dashboard", the company name (a link to /account) and
//   "Log out".
// "EN | IT" (LangSwitch) sits before the buttons from 440px, and in the
// Menu panel (the only place under 440px, where the header has no room).
// Under 768px the links move into a Menu panel (site.css); while "Saved
// jobs" in it has a number, the closed Menu button carries a dot, named
// "Menu, new saved-search matches".
export default function SiteHeader() {
  const t = useT();
  const { pathname } = useLocation();
  const { session, loading } = useSession();
  const userId = session ? session.user.id : null;
  const [who, setWho] = useState({ name: '', company: '', isCompany: false, isStudent: false });
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState('');
  const menuButton = useRef(null);

  // The name changes on /welcome, /account and the employer pages (they
  // announce it), so load it again then and on each page change.
  const [profileVersion, setProfileVersion] = useState(0);
  useEffect(() => {
    const bump = () => setProfileVersion((n) => n + 1);
    window.addEventListener('gigome:profile-changed', bump);
    return () => window.removeEventListener('gigome:profile-changed', bump);
  }, []);

  useEffect(() => {
    if (!userId) {
      setWho({ name: '', company: '', isCompany: false, isStudent: false });
      return undefined;
    }
    let active = true;
    (async () => {
      const p = await fetchProfile(userId);
      const isCompany = Boolean(p && p.account_type === 'company');
      const company = isCompany ? await fetchMyCompany(userId, { withEmail: false }) : null;
      if (active) setWho({ name: (p && p.full_name) || '', company: (company && company.name) || '', isCompany, isStudent: Boolean(p && p.account_type === 'student') });
    })().catch(() => {});
    return () => {
      active = false;
    };
  }, [userId, pathname, profileVersion]);

  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => {
      // Esc in a dialog opened from the menu ("Log out?") closes the dialog
      // only: closing the menu too would remove the button focus returns to.
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        setMenuOpen(false);
        if (menuButton.current) menuButton.current.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const jobsCurrent = pathname === '/jobs' || pathname.startsWith('/jobs/');
  const partnersCurrent = pathname === '/partners';
  const accountCurrent = pathname === '/account';
  const employersCurrent = pathname === '/employers' || pathname.startsWith('/employers/');
  const onEmployers = pathname === '/employers';
  const dashboardCurrent = pathname === '/dashboard' || pathname.startsWith('/dashboard/');
  const savedCurrent = pathname === '/saved';
  const { count: newCount } = useNewMatches(who.isStudent);
  const badge = who.isStudent ? badgeText(newCount) : '';
  const label = (who.isCompany && who.company) || who.name || (session ? session.user.email : '');
  // Logged out: "For employers". Company accounts: "Dashboard".
  const extra = !session
    ? loading ? null : { to: '/employers', text: t('header.forEmployers'), current: employersCurrent }
    : who.isCompany
      ? { to: '/dashboard', text: t('header.dashboard'), current: dashboardCurrent }
      : { to: '/saved', text: t('header.savedJobs'), current: savedCurrent, badge };
  // "Saved jobs, 3 new" for screen readers; the badge itself is hidden from them.
  const extraLabel = extra && extra.badge ? t('header.savedJobsNew', { count: newCount }) : undefined;
  const extraContent = extra && (
    <>
      {extra.text}
      {extra.badge && <span className="nav-badge" aria-hidden="true">{extra.badge}</span>}
    </>
  );

  return (
    <header className="site-header">
      <div className="wrap">
        <Link className="site-logo" to="/">
          <picture>
            <source media="(max-width: 359px)" srcSet="/brand/header-mark.webp" width="35" height="30" />
            <img src="/brand/header-wordmark.webp" alt="GigoMe" width="132" height="30" />
          </picture>
        </Link>
        <div className="header-bar">
        <nav className="main-nav" aria-label={t('header.mainNav')}>
          <Link to="/jobs" aria-current={jobsCurrent ? 'page' : undefined}>{t('header.jobs')}</Link>
          <Link to="/partners" aria-current={partnersCurrent ? 'page' : undefined}>{t('header.partners')}</Link>
          {extra && <Link to={extra.to} aria-label={extraLabel} aria-current={extra.current ? 'page' : undefined}>{extraContent}</Link>}
        </nav>
        <div className="header-actions">
          <LangSwitch className="header-lang" />
          {session ? (
            <>
              <Link
                className="header-user"
                to="/account"
                title={t('header.accountTitle', { name: label })}
                aria-label={t('header.accountLabel', { name: label })}
                aria-current={accountCurrent ? 'page' : undefined}
              >
                {label}
              </Link>
              <LogOutButton className="btn btn-tertiary btn-sm signin" onError={setError} />
            </>
          ) : (
            /* It opens the student login only (employers log in on /employers). */
            <Link className={onEmployers ? 'btn btn-pill btn-pill-quiet' : 'btn btn-pill'} to="/login">{t('header.studentLogin')}</Link>
          )}
          {/* The dot sits on the button's corner, outside it: in the wrapper,
              so nothing spills out of the button itself. */}
          <span className="menu-btn-wrap">
            <button
              type="button"
              ref={menuButton}
              className="btn btn-pill btn-pill-quiet menu-btn"
              id="menu-btn"
              aria-expanded={menuOpen}
              aria-controls="menu-panel"
              aria-label={badge && !menuOpen ? t('header.menuNew') : undefined}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? t('common.close') : t('header.menu')}
            </button>
            {badge && !menuOpen && <span className="menu-dot" aria-hidden="true" />}
          </span>
        </div>
        </div>
      </div>
      {menuOpen && (
        <nav className="menu-panel" id="menu-panel" aria-label={t('header.mobileNav')}>
          <Link to="/jobs" aria-current={jobsCurrent ? 'page' : undefined} onClick={() => setMenuOpen(false)}>{t('header.jobs')}</Link>
          <Link to="/partners" aria-current={partnersCurrent ? 'page' : undefined} onClick={() => setMenuOpen(false)}>{t('header.partners')}</Link>
          {extra && (
            <Link to={extra.to} aria-label={extraLabel} aria-current={extra.current ? 'page' : undefined} onClick={() => setMenuOpen(false)}>
              {extraContent}
            </Link>
          )}
          <LangSwitch className="menu-lang" />
          {session && (
            <>
              <Link
                className="menu-user"
                to="/account"
                aria-label={t('header.accountLabel', { name: label })}
                aria-current={accountCurrent ? 'page' : undefined}
                onClick={() => setMenuOpen(false)}
              >
                {label}
              </Link>
              {/* Last in the menu, set apart from the links above it. */}
              <LogOutButton className="menu-logout" onError={setError} onDone={() => setMenuOpen(false)} />
            </>
          )}
        </nav>
      )}
      {error && (
        <p className="wrap err header-error" role="alert">{error}</p>
      )}
    </header>
  );
}
