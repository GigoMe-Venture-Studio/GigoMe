import { useState } from 'react';
import { normalizeEmail } from '../lib/auth.js';
import { isPlainEmail } from '../lib/links.js';
import { CONTACT_EMAIL } from '../lib/contact.js';
import { normalizeUrl } from '../lib/employer.js';
import { websiteText } from '../lib/jobs.js';
import { TERMS_REQUIRED } from '../lib/terms.js';
import TermsCheckbox from './TermsCheckbox.jsx';
import LogoPicker from './LogoPicker.jsx';
import AdvertiserChoice from './AdvertiserChoice.jsx';
import PasswordFields from './PasswordFields.jsx';
import { passwordProblem, passwordProblemMessage } from '../lib/password.js';
import { useT } from '../lib/useLang.js';

const DESCRIPTION_MAX = 1000;
// A private person's "Who you are and what you're looking for": required, so
// the admin reviewing them has something to read (we don't write to them).
export const PRIVATE_DESCRIPTION_MIN = 30;

// Company name, website, short description and contact email: on
// /employers/setup and in the dashboard. onSave(fields) saves and throws on
// failure; the form shows the error. Once the company is approved
// (identityLocked), name and website are shown but not sent: only GigoMe can
// change them (the database refuses it too).
// requireTerms (setup only): "I'm 18 or older and I accept the Terms" must be
// ticked. The database records when, on the company (on creation only); the
// setup page also records the version on the account (acceptTerms()).
// passwordFor (setup only, an account without a password): the login email;
// the form asks for a password too and passes it as onSave(fields, password).
// withLogo (setup only): an optional logo, passed as onSave(fields, password,
// logo) with logo the base64 WebP or null (it is reviewed with the company).
// advertiserType (setup): 'business' or 'private', chosen in the step before
// and sent with the fields. chooseType (dashboard, pending company only): the
// form shows "Who's posting?" itself and sends the choice. A private person
// or family: "Name shown on your listings" with its hint, no website, and
// the description becomes "Who you are and what you're looking for",
// required (PRIVATE_DESCRIPTION_MIN characters), also when an older profile
// without one is saved from the dashboard.
// An error thrown with .userMessage is shown as it is.
export default function CompanyForm({ initial, defaultEmail = '', submitLabel, busyLabel, onSave, onCancel, identityLocked = false, requireTerms = false, passwordFor = '', withLogo = false, advertiserType = '', chooseType = false }) {
  const t = useT();
  const [values, setValues] = useState({
    name: (initial && initial.name) || '',
    website: (initial && initial.website) || '',
    description: (initial && initial.description) || '',
    contactEmail: (initial && initial.contact_email) || defaultEmail
  });
  const [type, setType] = useState(advertiserType || (initial && initial.advertiser_type) || 'business');
  const priv = type === 'private';
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [logo, setLogo] = useState(null);
  const [pw, setPw] = useState({ password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    setSaveError('');
    const name = values.name.trim().replace(/\s+/g, ' ');
    // A private person has no website field: none is sent.
    const website = priv ? '' : normalizeUrl(values.website);
    const description = values.description.trim();
    const email = normalizeEmail(values.contactEmail);
    const found = {};
    if (!identityLocked) {
      if (!name) found.name = priv ? t('companyForm.privateNameMissing') : t('companyForm.nameMissing');
      else if (name.length > 120) found.name = t('companyForm.nameTooLong');
      if (website === null || website.length > 300) found.website = t('companyForm.websiteInvalid');
    }
    if (priv && description.length < PRIVATE_DESCRIPTION_MIN) found.description = t('companyForm.privateDescriptionMissing', { min: PRIVATE_DESCRIPTION_MIN });
    else if (description.length > DESCRIPTION_MAX) found.description = t('companyForm.descriptionTooLong', { max: DESCRIPTION_MAX });
    if (passwordFor) {
      const problem = passwordProblem(pw.password, pw.confirm, passwordFor);
      if (problem) found.password = passwordProblemMessage(problem);
    }
    if (requireTerms && !termsAccepted) found.terms = TERMS_REQUIRED;
    if (!email) found.contactEmail = t('companyForm.emailMissing');
    else if (!isPlainEmail(email) || email.length > 254) found.contactEmail = t('companyForm.emailInvalid');
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const editable = { description: description || null, contact_email: email };
      const fields = identityLocked ? editable : { name, website: website || null, ...editable };
      if (advertiserType || chooseType) fields.advertiser_type = type;
      // Any value means "accepted": the database stores its own time.
      if (requireTerms) fields.terms_accepted_at = new Date().toISOString();
      await onSave(fields, passwordFor ? pw.password : undefined, withLogo && !priv && logo ? logo.base64 : null);
    } catch (err) {
      setSaveError((err && err.userMessage) || t(priv ? 'companyForm.saveErrorPrivate' : 'companyForm.saveError'));
      setBusy(false);
    }
  }

  return (
    <form className="auth-form company-form" onSubmit={onSubmit} noValidate>
      {identityLocked ? (
        <div className="locked-fields">
          <dl className="dash-facts">
            <div><dt>{priv ? t('companyForm.privateNameLabel') : t('companyForm.nameLabel')}</dt><dd>{initial.name}</dd></div>
            {!priv && <div><dt>{t('companyForm.websiteLabel')}</dt><dd>{websiteText(initial.website) || <span className="muted">{t('companyForm.notAdded')}</span>}</dd></div>}
          </dl>
          <p className="field-hint">{t('companyForm.changeThese', { email: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> })}</p>
        </div>
      ) : (
        <>
          {chooseType && <AdvertiserChoice value={type} onChange={setType} disabled={busy} />}
          <label className="field">
            {priv ? t('companyForm.privateNameLabel') : t('companyForm.nameLabel')}
            {priv && <span className="field-hint" id="company-name-hint">{t('companyForm.privateNameHint')}</span>}
            <input className="input" type="text" name="company_name" autoComplete={priv ? 'off' : 'organization'} maxLength={120}
              value={values.name} onChange={set('name')} aria-invalid={Boolean(errors.name)} required
              aria-describedby={priv ? 'company-name-hint' : undefined} />
            {errors.name && <span className="err">{errors.name}</span>}
          </label>
          {!priv && <label className="field">
            <span>{t('companyForm.websiteLabel')} <span className="field-optional">{t('companyForm.optional')}</span></span>
            <input className="input" type="text" name="website" inputMode="url" autoComplete="url" autoCapitalize="none" /* i18n-ignore: attribute values, not text */
              spellCheck="false" placeholder={t('companyForm.websitePlaceholder')} maxLength={300}
              value={values.website} onChange={set('website')} aria-invalid={Boolean(errors.website)} />
            {errors.website && <span className="err">{errors.website}</span>}
          </label>}
        </>
      )}
      <label className="field">
        {priv
          ? <span>{t('companyForm.privateDescriptionLabel')}</span>
          : <span>{t('companyForm.descriptionLabel')} <span className="field-optional">{t('companyForm.optional')}</span></span>}
        {/* A private person: who they are and what they need, never their children. */}
        {priv && <span className="field-hint" id="company-description-hint">{t('companyForm.privateDescriptionHint')}</span>}
        <textarea className="input textarea" name="company_description" rows={4} maxLength={DESCRIPTION_MAX}
          placeholder={priv ? undefined : t('companyForm.descriptionPlaceholder')}
          aria-describedby={priv ? 'company-description-hint' : undefined} required={priv}
          value={values.description} onChange={set('description')} aria-invalid={Boolean(errors.description)} />
        {errors.description && <span className="err">{errors.description}</span>}
      </label>
      {withLogo && !priv && (
        <div className="field logo-field" role="group" aria-labelledby="company-logo-label">
          <span id="company-logo-label">{t('logo.title')} <span className="field-optional">{t('companyForm.optional')}</span></span>
          <LogoPicker onChange={setLogo} disabled={busy} terms />
        </div>
      )}
      <label className="field">
        {t('companyForm.contactEmailLabel')}
        <input className="input" type="email" name="contact_email" inputMode="email" autoComplete="email" autoCapitalize="none" /* i18n-ignore: attribute values, not text */
          spellCheck="false" maxLength={254}
          value={values.contactEmail} onChange={set('contactEmail')} aria-invalid={Boolean(errors.contactEmail)}
          aria-describedby="contact-email-hint" required />
        <span className="field-hint" id="contact-email-hint">{t('companyForm.contactEmailHint')}</span>
        {errors.contactEmail && <span className="err">{errors.contactEmail}</span>}
      </label>
      {passwordFor && (
        <PasswordFields
          email={passwordFor}
          values={pw}
          onChange={(key, value) => setPw((v) => ({ ...v, [key]: value }))}
          error={errors.password}
        />
      )}
      {requireTerms && <TermsCheckbox checked={termsAccepted} onChange={setTermsAccepted} error={errors.terms} />}
      {saveError && <p className="err" role="alert">{saveError}</p>}
      <div className="form-buttons">
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? busyLabel || t('companyForm.saving') : submitLabel}</button>
        {onCancel && <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>{t('common.cancel')}</button>}
      </div>
    </form>
  );
}
