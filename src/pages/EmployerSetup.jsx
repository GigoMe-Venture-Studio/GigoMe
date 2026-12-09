import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import PageShell from '../components/PageShell.jsx';
import ConfigError from '../components/ConfigError.jsx';
import CompanyForm from '../components/CompanyForm.jsx';
import AdvertiserChoice from '../components/AdvertiserChoice.jsx';
import EmployerGate from '../components/EmployerGate.jsx';
import { CompanySubmitted } from '../components/SignupDone.jsx';
import { supabase } from '../lib/supabase.js';
import { createCompany, sendMyLogo } from '../lib/employer.js';
import { announceProfileChange } from '../lib/profile.js';
import { acceptTerms } from '../lib/terms.js';
import { hasPassword, setPassword } from '../lib/password.js';
import { useCompanyAccount } from '../lib/useCompanyAccount.js';
import { useT } from '../lib/useLang.js';

// /employers/setup: a company account without a company creates it here.
// First step: "Who's posting?" (a business or organisation, or a private
// person or family: companies.advertiser_type; from /private, ?who=private
// has already chosen the second, still changeable with "Change"); then the
// form, which for a
// private person asks for the name shown on their listings and leaves out the
// website and the logo. Everything else (review included) is the same.
// An account without a password chooses one here too (the email code is
// needed only at sign-up). It's set first, so a refused password saves
// nothing; if Supabase wants a more recent login first, the company is
// created anyway and the password is asked for after the next code login.
export default function EmployerSetup() {
  return <PageShell>{supabase ? <Setup /> : <ConfigError />}</PageShell>;
}

function Setup() {
  const t = useT();
  const account = useCompanyAccount();
  // created: the saved company, to show the confirmation (CompanySubmitted).
  const [created, setCreated] = useState(null);
  // Whether the account still needs a password: null while asking.
  const [needsPassword, setNeedsPassword] = useState(null);
  const userId = account.session ? account.session.user.id : null;
  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    hasPassword().then((has) => active && setNeedsPassword(!has));
    return () => {
      active = false;
    };
  }, [userId]);
  const [passwordDone, setPasswordDone] = useState(null); // null | 'set' | 'later'
  // "Who's posting?": chosen (and confirmed with Continue) before the form.
  // ?who=private (from /private): already chosen, straight to the form.
  const [params] = useSearchParams();
  const preset = params.get('who') === 'private' ? 'private' : '';
  const [who, setWho] = useState(preset);
  const [whoDone, setWhoDone] = useState(Boolean(preset));
  const [whoError, setWhoError] = useState('');

  if (created) return <CompanySubmitted companyName={created.name} email={created.email} withPassword={created.withPassword} logoFailed={created.logoFailed} privatePoster={created.private} />;

  const gate = <EmployerGate account={account} here="/employers/setup" allowNoCompany />;
  if (account.status !== 'noCompany' && account.status !== 'ready') return gate;
  if (account.status === 'ready') return <Navigate to="/dashboard" replace />;
  if (needsPassword === null) return <p className="auth-card muted">{t('common.loading')}</p>;

  async function onSave(fields, password, logo) {
    let state = passwordDone;
    if (password && !passwordDone) {
      const failed = await setPassword(password);
      if (failed && !failed.reauth) throw Object.assign(new Error('password'), { userMessage: failed.error }); // i18n-ignore: internal error, never shown
      state = failed ? 'later' : 'set';
      setPasswordDone(state);
    }
    // The Terms box was ticked: record the version on the account first.
    await acceptTerms(account.session.user.id);
    const company = await createCompany(fields);
    // The logo is reviewed with the company. If it can't be saved, the
    // company still is: the confirmation says to add it from the dashboard.
    let logoFailed = false;
    if (logo) {
      try {
        await sendMyLogo(logo);
      } catch {
        logoFailed = true;
      }
    }
    announceProfileChange();
    setCreated({
      name: company.name || fields.name,
      email: account.session.user.email,
      withPassword: !needsPassword || state === 'set',
      logoFailed,
      private: (company.advertiser_type || fields.advertiser_type) === 'private'
    });
  }

  if (!whoDone) {
    return (
      <div className="auth-card who-step">
        <h1 id="who-title">{t('setup.whoTitle')}</h1>
        <p className="lead">{t('setup.whoLead')}</p>
        <form className="auth-form" noValidate onSubmit={(e) => {
          e.preventDefault();
          if (!who) return setWhoError(t('setup.whoMissing'));
          setWhoError('');
          setWhoDone(true);
          window.scrollTo(0, 0);
        }}>
          <AdvertiserChoice value={who} onChange={(type) => { setWho(type); setWhoError(''); }} error={whoError} labelledBy="who-title" /* i18n-ignore: an element id, not text */ />
          <div className="form-buttons">
            <button type="submit" className="btn btn-primary">{t('setup.continue')}</button>
          </div>
        </form>
      </div>
    );
  }

  const priv = who === 'private';
  return (
    <div className="auth-card">
      <h1>{priv ? t('setup.titlePrivate') : t('setup.title')}</h1>
      <p className="lead">{priv ? t('setup.leadPrivate') : t('setup.lead')}</p>
      <p className="who-chosen">
        <span>{t('setup.postingAs', { type: <strong>{t(`setup.who.${who}`)}</strong> })}</span>
        <button type="button" className="btn-link tap-44" onClick={() => setWhoDone(false)}>{t('setup.change')}</button>
      </p>
      <CompanyForm
        key={who}
        advertiserType={who}
        defaultEmail={account.session.user.email}
        submitLabel={priv ? t('setup.savePrivate') : t('setup.save')}
        onSave={onSave}
        requireTerms
        withLogo={!priv}
        passwordFor={needsPassword && !passwordDone ? account.session.user.email : ''}
      />
    </div>
  );
}
