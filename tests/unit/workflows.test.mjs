// node --test tests/unit
// The rules for .github/workflows: every action at a full commit with its
// version after it, no pull_request_target, read-only permissions at the top,
// and only the writes and saved tokens in the two lists below. There is no
// YAML package, so a small reader below handles the YAML these files use; a
// file with anything else in it fails too.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// "file job scope": the jobs that may write, and why.
const KNOWN_WRITES = [
  // Pushes the branch data/metro-stations with the new station data.
  'metro-stations.yml fetch contents'
];
// "file job": the jobs whose checkout keeps the token, because they push.
const KNOWN_PUSHERS = ['metro-stations.yml fetch'];

// ---------------------------------------------------------------- YAML
// Block maps and lists, one-line [ ] and { }, quotes, | and > texts and
// comments. Every value stays a string. Throws on anything else.
export function readYaml(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let at = 0;
  const fail = (why) => {
    throw new Error(`line ${at + 1}: ${why}`);
  };
  const skip = () => {
    while (at < lines.length && /^\s*(#.*)?$/.test(lines[at])) at++;
    if (at < lines.length && /^ *\t/.test(lines[at])) fail('a tab in the indentation');
  };
  const indentOf = (l) => l.length - l.trimStart().length;
  const isItem = (l) => /^\s*-(\s|$)/.test(l);

  // One value on one line, from s[i]; returns [value, next index].
  const quoted = (s, i) => {
    const q = s[i];
    let out = '';
    for (let j = i + 1; j < s.length; j++) {
      if (q === '"' && s[j] === '\\') fail('a backslash in quotes');
      if (s[j] === q) {
        if (q === "'" && s[j + 1] === "'") j++;
        else return [out, j + 1];
      }
      out += s[j];
    }
    return fail('a quote that isn\'t closed on its line');
  };
  const flow = (s, start) => {
    let i = start;
    const space = () => {
      while (s[i] === ' ') i++;
    };
    const value = () => {
      space();
      if (s[i] === '[' || s[i] === '{') {
        const [v, next] = flow(s, i);
        i = next;
        return v;
      }
      if (s[i] === '"' || s[i] === "'") {
        const [v, next] = quoted(s, i);
        i = next;
        return v;
      }
      const m = /^[A-Za-z0-9_./-](?:[^,[\]{}:#&*!|>'"%`]|:(?=\S))*/.exec(s.slice(i));
      if (!m) fail('something this check can\'t read in [ ] or { }');
      i += m[0].length;
      return m[0].trim();
    };
    const list = s[i] === '[';
    const end = list ? ']' : '}';
    const out = list ? [] : {};
    i++;
    for (;;) {
      space();
      if (s[i] === end) return [out, i + 1];
      const v = value();
      space();
      if (list) out.push(v);
      else {
        if (Object.hasOwn(out, v)) fail(`"${v}" twice`);
        if (s[i] === ':') {
          i++;
          space();
          out[v] = s[i] === ',' || s[i] === end ? null : value();
          space();
        } else out[v] = null;
      }
      if (s[i] === ',') i++;
      else if (s[i] !== end) fail('[ ] or { } that isn\'t closed on its line');
    }
  };
  const scalar = (s) => {
    let value;
    let next;
    if (s[0] === '"' || s[0] === "'") [value, next] = quoted(s, 0);
    else if (s[0] === '[' || s[0] === '{') [value, next] = flow(s, 0);
    else {
      if (/^[&*!?%@`]/.test(s)) fail('an anchor, alias or tag');
      value = s.replace(/\s+#.*$/, '').trim();
      if (/:(\s|$)/.test(value)) fail('a colon in an unquoted text');
      return value;
    }
    if (!/^\s*$|^\s+#/.test(s.slice(next))) fail('something after a quoted text or bracket');
    return value;
  };
  // | and >: every following line that is indented more.
  const blockText = (indent) => {
    const out = [];
    while (at < lines.length && (lines[at].trim() === '' || indentOf(lines[at]) > indent)) out.push(lines[at++].trim());
    return out.join('\n').trim();
  };
  // What follows "key:" or "-".
  const after = (rest, indent, listsAlongside) => {
    if (/^[|>]/.test(rest)) {
      if (!/^[|>][+-]?[1-9]?[+-]?\s*(\s#.*)?$/.test(rest)) fail('a | or > this check can\'t read');
      at++;
      return blockText(indent);
    }
    if (rest === '' || rest[0] === '#') {
      at++;
      skip();
      if (at >= lines.length) return null;
      const next = indentOf(lines[at]);
      return next > indent || (listsAlongside && next === indent && isItem(lines[at])) ? block(next) : null;
    }
    const value = scalar(rest);
    at++;
    skip();
    if (at < lines.length && indentOf(lines[at]) > indent) fail('a text that runs on to the next line');
    return value;
  };
  const KEY = /^(?:"([^"\\]+)"|'([^']+)'|([A-Za-z0-9_][\w ./$-]*?))\s*:(?:\s+(.*))?$/;
  const map = (indent) => {
    const out = {};
    for (skip(); at < lines.length && indentOf(lines[at]) === indent && !isItem(lines[at]); skip()) {
      const m = KEY.exec(lines[at].trim());
      if (!m) fail('not a "key: value" this check can read');
      const key = m[1] ?? m[2] ?? m[3];
      if (Object.hasOwn(out, key)) fail(`"${key}" twice`);
      out[key] = after((m[4] ?? '').trim(), indent, true);
    }
    return out;
  };
  const list = (indent) => {
    const out = [];
    for (skip(); at < lines.length && indentOf(lines[at]) === indent && isItem(lines[at]); skip()) {
      const rest = lines[at].slice(indent + 1);
      const inner = rest.trim();
      if (KEY.test(inner) || isItem(inner)) {
        // "- key: value": a map (or list) that starts on this line.
        const deeper = indent + 1 + indentOf(rest);
        lines[at] = ' '.repeat(deeper) + inner;
        out.push(block(deeper));
      } else out.push(after(inner, indent, false));
    }
    return out;
  };
  const block = (indent) => (isItem(lines[at]) ? list(indent) : map(indent));

  skip();
  if (at >= lines.length) fail('empty');
  const out = block(indentOf(lines[at]));
  skip();
  if (at < lines.length) fail('indentation this check can\'t read');
  return out;
}

// ---------------------------------------------------------------- The rules
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const get = (o, key) => (isMap(o) ? o[Object.keys(o).find((k) => k.toLowerCase() === key)] : undefined);

// The scopes a "permissions" value lets a job write; null if it isn't one.
function writes(permissions) {
  if (permissions === 'read-all') return [];
  if (permissions === 'write-all') return ['write-all'];
  if (!isMap(permissions)) return null;
  return Object.entries(permissions).filter(([, v]) => v !== 'read' && v !== 'none').map(([scope]) => scope);
}

// Every "uses", wherever it is.
function* uses(node, path = []) {
  if (node === null || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node)) {
    if (!Array.isArray(node) && key.toLowerCase() === 'uses') yield { value, step: node, path };
    else yield* uses(value, [...path, key]);
  }
}

function checkUses(value) {
  if (typeof value !== 'string') return 'isn\'t an action';
  // Files of ours: the test at the end reads everything under .github.
  if (value.startsWith('./')) return /^\.\/\.github\/[\w./-]+$/.test(value) && !value.includes('..') ? null : 'isn\'t under ./.github/';
  if (value.startsWith('docker://')) return /^docker:\/\/[\w./:-]+@sha256:[0-9a-f]{64}$/.test(value) ? null : 'has no sha256 digest';
  return /^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/.test(value) ? null : 'isn\'t at a full 40-character commit SHA';
}

function checkActions(name, text, tree) {
  const problems = [];
  for (const { value } of uses(tree)) {
    const why = checkUses(value);
    if (why) problems.push(`${name}: uses ${value} ${why}`);
  }
  // The comment Dependabot reads and updates.
  for (const line of text.split('\n')) {
    if (/^[^#]*@[0-9a-f]{40}\b/.test(line) && !/@[0-9a-f]{40}["']? # v\d+\.\d+\.\d+\s*$/.test(line)) {
      problems.push(`${name}: no version like "# v1.2.3" after ${line.trim()}`);
    }
  }
  return problems;
}

export function checkWorkflow(name, text, { knownWrites = [], pushers = [] } = {}) {
  let tree;
  try {
    tree = readYaml(text);
  } catch (e) {
    return [`${name}: can't be read, ${e.message}`];
  }
  const problems = checkActions(name, text, tree);

  const on = get(tree, 'on');
  const events = typeof on === 'string' ? [on] : Array.isArray(on) ? on : isMap(on) ? Object.keys(on) : [];
  if (!events.length) problems.push(`${name}: no "on"`);
  if (events.some((e) => String(e).toLowerCase() === 'pull_request_target')) problems.push(`${name}: runs on pull_request_target`);

  const top = writes(get(tree, 'permissions'));
  if (!top) problems.push(`${name}: no permissions at the top`);
  else for (const scope of top) problems.push(`${name}: ${scope} can write at the top`);

  const jobs = get(tree, 'jobs');
  if (!isMap(jobs)) return [...problems, `${name}: no jobs`];
  for (const [id, job] of Object.entries(jobs)) {
    const own = get(job, 'permissions');
    if (own !== undefined) {
      const scopes = writes(own);
      if (!scopes) problems.push(`${name}: job ${id} has permissions this check can't read`);
      for (const scope of scopes ?? []) {
        if (!knownWrites.includes(`${name} ${id} ${scope}`)) problems.push(`${name}: job ${id} can write ${scope}`);
      }
    }
    for (const { value, step } of uses(job)) {
      if (!/^actions\/checkout@/i.test(value) || pushers.includes(`${name} ${id}`)) continue;
      if (get(get(step, 'with'), 'persist-credentials') !== 'false') problems.push(`${name}: job ${id} checks out without persist-credentials: false`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------- Our files
const folder = fileURLToPath(new URL('../../.github/', import.meta.url));
const files = readdirSync(folder, { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.ya?ml$/i.test(f));
const read = (f) => readFileSync(folder + f, 'utf8');
const workflows = files.filter((f) => f.startsWith('workflows/'));

test('every workflow follows the rules', () => {
  assert.ok(workflows.includes('workflows/tests.yml') && workflows.includes('workflows/metro-stations.yml'));
  for (const f of workflows) {
    assert.deepEqual(checkWorkflow(f.slice('workflows/'.length), read(f), { knownWrites: KNOWN_WRITES, pushers: KNOWN_PUSHERS }), []);
  }
});

test('actions of our own, if there are any, follow them too', () => {
  for (const f of files.filter((x) => /(^|\/)action\.ya?ml$/i.test(x))) {
    assert.deepEqual(checkActions(f, read(f), readYaml(read(f))), []);
  }
});

test('the two lists name only what is really there', () => {
  const found = workflows.flatMap((f) => {
    const name = f.slice('workflows/'.length);
    return checkWorkflow(name, read(f)).map((p) => /^(\S+): job (\S+) can write (\S+)$/.exec(p)).filter(Boolean).map((m) => `${m[1]} ${m[2]} ${m[3]}`);
  });
  assert.deepEqual(found, KNOWN_WRITES);
  assert.deepEqual(KNOWN_PUSHERS, KNOWN_WRITES.map((w) => w.split(' ').slice(0, 2).join(' ')));
});

test('the reader sees our workflows as GitHub does', () => {
  const tests = readYaml(read('workflows/tests.yml'));
  assert.deepEqual(tests.on, { pull_request: null, push: { branches: ['main'] } });
  assert.deepEqual(tests.permissions, { contents: 'read' });
  assert.deepEqual(Object.keys(tests.jobs), ['unit', 'database', 'browser']);
  assert.deepEqual(tests.jobs.browser.steps[0], { uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', with: { 'persist-credentials': 'false' } });
  assert.deepEqual(tests.jobs.database.services.postgres.ports, ['5432:5432']);
  assert.equal(tests.jobs.browser.steps.at(-1).with['retention-days'], '7');
  const metro = readYaml(read('workflows/metro-stations.yml'));
  assert.deepEqual(metro.on, { workflow_dispatch: null });
  assert.deepEqual([metro.permissions, metro.jobs.fetch.permissions], [{ contents: 'read' }, { contents: 'write' }]);
  assert.equal(metro.jobs.fetch.steps.length, 8);
  assert.match(metro.jobs.fetch.steps[7].run, /^git config user\.name[\s\S]*git push origin data\/metro-stations/);
});

// ---------------------------------------------------------------- Made-up files
const SHA = '0123456789abcdef0123456789abcdef01234567';
const made = ({ on = 'on: pull_request', permissions = 'permissions:\n  contents: read', job = '', steps = `      - uses: actions/setup-node@${SHA} # v1.2.3` } = {}) =>
  `name: Made up\n${on}\n${permissions}\njobs:\n  one:\n    runs-on: ubuntu-latest\n${job}    steps:\n${steps}\n`;
const problems = (parts, options) => checkWorkflow('made.yml', made(parts), options);
const fails = (parts, why, options) => assert.match(problems(parts, options).join('\n'), why, JSON.stringify(parts));
const passes = (parts, options) => assert.deepEqual(problems(parts, options), [], JSON.stringify(parts));

test('made up: an ordinary workflow passes', () => {
  passes();
  passes({ permissions: 'permissions: {}' });
  passes({ permissions: 'permissions: read-all' });
  passes({ permissions: 'permissions: { contents: read, "issues": none } # read only' });
  passes({ on: 'on: [push, pull_request]' });
  passes({ on: '"on":\n  push:\n    branches:\n    - main\n    - "release: x"\n  workflow_dispatch:' });
  passes({ steps: '      - name: \'Says "uses: x/y@main"\'\n        run: |\n          # uses: x/y@main\n          echo "permissions: write-all"\n\n          echo \'on: pull_request_target\'' });
  passes({ steps: `      - uses: ./.github/actions/ours\n      - uses: docker://ghcr.io/x/y:1.0@sha256:${SHA}${SHA.slice(0, 24)}\n      - uses: 'x/y/sub@${SHA}' # v10.0.12` });
});

test('made up: an action without a full SHA fails', () => {
  for (const value of ['x/y@v7', 'x/y@main', 'x/y', `x/y@${SHA.slice(0, 7)}`, `x/y@${SHA}0`, `x/y@v7-${SHA}`, '"x/y@v7"', "'x/y@v7'", 'x/y@v7 # ' + SHA, `x/y@${SHA.toUpperCase()}`]) {
    fails({ steps: `      - uses: ${value}` }, /isn't at a full 40-character commit SHA/);
    fails({ steps: `      - name: Later in the step\n        uses: ${value}` }, /isn't at a full 40-character commit SHA/);
  }
  fails({ steps: '      - "uses": x/y@v7' }, /full 40-character/);
  fails({ steps: '      - { uses: x/y@v7 }' }, /full 40-character/);
  fails({ steps: '      - uses: >-\n          x/y@v7' }, /full 40-character/);
  fails({ steps: '      -\n        uses: x/y@v7' }, /full 40-character/);
  fails({ steps: '      - run: echo\n      - Uses: x/y@v7' }, /full 40-character/);
  fails({ steps: '      - uses: docker://alpine:3' }, /has no sha256 digest/);
  fails({ steps: '      - uses: ./tools/ours' }, /isn't under \.\/\.github\//);
  fails({ steps: '      - uses: ./.github/../tools/ours' }, /isn't under \.\/\.github\//);
  // A workflow of someone else's, for a whole job.
  fails({ job: '    uses: x/y/.github/workflows/z.yml@main\n' }, /full 40-character/);
});

test('made up: a SHA without its version after it fails', () => {
  fails({ steps: `      - uses: x/y@${SHA}` }, /no version like/);
  fails({ steps: `      - uses: x/y@${SHA} # latest` }, /no version like/);
  fails({ steps: `      - uses: x/y@${SHA} # v7` }, /no version like/);
});

test('made up: pull_request_target fails, however it is written', () => {
  for (const on of [
    'on: pull_request_target',
    'on: "pull_request_target"',
    'on: [push, pull_request_target]',
    'on: { pull_request_target: { types: [opened] } }',
    'on:\n  - push\n  - pull_request_target',
    'on:\n- pull_request_target',
    'on:\n  push:\n  pull_request_target:\n    types: [opened]',
    "'on':\n  'pull_request_target':",
    'on: >-\n  pull_request_target'
  ]) {
    fails({ on }, /runs on pull_request_target/);
  }
});

test('made up: a workflow without read-only permissions at the top fails', () => {
  fails({ permissions: '# permissions: read-all' }, /no permissions at the top/);
  fails({ permissions: 'permissions:' }, /no permissions at the top/);
  fails({ permissions: 'env:\n  permissions: read-all' }, /no permissions at the top/);
  // Only in the job isn't enough.
  fails({ permissions: '', job: '    permissions:\n      contents: read\n' }, /no permissions at the top/);
  for (const permissions of ['permissions: write-all', 'permissions: "write-all"', 'permissions:\n  contents: write', 'permissions: {contents: write}', 'permissions: { "contents": "write" }', 'permissions:\n  "contents": \'write\'', 'permissions:\n  contents: read\n  packages: write', 'permissions:\n  contents: ${{ x }}']) {
    fails({ permissions }, /can write at the top/);
  }
});

test('made up: a write in a job fails, unless it is on the list', () => {
  for (const own of ['permissions: write-all', 'permissions:\n      contents: write', 'permissions: {contents: write}', '"permissions": { issues: none, contents: write }', 'permissions:\n      contents: >-\n        write']) {
    fails({ job: `    ${own}\n` }, /job one can write (contents|write-all)/);
  }
  fails({ job: '    permissions:\n      id-token: write\n' }, /job one can write id-token/);
  fails({ job: '    permissions:\n' }, /permissions this check can't read/);
  const known = { knownWrites: ['made.yml one contents'] };
  passes({ job: '    permissions:\n      contents: write\n' }, known);
  fails({ job: '    permissions:\n      contents: write\n      packages: write\n' }, /can write packages/, known);
  fails({ job: '    permissions: write-all\n' }, /can write write-all/, known);
  fails({ permissions: 'permissions:\n  contents: write' }, /can write at the top/, known);
});

test('made up: a checkout keeps no token, unless the job pushes', () => {
  const checkout = (more) => ({ steps: `      - uses: actions/checkout@${SHA} # v1.2.3${more}` });
  passes(checkout('\n        with:\n          persist-credentials: false'));
  passes(checkout('\n        with: { persist-credentials: false }'));
  for (const more of ['', '\n        with:\n          fetch-depth: 1', '\n        with:\n          persist-credentials: true', '\n        env:\n          persist-credentials: false']) {
    fails(checkout(more), /without persist-credentials: false/);
    passes(checkout(more), { pushers: ['made.yml one'] });
  }
});

test('made up: YAML the reader doesn\'t know fails instead of passing', () => {
  for (const permissions of [
    'permissions: &p\n  contents: read',
    'permissions: *p',
    'permissions:\n  <<: *p',
    'permissions: !!str read-all',
    'permissions:\n  contents: read\npermissions: write-all',
    'permissions:\n\tcontents: read',
    'permissions: {contents: read,\n  packages: write}',
    'permissions: "read\\x2dall"',
    '? permissions\n: write-all',
    'permissions: read-all\n---\npermissions: write-all'
  ]) {
    fails({ permissions }, /can't be read, line \d+/);
  }
  assert.match(checkWorkflow('made.yml', '').join(), /can't be read/);
});
