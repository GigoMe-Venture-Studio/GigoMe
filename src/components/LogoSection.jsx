import { useEffect, useState } from 'react';
import CompanyLogo from './CompanyLogo.jsx';
import LogoPicker from './LogoPicker.jsx';
import { fetchMyLogo, removeMyLogo, sendMyLogo } from '../lib/employer.js';
import { dailyLimitMessage } from '../lib/limits.js';
import { logoStatuses } from '../lib/logos.js';
import { useT } from '../lib/useLang.js';

const TAG = { live: 'status-approved', review: 'status-pending', rejected: 'status-rejected' };
const TAG_KEY = { live: 'logo.statusLive', review: 'logo.statusReview', rejected: 'logo.statusRejected' };

// The dashboard's "Logo" card: what students see now (the approved logo, or
// the company's initial), a new logo waiting for review, the reviewer's note
// on one that wasn't approved; choose a new one, cancel it, or take the logo
// down. onChanged(logo) passes the live logo up (the job preview shows it).
export default function LogoSection({ company, onChanged }) {
  const t = useT();
  const [state, setState] = useState({ status: 'loading', logo: {} });
  const [chosen, setChosen] = useState(null);
  const [pickerKey, setPickerKey] = useState(0);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);

  async function load() {
    try {
      const logo = await fetchMyLogo();
      setState({ status: 'ready', logo });
      if (onChanged) onChanged(logo.logo || null);
    } catch {
      setState({ status: 'error', logo: {} });
    }
  }
  useEffect(() => {
    load();
    // Once per company.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company.id]);

  async function act(name, fn, done) {
    setBusy(name);
    setError('');
    setMessage('');
    try {
      await fn();
      setMessage(done);
      setChosen(null);
      setPickerKey((n) => n + 1);
      setConfirmRemove(false);
      await load();
    } catch (e) {
      setError(dailyLimitMessage(e) || t('logo.saveError'));
    }
    setBusy('');
  }

  if (state.status === 'loading') return null;
  const logo = state.logo;
  const statuses = logoStatuses(logo);
  const withCompany = company.status === 'pending';
  return (
    <section className="dash-card logo-card" aria-labelledby="logo-title">
      <div className="dash-card-head">
        <h2 id="logo-title">{t('logo.title')}</h2>
        <span className="logo-tags">
          {statuses.map((s) => <span key={s} className={`status-tag ${TAG[s]}`}>{t(TAG_KEY[s])}</span>)}
        </span>
      </div>
      {state.status === 'error' && <p className="err" role="alert">{t('logo.loadError')}</p>}
      <div className="logo-now">
        {logo.logo ? (
          <figure className="logo-shown">
            <CompanyLogo name={company.name} logo={logo.logo} large />
            <figcaption>{t('logo.liveText')}</figcaption>
          </figure>
        ) : (
          <figure className="logo-shown">
            <CompanyLogo name={company.name} logo={null} large />
            <figcaption>{t('logo.noneText')}</figcaption>
          </figure>
        )}
        {logo.logo_pending && (
          <figure className="logo-shown">
            <CompanyLogo name={company.name} logo={logo.logo_pending} large />
            <figcaption>
              {t(withCompany ? 'logo.reviewWithCompany' : logo.logo ? 'logo.reviewTextLive' : 'logo.reviewText')}{' '}
              <button type="button" className="btn-link tap-44" disabled={Boolean(busy)}
                onClick={() => act('withdraw', () => sendMyLogo(null), t('logo.withdrawn'))}>
                {busy === 'withdraw' ? t('logo.working') : t('logo.withdraw')}
              </button>
            </figcaption>
          </figure>
        )}
      </div>
      {statuses.includes('rejected') && (
        <p className="logo-rejected">{t('logo.rejectedText', { note: <span className="logo-note">{logo.review_note}</span> })}</p>
      )}
      <LogoPicker key={pickerKey} onChange={setChosen} disabled={Boolean(busy)} terms />
      <div className="form-buttons logo-buttons">
        <button type="button" className="btn btn-primary btn-sm" disabled={!chosen || Boolean(busy)}
          onClick={() => act('send', () => sendMyLogo(chosen.base64), t(withCompany ? 'logo.sentWithCompany' : 'logo.sent'))}>
          {busy === 'send' ? t('logo.sending') : t('logo.send')}
        </button>
        {(logo.logo || logo.logo_pending) && !confirmRemove && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => setConfirmRemove(true)}>
            {t('logo.remove')}
          </button>
        )}
      </div>
      {confirmRemove && (
        <div className="logo-confirm" role="group" aria-label={t('logo.remove')}>
          <p>{t('logo.removeConfirm')}</p>
          <div className="form-buttons">
            <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)}
              onClick={() => act('remove', removeMyLogo, t('logo.removed'))}>
              {busy === 'remove' ? t('logo.working') : t('logo.removeYes')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => setConfirmRemove(false)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
      {message && <p className="dash-saved" role="status">{message}</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </section>
  );
}
