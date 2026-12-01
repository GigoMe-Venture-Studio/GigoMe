// GigoMe's social media pages: the only place their addresses are set in
// the app (the footer's icon links). index.html repeats them as "sameAs" in
// the WebSite JSON-LD, a static block; tests/unit/social.test.mjs fails if
// the two ever differ. No imports.
export const SOCIAL_LINKS = [
  { key: 'linkedin', url: 'https://www.linkedin.com/company/gigome/' },
  { key: 'instagram', url: 'https://www.instagram.com/gigome_milan/' }
];
