// node --test tests/unit
// scripts/check-packages.mjs on made-up packages: what a pull request may
// bring in, and the settings that go with it (.npmrc, Dependabot, CI).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { changedPackages, checkPackages, lockOnMain, MIN_AGE_DAYS, readAllowlist, readLock, registry } from '../../scripts/check-packages.mjs';

const NOW = Date.parse('2026-12-27T12:00:00Z');
const daysAgo = (n) => new Date(NOW - n * 24 * 60 * 60 * 1000).toISOString();
const tarball = (name, version) => `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${version}.tgz`;
const hash = (name, version) => `sha512-${Buffer.from(`${name}@${version}`).toString('base64')}`;

// A made-up registry: { name: { version: daysOld } }, plus bundled lists.
const made = (packages, bundles = {}) => async (name) => {
  if (!packages[name]) throw new Error(`Couldn't read ${name}`);
  const versions = {};
  const time = {};
  for (const [v, days] of Object.entries(packages[name])) {
    versions[v] = { dist: { tarball: tarball(name, v), integrity: hash(name, v) }, bundleDependencies: bundles[`${name}@${v}`] };
    time[v] = daysAgo(days);
  }
  return { name, versions, time };
};
const entry = (name, version, more = {}) => ({ version, resolved: tarball(name, version), integrity: hash(name, version), ...more });
const root = { '': { name: 'site' } };
const run = (base, head, lookup, allowed) => checkPackages({ base: { ...root, ...base }, head: { ...root, ...head }, lookup, allowed, now: NOW });

const main = { 'node_modules/a': entry('a', '1.0.0') };

test('nothing new: nothing is asked and nothing fails', async () => {
  const never = async () => assert.fail('the registry was asked');
  assert.deepEqual(await run(main, main, never), { changed: [], problems: [] });
  // The same package in another folder isn't new either.
  assert.equal((await run(main, { 'node_modules/b/node_modules/a': main['node_modules/a'] }, never)).changed.length, 0);
  // A package that went away.
  assert.deepEqual(await run(main, {}, never), { changed: [], problems: [] });
});

test('a new version has to be 7 days old', async () => {
  assert.equal(MIN_AGE_DAYS, 7);
  const at = (days) => run(main, { 'node_modules/a': entry('a', '1.1.0') }, made({ a: { '1.1.0': days } }));
  assert.deepEqual((await at(7)).problems, []);
  assert.deepEqual((await at(400)).problems, []);
  assert.match((await at(6.99)).problems.join(), /^a@1\.1\.0 was published less than 7 days ago/);
  assert.match((await at(0)).problems.join(), /less than 7 days/);
});

test('a new package, scoped, nested, optional or for another platform: the same rules', async () => {
  const lookup = made({ '@x/new': { '2.0.0': 1 } });
  for (const [path, more] of [
    ['node_modules/@x/new', {}],
    ['node_modules/a/node_modules/@x/new', { dev: true }],
    ['node_modules/@x/new', { optional: true, os: ['win32'], cpu: ['arm64'] }],
    ['node_modules/@x/new', { peer: true }]
  ]) {
    const { problems } = await run(main, { ...main, [path]: entry('@x/new', '2.0.0', more) }, lookup);
    assert.match(problems.join(), /^@x\/new@2\.0\.0 was published less than 7 days ago/);
  }
});

test('only from registry.npmjs.org, at the address npm gives', async () => {
  const lookup = made({ a: { '1.1.0': 30 }, b: { '1.1.0': 30 } });
  for (const resolved of [
    'https://registry.example.com/a/-/a-1.1.0.tgz',
    'https://registry.npmjs.org.example.com/a/-/a-1.1.0.tgz',
    'http://registry.npmjs.org/a/-/a-1.1.0.tgz',
    'git+ssh://git@github.com/x/a.git#0123456789012345678901234567890123456789',
    'file:../a',
    undefined
  ]) {
    const { problems } = await run(main, { 'node_modules/a': entry('a', '1.1.0', { resolved }) }, lookup);
    assert.match(problems.join(), /^a@1\.1\.0 isn't from registry\.npmjs\.org/, String(resolved));
  }
  const other = await run(main, { 'node_modules/a': entry('a', '1.1.0', { resolved: tarball('b', '1.1.0') }) }, lookup);
  assert.match(other.problems.join(), /another address than npm gives/);
});

test('with the integrity hash npm gives', async () => {
  const lookup = made({ a: { '1.1.0': 30 } });
  const without = await run(main, { 'node_modules/a': entry('a', '1.1.0', { integrity: undefined }) }, lookup);
  assert.match(without.problems.join(), /^a@1\.1\.0 has no integrity hash/);
  const other = await run(main, { 'node_modules/a': entry('a', '1.1.0', { integrity: hash('b', '1.1.0') }) }, lookup);
  assert.match(other.problems.join(), /another integrity hash than npm gives/);
});

test('the same version with another address or hash counts as changed', async () => {
  const lookup = made({ a: { '1.0.0': 300 } });
  const address = await run(main, { 'node_modules/a': entry('a', '1.0.0', { resolved: 'https://example.com/a-1.0.0.tgz' }) }, lookup);
  assert.match(address.problems.join(), /isn't from registry\.npmjs\.org/);
  const integrity = await run(main, { 'node_modules/a': entry('a', '1.0.0', { integrity: hash('z', '1.0.0') }) }, lookup);
  assert.match(integrity.problems.join(), /another integrity hash/);
});

test('an alias is checked under its real name', async () => {
  const lookup = made({ real: { '3.0.0': 2 } });
  const { problems } = await run(main, { 'node_modules/alias': entry('real', '3.0.0', { name: 'real' }) }, lookup);
  assert.match(problems.join(), /^real@3\.0\.0 was published less than 7 days ago/);
  const old = await run(main, { 'node_modules/alias': entry('real', '3.0.0', { name: 'real' }) }, made({ real: { '3.0.0': 20 } }));
  assert.deepEqual(old.problems, []);
});

test('links and folders are not packages from npm', async () => {
  const { problems } = await run(main, { ...main, 'node_modules/local': { resolved: 'packages/local', link: true }, 'packages/local': { version: '1.0.0' } }, made({}));
  assert.equal(problems.length, 2);
  for (const p of problems) assert.match(p, /is a link or a folder/);
});

test('a bundled package: fine when npm says its holder bundles it', async () => {
  const head = {
    'node_modules/h': entry('h', '1.0.0'),
    'node_modules/h/node_modules/in': { version: '0.1.0', inBundle: true, dependencies: { deeper: '*' } },
    'node_modules/h/node_modules/deeper': { version: '0.2.0', inBundle: true }
  };
  const packages = { h: { '1.0.0': 30 }, in: { '0.1.0': 30 }, deeper: { '0.2.0': 30 }, extra: { '0.3.0': 30 } };
  assert.deepEqual((await run({}, head, made(packages, { 'h@1.0.0': ['in'] }))).problems, []);
  // npm doesn't say so, or it isn't part of the bundle: an ordinary package without address and hash.
  assert.equal((await run({}, head, made(packages))).problems.length, 4);
  const more = { ...head, 'node_modules/h/node_modules/extra': { version: '0.3.0', inBundle: true } };
  const extra = await run({}, more, made(packages, { 'h@1.0.0': ['in'] }));
  assert.deepEqual(extra.problems.map((p) => p.slice(0, 30)), ['extra@0.3.0 has no integrity h', "extra@0.3.0 isn't from registr"]);
  // At the top there is nothing that could bundle it.
  const top = await run({}, { 'node_modules/in': { version: '0.1.0', inBundle: true } }, made(packages, { 'h@1.0.0': ['in'] }));
  assert.equal(top.problems.length, 2);
});

test('versions npm doesn\'t have, and names it doesn\'t allow', async () => {
  const lookup = made({ a: { '1.0.0': 300 } });
  assert.match((await run(main, { 'node_modules/a': entry('a', '9.9.9') }, lookup)).problems.join(), /isn't a version npm has/);
  for (const name of ['$(id)', 'a b', '../x', 'a;b', 'a?b']) {
    const { problems } = await run(main, { [`node_modules/${name}`]: { ...entry('a', '1.1.0'), name } }, lookup);
    assert.match(problems.join(), /has a name npm doesn't allow/, name);
  }
});

const allow = (...list) => readAllowlist(JSON.stringify(list), NOW);
const good = { package: 'a', version: '1.1.0', date: '2026-12-27', reason: 'Security fix: https://example.com/advisory' };

test('the allowlist lets one version skip the 7 days, and nothing else', async () => {
  const lookup = made({ a: { '1.1.0': 1, '1.1.1': 1 } });
  const allowed = allow(good);
  assert.deepEqual((await run(main, { 'node_modules/a': entry('a', '1.1.0') }, lookup, allowed)).problems, []);
  assert.match((await run(main, { 'node_modules/a': entry('a', '1.1.1') }, lookup, allowed)).problems.join(), /less than 7 days/);
  const hashless = await run(main, { 'node_modules/a': entry('a', '1.1.0', { integrity: undefined }) }, lookup, allowed);
  assert.match(hashless.problems.join(), /has no integrity hash/);
  const elsewhere = await run(main, { 'node_modules/a': entry('a', '1.1.0', { resolved: 'https://example.com/a.tgz' }) }, lookup, allowed);
  assert.match(elsewhere.problems.join(), /isn't from registry\.npmjs\.org/);
});

test('an allowlist entry needs a package, an exact version, a reason and a real day', () => {
  assert.deepEqual([...allow()], []);
  assert.deepEqual([...allow(good)], ['a@1.1.0']);
  for (const [change, why] of [
    [{ reason: undefined }, /"reason"/],
    [{ reason: '   ' }, /"reason"/],
    [{ date: undefined }, /"date"/],
    [{ date: '27/12/2026' }, /"date"/],
    [{ date: '2026-02-30' }, /"date"/],
    [{ date: '2027-06-01' }, /future/],
    [{ version: '^1.1.0' }, /"version"/],
    [{ version: '*' }, /"version"/],
    [{ package: '' }, /"package"/],
    [{ package: undefined }, /"package"/],
    [{ note: 'x' }, /unknown field "note"/]
  ]) {
    assert.throws(() => allow({ ...good, ...change }), why, JSON.stringify(change));
  }
  assert.throws(() => readAllowlist('{}'), /must be a list/);
  assert.throws(() => readAllowlist('[,]'), /not valid JSON/);
  assert.throws(() => allow('a@1.1.0'), /not an entry/);
});

test('the allowlist in the repository is valid', () => {
  readAllowlist(readFileSync(new URL('../../.github/package-allowlist.json', import.meta.url), 'utf8'));
});

test('fails when the registry or main\'s lockfile can\'t be read', async () => {
  const head = { ...root, 'node_modules/a': entry('a', '1.1.0') };
  const answer = (over) => async () => ({ ok: true, status: 200, json: async () => ({ name: 'a' }), ...over });
  const check = (get) => checkPackages({ base: root, head, lookup: registry(get, 0), now: NOW });
  await assert.rejects(check(answer({ ok: false, status: 503 })), /Couldn't read a from registry\.npmjs\.org: HTTP 503/);
  await assert.rejects(check(async () => { throw new TypeError('fetch failed'); }), /Couldn't read a .*fetch failed/);
  await assert.rejects(check(answer({ json: async () => ({ name: 'b' }) })), /another package/);
  // An answer without dates isn't a pass.
  assert.match((await check(answer({}))).problems.join(), /isn't a version npm has/);

  assert.throws(() => lockOnMain('.', () => { throw Object.assign(new Error('x'), { stderr: 'fatal: no such remote' }); }), /Couldn't read package-lock\.json on main: fatal: no such remote/);
  assert.throws(() => readLock('', "main's"), /main's package-lock\.json isn't valid JSON/);
  assert.throws(() => readLock('{"lockfileVersion":1,"dependencies":{}}', "main's"), /isn't a version 3 lockfile/);
  assert.throws(() => readLock('{"lockfileVersion":3}', "main's"), /isn't a version 3 lockfile/);
});

test('asks the registry once per package, at its own address', async () => {
  const urls = [];
  const lookup = registry(async (url) => {
    urls.push(url);
    return { ok: true, json: async () => ({ name: '@x/y' }) };
  }, 0);
  await Promise.all([lookup('@x/y'), lookup('@x/y')]);
  assert.deepEqual(urls, ['https://registry.npmjs.org/%40x%2Fy']);
  await assert.rejects(lookup('../-/all'), /Not a package name/);
});

test('git gets main\'s lockfile in a folder of its own, with fixed arguments', () => {
  const calls = [];
  const out = lockOnMain('/repo', (cmd, args, { cwd }) => {
    calls.push([cmd, cwd === '/repo', args[0]]);
    return args[0] === 'remote' ? 'https://example.com/r.git\n' : args[0] === 'show' ? '{"x":1}' : '';
  });
  assert.equal(out, '{"x":1}');
  assert.deepEqual(calls, [['git', true, 'remote'], ['git', false, 'init'], ['git', false, 'fetch'], ['git', false, 'show']]);
});

test('this repository\'s lockfile: every package from npm, with a hash', () => {
  const head = readLock(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8'), "This branch's");
  for (const { path, entry: e } of changedPackages({}, head)) {
    if (e.inBundle) continue;
    assert.ok(e.resolved?.startsWith('https://registry.npmjs.org/'), path);
    assert.match(e.integrity ?? '', /^sha512-/, path);
  }
});

test('.npmrc: no install scripts, and only versions at least 7 days old', () => {
  const lines = readFileSync(new URL('../../.npmrc', import.meta.url), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  assert.deepEqual(lines, ['ignore-scripts=true', `min-release-age=${MIN_AGE_DAYS}`]);
});

test('Dependabot waits 7 days too, for npm and for GitHub Actions', () => {
  const yml = readFileSync(new URL('../../.github/dependabot.yml', import.meta.url), 'utf8');
  assert.equal(yml.match(/^ {2}- package-ecosystem:/gm).length, 2);
  assert.equal(yml.match(/^ {4}cooldown:\n {6}default-days: 7$/gm).length, 2);
});

test('CI checks the packages of a pull request before it installs them', () => {
  const yml = readFileSync(new URL('../../.github/workflows/tests.yml', import.meta.url), 'utf8');
  const unit = yml.slice(yml.indexOf('\n  unit:'), yml.indexOf('\n  database:'));
  const check = unit.indexOf('run: node scripts/check-packages.mjs');
  assert.ok(check > 0 && check < unit.indexOf('run: npm ci'));
});
