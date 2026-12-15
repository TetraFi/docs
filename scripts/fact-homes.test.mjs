import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { blocks, offHome, sharedPassages } from './fact-homes.mjs';

const requote = { fact: 'requote-window', owner: 'search/requote', all: ['QUOTE_EXPIRED', '10 minutes'] };

test('a paragraph, a list item and a table row are each one block; code and frontmatter are not', () => {
  const page = ['---', 'title: "T"', '---', 'One line', 'continues here.', '', '- item one', '  more of one', '- item two', '', '| a | b |', '| c | d |', '```', 'code', '```'].join('\n');
  assert.deepEqual(blocks(page), ['One line continues here.', '- item one more of one', '- item two', '| a | b |', '| c | d |']);
});

// Catches the redundancy the 2026-12-14 restructure removed: a rule restated in full off its owner page.
test('a defining block off its home fails unless it links the owner; the owner and also pages are free', () => {
  const restated = 'Up to 10 minutes after expiry, ordering it answers `410 QUOTE_EXPIRED`.';
  const linked = `${restated} [Requote it](/search/requote#refresh-an-expired-quote).`;
  const found = offHome([{ ...requote, also: ['trade/also'] }], [['trade/a', restated], ['trade/b', linked], ['search/requote', restated], ['trade/also', restated]]);
  assert.deepEqual(found.map(([key]) => key), ['requote-window trade/a']);
  // Mentions in separate blocks are not a definition.
  assert.deepEqual(offHome([requote], [['trade/c', 'QUOTE_EXPIRED\n\nWithin 10 minutes.']]), []);
  const minOf = { fact: 'next', owner: 'trade/errors', all: ['next\\.kind'], any: ['`order`', '`fund`', '`requote`'], min: 3 };
  assert.equal(offHome([minOf], [['p', '`next.kind` is `order` or `fund`.']]).length, 0);
  assert.equal(offHome([minOf], [['p', '`next.kind` is `order`, `fund` or `requote`.']]).length, 1);
});

test('shared passages are eight words two pages both say; headings and Needs lines do not count', () => {
  const text = 'Every order is followed until terminal is true on its page.';
  assert.equal(sharedPassages([['a', text], ['b', text]]).length, 4);
  assert.equal(sharedPassages([['a', `**Needs:** ${text}`], ['b', `**Needs:** ${text}`]]).length, 0);
  assert.equal(sharedPassages([['a', text], ['b', 'Something else entirely, with no common eight words in it.']]).length, 0);
});

// Catches a baseline that grows or a new restatement that slips through.
test('pending pairs pass, new ones fail, passages may only fall, and --update-baseline only shrinks', () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'fact-homes-')));
  mkdirSync(path.join(dir, 'scripts'));
  mkdirSync(path.join(dir, 'search'));
  writeFileSync(path.join(dir, 'scripts', 'fact-homes.mjs'), readFileSync(path.join(import.meta.dirname, 'fact-homes.mjs'), 'utf8'));
  writeFileSync(path.join(dir, 'docs.json'), JSON.stringify({ navigation: { tabs: [{ tab: 'Guides', groups: [{ group: 'G', pages: ['a', 'b', 'search/requote'] }] }] } }));
  const restated = '---\ntitle: "A"\n---\nUp to 10 minutes after expiry it answers QUOTE_EXPIRED and you ask again for it.\n';
  writeFileSync(path.join(dir, 'a.mdx'), restated);
  writeFileSync(path.join(dir, 'b.mdx'), '---\ntitle: "B"\n---\nNothing here.\n');
  writeFileSync(path.join(dir, 'search', 'requote.mdx'), restated);
  const file = path.join(dir, 'scripts', 'fact-homes.json');
  const registry = (pending, baseline) => writeFileSync(file, JSON.stringify({ facts: [requote], pending, passages: { baseline } }));
  const run = (...args) => {
    const r = spawnSync(process.execPath, [path.join(dir, 'scripts', 'fact-homes.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, TETRAFI_DOCS_ROOT: dir } });
    return { status: r.status, output: r.stdout + r.stderr };
  };
  registry([], 0);
  const fresh = run();
  assert.notEqual(fresh.status, 0);
  assert.match(fresh.output, /FACT_OFF_HOME requote-window a/);
  assert.match(fresh.output, /DUPLICATE_PASSAGES 8 eight-word passages/);
  registry(['requote-window a', 'requote-window gone'], 8);
  const listed = run();
  assert.equal(listed.status, 0, listed.output);
  assert.match(listed.output, /FACT_PENDING_DONE requote-window gone/);
  writeFileSync(path.join(dir, 'b.mdx'), restated);
  assert.equal(run('--update-baseline').status, 0);
  const shrunk = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(shrunk.pending, ['requote-window a']);
  assert.equal(shrunk.passages.baseline, 8);
  assert.match(run().output, /FACT_OFF_HOME requote-window b/);
  // A page being merged away shares its text with its new home until it is archived: not counted.
  writeFileSync(file, JSON.stringify({ facts: [], retiring: ['a', 'b'], pending: [], passages: { baseline: 0 } }));
  assert.match(run().output, /0 shared passages, 0 problems/);
  writeFileSync(file, JSON.stringify({ facts: [], pending: [], passages: { baseline: 0 } }));
  assert.match(run().output, /DUPLICATE_PASSAGES 8 eight-word passages/);
});
