// The partners on /partners (src/pages/Partners.jsx). No imports, so the
// unit tests can read it (tests/unit/partners.test.mjs).
//
// Each partner: { id, name, url, logo, visible }.
//   id       also the key of its one-line description in src/i18n/en.json
//            and it.json: partners.<id>
//   name     the organisation's own name, as they write it (never translated)
//   url      its website, https://...
//   logo     a file in public/partners/ (never on another host), shown in
//            its original colours, at most 64px tall
//   visible  true only once the partner has given written permission to be
//            listed. Until then nothing about it is shown on the site.
// The unit test fails if a visible partner has no website, no logo file in
// public/partners/ or no description in both languages.
export const PARTNERS = [
  {
    id: 'confcommercio-agroalimentare',
    // TODO: the exact name, website, description (partners.confcommercio-agroalimentare
    // in en.json and it.json) and logo file (public/partners/confcommercio-agroalimentare.png),
    // from the partner. Set visible to true only after their written permission.
    name: 'Confcommercio', // i18n-ignore: an organisation's name, never translated
    url: '',
    logo: '/partners/confcommercio-agroalimentare.png',
    visible: false
  }
];

// The partners the page shows: only those marked visible: true.
export function visiblePartners(list = PARTNERS) {
  return (Array.isArray(list) ? list : []).filter((p) => Boolean(p) && p.visible === true);
}
