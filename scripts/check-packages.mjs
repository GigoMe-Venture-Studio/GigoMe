// The packages a pull request adds or changes. Compares package-lock.json
// with the one on main; every package version that main doesn't have yet must
//
//   * come from registry.npmjs.org, at the address npm gives for it,
//   * have the integrity hash npm gives for it, and
//   * have been published at least 7 days ago.
//
//   node scripts/check-packages.mjs
//
// Run by .github/workflows/tests.yml on every pull request, before the
// packages are installed. It asks git for main's lockfile and npm's registry
// for the rest, and fails if either can't be read.
//
// An urgent security fix that is younger than 7 days needs an entry in
// .github/package-allowlist.json:
//
//   [{ "package": "vite", "version": "8.3.7", "date": "2026-12-27",
//      "reason": "Security fix: <link to the advisory>" }]
//
// The exact version, the day the entry was added and why. It lets that one
// version skip the 7 days, and nothing else.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIN_AGE_DAYS = 7;
const REGISTRY = 'https://registry.npmjs.org/';
const DAY = 24 * 60 * 60 * 1000;
const NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?$/i;

// "node_modules/a/node_modules/@b/c" -> "@b/c". An alias has its real name in
// the entry ("name").
const folderName = (path) => path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
const parentPath = (path) => {
  const at = path.lastIndexOf('/node_modules/');
  return at === -1 ? null : path.slice(0, at);
};

export function readLock(text, whose) {
  let lock;
  try {
    lock = JSON.parse(text);
  } catch {
    throw new Error(`${whose} package-lock.json isn't valid JSON.`);
  }
  if (lock?.lockfileVersion !== 3 || !lock.packages || typeof lock.packages !== 'object') {
    throw new Error(`${whose} package-lock.json isn't a version 3 lockfile (npm 9 or later writes one).`);
  }
  return lock.packages;
}

// What makes a package the same as one main already has. Where it sits in
// node_modules doesn't matter, unless it has no integrity hash to go by.
const identity = (path, e) => {
  const name = e.name ?? folderName(path);
  return JSON.stringify([name, e.version, e.resolved, e.integrity, Boolean(e.link), Boolean(e.inBundle), e.integrity ? '' : path]);
};

export function changedPackages(base, head) {
  const known = new Set(Object.entries(base).filter(([p]) => p).map(([p, e]) => identity(p, e)));
  const seen = new Set();
  return Object.entries(head)
    .filter(([path]) => path)
    .map(([path, entry]) => ({ path, entry, id: identity(path, entry) }))
    .filter(({ id }) => !known.has(id) && !seen.has(id) && seen.add(id));
}

export function readAllowlist(text, now = Date.now()) {
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    throw new Error('.github/package-allowlist.json is not valid JSON.');
  }
  if (!Array.isArray(list)) throw new Error('.github/package-allowlist.json must be a list: [ ... ].');
  const allowed = new Set();
  list.forEach((e, i) => {
    const bad = (why) => {
      throw new Error(`.github/package-allowlist.json, entry ${i + 1}: ${why}`);
    };
    if (!e || typeof e !== 'object' || Array.isArray(e)) bad('not an entry like { "package", "version", "date", "reason" }.');
    const extra = Object.keys(e).filter((k) => !['package', 'version', 'date', 'reason'].includes(k));
    if (extra.length) bad(`unknown field "${extra[0]}".`);
    if (typeof e.package !== 'string' || !NAME.test(e.package)) bad('"package" must be the exact name on npm.');
    if (typeof e.version !== 'string' || !VERSION.test(e.version)) bad('"version" must be one exact version, like 8.3.7.');
    if (typeof e.reason !== 'string' || e.reason.trim().length < 10) bad('"reason" must say why this version can\'t wait.');
    const day = typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? Date.parse(`${e.date}T00:00:00Z`) : NaN;
    if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== e.date) bad('"date" must be a day like 2026-12-27.');
    if (day > now + DAY) bad('"date" is in the future.');
    allowed.add(`${e.package}@${e.version}`);
  });
  return allowed;
}

// A bundled package comes inside the file of the package that bundles it, so
// it has no address or hash of its own: that other package's are checked.
// True only if npm itself says that package bundles this one (named in its
// list, or needed by one that is).
async function isBundled(path, head, lookup) {
  let top = parentPath(path);
  while (top && head[top]?.inBundle) top = parentPath(top);
  const holder = top && head[top];
  if (!holder) return false;
  const info = await lookup(holder.name ?? folderName(top));
  const manifest = info.versions?.[holder.version];
  const list = manifest?.bundleDependencies ?? manifest?.bundledDependencies;
  const names = list === true ? Object.keys(manifest.dependencies ?? {}) : Array.isArray(list) ? list : [];
  const inside = `${top}/node_modules/`;
  const reached = new Set();
  const queue = names.map((n) => inside + n);
  while (queue.length) {
    const p = queue.pop();
    if (reached.has(p) || !head[p]?.inBundle) continue;
    reached.add(p);
    const e = head[p];
    for (const n of Object.keys({ ...e.dependencies, ...e.optionalDependencies, ...e.peerDependencies })) {
      // Next to it, or in its own folder.
      queue.push(inside + n, `${p}/node_modules/${n}`);
    }
  }
  return reached.has(path);
}

// What is wrong with one new or changed package: a list of sentences.
export async function checkPackage({ path, entry }, { head, allowed, lookup, now }) {
  if (!path.includes('node_modules/') || entry.link) return ['is a link or a folder, not a package from registry.npmjs.org.'];
  const name = entry.name ?? folderName(path);
  const { version, resolved, integrity } = entry;
  if (typeof name !== 'string' || !NAME.test(name)) return ['has a name npm doesn\'t allow.'];
  if (typeof version !== 'string' || !VERSION.test(version)) return ['has no exact version.'];
  if (entry.inBundle && !resolved && !integrity && (await isBundled(path, head, lookup))) return [];

  const problems = [];
  const fromNpm = typeof resolved === 'string' && resolved.startsWith(REGISTRY);
  if (!fromNpm) problems.push(`isn't from registry.npmjs.org (${resolved ? JSON.stringify(resolved) : 'no address'}).`);
  if (!integrity) problems.push('has no integrity hash.');

  const info = await lookup(name);
  const manifest = Object.hasOwn(info.versions ?? {}, version) ? info.versions[version] : null;
  const published = Object.hasOwn(info.time ?? {}, version) ? Date.parse(info.time[version]) : NaN;
  if (!manifest || Number.isNaN(published)) return [...problems, 'isn\'t a version npm has.'];
  if (fromNpm && resolved !== manifest.dist?.tarball) problems.push(`comes from another address than npm gives for it (${JSON.stringify(resolved)}).`);
  if (integrity && integrity !== manifest.dist?.integrity) problems.push('has another integrity hash than npm gives for it.');
  if (now - published < MIN_AGE_DAYS * DAY && !allowed.has(`${name}@${version}`)) {
    problems.push(`was published less than ${MIN_AGE_DAYS} days ago (${info.time[version]}).`);
  }
  return problems;
}

export async function checkPackages({ base, head, allowed = new Set(), lookup, now = Date.now() }) {
  const changed = changedPackages(base, head);
  const problems = [];
  const queue = [...changed];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let one = queue.shift(); one; one = queue.shift()) {
        const label = `${one.entry.name ?? (one.path.includes('node_modules/') ? folderName(one.path) : one.path)}@${one.entry.version}`;
        for (const p of await checkPackage(one, { head, allowed, lookup, now })) problems.push(`${label} ${p}`);
      }
    })
  );
  return { changed, problems: problems.sort() };
}

// Everything npm's registry says about a package, asked once per package.
export function registry(get = fetch, wait = 1000) {
  const asked = new Map();
  const ask = async (name) => {
    if (!NAME.test(name)) throw new Error(`Not a package name: ${JSON.stringify(name)}`);
    let why;
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, wait * i));
      try {
        const res = await get(REGISTRY + encodeURIComponent(name), { signal: AbortSignal.timeout(30_000) });
        if (res.ok) {
          const info = await res.json();
          if (info?.name === name) return info;
          why = 'an answer for another package';
        } else {
          why = `HTTP ${res.status}`;
          if (res.status === 404) break;
        }
      } catch (e) {
        why = e?.cause?.code ?? e?.message ?? String(e);
      }
    }
    throw new Error(`Couldn't read ${name} from registry.npmjs.org: ${why}.`);
  };
  return (name) => {
    if (!asked.has(name)) asked.set(name, ask(name));
    return asked.get(name);
  };
}

// main's lockfile, straight from GitHub: the checkout in CI holds only the
// pull request. Fetched into a folder of its own, so this repository and its
// history stay exactly as they are.
export function lockOnMain(root, run = execFileSync) {
  const git = (cwd, ...args) =>
    run('git', args, {
      cwd,
      encoding: 'utf8',
      timeout: 60_000,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
    });
  let folder;
  try {
    const origin = git(root, 'remote', 'get-url', 'origin').trim();
    folder = mkdtempSync(join(tmpdir(), 'gigome-main-'));
    git(folder, 'init', '--quiet', '--bare', '.');
    git(folder, 'fetch', '--quiet', '--no-tags', '--depth=1', '--', origin, 'refs/heads/main');
    return git(folder, 'show', 'FETCH_HEAD:package-lock.json');
  } catch (e) {
    throw new Error(`Couldn't read package-lock.json on main: ${String(e?.stderr || e?.message || e).trim()}`);
  } finally {
    if (folder) rmSync(folder, { recursive: true, force: true });
  }
}

async function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  // npm would use this file instead of package-lock.json.
  if (existsSync(join(root, 'npm-shrinkwrap.json'))) throw new Error('npm-shrinkwrap.json: use package-lock.json only.');
  const { changed, problems } = await checkPackages({
    base: readLock(lockOnMain(root), "main's"),
    head: readLock(readFileSync(join(root, 'package-lock.json'), 'utf8'), "This branch's"),
    allowed: readAllowlist(readFileSync(join(root, '.github/package-allowlist.json'), 'utf8')),
    lookup: registry()
  });
  console.log(`${changed.length} new or changed packages compared with main.`);
  if (!problems.length) return console.log('All fine.');
  for (const p of problems) console.error(`FAIL ${p}`);
  console.error(`\n${problems.length} to look at. HANDOVER.md, section 2, says what to do.`);
  process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`FAIL ${e.message}`);
    process.exitCode = 1;
  });
}
