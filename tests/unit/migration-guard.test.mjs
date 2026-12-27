// node --test tests/unit
// Reads every migration newer than SINCE and fails on statements that need
// the owner's explicit yes first: drop table, drop column, drop schema,
// truncate, rows added, changed or deleted outside a function body, row level
// security switched off, a grant to anon or public, grant all, a policy with
// using (true), and a security definer function without
// "set search_path = ''".
//
// After that yes, given in the chat, a line directly above the statement
// allows one of them:
//
//   -- guard-ok: <why>
//
// It reads SQL as PostgreSQL does (comments, quotes, dollar quotes), so a word
// in a text or a comment doesn't count. A "do" block runs in the migration, so
// it isn't a function body; SQL in texts that a block or function executes,
// and in cron.schedule(), is read too.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const SINCE = '20261210190000';

// ---------------------------------------------------------------- Reading SQL
const IDENT = /[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*/y;
const TAG = /\$(?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$/y;

// { type: word (lower case), name ("quoted"), text ('...' and $$...$$), sign }.
// `loose` is for parts of a text put together at run time: a quote that never
// closes takes the rest instead of failing.
function readTokens(sql, loose = false) {
  const tokens = [];
  const comments = [];
  let at = 0;
  let line = 1;
  const match = (re) => {
    re.lastIndex = at;
    return re.exec(sql)?.[0];
  };
  const closed = (end, what) => {
    if (end !== -1) return end;
    if (loose) return sql.length;
    throw new Error(`line ${line}: ${what} that never ends`);
  };
  // The end of '...' or "...", from its first quote.
  const quoteEnd = (from, q, escapes) => {
    for (let i = from + 1; i < sql.length; i++) {
      if (escapes && sql[i] === '\\') i++;
      else if (sql[i] === q) {
        if (sql[i + 1] !== q) return i + 1;
        i++;
      }
    }
    return closed(-1, 'a quote');
  };
  while (at < sql.length) {
    const start = at;
    const token = (type, value) => tokens.push({ type, value, line });
    let part;
    if ((part = match(/\s+/y))) at += part.length;
    else if ((part = match(/--[^\n]*/y))) {
      at += part.length;
      if (/(^|\n)[^\S\n]*$/.test(sql.slice(0, start))) comments.push({ line, value: part.trim() });
    } else if (sql.startsWith('/*', at)) {
      let depth = 1;
      at += 2;
      while (depth && at < sql.length) {
        if (sql.startsWith('/*', at)) (depth++, (at += 2));
        else if (sql.startsWith('*/', at)) (depth--, (at += 2));
        else at++;
      }
      if (depth) closed(-1, 'a comment');
    } else if ((part = match(/(?:[ebxn]|u&)?'/iy))) {
      const escapes = /^e/i.test(part);
      at = quoteEnd(at + part.length - 1, "'", escapes);
      const value = sql.slice(start + part.length, at).replace(/'$/, '').replaceAll("''", "'");
      token('text', escapes ? value.replace(/\\(.)/gs, '$1') : value);
    } else if (match(/u&"/iy)) {
      throw new Error(`line ${line}: a U&"..." name, which this check can't read`);
    } else if (sql[at] === '"') {
      at = quoteEnd(at, '"', false);
      token('name', sql.slice(start + 1, at).replace(/"$/, '').replaceAll('""', '"'));
    } else if ((part = match(TAG))) {
      const end = sql.indexOf(part, at + part.length);
      at = closed(end === -1 ? -1 : end + part.length, 'a dollar quote');
      token('text', end === -1 ? sql.slice(start + part.length) : sql.slice(start + part.length, end));
    } else if ((part = match(IDENT))) {
      at += part.length;
      token('word', part.toLowerCase());
    } else {
      part = match(/\d[\w.]*|\|\|/y) ?? sql[at];
      at += part.length;
      token('sign', part);
    }
    for (let i = start; i < at; i++) if (sql[i] === '\n') line++;
  }
  return { tokens, comments };
}

const is = (t, ...words) => t?.type === 'word' && words.includes(t.value);
const sign = (t, s) => t?.type === 'sign' && t.value === s;
const named = (t, ...names) => (t?.type === 'word' || t?.type === 'name') && names.includes(t.value);
const isName = (t) => t?.type === 'word' || t?.type === 'name';

// Split at ";", but not inside brackets or a "begin atomic ... end" body.
function statements(tokens) {
  const out = [[]];
  let brackets = 0;
  let atomic = 0;
  for (const [i, t] of tokens.entries()) {
    const now = out.at(-1);
    if (sign(t, '(')) brackets++;
    if (sign(t, ')')) brackets--;
    if (!atomic && is(t, 'atomic') && is(tokens[i - 1], 'begin') && now.some((x) => is(x, 'function', 'procedure'))) atomic = 1;
    else if (atomic && is(t, 'case')) atomic++;
    else if (atomic && is(t, 'end')) atomic--;
    if (sign(t, ';') && brackets <= 0 && !atomic) {
      out.push([]);
      brackets = 0;
    } else now.push(atomic ? { ...t, body: true } : t);
  }
  return out.filter((s) => s.length);
}

// ---------------------------------------------------------------- The rules
// The index after a name like public.jobs that starts at i, or -1.
function afterName(s, i) {
  if (!isName(s[i])) return -1;
  let j = i + 1;
  while (sign(s[j], '.') && isName(s[j + 1])) j += 2;
  return j;
}
function closing(s, open) {
  let depth = 0;
  for (let j = open; j < s.length; j++) {
    if (sign(s[j], '(')) depth++;
    if (sign(s[j], ')') && --depth === 0) return j;
  }
  return s.length;
}
// The first token of a command: at the start, or after "begin", "then" ...
const starts = (s, i) => i === 0 || is(s[i - 1], 'begin', 'then', 'else', 'loop');

function isUpdate(s, i) {
  let j = is(s[i + 1], 'only') ? i + 2 : i + 1;
  if (is(s[j], 'set')) return false; // on conflict do update set
  j = afterName(s, j);
  if (j === -1) return false;
  if (sign(s[j], '*')) j++;
  if (is(s[j], 'set')) return true;
  if (is(s[j], 'as')) j++;
  return isName(s[j]) && is(s[j + 1], 'set');
}

// The columns an "alter table" at i drops: the word "column" is optional.
function droppedColumns(s, i) {
  let j = i + 2;
  if (is(s[j], 'if')) j += 2;
  if (is(s[j], 'only')) j++;
  j = afterName(s, j);
  if (j === -1) return [];
  if (sign(s[j], '*')) j++;
  const found = [];
  let depth = 0;
  for (let first = true; j < s.length; j++) {
    if (sign(s[j], '(')) depth++;
    if (sign(s[j], ')')) depth--;
    if (first && is(s[j], 'drop') && !is(s[j + 1], 'constraint')) found.push(j);
    first = depth === 0 && sign(s[j], ',');
  }
  return found;
}

// using (true), and the same thing in other words: an expression without a
// column or a function in it, alone or as one side of an "or".
function alwaysTrue(e) {
  while (sign(e[0], '(') && closing(e, 0) === e.length - 1) e = e.slice(1, -1);
  let depth = 0;
  for (const [i, t] of e.entries()) {
    if (sign(t, '(')) depth++;
    if (sign(t, ')')) depth--;
    if (depth === 0 && is(t, 'or')) return alwaysTrue(e.slice(0, i)) || alwaysTrue(e.slice(i + 1));
  }
  if (!e.length || (is(e[0], 'false') && e.length === 1)) return false;
  return e.every((t) => t.type === 'sign' || t.type === 'text' || is(t, 'true', 'false', 'not', 'and', 'or', 'is', 'null', 'select', 'bool', 'boolean', 'distinct', 'from'));
}

// How a create or alter function at i sets search_path: 'empty', 'other' or null.
function searchPath(s, i) {
  let found = null;
  for (let j = i; j < s.length; j++) {
    if (s[j].body) continue;
    if (is(s[j], 'reset') && named(s[j + 1], 'search_path', 'all')) return 'other';
    if (!is(s[j], 'set') || !named(s[j + 1], 'search_path')) continue;
    const empty = (sign(s[j + 2], '=') || is(s[j + 2], 'to')) && s[j + 3]?.type === 'text' && s[j + 3].value === '' && !sign(s[j + 4], ',');
    if (!empty) return 'other';
    found = 'empty';
  }
  return found;
}

// What one statement does that needs a yes: a list of short descriptions.
// rows: whether adding, changing or deleting rows counts here (it doesn't in
// a function body). body: whether this is the body of a function or "do".
function inStatement(s, { rows, body }) {
  const found = [];
  const drops = new Set();
  const read = new Set();
  const inside = (t, options) => {
    if (read.has(t)) return;
    read.add(t);
    found.push(...inSql(t.value, options));
  };

  for (let i = 0; i < s.length; i++) {
    const [a, b, c, d] = s.slice(i, i + 4);
    if (is(a, 'drop')) {
      if (is(b, 'table') || (is(b, 'foreign') && is(c, 'table')) || is(b, 'owned')) found.push('drop table');
      if (is(b, 'schema')) found.push('drop schema');
      if (is(b, 'column', 'attribute')) drops.add(i);
      // These take the columns that use them along.
      if (is(b, 'type', 'domain', 'extension') && s.slice(i).some((t) => is(t, 'cascade'))) drops.add(i);
    }
    if (is(a, 'alter') && (is(b, 'table') || (is(b, 'foreign') && is(c, 'table')))) {
      for (const j of droppedColumns(s, is(b, 'table') ? i : i + 1)) drops.add(j);
    }
    if (is(a, 'truncate') && isName(b) && !is(b, 'on', 'or')) found.push('truncate');
    if ((is(a, 'disable') && is(b, 'row') && is(c, 'level') && is(d, 'security')) || is(a, 'bypassrls')) found.push('row level security off');

    if (rows && !a.body) {
      if (is(a, 'insert', 'merge') && is(b, 'into')) found.push(`${a.value} into outside a function`);
      if (is(a, 'delete') && is(b, 'from')) found.push('delete from outside a function');
      if (is(a, 'update') && isUpdate(s, i)) found.push('update outside a function');
      if (is(a, 'copy') && starts(s, i) && s.slice(i).some((t) => is(t, 'from'))) found.push('copy from outside a function');
    }

    if (is(a, 'grant') && !is(b, 'option')) {
      if (is(b, 'all')) found.push('grant all');
      let to = s.findLastIndex((t, j) => j > i && is(t, 'to')) + 1;
      if (to) {
        const roles = [];
        for (; to < s.length && !is(s[to], 'with', 'granted'); to++) roles.push(s[to]);
        for (const role of ['anon', 'public']) if (roles.some((t) => named(t, role))) found.push(`grant to ${role}`);
      }
    }

    if (is(a, 'create', 'alter') && is(b, 'policy')) {
      for (let j = i; j < s.length; j++) {
        if (is(s[j], 'using', 'check') && sign(s[j + 1], '(') && alwaysTrue(s.slice(j + 2, closing(s, j + 1)))) found.push(`a policy with ${s[j].value === 'using' ? 'using' : 'with check'} (true)`);
      }
    }

    const create = is(a, 'create') && (is(b, 'or') && is(c, 'replace') ? is(d, 'function', 'procedure') : is(b, 'function', 'procedure'));
    if (create || (is(a, 'alter') && is(b, 'function', 'procedure', 'routine'))) {
      const definer = s.some((t, j) => j > i && !t.body && is(t, 'security') && is(s[j + 1], 'definer'));
      const path = searchPath(s, i);
      if ((definer && path !== 'empty') || (!create && path === 'other')) found.push("security definer without set search_path = ''");
      // as '...' or as $$...$$: the body.
      if (create) s.forEach((t, j) => j > i && t.type === 'text' && is(s[j - 1], 'as') && inside(t, { rows: false, body: true }));
    }

    if (is(a, 'do') && starts(s, i)) for (const t of s.slice(i)) if (t.type === 'text') inside(t, { rows: true, body: true });
    if (named(a, 'cron') && sign(b, '.') && isName(c) && sign(d, '(')) {
      for (const t of s.slice(i, closing(s, i + 3))) if (t.type === 'text') inside(t, { rows: true, body: false, loose: true });
    }
  }
  found.push(...[...drops].map(() => 'drop column'));

  // Running one of our functions from the migration: what it changes can't be
  // seen here. Naming one (grant, comment, policy ...) is fine.
  if (rows && !found.length && (body || is(s[0], 'select', 'with', 'call', 'values', 'explain'))) {
    for (let i = 0; i < s.length && !is(s[i], 'create', 'alter', 'drop', 'grant', 'revoke', 'comment'); i++) {
      if (!s[i].body && named(s[i], 'public', 'pg_temp') && !sign(s[i - 1], '.') && sign(s[i + 1], '.') && isName(s[i + 2]) && sign(s[i + 3], '(')) {
        found.push(`runs ${s[i].value}.${s[i + 2].value}()`);
        break;
      }
    }
  }
  return found;
}

// The same for a whole piece of SQL, such as a body.
function inSql(sql, { rows, body, loose = body }) {
  const { tokens } = readTokens(sql, loose);
  const list = statements(tokens);
  // A cron command that runs one of our functions is how those jobs work.
  const found = list.flatMap((s) => inStatement(s, { rows, body }).filter((f) => body || !f.startsWith('runs ')));
  // A body that runs SQL made of texts: read those, put together where "||"
  // does, with x for what isn't a text and for format()'s %I, %L and %s.
  if (body && tokens.some((t, i) => is(t, 'execute') && !is(tokens[i + 1], 'function', 'procedure', 'on'))) {
    const parts = [''];
    tokens.forEach((t, i) => {
      const joined = sign(tokens[i - 1], '||');
      if (sign(t, '||')) return;
      if (t.type === 'text') joined ? (parts[parts.length - 1] += t.value) : parts.push(t.value);
      else if (joined) parts[parts.length - 1] += ' x ';
    });
    for (const p of parts) found.push(...inSql(p.replace(/%(?:\d+\$)?-?\d*[ILs]/g, ' x '), { rows, body: false, loose: true }));
  }
  return found;
}

export function checkMigration(name, sql) {
  let tokens;
  let comments;
  try {
    ({ tokens, comments } = readTokens(sql.replace(/^\uFEFF/, '')));
  } catch (e) {
    return [`${name}, ${e.message}`];
  }
  const problems = [];
  const allowed = new Map(); // line of the statement -> how many are allowed
  for (const { line, value } of comments) {
    if (!/^--\s*guard-ok/i.test(value)) continue;
    if (/^-- guard-ok: \S.{9,}$/.test(value)) allowed.set(line + 1, 1);
    else problems.push(`${name}, line ${line}: write it as "-- guard-ok: <reason>", with a real reason`);
  }
  for (const s of statements(tokens)) {
    const { line } = s[0];
    let found;
    try {
      found = inStatement(s, { rows: true, body: false });
    } catch (e) {
      found = [`can't be read (${e.message} of a text in it)`];
    }
    if (found.length && allowed.get(line)) {
      allowed.set(line, 0);
      if (found.length === 1) continue;
      problems.push(`${name}, line ${line}: "guard-ok" allows one, this statement has ${found.length} (${found.join(', ')})`);
    } else {
      for (const f of found) problems.push(`${name}, line ${line}: ${f}`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------- Our migrations
const folder = new URL('../../supabase/migrations/', import.meta.url);
const files = readdirSync(folder).sort();

test('every migration has a name with its date and time', () => {
  for (const f of files) assert.match(f, /^\d{14}_\w+\.sql$/);
});

test(`migrations newer than ${SINCE}: nothing that needs a yes`, () => {
  const newer = files.filter((f) => f.slice(0, 14) > SINCE);
  assert.ok(newer.includes('20261227150000_how_to_apply_rules.sql'));
  assert.deepEqual(newer.flatMap((f) => checkMigration(f, readFileSync(new URL(f, folder), 'utf8'))), [], 'CLAUDE.md, "Security rules for AI sessions", says what to do');
});

test('reads every older migration too', () => {
  for (const f of files) assert.doesNotMatch(checkMigration(f, readFileSync(new URL(f, folder), 'utf8')).join('\n'), /never ends|can't (be )?read/);
});

// ---------------------------------------------------------------- Made-up samples
const check = (sql) => checkMigration('m', sql).map((p) => p.replace(/^m, line \d+: /, ''));
const passes = (sql) => assert.deepEqual(check(sql), [], sql);
const finds = (sql, ...what) => assert.deepEqual(check(sql), what, sql);

test('drop table, drop schema, truncate', () => {
  finds('drop table public.a;', 'drop table');
  finds('DROP\n  TABLE IF EXISTS public.a CASCADE', 'drop table');
  finds('drop /* a /* b */ c */ table a;', 'drop table');
  finds('drop foreign table a;', 'drop table');
  finds('drop schema old cascade;', 'drop schema');
  finds('truncate public.a;', 'truncate');
  finds('truncate table only public.a, public.b;', 'truncate');
  finds("create function f() returns void language plpgsql as $$ begin truncate public.a; end $$;", 'truncate');
  passes('drop view public.v; drop function public.f(); drop index i; drop policy p on public.a; drop trigger t on public.a;');
  passes('create trigger t before truncate on public.a execute function public.f();');
  passes('revoke truncate on public.a from authenticated;');
});

test('drop column, with or without the word column', () => {
  finds('alter table public.a drop column b;', 'drop column');
  finds('alter table if exists only public.a drop b;', 'drop column');
  finds('alter table "A"."b c" drop if exists b cascade;', 'drop column');
  finds('alter table a add c int default (1), drop b, drop column d;', 'drop column', 'drop column');
  finds('alter table a drop "constraint";', 'drop column');
  finds('alter type t drop attribute b;', 'drop column');
  finds('drop type t cascade;', 'drop column');
  passes('alter table a drop constraint c, alter column b drop not null, alter b drop default, add constraint d check (b in (1, 2));');
  passes('drop type t;');
});

test('rows added, changed or deleted outside a function body', () => {
  finds("insert into public.a values (1);", 'insert into outside a function');
  finds('insert into public.a (b) values (1) on conflict (b) do update set b = excluded.b;', 'insert into outside a function');
  finds('update public.a set b = 1;', 'update outside a function');
  finds('update only public.a * as x set b = 1;', 'update outside a function');
  finds('UPDATE "a" x SET b = 1', 'update outside a function');
  finds('delete from only public.a where true;', 'delete from outside a function');
  finds('with x as (select 1) insert into a select * from x;', 'insert into outside a function');
  finds('with x as (delete from a returning *) select * from x;', 'delete from outside a function');
  finds('merge into a using b on a.i = b.i when matched then do nothing;', 'merge into outside a function');
  finds("copy a (b) from stdin;", 'copy from outside a function');
  finds('explain analyze delete from a;', 'delete from outside a function');
});

test('a "do" block is not a function body', () => {
  finds('do $$ begin insert into a values (1); end $$;', 'insert into outside a function');
  finds("do language plpgsql $x$ declare n int; begin if true then update a set b = 1; end if; delete from a; end $x$;", 'update outside a function', 'delete from outside a function');
  finds("do 'begin drop table a; end';", 'drop table');
  finds('do $$ begin alter table a drop b; end $$;', 'drop column');
  finds("do $$ begin execute 'delete from a'; end $$;", 'delete from outside a function');
  finds("do $$ begin execute format('update %I set b = %L', t, 1); end $$;", 'update outside a function');
  finds("do $$ declare q text := 'drop ' || 'table a'; begin execute q; end $$;", 'drop table');
  finds("do $$ begin execute 'alter table ' || quote_ident(t) || ' drop column b'; end $$;", 'drop column');
  finds("do $$ begin execute $q$grant select on a to anon$q$; end $$;", 'grant to anon');
  passes("do $$ begin if exists (select 1 from pg_extension) then perform cron.schedule('n', '37 3 * * *', 'select public.f()'); end if; end $$;");
  passes("do $$ begin alter table a add constraint c check (b > 0); raise notice 'delete from a'; end $$;");
});

test('SQL for pg_cron, and running a function of ours', () => {
  finds("select cron.schedule('n', '* * * * *', $$delete from public.a$$);", 'delete from outside a function');
  passes("select cron.schedule('n', '* * * * *', $$select public.f()$$);");
  finds('create function pg_temp.f() returns void language sql as $$ delete from public.a $$; select pg_temp.f();', 'runs pg_temp.f()');
  finds('select public.f();', 'runs public.f()');
  finds('call public.f(1);', 'runs public.f()');
  finds('do $$ begin perform public.f(); end $$;', 'runs public.f()');
  passes("grant execute on function public.f() to authenticated; comment on function public.f() is 'x'; drop function public.f();");
  passes('create trigger t after insert or update or delete on public.a for each row execute function public.f();');
});

test('function and procedure bodies may change rows, and nothing else from the list', () => {
  for (const head of ['create function', 'create or replace function', 'create or replace procedure']) {
    passes(`${head} public.f() language plpgsql as $$ begin insert into a values (1); update a set b = 1; delete from a; end $$;`);
    passes(`${head} public.f() language sql as 'delete from a';`);
    passes(`${head} public.f() language sql begin atomic; insert into a values (1); select case when true then 1 end; delete from a; end;`);
    finds(`${head} public.f() language sql begin atomic; select case when true then 1 end; end; delete from a;`, 'delete from outside a function');
    finds(`${head} public.f() language plpgsql as $f$ begin execute 'alter table a disable row level security'; end $f$;`, 'row level security off');
    passes(`${head} public.f() language plpgsql as $f$ begin execute 'delete from a'; end $f$;`);
  }
});

test('row level security off', () => {
  finds('alter table public.a disable row level security;', 'row level security off');
  finds('alter table a add b int, disable row level security;', 'row level security off');
  finds('alter role x bypassrls;', 'row level security off');
  passes('alter table public.a enable row level security; alter table a force row level security; alter table a disable trigger t;');
});

test('grants to anon or public, and grant all', () => {
  finds('grant select on public.a to anon;', 'grant to anon');
  finds('grant select (b, c), insert (b) on public.a to authenticated, "anon";', 'grant to anon');
  finds('grant execute on function public.f(text) to public;', 'grant to public');
  finds('grant select on a to group anon with grant option;', 'grant to anon');
  finds('alter default privileges in schema public grant select on tables to anon;', 'grant to anon');
  finds('grant all on public.a to authenticated;', 'grant all');
  finds('grant all privileges on public.a to anon;', 'grant all', 'grant to anon');
  passes('grant select (b) on public.a to authenticated; revoke all on public.a from public, anon, authenticated;');
  passes('grant usage on schema public to authenticated; grant select on all tables in schema public to service_role;');
  passes('revoke grant option for all privileges on a from anon;');
  passes('create policy p on public.a for select to anon using (b = 1);');
});

test('a policy that lets everything through', () => {
  finds('create policy p on public.a for select to authenticated using (true);', 'a policy with using (true)');
  finds('create policy p on public.a using ( ( TRUE ) );', 'a policy with using (true)');
  finds('alter policy p on public.a using (true);', 'a policy with using (true)');
  finds('create policy p on public.a for insert to authenticated with check (true);', 'a policy with with check (true)');
  finds('create policy p on public.a for all using (true) with check (true);', 'a policy with using (true)', 'a policy with with check (true)');
  finds("create policy p on public.a using ('t'::boolean);", 'a policy with using (true)');
  finds('create policy p on public.a using (1 = 1);', 'a policy with using (true)');
  finds('create policy p on public.a using ((select auth.uid()) = user_id or true);', 'a policy with using (true)');
  passes('create policy p on public.a for select to authenticated using ((select auth.uid()) = user_id);');
  passes('create policy p on public.a using (shown = true) with check (is_admin() or (shown and true));');
  passes('create policy p on public.a using (false);');
  passes('alter table a add constraint c check (true);');
});

test("security definer needs set search_path = ''", () => {
  const f = (head, tail = '') => `create or replace function public.f() returns int language sql ${head} as $$ select 1 $$ ${tail};`;
  const found = "security definer without set search_path = ''";
  finds(f('security definer'), found);
  finds(f('', 'security definer'), found);
  finds(f('external security definer'), found);
  finds(f('security definer set search_path = public'), found);
  finds(f("security definer set search_path = 'public'"), found);
  finds(f("security definer set search_path = '', public"), found);
  finds(f('security definer set search_path from current'), found);
  finds(f("security definer set statement_timeout = ''"), found);
  finds("create function f() returns int security definer language sql as $$ select 'set search_path = '''' ' $$;", found);
  finds('create procedure p() language sql security definer begin atomic; select 1; end;', found);
  finds('alter function public.f() security definer;', found);
  finds('alter function public.f() reset search_path;', found);
  finds('alter function public.f() set search_path = public;', found);
  passes(f("security definer set search_path = ''"));
  passes(f("set search_path to ''", 'security definer'));
  passes(f("security definer set \"search_path\" = ''"));
  passes("alter function public.f() security definer set search_path = '';");
  passes(f('security invoker'));
  passes(f(''));
  passes('alter function public.f() owner to postgres;');
});

test('a function that checks the login passes', () => {
  passes(
    "create or replace function public.sample_check() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.sample s where s.user_id = (select auth.uid())) and coalesce((select auth.jwt()) ->> 'x', '') = 'y'; $$;"
  );
});

test('words in comments, texts and quoted names don\'t count', () => {
  passes('-- drop table a;\n/* truncate a; /* delete from a; */ update a set b = 1; */\nselect 1;');
  passes("comment on table a is 'drop table a; grant all on a to anon;';");
  passes("select 'it''s; drop table a', E'\\'; drop table a; --', $x$ $$ drop table a; $$ $x$, \"drop\" \"table\" from b;");
  passes('create index drop_table on a (b); create table t (x text default $$;$$, "a;b" int);');
  passes('create table a (b uuid references c (d) on delete cascade on update cascade, e int); select e from a for update of a;');
  // ... and one that comes after them does.
  finds("select 'it''s'; drop table a;", 'drop table');
  finds("select E'\\\\'; drop table a;", 'drop table');
  finds("select '\\'; drop table a;", 'drop table');
  finds('select $a$ $b$ $a$; drop table a; -- $b$', 'drop table');
  finds('/* a /* b */ */ drop table a;', 'drop table');
  finds('select a$b$ from c; drop table d; select e$b$ from f;', 'drop table');
});

test('SQL it can\'t read to the end fails', () => {
  for (const sql of ["select 'a", 'select "a', 'select $x$ a $y$', '/* a /* b */', 'select U&"d\\0061ta"']) {
    assert.match(checkMigration('m', sql).join(), /never ends|can't read/, sql);
  }
});

test('guard-ok allows one, in the statement directly below, with a reason', () => {
  const ok = '-- guard-ok: the owner said yes, the table is empty\n';
  passes(`${ok}drop table a;`);
  passes(`select 1;\n  ${ok}  alter table a\n  drop column b;`);
  passes(`${ok}do $$ begin delete from a; end $$;`);
  // Only the next statement.
  finds(`${ok}drop table a;\ndrop table b;`, 'drop table');
  finds(`${ok}drop table a; drop table b;`, 'drop table');
  finds(`${ok}select 1;\ndrop table b;`, 'drop table');
  // Directly above: no empty line or other comment between, and not after.
  finds(`${ok}\ndrop table a;`, 'drop table');
  finds(`${ok}-- the old table\ndrop table a;`, 'drop table');
  finds(`drop table a; ${ok}`, 'drop table');
  finds(`drop table\n${ok}a;`, 'drop table');
  // Only one.
  finds(`${ok}alter table a drop b, drop c;`, '"guard-ok" allows one, this statement has 2 (drop column, drop column)');
  finds(`${ok}grant all on a to anon;`, '"guard-ok" allows one, this statement has 2 (grant all, grant to anon)');
  // In a text or another comment it is just words.
  finds(`select '\n${ok}'; drop table a;`, 'drop table');
  finds(`/*\n${ok}*/ drop table a;`, 'drop table');
  // With a reason, written exactly like this.
  for (const line of ['-- guard-ok', '-- guard-ok:', '-- guard-ok: ', '-- guard-ok: yes', '--guard-ok: the owner said yes', '-- guard-ok the owner said yes', '-- Guard-OK: the owner said yes']) {
    finds(`${line}\ndrop table a;`, 'write it as "-- guard-ok: <reason>", with a real reason', 'drop table');
  }
});

test('says which file and line', () => {
  assert.deepEqual(checkMigration('x.sql', "select '\n\n';\n\ndrop table a;"), ['x.sql, line 5: drop table']);
});
