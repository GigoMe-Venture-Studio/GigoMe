import { useT } from '../lib/useLang.js';

// "Who's posting?": a business or organisation, or a private person or family
// (companies.advertiser_type). Two large choices, each with a line saying
// what it means: the first step of /employers/setup, and in the dashboard's
// company form while the company is pending (the database refuses changes
// once it is approved). value: 'business' | 'private' | ''.
export const ADVERTISER_TYPES = ['business', 'private'];

// labelledBy: the id of a heading that already says "Who's posting?" (the
// setup step's h1); otherwise the choice has its own legend.
export default function AdvertiserChoice({ value, onChange, error = '', disabled = false, labelledBy = '' }) {
  const t = useT();
  return (
    <fieldset className="who-choice" aria-invalid={Boolean(error)} aria-describedby={error ? 'who-error' : undefined}
      aria-labelledby={labelledBy || undefined}>
      {!labelledBy && <legend className="who-legend">{t('setup.whoTitle')}</legend>}
      <div className="who-options">
        {ADVERTISER_TYPES.map((type) => (
          <label key={type} className={'who-option' + (value === type ? ' is-chosen' : '')}>
            <input type="radio" name="advertiser_type" value={type} checked={value === type} disabled={disabled}
              onChange={() => onChange(type)} />
            <span className="who-text">
              <span className="who-name">{t(`setup.who.${type}`)}</span>
              <span className="who-line">{t(`setup.who.${type}Text`)}</span>
            </span>
          </label>
        ))}
      </div>
      {error && <span className="err" id="who-error">{error}</span>}
    </fieldset>
  );
}
