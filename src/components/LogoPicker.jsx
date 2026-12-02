import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { LOGO_ACCEPT } from '../lib/logos.js';
import { LogoError, drawLogo, encodeLogo, readLogoFile } from '../lib/logoImage.js';
import { useT } from '../lib/useLang.js';

const MODES = ['fill', 'fit'];
const ERROR_KEY = { type: 'logo.errType', big: 'logo.errBig', read: 'logo.errRead', small: 'logo.errSmall', detail: 'logo.errDetail' };

// Choose a picture for a company's logo and see it as students will: cropped
// to a square, or the whole picture on it. Everything happens on this device
// (src/lib/logoImage.js); onChange gets { base64, src } of the finished
// 128x128 WebP, or null while there is none (nothing chosen, or an error).
// "Your logo, not a photo of a person." is always shown under it.
// terms (the owner's setup and dashboard, not /admin): the line under it
// that sending a logo accepts Terms 17.4 and 17.5, linked to clause 17
// (#section-23: the Terms page's anchors count every heading).
export default function LogoPicker({ onChange, disabled = false, label, terms = false }) {
  const t = useT();
  const id = useId();
  const [picture, setPicture] = useState(null); // the decoded file
  const [mode, setMode] = useState('fill');
  const [result, setResult] = useState(null); // { base64, src }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function choose(file) {
    setError('');
    setResult(null);
    setPicture(null);
    onChange(null);
    if (!file) return;
    setBusy(true);
    try {
      setPicture(await readLogoFile(file));
    } catch (e) {
      setError(t(ERROR_KEY[e instanceof LogoError ? e.code : 'read'] || 'logo.errRead'));
      setBusy(false);
    }
  }

  // Draw and encode again whenever the picture or the crop changes.
  useEffect(() => {
    if (!picture) return undefined;
    let active = true;
    setBusy(true);
    encodeLogo(drawLogo(picture, mode))
      .then(({ base64 }) => {
        if (!active) return;
        const made = { base64, src: 'data:image/webp;base64,' + base64 }; // i18n-ignore: data URI prefix
        setResult(made);
        setError('');
        onChange(made);
      })
      .catch((e) => {
        if (!active) return;
        setResult(null);
        setError(t(ERROR_KEY[e instanceof LogoError ? e.code : 'read'] || 'logo.errRead'));
        onChange(null);
      })
      .finally(() => active && setBusy(false));
    return () => {
      active = false;
    };
    // onChange and t are the parent's: only the picture and the crop count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picture, mode]);

  return (
    <div className="logo-picker">
      <div className="logo-picker-row">
        <div className="logo-picker-preview" aria-live="polite">
          {result ? (
            <span className="company-logo company-logo-lg logo-picker-img">
              <img src={result.src} alt={t('logo.previewAlt')} width="128" height="128" />
            </span>
          ) : (
            <span className="logo-picker-empty" aria-hidden="true" />
          )}
          {busy && <span className="muted logo-picker-busy">{t('logo.working')}</span>}
        </div>
        <div className="logo-picker-controls">
          {/* The file field itself is hidden; its label is the button (the
              field still takes the keyboard focus, which the label shows). */}
          <input
            id={id}
            className="logo-picker-input"
            type="file"
            name="logo"
            accept={LOGO_ACCEPT}
            disabled={disabled}
            aria-describedby={id + '-hint'}
            onChange={(e) => choose(e.target.files && e.target.files[0])}
          />
          <label className="btn btn-secondary btn-sm logo-picker-choose" htmlFor={id}>
            {label || (picture ? t('logo.chooseAnother') : t('logo.choose'))}
          </label>
          <p className="field-hint" id={id + '-hint'}>{t('logo.types')}</p>
          {picture && (
            <fieldset className="logo-picker-modes" disabled={disabled || busy}>
              <legend className="sr-only">{t('logo.modeLegend')}</legend>
              {MODES.map((m) => (
                <label key={m} className="check">
                  <input type="radio" name={id + '-mode'} value={m} checked={mode === m} onChange={() => setMode(m)} />
                  {t(m === 'fill' ? 'logo.modeFill' : 'logo.modeFit')}
                </label>
              ))}
            </fieldset>
          )}
        </div>
      </div>
      <p className="logo-picker-rule">{t('logo.hint')}</p>
      {terms && (
        <p className="field-hint logo-picker-terms">
          {t('logo.terms', { link: (w) => <Link to="/terms#section-23" target="_blank" rel="noopener noreferrer">{w}</Link> })}
        </p>
      )}
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  );
}
