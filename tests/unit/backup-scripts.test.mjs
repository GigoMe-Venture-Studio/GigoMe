// node --test tests/unit
// scripts/backup.sh and scripts/restore-test.sh, with stand-ins for the
// Supabase CLI, Docker, age and psql: no database, nothing real. What they
// refuse, that the password is never shown, and that nothing unencrypted is
// left behind when a step fails or someone presses Ctrl+C.
//
// BACKUP_TEST_BASH=/path/to/bash runs them with another bash (macOS has 3.2).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const BASH = process.env.BACKUP_TEST_BASH || '/bin/bash';
const BACKUP = here('../../scripts/backup.sh');
const RESTORE = here('../../scripts/restore-test.sh');
const noPython = spawnSync('python3', ['--version']).status !== 0 && 'needs python3 (for a pseudo-terminal)';

const box = realpathSync(mkdtempSync(join(tmpdir(), 'gigome-scripts-')));
after(() => rmSync(box, { recursive: true, force: true }));
const dir = (name) => { mkdirSync(join(box, name), { recursive: true }); return join(box, name); };
const temp = dir('temp');
const log = join(box, 'calls.log');

// --- Stand-ins --------------------------------------------------------------
const bin = dir('bin');
const tool = (name, body) => { writeFileSync(join(bin, name), '#!/bin/bash\n' + body); chmodSync(join(bin, name), 0o755); };
tool('docker', '[ "$FAKE_DOCKER" != off ]\n');
tool('supabase', `
mkdir -p supabase/.temp && : > supabase/.temp/cli-latest  # as the real CLI does where it is started
case "$*" in *--help*) [ "$FAKE_CLI" = old ] && echo '--db-url string' || echo '--remote[=<ref|branch|url>]'; exit 0 ;; esac
echo "supabase $* | password: $PGPASSWORD" >> "$FAKE_LOG"
while [ $# -gt 0 ]; do case $1 in --file) file=$2; shift ;; --remote=*) url=$1 ;; esac; shift; done
part=\${file##*/}
echo 'person@example.com, in the clear' > "$file"
[ "$FAKE_CLI" = "hang $part" ] && sleep 20
[ "$FAKE_CLI" = "fail $part" ] && { echo "could not connect to \${url#--remote=} with $PGPASSWORD" >&2; exit 1; }
[ "$FAKE_CLI" = "empty $part" ] && { : > "$file"; exit 0; }
[ "$part" = schema.sql ] && echo 'CREATE TABLE IF NOT EXISTS "public"."profiles" (' > "$file"
[ "$part" = data.sql ] && printf '%s\\n' 'COPY "auth"."users" ("id", "email") FROM stdin;' $'1\\tone@example.com' $'2\\ttwo@example.com' '\\.' \\
  'COPY "public"."feedback" ("message") FROM stdin;' 'COPY "auth"."users" ("id") FROM stdin;' '\\.' > "$file"
exit 0
`);
tool('age', `
echo "age $*" >> "$FAKE_LOG"
printf 'Enter passphrase: ' > /dev/tty; IFS= read -r -s one < /dev/tty; echo > /dev/tty
out=$3 in=$4; [ "$1" = -d ] || in=$4
if [ "$1" = -p ]; then
  { printf 'age-encryption.org/v1\\n-> scrypt fake 18\\n'; [ "$FAKE_AGE" = fail ] && exit 1; base64 < "$in"; } > "$out" || exit 1
else tail -n +3 "$in" | base64 -d > "$out"; fi
`);
tool('psql', `
echo "psql $*" >> "$FAKE_LOG"
case "$*" in
  *look.sql*) [ "$FAKE_TARGET" = error ] && { echo 'psql: error: permission denied' >&2; exit 2; }; printf '%b\\n' "$FAKE_TARGET" ;;
  *count.sql*) printf '"auth"."users"\\t2\\n"public"."feedback"\\t%s\\n' "\${FAKE_FEEDBACK:-1}" ;;
  *cron.job*) echo 0 ;;
esac
`);

const PASSWORD = 'p@ss%41&"x$\\y é[*]';
const PASSPHRASE = 'only in the test';
const ID = 'abcdefghijklmnopqrst';
const pooler = (id, password = '[YOUR-PASSWORD]', port = 5432) =>
  `postgresql://postgres.${id}:${password}@aws-0-eu-central-1.pooler.supabase.com:${port}/postgres`;

const env = (more = {}) => ({
  PATH: bin + ':/usr/bin:/bin', HOME: box, TMPDIR: temp, FAKE_LOG: log, FAKE_CLI: '', FAKE_AGE: '',
  FAKE_TARGET: 'accounts 0\\ntables 0', ...more
});
const calls = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');

// Without a terminal: for what is refused before the first question.
function plain(script, args, more) {
  const r = spawnSync(BASH, [script, ...args], { env: env(more), cwd: box, encoding: 'utf8', input: '' });
  assert.ok(!existsSync(join(box, 'supabase')), 'nothing left in the folder the script was started from');
  return { code: r.status, screen: r.stdout + r.stderr };
}
function inTerminal(script, args, { answers, stop, more } = {}) {
  rmSync(log, { force: true });
  const r = spawnSync('python3', [here('helpers/terminal.py')], {
    input: JSON.stringify({ command: [BASH, script, ...args], env: env(more), cwd: box, answers, stop }), encoding: 'utf8'
  });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  for (const secret of [PASSWORD, PASSPHRASE, 'one@example.com', pooler(ID)]) {
    assert.ok(!out.screen.includes(secret), `never on the screen: ${secret}\n${out.screen}`);
  }
  assert.deepEqual(readdirSync(temp), [], 'nothing left in the temporary folder');
  assert.ok(!existsSync(join(box, 'supabase')), 'nothing left in the folder the script was started from');
  return out;
}
const backupAnswers = [['Connection string', pooler(ID)], ['Database password', PASSWORD], ['Enter passphrase', PASSPHRASE]];
const runBackup = (folder, options = {}) => inTerminal(BACKUP, [folder], { answers: backupAnswers, ...options });

// --- backup.sh ----------------------------------------------------------------

test('backup.sh refuses a folder inside a git repository, a sub-folder, a link into one and a worktree', () => {
  const repo = dir('repo');
  dir('repo/.git');
  const deep = dir('repo/a/b c');
  const worktree = dir('worktree/sub');
  writeFileSync(join(box, 'worktree/.git'), 'gitdir: /somewhere/else\n');
  symlinkSync(deep, join(box, 'link'));
  for (const d of ['bare/objects', 'bare/refs', 'bare/x']) dir(d);
  writeFileSync(join(box, 'bare/HEAD'), 'ref: refs/heads/main\n');
  for (const folder of [repo, deep, join(repo, '.git'), join(box, 'link'), worktree, join(box, 'bare/x'), here('../../docs')]) {
    const r = plain(BACKUP, [folder]);
    assert.equal(r.code, 1, folder);
    assert.match(r.screen, /is inside a git repository/, folder);
  }
  assert.equal(calls(), '', 'no dump was started');
});

test('backup.sh says what is missing: a tool, Docker, a newer CLI, the folder, a terminal', () => {
  const folder = dir('plain');
  for (const [args, more, words] of [
    [[folder], { FAKE_DOCKER: 'off' }, /Docker isn't running/],
    [[folder], { FAKE_CLI: 'old' }, /brew upgrade supabase/],
    [[join(box, 'nowhere')], {}, /There is no folder/],
    [[folder, 'x'], {}, /one folder at most/],
    [[folder], {}, /by hand in the Terminal/]
  ]) {
    const r = plain(BACKUP, args, more);
    assert.equal(r.code, 1);
    assert.match(r.screen, words);
  }
  assert.deepEqual([...readdirSync(folder), ...readdirSync(temp)], []);
});

test('backup.sh writes one encrypted, dated file and keeps the password out of the command', { skip: noPython }, () => {
  const folder = dir('my backups');
  const r = runBackup(folder);
  assert.equal(r.code, 0, r.screen);
  assert.match(r.screen, /2 accounts, \d+ KB, encrypted/);
  const files = readdirSync(folder);
  assert.equal(files.length, 1);
  assert.match(files[0], /^gigome-backup-\d{4}-\d\d-\d\d-\d{6}\.tar\.gz\.age$/);
  assert.equal(statSync(join(folder, files[0])).mode & 0o777, 0o600);
  const dumps = calls().split('\n').filter((l) => l.startsWith('supabase'));
  assert.equal(dumps.length, 3);
  for (const line of dumps) {
    const [command, password] = line.split(' | password: ');
    assert.equal(password, PASSWORD, 'exactly as typed');
    assert.ok(command.includes(`--remote=postgresql://postgres.${ID}@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`), command);
  }
  assert.match(dumps[0], /--role-only/);
  assert.match(dumps[2], /--data-only --use-copy/);
});

test('backup.sh reads a password inside the string, and explains a string it can\'t use', { skip: noPython }, () => {
  const folder = dir('strings');
  const pasted = pooler(ID, 'a%40b%25c');
  let r = runBackup(folder, { answers: [['Connection string', `  ${pasted}`], ['Enter passphrase', PASSPHRASE]] });
  assert.equal(r.code, 0, r.screen);
  assert.match(calls(), /password: a@b%c\n/);
  for (const [text, words] of [
    ['hello', /should start with postgresql:/],
    [pooler(ID, 'x', 6543), /Session pooler/],
    [pooler(ID, 'a@b'), /special character/],
    [pooler(ID, 'a#b/c'), /special character/],
    [pooler(ID, '100%'), /written as %25/],
    [pooler('short'), /project's id/],
    ['postgresql://postgres:x@example.com:5432/postgres', /can't be read/]
  ]) {
    r = runBackup(folder, { answers: [['Connection string', text]] });
    assert.equal(r.code, 1, text);
    assert.match(r.screen, words);
    assert.ok(!r.screen.includes(text), 'the string is not repeated');
    assert.equal(calls(), '');
  }
});

test('backup.sh: when a step fails, nothing is left and the error hides the password', { skip: noPython }, () => {
  const folder = dir('failing');
  for (const more of [
    { FAKE_CLI: 'fail roles.sql' }, { FAKE_CLI: 'fail schema.sql' }, { FAKE_CLI: 'fail data.sql' },
    { FAKE_CLI: 'empty data.sql' }, { FAKE_AGE: 'fail' }
  ]) {
    const answers = more.FAKE_AGE ? [...backupAnswers, backupAnswers[2], backupAnswers[2]] : backupAnswers;
    const r = runBackup(folder, { more, answers });
    assert.equal(r.code, 1, JSON.stringify(more) + r.screen);
    assert.deepEqual(readdirSync(folder), [], 'no backup, not even half of one');
    if (more.FAKE_CLI?.startsWith('fail')) {
      assert.match(r.screen, /could not connect to \[connection string hidden\] with \[hidden\]/);
    }
  }
});

test('backup.sh: Ctrl+C at any moment, or a closed window, leaves nothing behind', { skip: noPython }, () => {
  const folder = dir('stopped');
  for (const [after, more, signal, code] of [
    ['Connection string', {}, 'INT', 130],
    ['1 of 3', { FAKE_CLI: 'hang roles.sql' }, 'INT', 130],
    ['2 of 3', { FAKE_CLI: 'hang schema.sql' }, 'INT', 130],
    ['3 of 3', { FAKE_CLI: 'hang data.sql' }, 'INT', 130],
    ['Enter passphrase', {}, 'INT', 130],
    ['3 of 3', { FAKE_CLI: 'hang data.sql' }, 'HUP', 129],
    ['3 of 3', { FAKE_CLI: 'hang data.sql' }, 'TERM', 143]
  ]) {
    const answers = after === 'Connection string' ? [] : backupAnswers.slice(0, 2);
    const r = runBackup(folder, { stop: { after, signal }, more, answers });
    assert.equal(r.code, code, `${after} ${signal}\n${r.screen}`);
    assert.deepEqual(readdirSync(folder), []);
  }
});

// --- restore-test.sh ----------------------------------------------------------

test('restore-test.sh restores only into a project without accounts or tables', { skip: noPython }, () => {
  const folder = dir('to restore');
  runBackup(folder);
  const file = join(folder, readdirSync(folder)[0]);
  const answers = (id = ID, string = pooler(ID)) => [
    ['TEST project: ', id], ['Connection string', string], ['Database password', PASSWORD], ['Enter passphrase', PASSPHRASE]
  ];
  const run = (more, a = answers(), args = [file]) => inTerminal(RESTORE, args, { answers: a, more });
  const writes = () => calls().split('\n').filter((l) => l.startsWith('psql') && !l.includes('look.sql'));

  for (const FAKE_TARGET of ['accounts 1\\ntables 0', 'accounts 57\\ntables 19', 'accounts 0\\ntables 3', 'error', '', '0', 'accounts 0', 'accounts 0\\ntables 0\\n1']) {
    const r = run({ FAKE_TARGET });
    assert.equal(r.code, 1, FAKE_TARGET + r.screen);
    assert.match(r.screen, /[Nn]othing was changed/);
    assert.deepEqual(writes(), [], `nothing written: ${FAKE_TARGET}`);
    assert.ok(!calls().includes('age -d'), 'the backup was not even opened');
  }

  let r = run({}, answers('zyxwvutsrqponmlkjihg'));
  assert.equal(r.code, 1);
  assert.match(r.screen, /two different\s+projects/);
  assert.equal(calls(), '', 'the id differs: not even a connection');

  r = run({});
  assert.equal(r.code, 0, r.screen);
  const [restore] = writes();
  assert.match(restore, /--single-transaction -f first\.sql -f roles\.sql -f schema\.sql -c set session_replication_role = replica -f data\.sql$/);
  assert.match(r.screen, /auth\.users +2 +2 +ok\n +public\.feedback +1 +1 +ok/);
  assert.match(r.screen, /NOW DELETE THE TEST PROJECT/);

  r = run({ FAKE_FEEDBACK: '0' });
  assert.equal(r.code, 1);
  assert.match(r.screen, /public\.feedback +1 +0 +DIFFERENT/);
});

test('restore-test.sh has no option that skips the check, and wants a real backup', () => {
  writeFileSync(join(box, 'other.age'), 'something else\n');
  for (const args of [['--force'], ['--yes', 'x'], [join(box, 'other.age')]]) {
    const r = plain(RESTORE, args);
    assert.equal(r.code, 1);
    assert.match(r.screen, /There is no file|at most|isn't a backup/);
  }
  assert.doesNotMatch(readFileSync(RESTORE, 'utf8'), /--force|--skip|--yes|getopts/);
});
