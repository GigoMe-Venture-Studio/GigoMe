import { Link } from 'react-router';
import ExampleTag from './ExampleTag.jsx';
import PrivateTag from './PrivateTag.jsx';
import CompanyLogo from './CompanyLogo.jsx';
import SaveButton from './SaveButton.jsx';
import Deadline from './Deadline.jsx';
import {
  CATEGORY_LABEL,
  ITALIAN_LABEL,
  frequencyTag,
  JOB_TYPE_LABEL,
  hoursLabel,
  isExample,
  isNew,
  isPrivatePoster,
  metroLabel,
  payLabel,
  placeLabel,
  postedAt,
  postedLabel,
  scheduleItems
} from '../lib/jobs.js';
import { useCompanyLogo } from '../lib/companyLogos.js';
import { useT } from '../lib/useLang.js';

// One job in a list (/jobs, "Newest jobs" on the home page, company pages,
// saved jobs). The save button sits next to the link, not inside it.
// distance: "1.2 km away" when the person chose "Use my location" (worked
// out on their device), else null.
// save false: no Save button on the card (the home page).
// Layout (site.css, .role-row): the company's logo (or its monogram), the title, the
// company on its own line under it, the pay (the most prominent text, unless
// there is none) with when it was posted, the tags, then type, category,
// place and hours. On phones the pay comes right under the company. Under
// "Posted ..." (phones: beside it), when the job stops being listed: "Apply
// by Sat 20 Dec", or a tag on its last two days (Deadline.jsx).
// An example listing (made up for testers) has a small "Example" tag right
// after the company, before the other tags; a private poster's (a private
// person or family) a "Private" tag in the same place.
export default function JobCard({ job, distance = null, save = true }) {
  const t = useT();
  const metro = metroLabel(job);
  const when = scheduleItems(job);
  // "One-off, Sat 13 Dec" or "Recurring", with the schedule tags so it wraps with them.
  const freq = frequencyTag(job);
  const example = isExample(job);
  const priv = isPrivatePoster(job);
  const company = job.companies ? job.companies.name : '';
  const pay = payLabel(job);
  const logo = useCompanyLogo(job.companies && job.companies.id);
  return (
    <li className={'job-card' + (save ? ' has-save' : '')}>
      <Link className="role-row" to={`/jobs/${job.id}`}>
        <CompanyLogo name={company} logo={logo} className="role-mono" />
        <div className="role-head">
          <span className="role-title">{job.title}</span>
          {(company || example || priv) && (
            <span className="role-co-line">
              {company && <span className="role-co">{company}</span>}
              {priv && <PrivateTag />}
              {example && <ExampleTag />}
            </span>
          )}
        </div>
        <div className="role-pay">
          <span className={'pay' + (pay === t('pay.notListed') ? ' pay-none' : '')}>{pay}</span>
          <span className="posted tnum">{postedLabel(postedAt(job))}</span>
          <Deadline job={job} className="posted tnum" />
        </div>
        {/* Tags, then type, category, place and hours: one line when they
            fit (desktop), else the facts go on the next line. */}
        <div className="role-info">
        <div className="role-tags">
          {isNew(job) && <span className="tag tag-new">{t('jobCard.new')}</span>}
          <span className={'tag' + (job.italian_level === 'none' ? ' tag-italian-none' : '')}>
            {ITALIAN_LABEL[job.italian_level]}
          </span>
          {when.map((w) => <span key={w.value} className="tag tag-when">{w.label}<span className="sr-only">, {w.hours}</span></span>)}
          {freq && <span className="tag tag-freq">{freq}</span>}
          {metro && <span className="tag tag-metro">{metro}</span>}
        </div>
        <div className="role-meta">
          {JOB_TYPE_LABEL[job.job_type] && <span>{JOB_TYPE_LABEL[job.job_type]}</span>}
          {job.category && job.category !== 'other' && (
            <>
              {JOB_TYPE_LABEL[job.job_type] && <span className="sep" aria-hidden="true">·</span>}
              <span>{CATEGORY_LABEL[job.category]}</span>
            </>
          )}
          <span className="sep" aria-hidden="true">·</span>
          <span>{placeLabel(job)}</span>
          <span className="sep" aria-hidden="true">·</span>
          <span className="tnum">{hoursLabel(job)}</span>
          {distance && (
            <>
              <span className="sep" aria-hidden="true">·</span>
              <span className="tnum job-distance">{distance}</span>
            </>
          )}
        </div>
        </div>
      </Link>
      {save && <SaveButton jobId={job.id} title={job.title} className="card-save" />}
    </li>
  );
}
