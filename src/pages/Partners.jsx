import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import PageShell from '../components/PageShell.jsx';
import CompanyLogo from '../components/CompanyLogo.jsx';
import ExampleTag from '../components/ExampleTag.jsx';
import PrivateTag from '../components/PrivateTag.jsx';
import { CONTACT_EMAIL } from '../lib/contact.js';
import { useCompanyLogo } from '../lib/companyLogos.js';
import { fetchCompany, isExample, isPrivatePoster } from '../lib/jobs.js';
import { safeHttpUrl } from '../lib/links.js';
import { memberIds, visiblePartners } from '../lib/partners.js';
import { supabase } from '../lib/supabase.js';
import { useT } from '../lib/useLang.js';
import '../styles/partners.css';

// /partners: organisations that help GigoMe reach students and employers.
// The visible partners (src/lib/partners.js) as rows, not cards: the logo in
// its own colours on white (never recoloured or filtered), the name, one
// line, "Visit website" (only when it has a website) and, under it, the member
// companies on GigoMe. A partner that isn't visible yet never renders,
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
    <li className="partner-row" data-partner={partner.id}>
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
      <Members partner={partner} />
    </li>
  );
}

// "On GigoMe:" and the partner's member companies, read live with the public
// company query (fetchCompany: approved companies only), so a rename shows by
// itself. A company that isn't approved or can't be read is left out, with no
// error; with none left, nothing shows. In the order of the members list.
function Members({ partner }) {
  const t = useT();
  const ids = memberIds(partner).join(',');
  const [companies, setCompanies] = useState([]);
  useEffect(() => {
    if (!ids || !supabase) return undefined;
    let live = true;
    Promise.all(ids.split(',').map((id) => fetchCompany(id).catch(() => null)))
      .then((rows) => { if (live) setCompanies(rows.filter(Boolean)); });
    return () => { live = false; };
  }, [ids]);
  if (companies.length === 0) return null;
  return (
    <div className="partner-members">
      <h3 className="partner-members-title" id={`partner-members-${partner.id}`}>{t('partners.members')}</h3>
      <ul className="partner-member-list" aria-labelledby={`partner-members-${partner.id}`}>
        {companies.map((c) => <Member key={c.id} company={c} />)}
      </ul>
    </div>
  );
}

function Member({ company }) {
  const logo = useCompanyLogo(company.id);
  return (
    <li className="partner-member">
      <Link className="partner-member-link" to={`/companies/${company.id}`}>
        <CompanyLogo name={company.name} logo={logo} />
        <span className="partner-member-name">{company.name}</span>
      </Link>
      {isPrivatePoster(company) && <PrivateTag />}
      {isExample(company) && <ExampleTag company />}
    </li>
  );
}
