import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useSession } from '../lib/useSession.js';
import { REPORT_DETAILS_MAX, REPORT_REASONS, reportJob } from '../lib/reports.js';
import { useT } from '../lib/useLang.js';

// "Report this job" at the bottom of a job page.
export default function ReportJob({ jobId }) {
  const t = useT();
  const { session, loading } = useSession();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [state, setState] = useState({ status: 'idle', message: '' });
  // Where focus goes once the form opens, closes or is sent, so keyboard and
  // screen-reader users aren't sent back to the top of the page.
  const focusNext = useRef(null);
  const target = useRef(null);
  useEffect(() => {
    if (focusNext.current && target.current) target.current.focus();
    focusNext.current = null;
  }, [open, state.status]);
  const openForm = () => { focusNext.current = 'form'; setOpen(true); };
  const closeForm = () => { focusNext.current = 'button'; setOpen(false); };

  if (loading) return null;
  if (!session) {
    return (
      <p className="report-job report-job-out">
        {t('report.loggedOut', { link: (s) => <Link to={`/login?next=${encodeURIComponent('/jobs/' + jobId)}`}>{s}</Link> })}
      </p>
    );
  }
  if (state.status === 'sent') {
    return <p className="report-job report-done" role="status" tabIndex={-1} ref={target}>{state.message}</p>;
  }
  if (!open) {
    return (
      <p className="report-job">
        <button type="button" className="btn-link tap-44" onClick={openForm} ref={target}>
          {t('report.title')}
        </button>
      </p>
    );
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (!reason) {
      setState({ status: 'error', message: t('report.chooseReason') });
      return;
    }
    setState({ status: 'busy', message: '' });
    const error = await reportJob(jobId, reason, details);
    // Already reported: said as the confirmation, not as an error.
    if (error && error !== t('report.already')) {
      setState({ status: 'error', message: error });
      return;
    }
    focusNext.current = 'done';
    setState({ status: 'sent', message: error || t('report.thanks') });
  }

  return (
    <form className="report-job report-form" onSubmit={onSubmit} noValidate aria-labelledby="report-title">
      <h2 id="report-title" className="report-title" tabIndex={-1} ref={target}>{t('report.title')}</h2>
      <fieldset className="report-reasons">
        <legend>{t('report.whatsWrong')}</legend>
        {REPORT_REASONS.map(([value, label]) => (
          <label key={value} className="check">
            <input type="radio" name="reason" value={value} checked={reason === value} onChange={() => { setReason(value); if (state.status === 'error') setState({ status: 'idle', message: '' }); }} /> {label}
          </label>
        ))}
      </fieldset>
      <label className="field">
        <span>{t('report.details')} <span className="field-optional">{t('report.optional')}</span></span>
        <textarea className="input textarea" name="details" rows={4} maxLength={REPORT_DETAILS_MAX} value={details}
          onChange={(e) => setDetails(e.target.value)} placeholder={t('report.placeholder')} />
      </label>
      {state.status === 'error' && <p className="err" role="alert">{state.message}</p>}
      <div className="form-buttons">
        <button type="submit" className="btn btn-primary" disabled={state.status === 'busy'}>
          {state.status === 'busy' ? t('report.sending') : t('report.send')}
        </button>
        <button type="button" className="btn btn-secondary" onClick={closeForm} disabled={state.status === 'busy'}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}
