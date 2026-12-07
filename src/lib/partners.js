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
//
// Add a partner here only once they have agreed to be named in this public
// repository (HANDOVER.md, "Show a partner on /partners"). For example:
//   {
//     id: 'example-partner',
//     name: 'Example Partner', // i18n-ignore: an organisation's name, never translated
//     url: 'https://example.org/',
//     logo: '/partners/example-partner.png',
//     visible: true
//   }
export const PARTNERS = [];

// The partners the page shows: only those marked visible: true.
export function visiblePartners(list = PARTNERS) {
  return (Array.isArray(list) ? list : []).filter((p) => Boolean(p) && p.visible === true);
}
