// node --test tests/unit
// .claude/settings.json: the tools and files AI sessions on this repository
// don't get. A connector's tools have other names in each kind of session, so
// each one is listed in every form, with wildcard rules on top.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const settings = JSON.parse(readFileSync(new URL('../../.claude/settings.json', import.meta.url), 'utf8'));
const { deny } = settings.permissions;
const tools = deny.filter((r) => r.startsWith('mcp__'));
const files = deny.filter((r) => r.startsWith('Read('));

// "*" stands for anything and a rule covers the whole name, capitals included.
const covers = (rule, name) => new RegExp(`^${rule.split('*').map((s) => s.replace(/[.\\+?^${}()|[\]]/g, '\\$&')).join('.*')}$`).test(name);
const denied = (name, rules = tools) => rules.some((r) => covers(r, name));

const SERVERS = {
  Supabase: ['Supabase', 'supabase'],
  Cloudflare: ['Cloudflare', 'cloudflare'],
  'Cloudflare Developer Platform': ['Cloudflare_Developer_Platform'],
  Gmail: ['Gmail', 'gmail'],
  'Google Drive': ['Google_Drive', 'google_drive', 'google-drive'],
  'Microsoft 365': ['Microsoft_365', 'microsoft_365', 'microsoft-365']
};

test('only deny rules, each one a form Claude Code reads', () => {
  assert.deepEqual(Object.keys(settings.permissions), ['deny']);
  assert.equal(tools.length + files.length, deny.length);
  assert.equal(new Set(deny).size, deny.length);
  for (const r of tools) assert.match(r, /^mcp__[\w*-]+\*$/);
});

test('every tool of the five connectors, under every name they get', () => {
  const exact = tools.filter((r) => /^mcp__[\w-]+__\*$/.test(r));
  const wide = tools.filter((r) => !exact.includes(r));
  for (const [connector, names] of Object.entries(SERVERS)) {
    // Given by claude.ai to a session, or fetched by Claude Code itself.
    for (const server of [...names, `claude_ai_${names[0]}`]) {
      for (const tool of ['execute_sql', 'a', 'get-thing']) {
        assert.ok(denied(`mcp__${server}__${tool}`, exact), `${connector}: mcp__${server}__${tool}`);
        assert.ok(denied(`mcp__${server}__${tool}`, wide), `${connector}: mcp__${server}__${tool}, wildcard`);
      }
    }
    // From a plugin, whatever the plugin is called.
    for (const name of names) assert.ok(denied(`mcp__plugin_some-plugin_${name}__tool`), `${connector}: from a plugin`);
  }
  assert.ok(denied('mcp__plugin_cloudflare_cloudflare__search', exact));
  assert.ok(denied('mcp__plugin_supabase_supabase__execute_sql', exact));
});

test('GitHub and everything else stay as they are', () => {
  for (const name of [
    'mcp__github__create_pull_request',
    'mcp__github__get_file_contents',
    'mcp__GitHub__push_files',
    'mcp__claude_ai_GitHub__list_issues',
    'mcp__plugin_github_github__search_code',
    'mcp__claude-code-remote__subscribe_pr_activity',
    'mcp__Google_Calendar__list_events',
    'mcp__claude_ai_Google_Calendar__list_events',
    'mcp__Todoist__find-tasks',
    'Bash',
    'Read',
    'Edit'
  ]) {
    assert.ok(!denied(name, deny), name);
  }
});

test('the files with keys can\'t be read; .env.example can', () => {
  // A plain file name covers that file in every folder, and no other name.
  assert.deepEqual(files, ['Read(.env)', 'Read(.env.local)', 'Read(.dev.vars)']);
});
