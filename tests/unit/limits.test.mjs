// dailyLimitMessage(): the database's sentence in English, the same one from
// the translation files in Italian.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setLang } from '../../src/lib/i18n.js';
import { dailyLimitMessage } from '../../src/lib/limits.js';

const sql = readFileSync(new URL('../../supabase/migrations/20261227190000_report_texts_and_job_limit.sql', import.meta.url), 'utf8');
const UNPUBLISHED = sql.match(/raise exception '(You have [^']+)' using errcode = '54000'/)[1];
const say = (message, code = '54000') => dailyLimitMessage({ code, message });

test('English: the sentence as the database wrote it', async () => {
  await setLang('en');
  assert.equal(say(UNPUBLISHED), 'You have 100 jobs that were never published. Delete some drafts first.');
});

test('Italian: the limit on jobs that were never published has its own sentence', async () => {
  await setLang('it');
  assert.equal(say(UNPUBLISHED), 'Hai 100 offerte mai pubblicate. Elimina prima qualche bozza.');
});

test('Italian: the daily limits, and the general sentence for any other one', async () => {
  await setLang('it');
  assert.equal(say('Daily limit reached: you can submit jobs for review up to 10 times a day. Try again tomorrow.'),
    'Limite giornaliero raggiunto: puoi inviare offerte in revisione fino a 10 volte al giorno. Riprova domani.');
  assert.equal(say('Another limit.'), 'Limite giornaliero raggiunto. Riprova domani.');
});

test('any other error is not a limit', async () => {
  await setLang('it');
  assert.equal(say('boom', 'P0001'), null);
  assert.equal(dailyLimitMessage(null), null);
});
