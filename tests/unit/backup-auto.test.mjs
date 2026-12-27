// node --test tests/unit
// scripts/backup-auto.sh (the setup), scripts/backup-monthly.sh (the job it
// adds) and the monthly files in scripts/restore-test.sh, with stand-ins for
// the Supabase CLI, Docker, age, the Keychain, launchctl, the clock and
// everything else outside: no database, nothing real, nothing on this
// computer changes.
//
// Every command the scripts start is written down, and at every important one
// the home folder, the temporary folder and the list of running programs are
// searched for the password, the private key and the connection string.
//
// BACKUP_TEST_BASH=/path/to/bash runs them with another bash (macOS has 3.2).
// backup-auto-mac.test.mjs does the same with the real Keychain and launchd.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const BASH = process.env.BACKUP_TEST_BASH || '/bin/bash';
const SETUP = here('../../scripts/backup-auto.sh');
const RESTORE = here('../../scripts/restore-test.sh');
const noPython = spawnSync('python3', ['--version']).status !== 0 && 'needs python3 (for a pseudo-terminal)';

const box = realpathSync(mkdtempSync(join(tmpdir(), 'gigome-monthly-')));
after(() => rmSync(box, { recursive: true, force: true }));
// A name that XML and the shell must both take as it is.
const home = join(box, 'Home & <Co>');
const temp = join(box, 'temp');
const outside = join(box, 'outside');   // what the stand-ins keep: not searched
const app = join(home, 'Library/Application Support/GigoMe Backup');
const plist = join(home, 'Library/LaunchAgents/org.gigome.monthly-backup.plist');
const folder = join(home, 'GigoMe backups');
const list = join(folder, '.monthly-backups');
const files = { calls: 'calls', leaks: 'leaks', windows: 'windows', secrets: 'secrets', keychain: 'keychain', docker: 'docker', loaded: 'loaded', pid: 'pid' };
for (const k of Object.keys(files)) files[k] = join(outside, files[k]);

// Not the ones of backup-scripts.test.mjs: that runs at the same time, and
// this file searches the list of running programs for its own.
const PASSWORD = 'm0nthly@%41&"x$\\y é[*]\'z';
const ID = 'monthlytestprojectid';
const HOST = 'aws-9-eu-central-9.pooler.supabase.com';
const STRING = `postgresql://postgres.${ID}:[YOUR-PASSWORD]@${HOST}:5432/postgres`;
const KEY = 'AGE-SECRET-KEY-PQ-1' + 'QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L'.repeat(2).slice(0, 58);
const KEY2 = 'AGE-SECRET-KEY-PQ-1' + 'L7AUM6ECHK45NJ3S0WDVT2FG8X9YRZPQ'.repeat(2).slice(0, 58);
const hex = (s) => Buffer.from(s).toString('hex');
const SECRETS = [PASSWORD, encodeURIComponent(PASSWORD), hex(PASSWORD), KEY, KEY2, ID, HOST];

// --- Stand-ins ---------------------------------------------------------------
const bin = join(box, 'bin');
mkdirSync(bin);
const tool = (name, body) => { writeFileSync(join(bin, name), '#!/bin/bash\n' + body); chmodSync(join(bin, name), 0o755); };
// The scripts find only what is in this folder, so none of their commands can
// go unnoticed.
for (const name of ['awk', 'basename', 'cat', 'chmod', 'cut', 'dirname', 'grep', 'gzip', 'head', 'mkdir', 'mktemp', 'mv', 'od', 'rm', 'rmdir', 'sed', 'sort', 'stty', 'tail', 'tar', 'tr', 'wc']) {
  const real = ['/usr/bin/', '/bin/'].map((d) => d + name).find(existsSync);
  tool(name, `printf '%s\\n' "${name} $*" >> "$FAKE_DIR/calls"\nexec ${real} "$@"\n`);
}
const look = `
PATH=/usr/bin:/bin
printf '%s\\n' "\${0##*/} $*" >> "$FAKE_DIR/calls"
LC_ALL=C grep -rlaF -f "$FAKE_DIR/secrets" "$HOME" "$FAKE_TMP" 2>/dev/null | sed "s|^|at \${0##*/}, in a file: |" >> "$FAKE_DIR/leaks"
ps -axww -o args= | LC_ALL=C grep -aF -f "$FAKE_DIR/secrets" | sed "s|^|at \${0##*/}, a running program: |" >> "$FAKE_DIR/leaks"
`;
tool('uname', 'echo "${FAKE_SYSTEM:-Darwin}"\n');
tool('id', 'echo "${FAKE_USER:-501}"\n');
tool('sleep', 'exec /bin/sleep 0.02\n');
tool('curl', 'printf "%s\\n" "curl $*" >> "$FAKE_DIR/calls"\n[ "$FAKE_NETWORK" != off ]\n');
tool('date', '/bin/date -d "$FAKE_NOW" "$@" 2>/dev/null || /bin/date -j -f "%Y-%m-%d %H:%M:%S" "$FAKE_NOW" "$@"\n');
tool('pgrep', '[ -f "$FAKE_DIR/docker" ]\n');
tool('open', look + '[ "$FAKE_DOCKER" = broken ] && exit 1\necho 3 > "$FAKE_DIR/docker"\n');
tool('docker', look + `
case $1 in
  desktop) rm -f "$FAKE_DIR/docker"; exit 0 ;;
  info)
    [ -f "$FAKE_DIR/docker" ] || exit 1
    left=$(cat "$FAKE_DIR/docker")
    [ "$left" = 0 ] && exit 0
    [ "$FAKE_DOCKER" = slow ] || echo $((left - 1)) > "$FAKE_DIR/docker"
    exit 1 ;;
esac
`);
tool('supabase', look + `
mkdir -p supabase/.temp && : > supabase/.temp/cli-latest
case "$*" in *--help*) [ "$FAKE_CLI" = old ] && echo '--db-url string' || echo '--remote[=<ref|branch|url>]'; exit 0 ;; esac
[ "$PGHOST $PGPORT $PGUSER $PGDATABASE" = '${HOST} 5432 postgres.${ID} postgres' ] || { echo 'not the right address' >&2; exit 1; }
[ "$(printf %s "$PGPASSWORD" | od -An -v -tx1 | tr -d ' \\n')" = ${hex(PASSWORD)} ] && [ "$FAKE_CLI" != 'other password' ] || {
  echo "pg_dump: error: connection to server at \\"$PGHOST\\" (1.2.3.4), port 5432 failed: FATAL:  password authentication failed for user \\"$PGUSER\\" $PGPASSWORD" >&2; exit 1; }
while [ $# -gt 0 ]; do case $1 in --file) file=$2; shift ;; esac; shift; done
part=\${file##*/}
echo 'person@example.com, in the clear' > "$file"
case $FAKE_CLI in
  "hang $part") : > "$FAKE_DIR/hanging"; exec /bin/sleep 20 ;;
  "fail $part") echo "something new went wrong at $PGHOST with $PGPASSWORD" >&2; exit 1 ;;
  "offline $part") echo "could not translate host name \\"$PGHOST\\" to address" >&2; exit 1 ;;
  "stranger $part") echo "connection to server at \\"$PGHOST\\" failed: SSL error: certificate verify failed" >&2; exit 1 ;;
  "full $part") echo 'write: no space left on device' >&2; exit 1 ;;
  "empty $part") : > "$file"; exit 0 ;;
esac
[ "$part" = schema.sql ] && echo 'CREATE TABLE IF NOT EXISTS "public"."profiles" (' > "$file"
[ "$part" = data.sql ] && {
  echo 'COPY "auth"."users" ("id", "email") FROM stdin;'
  i=0; while [ $i -lt \${FAKE_ACCOUNTS:-100} ]; do i=$((i + 1)); echo "$i	person@example.com"; done
  printf '%s\\n' '\\.' 'COPY "public"."feedback" ("message") FROM stdin;' '\\.'
} > "$file"
exit 0
`);
// As long as real ones: almost 2000 characters.
const publicKey = `public() { case $1 in AGE-SECRET-KEY-PQ-1*) printf 'age1pq1%01950d\\n' "$(printf %s "$1" | cksum | tr -d ' ')" ;; *) return 1 ;; esac; }\n`;
tool('age-keygen', look + publicKey + `
if [ "$1" = -y ]; then IFS= read -r key; public "$key"; exit; fi
[ "$FAKE_AGE" != old ] || { echo 'flag provided but not defined: -pq' >&2; exit 2; }
[ "$*" = -pq ] || exit 2
echo "Public key: $(public "$FAKE_KEY")" >&2
printf '# created: today\\n# public key: %s\\n%s\\n' "$(public "$FAKE_KEY")" "$FAKE_KEY"
`);
tool('age', look + publicKey + `
case "$1 $2" in
  '-r '*) { printf 'age-encryption.org/v1\\n-> mlkem768x25519 stand-in\\n%s\\n' "$2"; [ "$FAKE_AGE" = fail ] && exit 1; base64 < "$5"; } > "$4" ;;
  '-d -i')
    IFS= read -r key; shift 3
    out=/dev/stdout; [ "$1" = -o ] && { out=$2; shift 2; }
    [ "$(public "$key")" = "$(sed -n 3p "$1")" ] || { echo 'age: error: no identity matched any of the recipients' >&2; exit 1; }
    if [ "$out" = /dev/stdout ]; then tail -n +4 "$1" | base64 -d; else tail -n +4 "$1" | base64 -d > "$out"; fi ;;
  *) exit 2 ;;
esac
`);
tool('psql', `case "$*" in
  *look.sql*) printf '%b\\n' "\${FAKE_TARGET:-accounts 0\\ntables 0}" ;;
  *count.sql*) printf '"auth"."users"\\t%s\\n"public"."feedback"\\t0\\n' "\${FAKE_ACCOUNTS:-100}" ;;
  *cron.job*) echo 0 ;;
esac
`);
tool('security', look + `
store=$FAKE_DIR/keychain
case $1 in
  -i) while IFS= read -r line; do
        [ "$FAKE_KEYCHAIN" = locked ] && exit 1
        case $line in 'add-generic-password -a gigome -s "org.gigome.monthly-backup" '*) [ -e "$store" ] && exit 45; printf '%s\\n' "\${line##* }" > "$store" ;; *) exit 2 ;; esac
      done ;;
  find-generic-password) [ "$*" = 'find-generic-password -a gigome -s org.gigome.monthly-backup -w' ] && [ "$FAKE_KEYCHAIN" != locked ] && [ -f "$store" ] || exit 44; cat "$store" ;;
  delete-generic-password) [ "$*" = 'delete-generic-password -a gigome -s org.gigome.monthly-backup' ] && [ -f "$store" ] || exit 44; rm "$store" ;;
  *) exit 2 ;;
esac
`);
// Starts the job the way launchd does: on its own, with a bare environment.
writeFileSync(join(box, 'launchd.py'), `
import os, plistlib, sys
with open(sys.argv[1], 'rb') as f:
    job = plistlib.load(f)
assert job['Label'] == 'org.gigome.monthly-backup' and job['RunAtLoad'] is True and job['ProgramArguments'][0] == '/bin/bash'
if os.fork():
    os.wait()
    sys.exit()
os.setsid()
if os.fork():
    os._exit(0)
env = {k: v for k, v in os.environ.items() if k in ('HOME', 'PATH') or k.startswith('FAKE_')}
env['TMPDIR'] = env['FAKE_TMP']
null = os.open('/dev/null', os.O_RDWR)
for fd in (0, 1, 2):
    os.dup2(null, fd)
with open(env['FAKE_DIR'] + '/pid', 'w') as f:
    f.write(str(os.getpid()))
os.chdir('/')
os.execve(env['FAKE_BASH'], ['bash'] + job['ProgramArguments'][1:], env)
`);
tool('launchctl', look + `
running() { [ -f "$FAKE_DIR/pid" ] && kill -0 "$(cat "$FAKE_DIR/pid")" 2>/dev/null; }
case $1 in
  enable) exit 0 ;;
  print) [ "$2" = gui/501/org.gigome.monthly-backup ] && [ -f "$FAKE_DIR/loaded" ] || exit 113
    if running; then echo '	state = running'; else echo '	state = not running'; fi ;;
  bootout) [ "$2" = gui/501/org.gigome.monthly-backup ] && [ -f "$FAKE_DIR/loaded" ] || exit 3
    if running; then kill "$(cat "$FAKE_DIR/pid")"; while running; do /bin/sleep 0.05; done; fi
    rm -f "$FAKE_DIR/loaded" "$FAKE_DIR/pid" ;;
  bootstrap) [ "$2" = gui/501 ] && [ ! -f "$FAKE_DIR/loaded" ] && [ "$FAKE_LAUNCHD" != refuses ] || exit 5
    : > "$FAKE_DIR/loaded"
    [ "$FAKE_LAUNCHD" = 'never starts it' ] || PATH=$FAKE_PATH /usr/bin/env python3 -I '${join(box, 'launchd.py')}' "$3" ;;
  *) exit 2 ;;
esac
`);
tool('caffeinate', `[ "$1 $2" = '-i -w' ] || exit 2\necho $$ > "$FAKE_DIR/awake"\nexec /bin/sleep 30\n`);
tool('osascript', look + `
[ "$2" = 'quit app "Docker"' ] && { rm -f "$FAKE_DIR/docker"; exit 0; }
awake=no; kill -0 "$(cat "$FAKE_DIR/awake" 2>/dev/null)" 2>/dev/null && awake=yes
{ printf '%s\\t' "$7" "$8" "$9" "$4"; echo "left: $(ls -A "$FAKE_TMP" | wc -l | tr -d ' ') docker: $([ -f "$FAKE_DIR/docker" ] && echo open || echo closed) awake: $awake"; } >> "$FAKE_DIR/windows"
`);

// --- Helpers -----------------------------------------------------------------
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const env = (more = {}) => ({
  PATH: bin, FAKE_PATH: `${bin}:/usr/bin:/bin`, HOME: home, TMPDIR: temp, FAKE_TMP: temp, FAKE_DIR: outside, FAKE_BASH: BASH,
  FAKE_NOW: '2026-12-27 10:00:00', FAKE_KEY: KEY, ...more
});

beforeEach(() => {
  for (const d of [home, temp, outside]) { rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true }); }
  writeFileSync(files.secrets, SECRETS.join('\n') + '\n');
  writeFileSync(files.docker, '0');   // running
});

// After every run: nothing secret anywhere, nothing unencrypted left.
function checkNothingLeaked() {
  assert.equal(read(files.leaks), '', 'no secret in a file or in the list of running programs');
  const calls = read(files.calls);
  for (const secret of SECRETS) assert.ok(!calls.includes(secret), `no command had it: ${secret}`);
  const every = readdirSync(home, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  for (const f of every) {
    const text = readFileSync(join(f.parentPath, f.name));
    for (const secret of [...SECRETS, 'person@example.com']) assert.ok(!text.includes(secret), `${f.name} holds ${secret}`);
  }
  assert.deepEqual(readdirSync(temp), [], 'nothing left in the temporary folder');
}

const setupAnswers = [
  ['Connection string', STRING], ['Database password', PASSWORD], ['Saved it?', ''], ['Private key (nothing', KEY]
];
function terminal(script, args, { answers = [], stop, more } = {}) {
  const r = spawnSync('python3', [here('helpers/terminal.py')], {
    input: JSON.stringify({ command: [BASH, script, ...args], env: env(more), cwd: box, answers, stop }), encoding: 'utf8'
  });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  for (const secret of [PASSWORD, STRING, hex(PASSWORD), 'person@example.com', ...(script === RESTORE ? [KEY, KEY2] : [ID])]) {
    assert.ok(!out.screen.includes(secret), `never on the screen: ${secret}\n${out.screen}`);
  }
  return out;
}
function setUp({ answers = setupAnswers, more, stop, script = SETUP } = {}) {
  const r = terminal(script, [], { answers, more, stop });
  if (!stop) checkNothingLeaked();
  return r;
}
function setUpWell(options) {
  const r = setUp(options);
  assert.equal(r.code, 0, r.screen + read(join(app, 'last-run.log')));
  assert.match(r.screen, /\nDone\. The first backup has \d+ accounts and opens with your private key:/);
  return r;
}
const remove = () => {
  const r = spawnSync(BASH, [SETUP, '--remove'], { env: env(), cwd: box, encoding: 'utf8' });
  checkNothingLeaked();
  return { code: r.status, screen: r.stdout + r.stderr };
};
const windows = () => read(files.windows).split('\n').filter(Boolean).map((line) => {
  const [title, text, seconds, how, state] = line.split('\t');
  return { title, text, seconds, critical: how.includes('as critical'), state };
});
const asLaunchd = (more) => ({ ...env(more), PATH: bin });
// What macOS does at login and once a day. Says what the job did.
function wake(day, more = {}) {
  rmSync(files.windows, { force: true });
  const dumpsBefore = read(files.calls).split('supabase db dump --file').length + read(files.calls).split('supabase db dump --').length;
  const r = spawnSync(BASH, [join(app, 'backup-monthly.sh')], { env: asLaunchd({ FAKE_NOW: `${day} 12:40:00`, ...more }), cwd: '/', encoding: 'utf8', timeout: 20000 });
  checkNothingLeaked();
  const dumpsAfter = read(files.calls).split('supabase db dump --file').length + read(files.calls).split('supabase db dump --').length;
  return { code: r.status, tried: dumpsAfter > dumpsBefore, windows: windows(), out: r.stdout + r.stderr };
}
const backups = () => readdirSync(folder).filter((f) => !f.startsWith('.')).sort();
const months = () => backups().map((f) => f.replace(/^gigome-monthly-(\d{4}-\d\d-\d\d)-\d{6}\.tar\.gz\.age$/, '$1'));

// --- The setup ---------------------------------------------------------------

test('the first setup makes a backup and says Done; nothing secret is anywhere but in the Keychain', { skip: noPython }, () => {
  const r = setUpWell();
  assert.equal(r.screen.split(KEY).length, 2, 'the private key is shown once');
  assert.ok(r.screen.indexOf('\u001b[?1049h') < r.screen.indexOf(KEY) && r.screen.indexOf(KEY) < r.screen.indexOf('\u001b[?1049l'),
    'on a screen of its own, which closes');
  assert.match(r.screen, /1 of 3: roles[\s\S]*2 of 3: tables and rules[\s\S]*3 of 3: data[\s\S]*100 accounts/);
  assert.deepEqual(months(), ['2026-12-27']);
  assert.match(read(list), /^gigome-monthly-2026-12-27-100000\.tar\.gz\.age\t100\t\n$/);
  assert.deepEqual(readdirSync(app).sort(),
    ['backup-auto.sh', 'backup-common.sh', 'backup-monthly.sh', 'last-run.log', 'public-key', 'result']);
  for (const f of ['backup-auto.sh', 'backup-common.sh', 'backup-monthly.sh']) {
    assert.equal(read(join(app, f)), read(here('../../scripts/' + f)), f);
  }
  assert.match(read(join(app, 'public-key')), /^age1pq1\d{1950}\n$/);
  for (const [path, mode] of [[app, 0o700], [folder, 0o700], [join(app, 'public-key'), 0o600], [join(folder, backups()[0]), 0o600]]) {
    assert.equal(statSync(path).mode & 0o777, mode, path);
  }
  assert.match(read(files.keychain), /^[0-9a-f]+\n$/);
  assert.equal(Buffer.from(read(files.keychain).trim(), 'hex').toString(), [HOST, 5432, `postgres.${ID}`, PASSWORD].join('\n'));
  assert.match(read(join(app, 'last-run.log')), /^2026-12-27 10:00: making the backup of this month\.\n1 of 3: roles\n2 of 3: tables and rules\n3 of 3: data\nEncrypting\nDone: gigome-monthly-2026-12-27-100000\.tar\.gz\.age, 100 accounts, \d+ KB\n$/);
  const [window] = windows();
  assert.equal(window.title, 'GigoMe backup made');
  assert.match(window.text, /^100 accounts/);
  assert.equal(window.state, 'left: 0 docker: open awake: no', 'Docker was open already, so it stays open');
  assert.match(read(plist), /<string>[^<]*Home &amp; &lt;Co&gt;[^<]*<\/string>/);
  assert.match(read(plist), /<key>RunAtLoad<\/key><true\/>/);
  assert.match(read(plist), /<key>StartCalendarInterval<\/key><dict><key>Hour<\/key><integer>12<\/integer>/);
});

test('the setup says what is missing, and refuses what it must', { skip: noPython }, () => {
  const plain = (args, more, path = bin) =>
    spawnSync(BASH, [SETUP, ...args], { env: { ...env(more), PATH: path }, cwd: box, encoding: 'utf8', input: '' });
  for (const [args, more, words] of [
    [['--help'], {}, /with --remove to take it away/],
    [['--remove', 'x'], {}, /with --remove to take it away/],
    [[], { FAKE_SYSTEM: 'Linux' }, /only works on a Mac/],
    [[], { FAKE_USER: '0' }, /without "sudo"/],
    [[], {}, /by hand in the Terminal/]
  ]) {
    const r = plain(args, more);
    assert.equal(r.status, 1);
    assert.match(r.stdout + r.stderr, words);
  }
  const fewer = join(box, 'fewer');
  cpSync(bin, fewer, { recursive: true });
  for (const name of ['supabase', 'docker']) rmSync(join(fewer, name));
  const r = terminal(SETUP, [], { more: { PATH: fewer } });
  assert.equal(r.code, 1);
  assert.match(r.screen, /\n {2}brew install supabase\/tap\/supabase\n {2}brew install --cask docker-desktop\n/);
  // How to install Homebrew: only where it isn't there. GitHub's Mac has it.
  const homebrew = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'].some((p) => existsSync(p));
  assert.equal(/https:\/\/brew\.sh/.test(r.screen), !homebrew, r.screen);
  writeFileSync(join(fewer, 'brew'), '#!/bin/bash\n', { mode: 0o755 });
  const withBrew = terminal(SETUP, [], { more: { PATH: fewer } }).screen;
  assert.match(withBrew, /\n {2}brew install supabase\/tap\/supabase\n/);
  assert.doesNotMatch(withBrew, /brew\.sh/);
  mkdirSync(join(home, '.git'));
  assert.match(terminal(SETUP, []).screen, /inside a git repository/);
  rmSync(join(home, '.git'), { recursive: true });
  assert.deepEqual(readdirSync(home), [], 'nothing was set up');
  assert.ok(!existsSync(files.keychain));
});

test('a wrong password or a wrong key at the setup changes nothing, also when there is a setup already', { skip: noPython }, () => {
  const wrongPassword = [['Connection string', STRING], ['Database password', 'not it']];
  const wrongKey = [...setupAnswers.slice(0, 3), ...Array(5).fill(['Private key (nothing', KEY2])];
  for (const [answers, words] of [[wrongPassword, /password authentication failed[\s\S]*Nothing was set up/], [wrongKey, /That isn't the key\. Nothing was changed/]]) {
    const r = setUp({ answers });
    assert.equal(r.code, 1);
    assert.match(r.screen, words);
    assert.deepEqual(readdirSync(home), []);
    assert.ok(!existsSync(files.keychain) && !existsSync(files.loaded));
  }
  const old = setUp({ answers: setupAnswers.slice(0, 2), more: { FAKE_AGE: 'old' } });
  assert.equal(old.code, 1);
  assert.match(old.screen, /Couldn't make a key pair\. In Terminal, run "brew upgrade age"/);
  assert.deepEqual(readdirSync(home), []);
  setUpWell();
  const before = [read(files.keychain), read(plist), read(join(app, 'public-key')), months().join()];
  assert.equal(setUp({ answers: wrongPassword }).code, 1);
  const wrongOld = [...setupAnswers.slice(0, 2), ...Array(3).fill(['Private key you already have', KEY2])];
  assert.match(setUp({ answers: wrongOld }).screen, /Nothing was changed/);
  assert.deepEqual([read(files.keychain), read(plist), read(join(app, 'public-key')), months().join()], before);
  assert.ok(existsSync(files.loaded), 'the old job is still there');
});

test('it never says Done when the first backup, the Keychain or macOS does not work', { skip: noPython }, () => {
  for (const [more, words, kept] of [
    [{ FAKE_CLI: 'fail data.sql' }, /NOT done: the first backup didn't work\. It stopped with an error/, true],
    [{ FAKE_CLI: 'empty data.sql' }, /NOT done: the first backup didn't work\. The database answered, but without/, true],
    [{ FAKE_LAUNCHD: 'never starts it' }, /NOT done: macOS doesn't run the job\. Open System Settings/, true],
    [{ FAKE_KEYCHAIN: 'locked' }, /Couldn't save the password in the Keychain, so it isn't set up/, false],
    [{ FAKE_LAUNCHD: 'refuses' }, /macOS didn't accept the monthly job, so it isn't set up/, false]
  ]) {
    const r = setUp({ more });
    assert.equal(r.code, 1, r.screen);
    assert.match(r.screen, words);
    assert.doesNotMatch(r.screen, /\nDone/);
    assert.equal(existsSync(app), kept);
    assert.equal(existsSync(plist), kept);
    assert.equal(existsSync(files.keychain), kept);
    assert.deepEqual(existsSync(folder) ? backups() : [], []);
    remove();
  }
});

test('Ctrl+C at any question leaves nothing; while the first backup is being made, that goes on', { skip: noPython }, () => {
  for (const [n, after] of [[0, 'Connection string'], [1, 'Database password'], [2, 'Saved it?'], [3, 'Private key (nothing']]) {
    const r = setUp({ answers: setupAnswers.slice(0, n), stop: { after, signal: 'INT' } });
    assert.equal(r.code, 130, r.screen);
    checkNothingLeaked();
    assert.deepEqual(readdirSync(home), []);
  }
  const r = setUp({ stop: { after: '1 of 3', signal: 'INT' } });
  if (r.code !== 0) assert.match(r.screen, /The first backup goes on without this window/);
  const end = Date.now() + 15000;
  while (!existsSync(join(app, 'result')) && Date.now() < end) spawnSync('/bin/sleep', ['0.1']);
  spawnSync('/bin/sleep', ['0.5']);
  checkNothingLeaked();
  assert.deepEqual(months(), ['2026-12-27']);
});

test('running it twice replaces the setup: the old key again or a new one, the old backups stay', { skip: noPython }, () => {
  setUpWell();
  // Started from its own copy, as when the downloaded repository is gone.
  const again = join(app, 'backup-auto.sh');
  const r = setUpWell({
    script: again, more: { FAKE_NOW: '2026-12-28 10:00:00' },
    answers: [...setupAnswers.slice(0, 2), ['Private key you already have', KEY]]
  });
  assert.ok(!r.screen.includes(KEY), 'a key that you paste is not shown');
  assert.deepEqual(months(), ['2026-12-27', '2026-12-28']);
  const old = read(join(app, 'public-key'));
  const second = setUpWell({
    more: { FAKE_NOW: '2026-12-29 10:00:00', FAKE_KEY: KEY2 },
    answers: [...setupAnswers.slice(0, 2), ['Private key you already have', ''], ['Saved it?', ''], ['Private key (nothing', KEY2]]
  });
  assert.equal(second.screen.split(KEY2).length, 2);
  assert.notEqual(read(join(app, 'public-key')), old);
  assert.deepEqual(months(), ['2026-12-27', '2026-12-28', '2026-12-29']);
  assert.equal(read(files.calls).split('launchctl bootstrap').length, 4);
  assert.deepEqual(readdirSync(join(home, 'Library/LaunchAgents')), ['org.gigome.monthly-backup.plist'], 'one job');
});

test('--remove takes away the job, the Keychain entry and the files, and leaves the backups', { skip: noPython }, () => {
  setUpWell();
  const before = readFileSync(join(folder, backups()[0]));
  const r = remove();
  assert.equal(r.code, 0, r.screen);
  assert.match(r.screen, /Removed: the monthly job[\s\S]*The backups are still in/);
  assert.ok(!existsSync(app) && !existsSync(plist) && !existsSync(files.keychain) && !existsSync(files.loaded));
  assert.deepEqual(readFileSync(join(folder, backups()[0])), before);
  assert.equal(remove().code, 0, 'a second time is fine');
  setUpWell({ more: { FAKE_NOW: '2027-01-05 10:00:00' } });
  writeFileSync(join(app, 'mine.txt'), 'not ours');
  assert.match(remove().screen, /has other files in it, so that folder stays/);
  assert.deepEqual(readdirSync(app), ['mine.txt']);
  assert.deepEqual(months(), ['2026-12-27', '2027-01-05']);
});

// --- The monthly job ---------------------------------------------------------

test('one good backup a month, also when the Mac was off on the 1st', { skip: noPython }, () => {
  setUpWell();
  for (const day of ['2026-12-27', '2026-12-28', '2026-12-31']) {
    const r = wake(day);
    assert.deepEqual([r.code, r.tried, r.windows.length], [0, false, 0], day);
  }
  const r = wake('2027-01-14');
  assert.equal(r.code, 0);
  assert.deepEqual(months(), ['2026-12-27', '2027-01-14']);
  assert.equal(r.windows.length, 1);
  assert.match(r.windows[0].text, /^100 accounts, encrypted/);
  assert.equal(r.windows[0].critical, false);
  assert.equal(wake('2027-01-15').tried, false);
  // Somebody deleted this month's file: it makes another one.
  rmSync(join(folder, backups()[1]));
  assert.equal(wake('2027-01-16').tried, true);
  assert.deepEqual(months(), ['2026-12-27', '2027-01-16']);
});

test('Docker: opened when it is closed and closed again; left alone when it was open or already starting', { skip: noPython }, () => {
  setUpWell();
  const opened = () => read(files.calls).split('\n').filter((l) => /^open /.test(l)).length;
  rmSync(files.docker);
  assert.equal(wake('2027-01-02').windows[0].state, 'left: 0 docker: closed awake: no');
  assert.equal(opened(), 1);
  writeFileSync(files.docker, '3');   // open, but not ready yet
  assert.equal(wake('2027-02-02').windows[0].state, 'left: 0 docker: open awake: no');
  assert.equal(opened(), 1);
  rmSync(files.docker);
  for (const [day, how] of [['2027-03-02', 'broken'], ['2027-03-03', 'slow']]) {
    const r = wake(day, { FAKE_DOCKER: how });
    assert.equal(r.code, 1);
    assert.match(r.windows[0].text, /^Docker did not start: open Docker yourself/);
    assert.ok(r.windows[0].critical);
    assert.match(r.windows[0].state, /docker: closed/, 'closed again: it was this job that opened it');
  }
  assert.equal(wake('2027-03-04').code, 0);
  assert.deepEqual(months(), ['2027-01-02', '2027-02-02', '2027-03-04']);
});

test('Docker closed at the setup: opened for it, and closed when the first backup is there', { skip: noPython }, () => {
  rmSync(files.docker);
  setUpWell();
  assert.equal(windows()[0].state, 'left: 0 docker: closed awake: no');
  assert.ok(!existsSync(files.docker));
  assert.equal(read(files.calls).split('\n').filter((l) => /^open /.test(l)).length, 1);
  remove();
  // Refused before the first backup: the setup closes it itself.
  assert.equal(setUp({ answers: [['Connection string', STRING], ['Database password', 'not it']] }).code, 1);
  assert.ok(!existsSync(files.docker));
});

test('when it fails: one plain sentence, nothing unencrypted left, no second try that day, a new one the next day', { skip: noPython }, () => {
  setUpWell();
  const failures = [
    [{ FAKE_CLI: 'other password' }, /^The database didn't accept the saved password: start the setup again/],
    [{ FAKE_CLI: 'fail data.sql' }, /^It stopped with an error it doesn't know: send the file last-run\.log/],
    [{ FAKE_CLI: 'offline schema.sql', FAKE_NETWORK: 'off' }, /^This Mac couldn't reach the database: check that it is online/],
    [{ FAKE_CLI: 'stranger roles.sql' }, /^This Mac could not be sure that it was talking to the real database/],
    [{ FAKE_CLI: 'full data.sql' }, /^The backup could not be written: make room on the disk/],
    [{ FAKE_CLI: 'empty data.sql' }, /^The database answered, but without accounts or tables/],
    [{ FAKE_ACCOUNTS: '0' }, /^The database answered, but without accounts or tables/],
    [{ FAKE_CLI: 'old' }, /^The Supabase program on this Mac is too old/],
    [{ FAKE_KEYCHAIN: 'locked' }, /^The saved password couldn't be read from the Keychain: start the setup again/],
    [{ FAKE_AGE: 'fail' }, /^The backup could not be written/]
  ];
  failures.forEach(([more, words], i) => {
    const day = `2027-01-${String(i + 1).padStart(2, '0')}`;
    const r = wake(day, more);
    assert.equal(r.code, 1, day);
    assert.equal(r.windows.length, 1);
    assert.equal(r.windows[0].title, "The monthly GigoMe backup didn't work. It tries again tomorrow.");
    assert.match(r.windows[0].text, words);
    assert.equal(r.windows[0].text.match(/[.!?]( |$)/g).length, 1, 'one sentence');
    assert.ok(r.windows[0].critical);
    assert.match(r.windows[0].state, /^left: 0 docker: open awake: no$/);
    const again = wake(day);
    assert.deepEqual([again.code, again.tried, again.windows.length], [0, false, 0], 'not twice on one day');
    assert.deepEqual(months(), ['2026-12-27']);
    assert.deepEqual(readdirSync(folder).sort(), ['.monthly-backups', backups()[0]], 'no half file');
  });
  assert.match(read(join(app, 'last-run.log')), /Failed: The backup could not be written/);
  assert.equal(wake('2027-01-20').code, 0);
  assert.deepEqual(months(), ['2026-12-27', '2027-01-20']);
});

test('a database that never answers is stopped', { skip: noPython }, () => {
  setUpWell();
  const job = join(app, 'backup-monthly.sh');
  const text = read(job);
  assert.equal(text.split('limited 3600 ').length, 2);
  writeFileSync(job, text.replace('limited 3600 ', 'limited 1 '));   // an hour, in this copy one second
  const r = wake('2027-01-02', { FAKE_CLI: 'hang schema.sql' });
  assert.equal(r.code, 1);
  assert.match(r.windows[0].text, /^The database took more than an hour to answer, so it was stopped/);
});

test('logging out halfway cleans up and does not count as a try; so does what a power cut left behind', { skip: noPython }, async () => {
  setUpWell();
  const start = async () => {
    rmSync(join(outside, 'hanging'), { force: true });
    const job = spawn(BASH, [join(app, 'backup-monthly.sh')], { env: asLaunchd({ FAKE_NOW: '2027-01-02 12:40:00', FAKE_CLI: 'hang data.sql' }), stdio: 'ignore' });
    const ended = new Promise((resolve) => job.on('exit', (code, signal) => resolve(code ?? signal)));
    for (let i = 0; i < 400 && !existsSync(join(outside, 'hanging')); i++) await pause(25);
    assert.equal(readdirSync(temp).length, 1, 'it is halfway');
    return { job, ended };
  };
  rmSync(files.windows, { force: true });
  const one = await start();
  const from = Date.now();
  one.job.kill('SIGTERM');
  assert.equal(await one.ended, 143);
  assert.ok(Date.now() - from < 8000, 'at once');
  checkNothingLeaked();
  assert.deepEqual(windows(), [], 'no window while logging out');
  const two = await start();   // the same day: it was not a try
  two.job.kill('SIGKILL');
  assert.equal(await two.ended, 'SIGKILL');
  assert.equal(readdirSync(temp).length, 1);
  const three = wake('2027-01-02');   // also checks that the temporary folder is empty
  assert.deepEqual([three.code, three.tried], [0, true]);
  assert.deepEqual(months(), ['2026-12-27', '2027-01-02']);
});

// --- Old backups -------------------------------------------------------------

test('it keeps the newest three it made itself and touches nothing else', { skip: noPython }, () => {
  setUpWell();
  const first = backups()[0];
  const others = {
    'gigome-backup-2025-01-01-120000.tar.gz.age': 'made with backup.sh',
    'gigome-monthly-2025-01-01-120000.tar.gz.age': read(join(folder, first)),   // the right name, but not on the list
    'gigome-monthly-2025-02-01-120000.tar.gz.age': 'on the list, but not a backup any more',
    'photo.jpg': 'mine'
  };
  for (const [name, text] of Object.entries(others)) writeFileSync(join(folder, name), text);
  writeFileSync(join(home, 'letter.age'), read(join(folder, first)));
  symlinkSync(join(home, 'letter.age'), join(folder, 'gigome-monthly-2025-03-01-120000.tar.gz.age'));
  writeFileSync(list, ['gigome-monthly-2025-02-01-120000.tar.gz.age\t100\t', 'gigome-monthly-2025-03-01-120000.tar.gz.age\t100\t',
    '../letter.age\t100\t', 'photo.jpg\t100\t', '\t', 'x', read(list).trimEnd(), ''].join('\n'));
  for (const day of ['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01']) assert.equal(wake(day).code, 0);
  const made = months().filter((m) => /^202[67]/.test(m));
  assert.deepEqual(made, ['2027-02-01', '2027-03-01', '2027-04-01']);
  for (const [name, text] of Object.entries(others)) assert.equal(read(join(folder, name)), text, name);
  assert.ok(existsSync(join(home, 'letter.age')) && existsSync(join(folder, 'gigome-monthly-2025-03-01-120000.tar.gz.age')));
  assert.equal(read(list).trim().split('\n').length, 3);
});

test('over 20% fewer accounts: nothing is deleted and a window says so, until the number is normal again', { skip: noPython }, () => {
  setUpWell();
  for (const day of ['2027-01-01', '2027-02-01']) wake(day, { FAKE_ACCOUNTS: '100' });
  const exactly = wake('2027-03-01', { FAKE_ACCOUNTS: '80' });   // 20% fewer, not more
  assert.equal(exactly.windows[0].critical, false);
  assert.deepEqual(months(), ['2027-01-01', '2027-02-01', '2027-03-01']);
  for (const [day, kept] of [['2027-04-01', 4], ['2027-05-01', 5]]) {
    const r = wake(day, { FAKE_ACCOUNTS: '63' });
    assert.equal(r.code, 0);
    assert.equal(r.windows[0].title, 'GigoMe has far fewer accounts than last time');
    assert.match(r.windows[0].text, /^The new backup has 63 accounts and the last good one had 80, so no old backup was deleted/);
    assert.ok(r.windows[0].critical);
    assert.equal(months().length, kept, 'the small one is kept too, and the good ones stay');
  }
  assert.ok(months().includes('2027-01-01'));
  assert.equal(wake('2027-07-01', { FAKE_ACCOUNTS: '90' }).windows[0].critical, false);
  assert.equal(months().length, 3);
});

// --- Opening a monthly backup ------------------------------------------------

test('restore-test.sh opens a monthly backup with the private key, only after the project turned out empty', { skip: noPython }, () => {
  setUpWell();
  const file = join(folder, backups()[0]);
  const questions = [['Type the project id', ID], ['Connection string', STRING], ['Database password', PASSWORD]];
  const good = terminal(RESTORE, [file], { answers: [...questions, ['Private key (nothing', KEY2], ['Private key (nothing', KEY]] });
  assert.match(good.screen, /That key doesn't open this backup/);
  assert.equal(good.code, 0, good.screen);
  const wrong = terminal(RESTORE, [file], { answers: [...questions, ...Array(3).fill(['Private key (nothing', KEY2])] });
  assert.equal(wrong.code, 1);
  assert.match(wrong.screen, /Couldn't open the backup\. Nothing was changed/);
  const full = terminal(RESTORE, [file], { answers: questions, more: { FAKE_TARGET: 'accounts 3\\ntables 0' } });
  assert.equal(full.code, 1);
  assert.match(full.screen, /this project isn't empty/);
  assert.doesNotMatch(full.screen, /Private key/);
  assert.deepEqual(readdirSync(temp), []);
  const calls = read(files.calls);
  for (const secret of [PASSWORD, KEY, KEY2]) assert.ok(!calls.includes(secret));
});
