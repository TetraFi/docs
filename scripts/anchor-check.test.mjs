// node scripts/anchor-check.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorsIn, brokenAnchors } from './anchor-check.mjs';

test('a heading is a link target by its slug', () => {
  assert.ok(anchorsIn('## If it fails\n').has('if-it-fails'));
  assert.ok(anchorsIn('### `POST /v1/orders` and you\n').has('post-v1orders-and-you'));
});

// Mintlify renders "## Choose the key's permissions" with id "choose-the-key’s-permissions" (seen in the preview).
test('an apostrophe inside a word is curled and kept, as Mintlify renders it', () => {
  const anchors = anchorsIn("## Choose the key's permissions\n");
  assert.ok(anchors.has('choose-the-key’s-permissions'));
  assert.equal(anchors.has('choose-the-keys-permissions'), false);
});

test('an explicit span or a id is a link target, so a renamed heading keeps its old anchor', () => {
  const page = '<span id="errors-you-may-see" />\n## If it fails\n\n<span id="a" /><span id="b"></span>\n<a id="old-result"></a>\n<a href="/x" id="late" >x</a>\n';
  const anchors = anchorsIn(page);
  for (const id of ['errors-you-may-see', 'if-it-fails', 'a', 'b', 'old-result', 'late']) assert.ok(anchors.has(id), id);
});

test('an id inside a code block is not a target, and neither is another attribute', () => {
  const anchors = anchorsIn('```html\n<span id="in-code" />\n```\n<span data-id="other" />\n<div id="div" />\n');
  assert.equal(anchors.has('in-code'), false);
  assert.equal(anchors.has('other'), false);
  assert.equal(anchors.has('div'), false);
});

test('a link to a span anchor resolves; a link to a removed heading does not', () => {
  const pages = {
    'guide.mdx': '<span id="errors-you-may-see" />\n## If it fails\n',
    'other.mdx': 'See [errors](/guide#errors-you-may-see), [fails](/guide#if-it-fails) and [gone](/guide#result).',
  };
  const read = (file) => pages[file] ?? null;
  assert.deepEqual(brokenAnchors(['other.mdx'], read), ['other.mdx: /guide#result']);
});

test('a dated update is a target by its label', () => {
  const read = () => '<Update label="2026-12-24" description="1 breaking change">\n';
  assert.deepEqual(brokenAnchors(['changelog.mdx'], read), []);
  const linking = (file) => (file === 'a.mdx' ? '[day](/changelog#2026-12-24) [none](/changelog#2026-12-01)' : read());
  assert.deepEqual(brokenAnchors(['a.mdx'], linking), ['a.mdx: /changelog#2026-12-01']);
});
