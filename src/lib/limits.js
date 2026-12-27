// The database refuses more than a set number of feedback messages, reports,
// saves, job submissions and logo changes a day (migration 20261109100100_abuse_limits.sql)
// with errcode 54000 and a message written for people, e.g. "Daily limit
// reached: you can send feedback up to 20 times a day. Try again tomorrow."
// The limit on jobs that were never published has the same errcode and its
// own sentence (migration 20261227190000_report_texts_and_job_limit.sql).
// Returns that message (in English as the database wrote it; in Italian the
// same sentence from the translation files), or null for any other error.
import { getLang, t } from './i18n.js';

// What the database says each limit is about, and its translation key.
const WHAT = {
  'send feedback': 'limits.feedback',
  'report a job': 'limits.report',
  'save jobs or searches and follow companies': 'limits.saves',
  'submit jobs for review': 'limits.submit',
  'change your company logo': 'limits.logo'
};

export function dailyLimitMessage(error) {
  if (!error) return null;
  const message = String(error.message || '');
  if (!(error.code === '54000' || message.startsWith('Daily limit reached'))) return null; // i18n-ignore: the database's words
  if (getLang() === 'en') return message;
  const n = message.match(/^You have (\d+) jobs that were never published\./); // i18n-ignore: the database's words
  if (n) return t('limits.unpublished', { max: n[1] });
  const m = message.match(/^Daily limit reached: you can (.+) up to (\d+) times a day\./); // i18n-ignore: the database's words
  return m && WHAT[m[1]] ? t(WHAT[m[1]], { max: m[2] }) : t('limits.generic');
}
