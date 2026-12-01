import Monogram from './Monogram.jsx';
import { logoSrc } from '../lib/logos.js';

// A company's mark: its approved logo in a rounded square on white (circles
// crop logos), or its monogram when it has none. Decorative (alt="" and
// aria-hidden): the company's name is always written next to it.
// logo: a data: URI (useCompanyLogo) or the logo as the API gives it.
// large: in the job page's and the company page's headers.
export default function CompanyLogo({ name, logo, large = false, className = '' }) {
  const src = logo && logo.startsWith('data:image/webp;base64,') ? logo : logoSrc(logo); // i18n-ignore: data URI prefix
  if (!src) return <Monogram name={name} large={large} className={className} />;
  return (
    <span className={'company-logo' + (large ? ' company-logo-lg' : '') + (className ? ' ' + className : '')} aria-hidden="true">
      <img src={src} alt="" width="128" height="128" decoding="async" draggable={false} />
    </span>
  );
}
