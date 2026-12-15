import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { compileFacts, factFindings } from './facts-lint.mjs';
import { fixture, run } from './lint-fixture.mjs';

const requote = {
  id: 'requote-window', status: 'active', fact: 'You can requote a quote up to 10 minutes after it expired.', home: 'quotes/requote', homeToday: 'search/requote',
  matcher: { all: ['[Rr]equot|QUOTE_EXPIRED', '\\b10 minutes\\b'] }, allowed: ['(?:up to|within) 10 minutes'],
};
const pending = { id: 'order-408', status: 'pending-truth', fact: null, home: 'x', homeToday: 'trade/orders', matcher: { all: ['\\b408\\b'] }, allowed: [] };
const facts = compileFacts({ facts: [requote, pending] });
const found = (file, body) => factFindings(file, `---\ntitle: "T"\n---\n${body}\n`, facts).map((f) => f.message.split(':')[0]);

// The contradiction class the facts table exists for: the same rule stated two ways on two pages.
test('a sentence about a fact, off its home, in a form the table does not allow, is flagged', () => {
  assert.deepEqual(found('trade/a.mdx', 'You can requote it for 10 minutes before it expires.'), ['requote-window']);
});

test('an allowed form, a link to the home, the home itself and other sentences pass', () => {
  assert.deepEqual(found('trade/a.mdx', 'Requote it up to 10 minutes after it lapses.'), []);
  assert.deepEqual(found('trade/a.mdx', 'Requote it for 10 minutes ([requote](/search/requote#window)).'), []);
  assert.deepEqual(found('trade/a.mdx', 'Requote it for 10 minutes ([requote](https://docs.example/quotes/requote)).'), []);
  assert.deepEqual(found('search/requote.mdx', 'You can requote it for 10 minutes before it expires.'), []);
  assert.deepEqual(found('trade/a.mdx', 'Wait 10 minutes.'), []);
});

test('pending-truth rows carry no assertion and are skipped; an active row without one is refused', () => {
  assert.deepEqual(found('trade/a.mdx', 'A 408 placed nothing.'), []);
  assert.throws(() => compileFacts({ facts: [{ ...requote, allowed: [] }] }), /FACTS_INVALID requote-window/);
  assert.throws(() => compileFacts({ facts: [requote, requote] }), /duplicate id/);
});

// The seven contested facts were settled by 632a7a0 (2026-12-14); a fact contested later returns as pending-truth.
test('the real facts table: 30 to 50 rows, any pending truth with no assertion, every home page exists', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const real = JSON.parse(readFileSync(path.join(root, 'scripts', 'structure', 'facts.json'), 'utf8'));
  assert.ok(real.facts.length >= 30 && real.facts.length <= 50, String(real.facts.length));
  const open = real.facts.filter((f) => f.status === 'pending-truth');
  for (const f of open) assert.ok(f.fact === null && f.allowed.length === 0, f.id);
  for (const id of ['final-statuses', 'test-environment', 'order-408', 'market-order-no-protection', 'sample-default-protection', 'venue-trading-later', 'treasury-write']) {
    const settled = real.facts.find((f) => f.id === id);
    assert.ok(settled?.status === 'active' && settled.fact && settled.allowed.length, id);
  }
  for (const f of real.facts) assert.ok(existsSync(path.join(root, `${f.homeToday}.mdx`)), f.homeToday);
  assert.equal(compileFacts(real).length, real.facts.length - open.length);
});

test('catalogue coverage checks count venues, not errors about venues', () => {
  const registry = JSON.parse(readFileSync(new URL('./structure/facts.json', import.meta.url), 'utf8'));
  const rules = compileFacts(registry).filter((fact) => fact.id === 'venue-catalogue-coverage');
  const check = (line) => factFindings('why-tetrafi.mdx', line, rules).length;
  assert.equal(check('Trade at all 32 venues in the catalogue.'), 1);
  assert.equal(check('The error catalogue gains words for 49 venue account codes.'), 0);
  assert.equal(check('Explore 32 venues in the catalogue, including planned connections.'), 0);
});

test('the check reports and exits 0, and fails under --strict', () => {
  const root = fixture({ 'trade/a': { body: 'You can requote it for 10 minutes before it expires.' }, 'search/requote': { body: 'Home.' } }, { 'facts.json': { facts: [requote, pending] } });
  const report = run('facts-lint.mjs', root);
  assert.equal(report.status, 0, report.output);
  assert.match(report.output, /facts-lint \(C4, report\): 1 findings on 1 of 2 files, 1 facts checked, 1 pending truth/);
  assert.equal(run('facts-lint.mjs', root, '--strict').status, 1);
});
