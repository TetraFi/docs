import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { compileTerms, termFindings } from './terms-lint.mjs';
import { fixture, run } from './lint-fixture.mjs';

const data = {
  terms: [
    { term: 'LP', banned: [{ word: 'desk', pattern: '\\bdesks?\\b', lint: true, allow: ['\\bmoney desks?\\b'] }, { word: 'maker', lint: false }] },
    { term: 'Venue', banned: [{ word: 'desk', pattern: '\\bdesks?\\b', lint: true, allow: ['\\bmoney desks?\\b'] }] },
    { term: 'Protection', banned: [{ word: 'bound', pattern: '\\bbounds?\\b', allow: ['\\bbound\\s+(?:to|for)\\b'] }] },
    { term: 'Quote subscription', banned: [{ word: 'RFS', allowFiles: ['trade/glossary'] }] },
  ],
  internal: [{ word: 'mintlify.app', pattern: '\\bmintlify\\.app\\b', why: 'the hosting address' }],
};
const compiled = compileTerms(data);
const found = (body, file = 'trade/a.mdx') => termFindings(file, `---\ntitle: "T"\nkeywords: ["desk"]\n---\n${body}\n`, compiled).map((f) => f.message.split(':')[0]);

// The user's 2026-12-14 decision: "desk" leaves the docs; "protection", never "bound".
test('a banned synonym is one finding naming every term it stands for', () => {
  assert.deepEqual(found('Ask the desk for a price.'), ['"desk"']);
  assert.match(termFindings('a.mdx', 'Ask the desk.', compiled)[0].message, /say "LP" or "Venue"/);
  assert.deepEqual(found('Send one bound with the order.'), ['"bound"']);
  assert.deepEqual(found('The RFS stream.'), ['"RFS"']);
});

test('context notes hold: allow patterns, allowFiles, lint false, code, link targets, bold labels and frontmatter', () => {
  assert.deepEqual(found("The workspace's money desk holds it. The key is bound for 24 hours."), []);
  assert.deepEqual(found('The RFS stream.', 'trade/glossary.mdx'), []);
  assert.deepEqual(found('A maker order rests.'), []);
  assert.deepEqual(found('Read `desk.lastAsk` in [the page](/desk-page) under **Desks**.'), []);
  assert.deepEqual(found('```text\nthe desk\n```'), []);
});

test('internal words are flagged in prose, not in code samples', () => {
  assert.deepEqual(found('See tetrafi.mintlify.app for it.'), ['"mintlify.app"']);
  assert.deepEqual(found('```json\n{"docUrl": "https://tetrafi.mintlify.app/x"}\n```'), []);
});

test('the real terms file compiles, and every meaning is 20 words or fewer', () => {
  const real = JSON.parse(readFileSync(path.join(import.meta.dirname, 'structure', 'terms.json'), 'utf8'));
  assert.ok(compileTerms(real).banned.length > 50);
  for (const term of real.terms) assert.ok(term.meaning.split(/\s+/).length <= 20, term.term);
  for (const term of real.terms) assert.ok(['same', 'app-differs'].includes(term.status) && (term.status === 'same' || term.appLabel), term.term);
});

test('the check reports and exits 0, fails under --strict, and exits 2 on a broken terms file', () => {
  const root = fixture({ 'trade/a': { body: 'Ask the desk for a price.' } }, { 'terms.json': data });
  const report = run('terms-lint.mjs', root);
  assert.equal(report.status, 0, report.output);
  assert.match(report.output, /terms-lint \(C3, report\): 1 findings on 1 of 1 files \[TERM_BANNED 1\]/);
  assert.equal(run('terms-lint.mjs', root, '--strict').status, 1);
  assert.equal(run('terms-lint.mjs', fixture({ 'trade/a': { body: 'x' } }, { 'terms.json': { terms: 'none' } })).status, 2);
});
