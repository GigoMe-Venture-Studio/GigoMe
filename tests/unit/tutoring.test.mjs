// node --test tests/unit
// The private poster's job form (src/lib/tutoring.js): the title built from
// the subject and level, read back when the job is edited, and the lesson
// language as languages and Italian level. Uses the real translation files.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  LESSON_LANGUAGES,
  PRIVATE_KINDS,
  SUBJECT_MAX,
  TITLE_MAX,
  TUTORING,
  TUTOR_LEVELS,
  lessonLanguageFields,
  lessonLanguageOf,
  parseTutorTitle,
  privateKindOf,
  tutorTitle
} from '../../src/lib/tutoring.js';
import { PREF_VALUES } from '../../src/lib/preferences.js';

const dict = (l) => JSON.parse(readFileSync(new URL(`../../src/i18n/${l}.json`, import.meta.url), 'utf8'));
const words = (d) => Object.fromEntries(TUTOR_LEVELS.map((l) => [l, d['tutor.levelInTitle.' + l]]));

test('the title, in English and Italian', () => {
  const en = dict('en'), it = dict('it');
  assert.equal(tutorTitle(en['tutor.title'], 'Maths', en['tutor.levelInTitle.high']), 'Maths tutor, high school');
  assert.equal(tutorTitle(en['tutor.title'], '  maths  ', en['tutor.levelInTitle.adult']), 'Maths tutor, adults');
  assert.equal(tutorTitle(it['tutor.title'], 'matematica', it['tutor.levelInTitle.middle']), 'Ripetizioni di matematica, scuola media');
  assert.equal(tutorTitle(it['tutor.title'], 'English  as a   second language', it['tutor.levelInTitle.primary']), 'Ripetizioni di English as a second language, scuola primaria');
});

test('every level has its words in both languages, and the longest title fits the database', () => {
  for (const l of ['en', 'it']) {
    const d = dict(l);
    for (const level of TUTOR_LEVELS) {
      assert.ok(d['tutor.level.' + level], `${l}: tutor.level.${level}`);
      assert.ok(d['tutor.levelInTitle.' + level], `${l}: tutor.levelInTitle.${level}`);
      assert.ok(tutorTitle(d['tutor.title'], 'x'.repeat(SUBJECT_MAX), d['tutor.levelInTitle.' + level]).length <= 120, `${l} ${level}: at most 120 characters`);
    }
    for (const lang of LESSON_LANGUAGES) assert.ok(d['tutor.lang.' + lang], `${l}: tutor.lang.${lang}`);
  }
});

test('the subject and level are read back from the title', () => {
  for (const l of ['en', 'it']) {
    const d = dict(l);
    for (const level of TUTOR_LEVELS) {
      for (const subject of ['Maths', 'Physics, chemistry and biology', 'Latino']) {
        const title = tutorTitle(d['tutor.title'], subject, d['tutor.levelInTitle.' + level]);
        assert.deepEqual(parseTutorTitle(title, d['tutor.title'], words(d)), { subject, level }, `${l}: ${title}`);
      }
    }
  }
  const en = dict('en'), it = dict('it');
  // Another language's title, a title written by hand, an empty one: nothing.
  assert.equal(parseTutorTitle('Ripetizioni di latino, scuola media', en['tutor.title'], words(en)), null);
  assert.equal(parseTutorTitle('Maths tutor for my son', en['tutor.title'], words(en)), null);
  assert.equal(parseTutorTitle(' tutor, high school', en['tutor.title'], words(en)), null);
  assert.equal(parseTutorTitle('', it['tutor.title'], words(it)), null);
  // English titles start with a capital: a lower-case subject comes back capitalised.
  assert.deepEqual(parseTutorTitle(tutorTitle(en['tutor.title'], 'maths', 'high school'), en['tutor.title'], words(en)), { subject: 'Maths', level: 'high' });
});

test('the lesson language: English needs no Italian', () => {
  assert.deepEqual(lessonLanguageFields('en'), { languages: ['en'], italian_level: 'none' });
  assert.deepEqual(lessonLanguageFields('it'), { languages: ['it'], italian_level: 'fluent' });
  assert.deepEqual(lessonLanguageFields('either'), { languages: ['en', 'it'], italian_level: 'none' });
  assert.equal(lessonLanguageFields(''), null);
  for (const lang of LESSON_LANGUAGES) assert.equal(lessonLanguageOf(lessonLanguageFields(lang).languages), lang);
  assert.equal(lessonLanguageOf([]), '');
  assert.equal(lessonLanguageOf(['en', 'es']), '');
  assert.equal(lessonLanguageOf(null), '');
});

test('"What do you need help with?": six kinds, each a category, tutoring first', () => {
  assert.deepEqual(PRIVATE_KINDS, ['tutoring_education', 'childcare', 'pet_care', 'home_help', 'events', 'other']);
  assert.equal(TUTORING, PRIVATE_KINDS[0]);
  for (const k of PRIVATE_KINDS) assert.ok(PREF_VALUES.category.includes(k), k);
  for (const l of ['en', 'it']) for (const k of PRIVATE_KINDS) assert.ok(dict(l)['editor.kind.' + k], `${l} editor.kind.${k}`);
  assert.equal(privateKindOf('childcare'), 'childcare');
  assert.equal(privateKindOf('tutoring_education'), 'tutoring_education');
  assert.equal(privateKindOf('retail'), '');
  assert.equal(privateKindOf(null), '');
  assert.equal(TITLE_MAX, 120);
});

test('the languages they should speak map like the lesson language', () => {
  assert.deepEqual(lessonLanguageFields('en'), { languages: ['en'], italian_level: 'none' });
  assert.deepEqual(lessonLanguageFields('it'), { languages: ['it'], italian_level: 'fluent' });
  assert.deepEqual(lessonLanguageFields('either'), { languages: ['en', 'it'], italian_level: 'none' });
});
