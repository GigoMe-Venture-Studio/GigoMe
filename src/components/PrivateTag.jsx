import { useT } from '../lib/useLang.js';

// The "Private" tag next to a private poster's name (a private person or
// family, not a business: companies.advertiser_type 'private'), on job cards,
// job pages, company pages and /admin. The neutral tag style; screen readers
// hear the whole label ("Private: a private person, not a business").
// Business listings get no tag.
export default function PrivateTag() {
  const t = useT();
  return (
    <span className="tag tag-private">
      {t('private.tag')}<span className="sr-only">{t('private.tagRest')}</span>
    </span>
  );
}
