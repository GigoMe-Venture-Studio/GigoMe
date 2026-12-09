// The partners on /partners (src/pages/Partners.jsx). No imports, so the
// unit tests can read it (tests/unit/partners.test.mjs).
//
// Each partner: { id, name, url, logo, visible, members }.
//   id       also the key of its one-line description in src/i18n/en.json
//            and it.json: partners.<id>
//   name     the organisation's own name, as they write it (never translated)
//   url      its website, https://..., or '' when it has none (then the row
//            has no "Visit website" link)
//   logo     a file in public/partners/ (never on another host), shown in
//            its original colours, at most 64px tall
//   visible  true only once the partner has given written permission to be
//            listed. Until then nothing about it is shown on the site.
//   members  optional: GigoMe company ids (companies.id) from the partner's
//            network, listed under its row as "On GigoMe:" with their logo or
//            monogram, their name as it is on GigoMe (read live, so a rename
//            shows by itself) and a link to /companies/<id>. A company that
//            isn't approved, or can't be read, is left out without a word.
// The unit test fails if a visible partner has no logo file in
// public/partners/, no description in both languages, a website that isn't
// https (when it has one) or a member that isn't a company id.
//
// Add a partner here only once they have agreed to be named in this public
// repository (HANDOVER.md, "Show a partner on /partners"). For example:
//   {
//     id: 'example-partner',
//     name: 'Example Partner', // i18n-ignore: an organisation's name, never translated
//     url: 'https://example.org/',
//     logo: '/partners/example-partner.png',
//     visible: true,
//     members: ['<company id>']
//   }
export const PARTNERS = [
  {
    id: 'filiera-agroalimentare',
    name: 'Filiera Agroalimentare', // i18n-ignore: an organisation's name, never translated
    url: '',
    logo: '/partners/filiera-agroalimentare.webp',
    visible: true,
    members: ['d8416e92-3502-4edc-97fa-7d079b954721']
  }
];

// The partners the page shows: only those marked visible: true.
export function visiblePartners(list = PARTNERS) {
  return (Array.isArray(list) ? list : []).filter((p) => Boolean(p) && p.visible === true);
}

// A partner's member company ids: only well-formed ids, each once, in the
// order given. Anything else (no list, a name, a typo) is dropped.
const COMPANY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function memberIds(partner) {
  const list = partner && Array.isArray(partner.members) ? partner.members : [];
  return [...new Set(list.filter((id) => typeof id === 'string' && COMPANY_ID.test(id)))];
}
