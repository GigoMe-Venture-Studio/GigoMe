import { Link, useSearchParams } from 'react-router';
import PageShell from '../components/PageShell.jsx';
import ConfigError from '../components/ConfigError.jsx';
import CodeLogin from '../components/CodeLogin.jsx';
import { AlreadyIn, LogOutArea } from './Employers.jsx';
import { supabase } from '../lib/supabase.js';
import { safeNext } from '../lib/auth.js';
import { useCompanyAccount } from '../lib/useCompanyAccount.js';
import { useT } from '../lib/useLang.js';

// /private ("Post as a private person"): the employer login in the words of
// parents and private people: any email they check, no "work email". A new
// account goes on to the setup with "Who's posting?" already set to "A
// private person or family" (still changeable there); an existing account
// goes to its dashboard as from /employers, and nothing about it changes.
// Under the card, the tips for parents on /safety.
export default function Private() {
  const t = useT();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  return (
    <PageShell>
      {supabase ? <PrivateLogin next={next} /> : <ConfigError />}
      <p className="auth-card auth-small login-tips">
        {t('codeLogin.parentsTips', { link: (s) => <Link to="/safety#for-parents">{s}</Link> })}
      </p>
    </PageShell>
  );
}

function PrivateLogin({ next }) {
  const account = useCompanyAccount();
  return (
    <CodeLogin
      audience="employer"
      variant="private"
      next={next}
      loggedIn={(session) => <LoggedIn account={account} email={session.user.email} next={next} />}
    />
  );
}

// Where a company account without a company sets it up from here.
const SETUP_PRIVATE = '/employers/setup?who=private'; // i18n-ignore: a path, not text

function LoggedIn({ account, email, next }) {
  const t = useT();
  if (account.status === 'student') {
    return (
      <div className="auth-card">
        <h1>{t('employers.studentTitle')}</h1>
        <p className="lead">
          {t('employers.studentText', {
            email: <strong className="auth-email">{email}</strong>,
            link: (words) => <Link to="/jobs">{words}</Link>
          })}
        </p>
        <LogOutArea />
      </div>
    );
  }
  return <AlreadyIn account={account} email={email} next={next} setupTo={SETUP_PRIVATE} Heading="h1" />;
}
