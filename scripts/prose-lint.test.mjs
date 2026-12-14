import assert from 'node:assert/strict';
import test from 'node:test';
import { proseFindings, verblessClauses } from './prose-lint.mjs';
import { fixture, run } from './lint-fixture.mjs';

const rules = (body) => proseFindings('p.mdx', `---\ntitle: "T"\n---\n${body}\n`).map((f) => f.rule);

// The writing guide's own wrong example (part 1 §3): a dropped verb after ";".
test('a clause after ";" with no verb is flagged; one with a verb, or inside a bracket, is not', () => {
  assert.deepEqual(verblessClauses('Quoting needs your company details; ordering, a funded venue account or wallet.'), ['ordering, a funded venue account or wallet.']);
  assert.deepEqual(verblessClauses('Optional; at most 120 seconds.'), ['at most 120 seconds.']);
  assert.deepEqual(verblessClauses('Send the order; nothing is placed twice.'), []);
  assert.deepEqual(verblessClauses('Read it (`a`; `b`) first.'), []);
  assert.deepEqual(verblessClauses('Pick one; it takes two: `a`, `b`.'), []);
  assert.deepEqual(verblessClauses('Read it; a `PATCH` sends `If-Match`.'), []);
});

test('more than two code terms, more than one bracket pair and more than 30 words are each one finding', () => {
  assert.deepEqual(rules('A limit order reads `pending`, then `working`, `partiallyFilled` and `filled`.'), ['PROSE_CODE_DENSE']);
  assert.deepEqual(rules('A missing key (it answers 400) is refused (see [errors](/trade/errors)).'), ['PROSE_BRACKETS']);
  assert.deepEqual(rules(`${'word '.repeat(31).trim()}.`), ['PROSE_LONG']);
  assert.deepEqual(rules(`${'word '.repeat(30).trim()}.`), []);
});

// Negative controls: what the rule says is outside prose.
test('code blocks, tables, toggles, headings and frontmatter are not read', () => {
  const dense = 'It reads `a`, `b`, `c` and `d`; ordering, a venue.';
  assert.deepEqual(rules(['```text', dense, '```', '', `| ${dense} | x |`, '', '<Accordion title="How it works">', dense, '</Accordion>', '', `## ${dense}`].join('\n')), []);
  assert.deepEqual(rules(dense), ['PROSE_VERBLESS_CLAUSE', 'PROSE_CODE_DENSE']);
});

test('the check reports today and exits 0, and fails under --strict', () => {
  const root = fixture({ 'trade/a': { body: 'Quoting needs your company details; ordering, a funded venue account or wallet.' } });
  const report = run('prose-lint.mjs', root, '--details');
  assert.equal(report.status, 0, report.output);
  assert.match(report.output, /PROSE_VERBLESS_CLAUSE trade\/a\.mdx:5 /);
  assert.match(report.output, /prose-lint \(C2, report\): 1 findings on 1 of 1 files/);
  assert.equal(run('prose-lint.mjs', root, '--strict').status, 1);
});
