// node --test tests/unit
// The monthly backup on a real Mac, only on GitHub's own (it uses the login
// keychain and adds a job for this user, so never on somebody's computer):
// macOS's bash, Keychain, launchd and windows, and the real age. Only the
// Supabase CLI and Docker are stand-ins. Everything else is checked in
// backup-auto.test.mjs, which runs on the Mac too.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const skip = !(process.platform === 'darwin' && process.env.GITHUB_ACTIONS === 'true') && "only on GitHub's Mac";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SETUP = here('../../scripts/backup-auto.sh');
const home = homedir();
const app = join(home, 'Library/Application Support/GigoMe Backup');
const plist = join(home, 'Library/LaunchAgents/org.gigome.monthly-backup.plist');
const folder = join(home, 'GigoMe backups');
const bin = join(home, '.docker/bin');   // where the scripts look for Docker's own commands
const job = `gui/${process.getuid?.()}/org.gigome.monthly-backup`;
const PASSWORD = 'r3al-mac@%41&"x$\\y é[*]\'z';
const ID = 'realmactestprojectid';
const STRING = `postgresql://postgres.${ID}:[YOUR-PASSWORD]@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;
const hex = Buffer.from(PASSWORD).toString('hex');

const run = (command, args, options) => {
  const r = spawnSync(command, args, { encoding: 'utf8', ...options });
  return { code: r.status, out: r.stdout + r.stderr };
};
const tool = (dir, name, body) => { writeFileSync(join(dir, name), '#!/bin/bash\n' + body); chmodSync(join(dir, name), 0o755); };
const until = async (what, seconds) => {
  for (let i = 0; i < seconds * 4; i++) { if (what()) return true; await pause(250); }
  return false;
};
after(() => { if (!skip) run('/bin/bash', [SETUP, '--remove']); });

test("the setup, the job, the Keychain and --remove on GitHub's Mac", { skip }, async () => {
  assert.match(run('/bin/bash', ['--version']).out, /version 3\.2/);
  assert.ok(!existsSync(app) && !existsSync(plist) && !existsSync(folder), 'a Mac that has none of this');
  const box = join(tmpdir(), 'gigome-mac-test');
  rmSync(box, { recursive: true, force: true });
  for (const d of [box, bin]) mkdirSync(d, { recursive: true });

  tool(bin, 'docker', 'exit 0\n');
  tool(bin, 'supabase', `
case "$*" in *--help*) echo '--remote[=<ref|branch|url>]'; exit 0 ;; esac
[ "$PGUSER" = postgres.${ID} ] && [ "$(printf %s "$PGPASSWORD" | xxd -p | tr -d '\\n')" = ${hex} ] || { echo 'password authentication failed' >&2; exit 1; }
while [ $# -gt 0 ]; do case $1 in --file) file=$2; shift ;; esac; shift; done
case $file in
  */schema.sql) echo 'CREATE TABLE IF NOT EXISTS "public"."profiles" (' > "$file" ;;
  */data.sql) printf '%s\\n' 'COPY "auth"."users" ("id") FROM stdin;' 1 2 3 '\\.' > "$file" ;;
  *) echo roles > "$file" ;;
esac
`);
  // A real key pair. The test must know the private key to paste it back, so
  // only "make one" is a stand-in: working out the public key is the real age.
  const [, , KEY] = run('age-keygen', ['-pq']).out.split('\n').filter((l) => !l.startsWith('Public key'));
  assert.match(KEY, /^AGE-SECRET-KEY-PQ-1/);
  const front = join(box, 'bin');
  mkdirSync(front);
  const realKeygen = run('/usr/bin/which', ['age-keygen']).out.trim();
  tool(front, 'age-keygen', `[ "$1" = -y ] && exec '${realKeygen}' "$@"\nprintf '# x\\n# y\\n%s\\n' "$TEST_KEY"\n`);

  const r = run('python3', [here('helpers/terminal.py')], {
    input: JSON.stringify({
      command: ['/bin/bash', SETUP], cwd: box,
      env: { HOME: home, TMPDIR: tmpdir(), TERM: 'xterm', PATH: `${front}:/usr/bin:/bin:/usr/sbin:/sbin`, TEST_KEY: KEY },
      answers: [['Connection string', STRING], ['Database password', PASSWORD], ['Saved it?', ''], ['Private key (nothing', KEY]]
    })
  });
  const { code, screen } = JSON.parse(r.out);
  const log = existsSync(join(app, 'last-run.log')) ? readFileSync(join(app, 'last-run.log'), 'utf8') : '(no log)';
  assert.equal(code, 0, `${screen}\n--- log ---\n${log}\n--- launchd ---\n${run('launchctl', ['print', job]).out}`);
  assert.match(screen, /\nDone\. The first backup has 3 accounts and opens with your private key:/);

  // What macOS made of it.
  assert.equal(run('plutil', ['-lint', plist]).code, 0);
  assert.match(run('launchctl', ['print', job]).out, /state = running/, 'the job waits for the OK of its window');
  assert.ok(await until(() => run('pgrep', ['-fl', 'display alert']).out.includes('GigoMe backup made'), 10), 'the window is there');
  assert.equal(run('pgrep', ['-f', 'caffeinate -i -w']).code, 1, 'the Mac may sleep again');
  const saved = run('security', ['find-generic-password', '-s', 'org.gigome.monthly-backup', '-w']);
  assert.ok(Buffer.from(saved.out.trim(), 'hex').toString().endsWith('\n' + PASSWORD), 'the Keychain gives back every character');

  // The password, the private key and the address are in no file of this user
  // that is new, and in no running program.
  const secrets = join(box, 'secrets');
  writeFileSync(secrets, [PASSWORD, hex, KEY, ID].join('\n') + '\n');
  const search = (place) => spawnSync('/usr/bin/grep', ['-rlaF', '-f', secrets, place], { encoding: 'utf8' });
  assert.equal(search(box).stdout.trim(), secrets, 'the search finds what is there');
  for (const place of [app, folder, plist]) assert.equal(search(place).status, 1, search(place).stdout);
  // Here macOS may keep some folders closed, so only what was found counts.
  assert.equal(search(join(home, 'Library/Logs')).stdout, '');
  const programs = run('/bin/ps', ['-axww', '-o', 'args=']).out;
  for (const secret of [PASSWORD, hex, KEY, ID]) assert.ok(!programs.includes(secret));
  assert.ok(!readdirSync(tmpdir()).some((f) => f.startsWith('gigome-unencrypted.')));

  // The daily start: this month has one, so it stops at once.
  run('pkill', ['-f', 'display alert']);
  assert.ok(await until(() => !/state = running/.test(run('launchctl', ['print', job]).out), 20));
  const before = readdirSync(folder);
  assert.equal(run('launchctl', ['kickstart', job]).code, 0);
  assert.ok(await until(() => /state = not running/.test(run('launchctl', ['print', job]).out), 20));
  assert.deepEqual(readdirSync(folder), before);

  // The windows' text really is AppleScript that macOS accepts.
  const [windowFunction] = /^window\(\) \{[\s\S]*?^\}$/m.exec(readFileSync(join(app, 'backup-monthly.sh'), 'utf8'));
  const shown = run('/bin/bash', ['-c', `${windowFunction.replace(' >/dev/null 2>&1', '')}\nwindow "$1" "$2" 2 critical`, 'x', 'A "title"', "It's \\ a text"]);
  assert.equal(shown.code, 0, shown.out);
  assert.match(shown.out, /gave up:true/);

  const removed = run('/bin/bash', [SETUP, '--remove']);
  assert.equal(removed.code, 0, removed.out);
  assert.ok(!existsSync(app) && !existsSync(plist));
  assert.notEqual(run('launchctl', ['print', job]).code, 0);
  assert.notEqual(run('security', ['find-generic-password', '-s', 'org.gigome.monthly-backup']).code, 0);
  assert.equal(readdirSync(folder).filter((f) => f.endsWith('.age')).length, 1, 'the backup stays');
});
