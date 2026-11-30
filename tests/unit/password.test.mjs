// node --test tests/unit
// The password rules (src/lib/passwordRules.js): length only, at most what
// Supabase's bcrypt reads, never the email, typed twice the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HAS_PASSWORD_KEY, PASSWORD_MIN, PASSWORD_MAX_BYTES, passwordProblem, userHasPassword } from '../../src/lib/passwordRules.js';

test('the limits', () => {
  assert.equal(PASSWORD_MIN, 10);
  assert.equal(PASSWORD_MAX_BYTES, 72);
});

test('length counts characters, not bytes, at the lower end', () => {
  assert.equal(passwordProblem('', ''), 'missing');
  assert.equal(passwordProblem('123456789', '123456789'), 'short');
  assert.equal(passwordProblem('1234567890', '1234567890'), null);
  assert.equal(passwordProblem('èèèèèèèèèè', 'èèèèèèèèèè'), null, '10 accented letters are 10 characters');
  assert.equal(passwordProblem('🙂🙂🙂🙂🙂🙂🙂🙂🙂', '🙂🙂🙂🙂🙂🙂🙂🙂🙂'), 'short', '9 emoji are 9 characters');
});

test('at most 72 bytes, as bcrypt reads', () => {
  const ok = 'a'.repeat(72), long = 'a'.repeat(73);
  assert.equal(passwordProblem(ok, ok), null);
  assert.equal(passwordProblem(long, long), 'long');
  const accents = 'è'.repeat(37); // 74 bytes
  assert.equal(passwordProblem(accents, accents), 'long');
});

test('spaces count and nothing is trimmed', () => {
  assert.equal(passwordProblem('correct horse battery', 'correct horse battery'), null);
  assert.equal(passwordProblem(' abcdefghij', 'abcdefghij'), 'mismatch');
});

test('never the account email, typed twice the same', () => {
  assert.equal(passwordProblem('Ana@StudBocconi.it', 'Ana@StudBocconi.it', 'ana@studbocconi.it'), 'email');
  assert.equal(passwordProblem('a long passphrase', 'a long passphrasE'), 'mismatch');
  assert.equal(passwordProblem('a long passphrase', 'a long passphrase', 'ana@studbocconi.it'), null);
});

// The bug of 30 November 2026: hosted Supabase gives every account made by an
// email code a random password, so its encrypted_password is never empty and
// the old check (my_has_password()) said everyone had a password: the site
// never asked for one and never sent one. Only the site's own flag counts.
test('has a password: only the flag the site saves with it', () => {
  assert.equal(HAS_PASSWORD_KEY, 'has_password');
  // An account made by an email code, as Supabase returns it: nothing in the
  // user object says whether someone chose a password.
  const fromCode = { id: 'u1', email: 'ana@studbocconi.it', app_metadata: { provider: 'email' }, user_metadata: { signup_as: 'student', language: 'en' } };
  assert.equal(userHasPassword(fromCode), false);
  // Whatever Supabase keeps besides (a hash), it never decides this.
  assert.equal(userHasPassword({ ...fromCode, encrypted_password: '$2a$10$randomrandomrandomrandomrandomrandomrandomrandomrandom' }), false);
  assert.equal(userHasPassword({ ...fromCode, user_metadata: { ...fromCode.user_metadata, has_password: true } }), true);
  // Only exactly true: not a string, not a number, not on the wrong object.
  assert.equal(userHasPassword({ user_metadata: { has_password: 'true' } }), false);
  assert.equal(userHasPassword({ user_metadata: { has_password: 1 } }), false);
  assert.equal(userHasPassword({ app_metadata: { has_password: true } }), false);
  assert.equal(userHasPassword({ has_password: true }), false);
  // No user, no metadata: no password (the site asks).
  for (const user of [null, undefined, {}, { user_metadata: null }]) assert.equal(userHasPassword(user), false);
});
