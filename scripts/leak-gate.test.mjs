// node --test scripts/leak-gate.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { rulesFor, scanText } from './leak-rules.mjs';

const terms = path.join(mkdtempSync(path.join(tmpdir(), 'leak-terms-')), 'terms.json');
writeFileSync(terms, JSON.stringify({ terms: ['example-internal-host', 'exampleClient'] }));
process.env.TETRAFI_LEAK_TERMS = terms;
const rules = rulesFor(import.meta.dirname, new Set());
const caught = (text) => scanText(text, rules).map((h) => h.rule);

test('credential and id shapes are caught', () => {
  for (const sample of [
    `tfk_live_${'a1B2'.repeat(6)}`, `tfk_test_${'Zz9_'.repeat(5)}`,
    `eyJ${'a'.repeat(12)}.eyJ${'b'.repeat(12)}.sig`, `ghp_${'x'.repeat(30)}`, 'op://vault/item/field',
    `0x${'ab'.repeat(32)}`, 'see BACKEND-1', 'see ko-1', 'host 100.101.2.3', ['example', 'tail0000', 'ts', 'net'].join('.'),
    ['ADR', '0001'].join(' '), ['U', 'RE'].join('') + ' X1', 'example-internal-host',
  ]) assert.ok(caught(sample).length, `not caught: ${sample}`);
});

test('backend source paths are caught', () => {
  for (const sample of [['crates', 'api', 'src', 'integrator_codes.rs'].join('/') + ' owns the rows', 'see ' + ['retry_after', 'rs'].join('.')])
    assert.ok(caught(sample).includes('internal-source-path'), `not caught: ${sample}`);
});

test('a private name inside a code or an id is caught, inside a longer word it is not', () => {
  for (const sample of ['EXAMPLECLIENT_RATE_OLD', 'code `X_EXAMPLECLIENT`', 'exampleclient-ethereum', '"exampleClient"'])
    assert.ok(caught(sample).includes('internal-term'), `not caught: ${sample}`);
  for (const sample of ['exampleclients', 'anexampleclient', 'exampleclient2'])
    assert.ok(!caught(sample).includes('internal-term'), `caught: ${sample}`);
});

test('ordinary docs text passes', () => {
  for (const sample of ['an OTC desk quotes', 'chain eip155:8453', 'amount "10.0134"', 'address 0x2e7E7cc62919eAf4c502dAC34753cFc5A29e9693'])
    assert.deepEqual(caught(sample), [], sample);
});

test('a leak committed and then removed from the tree still fails the gate', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'leak-repo-'));
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't');
  writeFileSync(path.join(repo, 'page.mdx'), 'clean\n'); git('add', '.'); git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD').trim();
  writeFileSync(path.join(repo, 'page.mdx'), `see ${['KO', '1234'].join('-')}\n`); git('commit', '-qam', 'leak');
  writeFileSync(path.join(repo, 'page.mdx'), 'clean again\n'); git('commit', '-qam', 'fix');
  const run = spawnSync('node', [path.join(import.meta.dirname, 'leak-gate.mjs'), '--root', repo, '--base', base], { encoding: 'utf8', env: process.env });
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /LEAK ticket-id [0-9a-f]{7}:page\.mdx:1 K[O]-1234/);
});

test('an unresolvable base refuses instead of passing', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'leak-repo-'));
  execFileSync('git', ['-C', repo, 'init', '-q']);
  const run = spawnSync('node', [path.join(import.meta.dirname, 'leak-gate.mjs'), '--root', repo, '--base', 'origin/main'], { encoding: 'utf8', env: process.env });
  assert.notEqual(run.status, 0);
});

// Catches an internal working note at the root (or in any page folder): Mintlify serves any .md by URL,
// in or out of navigation, so only the names it never serves are allowed.
test('a stray markdown note fails the gate, in the tree and in history; README passes', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'leak-repo-'));
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't');
  writeFileSync(path.join(repo, 'README.md'), 'readme\n'); git('add', '.'); git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD').trim();
  const gate = () => spawnSync('node', [path.join(import.meta.dirname, 'leak-gate.mjs'), '--root', repo, '--base', base], { encoding: 'utf8', env: process.env });
  assert.equal(gate().status, 0, gate().stdout);
  writeFileSync(path.join(repo, 'live-findings.md'), 'working notes\n');
  const planted = gate();
  assert.equal(planted.status, 1, planted.stdout);
  assert.match(planted.stdout, /LEAK stray-markdown live-findings\.md/);
  git('add', '.'); git('commit', '-qm', 'note'); git('rm', '-q', 'live-findings.md'); git('commit', '-qm', 'remove');
  const removed = gate();
  assert.equal(removed.status, 1, removed.stdout);
  assert.match(removed.stdout, /LEAK stray-markdown [0-9a-f]{7}:live-findings\.md/);
});

test('a tag called origin/main does not hide what a push carries', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'leak-gate-'));
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  git('init', '-q'); git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't');
  writeFileSync(path.join(repo, 'README.md'), 'readme\n'); git('add', '.'); git('commit', '-qm', 'base');
  git('fetch', '-q', '.', 'HEAD:refs/remotes/origin/main');
  writeFileSync(path.join(repo, 'note.md'), 'working notes\n'); git('add', '.'); git('commit', '-qm', 'note');
  git('rm', '-q', 'note.md'); git('commit', '-qm', 'remove'); git('tag', 'origin/main');
  const run = spawnSync('node', [path.join(import.meta.dirname, 'leak-gate.mjs'), '--root', repo], { encoding: 'utf8', env: process.env });
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /LEAK stray-markdown [0-9a-f]{7}:note\.md/);
});
