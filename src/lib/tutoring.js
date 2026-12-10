// The job form of a private poster (a parent, a family): what they answer
// and what is built from it. No imports, unit-tested
// (tests/unit/tutoring.test.mjs).
//
// They first say what they need help with (PRIVATE_KINDS, each a value of
// jobs.category). For tutoring they answer the subject, the level and the lesson language; the listing's
// title is built from the first two ("Maths tutor, high school", in Italian
// "Ripetizioni di matematica, scuola superiore": the templates and the words
// are the translation files' tutor.title and tutor.levelInTitle.*), and the
// lesson language becomes the job's languages and Italian level. Nothing new
// is stored: editing the job reads the subject and level back from its title.

// "What do you need help with?", in the order the form shows it: tutoring,
// babysitting and childcare, pet care, help at home, help at a party or event,
// something else. Every value is a jobs.category value.
export const PRIVATE_KINDS = ['tutoring_education', 'childcare', 'pet_care', 'home_help', 'events', 'other'];
export const TUTORING = 'tutoring_education';
// A saved job's answer: its category when it is one of them, else ''.
export const privateKindOf = (category) => (PRIVATE_KINDS.includes(category) ? category : '');
// Every other kind: the poster writes the title, at most this long (the
// database's limit).
export const TITLE_MAX = 120;

export const TUTOR_LEVELS = ['primary', 'middle', 'high', 'university', 'adult'];
export const LESSON_LANGUAGES = ['en', 'it', 'either'];
// The longest subject: the whole title stays under the database's 120.
export const SUBJECT_MAX = 60;

const tidy = (s) => String(s || '').trim().replace(/\s+/g, ' ');

// "{subject} tutor, {level}" with both filled in, its first letter a capital.
export function tutorTitle(template, subject, levelWord) {
  const title = String(template).replace('{subject}', tidy(subject)).replace('{level}', levelWord);
  return title.charAt(0).toUpperCase() + title.slice(1);
}

// The subject and level read back from a title made by tutorTitle() with the
// same template and words ({ primary: 'primary school', ... }), or null.
export function parseTutorTitle(title, template, levelWords) {
  const text = tidy(title);
  const [before, after] = String(template).split('{subject}');
  if (after === undefined) return null;
  const [middle, end] = after.split('{level}');
  if (end === undefined) return null;
  for (const level of TUTOR_LEVELS) {
    const word = levelWords && levelWords[level];
    if (!word) continue;
    const tail = middle + word + end;
    if (text.length <= before.length + tail.length) continue;
    if (text.slice(0, before.length).toLowerCase() !== before.toLowerCase()) continue;
    if (text.slice(-tail.length).toLowerCase() !== tail.toLowerCase()) continue;
    const subject = text.slice(before.length, text.length - tail.length).trim();
    if (subject) return { subject, level };
  }
  return null;
}

// The lesson language (tutoring) or the languages the student should speak
// (every other kind) as the job's languages and Italian level: English
// lessons need no Italian; Italian lessons need it fluent; either way, a
// student can teach in English, so no Italian is needed.
export function lessonLanguageFields(lessonLanguage) {
  if (lessonLanguage === 'en') return { languages: ['en'], italian_level: 'none' };
  if (lessonLanguage === 'it') return { languages: ['it'], italian_level: 'fluent' };
  if (lessonLanguage === 'either') return { languages: ['en', 'it'], italian_level: 'none' };
  return null;
}

// Back from a saved job's languages: '' when it isn't one of the three.
export function lessonLanguageOf(languages) {
  const set = new Set(languages || []);
  const en = set.has('en'), it = set.has('it');
  if (en && it) return 'either';
  if (en && set.size === 1) return 'en';
  if (it && set.size === 1) return 'it';
  return '';
}
