import assert from 'node:assert/strict';
import test from 'node:test';
import { bracketPairs, codeSpans, hasVerb, inArea, maskLines, sentences, units, wordCount } from './lint-text.mjs';
import { fixture, run } from './lint-fixture.mjs';

test('frontmatter, imports, comments, code and (on request) tables and toggle bodies are never read', () => {
  const page = ['---', 'title: "T"', '---', "import X from '/snippets/x.mdx'", '{/* hidden note */}', 'Kept one.', '```bash', 'code words', '```',
    '| a | b |', '| --- | --- |', '| c | d |', '<Accordion title="How retries work">', 'Folded words.', '</Accordion>', 'Kept two.'].join('\n');
  const all = units(page).map((u) => u.text);
  assert.deepEqual(all, ['Kept one.', '| a | b |', '| c | d |', 'How retries work', 'Folded words.', 'Kept two.']);
  const prose = units(page, { tables: false, toggles: false }).map((u) => u.text);
  assert.deepEqual(prose, ['Kept one.', 'How retries work', 'Kept two.']);
  assert.equal(maskLines(page).length, page.split('\n').length);
});

test('sentences split after a full stop before a capital, keep code and links whole, and break at <br />', () => {
  const unit = { kind: 'paragraph', line: 3, text: 'Send `a.b` now. See [the page](/x.y) e.g. here.<br />Then wait.' };
  assert.deepEqual(sentences(unit).map((s) => s.text), ['Send `a.b` now.', 'See [the page](/x.y) e.g. here.', 'Then wait.']);
  assert.equal(wordCount('Read `GET /api/v1/orders/{orderId}` and [the order page](/trade/orders).'), 6);
  assert.equal(codeSpans('A `x` and <code>y</code> and `z`.'), 3);
  assert.equal(bracketPairs('One (a) and [link](/p) and `(code)`.'), 1);
  assert.equal(hasVerb('the key never widens itself'), true);
  assert.equal(hasVerb('at most 120 seconds'), false);
});

test('an area is a page or a folder prefix', () => {
  assert.equal(inArea('trade/orders.mdx', ['trade/orders']), true);
  assert.equal(inArea('trade/orders-x.mdx', ['trade/orders']), false);
  assert.equal(inArea('trade/orders.mdx', ['trade/']), true);
  assert.equal(inArea('search/x.mdx', ['trade']), false);
});

// Catches a check that fails in report mode, or one that never fails once an area is done.
test('report mode exits 0; --strict fails; an area in areas-done.json fails without --strict; bad data exits 2', () => {
  const pages = { 'trade/a': { body: '## Steps\n\nDo it.' }, 'trade/b': { body: 'Fine.' } };
  const root = fixture(pages, { 'areas-done.json': { areas: [] } });
  const report = run('heading-lint.mjs', root);
  assert.equal(report.status, 0, report.output);
  assert.match(report.output, /heading-lint \(C6, report\): 1 findings on 1 of 2 files.*; 0 failing/);
  assert.equal(run('heading-lint.mjs', root, '--strict').status, 1);
  const area = fixture(pages, { 'areas-done.json': { areas: ['trade/a'] } });
  const failing = run('heading-lint.mjs', area);
  assert.equal(failing.status, 1);
  assert.match(failing.output, /HEADING_BARE trade\/a\.mdx:/);
  const otherCheck = fixture(pages, { 'areas-done.json': { areas: [{ path: 'trade/', checks: ['C2'] }] } });
  assert.equal(run('heading-lint.mjs', otherCheck).status, 0);
  const broken = fixture(pages, { 'areas-done.json': '{"areas": "trade"}' });
  assert.equal(run('heading-lint.mjs', broken).status, 2);
});
