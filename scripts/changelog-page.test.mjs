import assert from 'node:assert/strict';
import test from 'node:test';
import { changelogEntries, changelogPage, END, generatedUpdates, mdxText, START } from './changelog-page.mjs';

const changelog = [
  '# API changelog', '',
  '<!-- changelog.d: assembled -->', '',
  '- 2026-12-14, API-13 **Breaking** (orders) `POST /api/v1/orders` answers within 15 s. What to do: retry.', '',
  '- 2026-12-14, API-13 additive (orders) a new field', 'on two lines.', '',
  '- 2026-12-13, API-13 in place (`GET …/x`): wording {only} <here>.', '',
  '- 2026-12-11, API-13 **Additive** curated by hand already.', '',
  '<!-- end of assembled entries; hand -->', '',
].join('\n');

test('entries read every label form, and a missing label is a plain change', () => {
  const entries = changelogEntries(changelog);
  assert.deepEqual(entries.map((e) => [e.date, e.label]), [
    ['2026-12-14', 'Breaking'], ['2026-12-14', 'Additive'], ['2026-12-13', 'Change'], ['2026-12-11', 'Additive']]);
  assert.equal(entries[1].text, '(orders) a new field on two lines.');
});

test('one Update per date after the cutover, breaking first, the rest in an accordion', () => {
  const out = generatedUpdates(changelog);
  assert.match(out, /<Update label="2026-12-14" description="1 breaking, 1 other changes">/);
  assert.match(out, /<Update label="2026-12-13" description="1 other change">/);
  assert.doesNotMatch(out, /2026-12-11/);
  assert.ok(out.indexOf('**Breaking**') < out.indexOf('<Accordion title="Other changes (1)">'));
});

test('MDX hazards outside code spans become literal; code spans stay as written', () => {
  assert.equal(mdxText('a {b} <c> `{d} <e>`'), 'a &#123;b&#125; &lt;c> `{d} <e>`');
});

test('the generated region is inserted once, then replaced in place', () => {
  const page = '---\ntitle: "Changelog"\n---\n\nIntro.\n\n<Update label="2026-12-11" description="hand">\n</Update>\n';
  const once = changelogPage(page, changelog);
  assert.ok(once.indexOf(START) < once.indexOf(END) && once.indexOf(END) < once.indexOf('label="2026-12-11"'));
  assert.equal(changelogPage(once, changelog), once);
});
