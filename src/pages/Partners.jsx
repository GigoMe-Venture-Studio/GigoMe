import PageShell from '../components/PageShell.jsx';
import { CONTACT_EMAIL } from '../lib/contact.js';
import { safeHttpUrl } from '../lib/links.js';
import { visiblePartners } from '../lib/partners.js';
import { useT } from '../lib/useLang.js';
import '../styles/partners.css';

// /partners: organisations that help GigoMe reach students and employers.
// The visible partners (src/lib/partners.js) as rows, not cards: the logo in
// its own colours on white (never recoloured or filtered), the name, one
// line, and "Visit website". A partner that isn't visible yet never renders,
// not even its logo. With none visible: the title, the lead and "Become a
// partner" only. Linked from the header and the footer.
export default function Partners() {
  const t = useT();
  const partners = visiblePartners();
  return (
    <PageShell className="partners-main">
      <article className="partners">
        <div className="page-head">
          <h1>{t('partners.title')}</h1>
          <p className="lead">{t('partners.lead')}</p>
        </div>

        {partners.length > 0 && (
          <ul className="partner-list">
            {partners.map((p) => <PartnerRow key={p.id} partner={p} />)}
          </ul>
        )}

        <section className="partner-join" aria-labelledby="partner-join-title">
          <h2 id="partner-join-title">{t('partners.joinTitle')}</h2>
          <p>{t('partners.joinText')}</p>
          <p>{t('partners.joinContact', { email: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> })}</p>
        </section>
      </article>
    </PageShell>
  );
}

function PartnerRow({ partner }) {
  const t = useT();
  const href = safeHttpUrl(partner.url);
  return (
    <li className="partner-row">
      {/* The name is written next to it: the logo says nothing more. */}
      <span className="partner-logo" aria-hidden="true">
        <img src={partner.logo} alt="" loading="lazy" decoding="async" />
      </span>
      <div className="partner-text">
        <h2 className="partner-name">{partner.name}</h2>
        <p className="partner-line">{t(`partners.${partner.id}`)}</p>
      </div>
      {href && (
        <a
          className="btn btn-secondary btn-sm partner-visit"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('partners.visitLabel', { name: partner.name })}
        >
          {t('partners.visit')}
        </a>
      )}
    </li>
  );
}
