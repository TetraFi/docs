import assert from 'node:assert/strict';
import test from 'node:test';
import { changelogEntries, changelogPage, END, entryLine, generatedUpdates, mdxText, START } from './changelog-page.mjs';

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

// An entry that cites an internal design record or ticket in brackets must not carry it onto the public page.
test('a bracketed internal reference is dropped from an entry; other brackets stay', () => {
  const cited = changelog.replace('(orders) a new field', '(orders) a new field (ADR 0046), kept (see below) (KO-12)');
  assert.equal(changelogEntries(cited)[1].text, '(orders) a new field, kept (see below) on two lines.');
});

// Catches an entry lost from the toggle, a line with no label, or a date out of order.
test('one Update per date after the cutover: one labelled line per entry, breaking first, every entry in full in a toggle', () => {
  const out = generatedUpdates(changelog);
  assert.match(out, /<Update label="2026-12-14" description="1 breaking, 1 other changes">/);
  assert.match(out, /<Update label="2026-12-13" description="1 other change">/);
  assert.doesNotMatch(out, /2026-12-11/);
  assert.ok(out.indexOf('<Update label="2026-12-14"') < out.indexOf('<Update label="2026-12-13"'));
  assert.ok(out.indexOf('  - **Breaking** · Orders: `POST /api/v1/orders` answers within 15 s.') < out.indexOf('  - **Additive** · Orders: A new field on two lines.'));
  assert.ok(out.indexOf('  - **Additive** · Orders:') < out.indexOf('<Accordion title="All 2 changes in full, with what to do">'));
  assert.ok(out.includes('  - **Breaking:** (orders) `POST /api/v1/orders` answers within 15 s. What to do: retry.'));
  assert.ok(out.includes('<Accordion title="This change in full, with what to do">'));
});

test('an entry line drops asides and stops at twenty words with an ellipsis, never inside a code span', () => {
  assert.equal(entryLine({ label: 'Additive', text: 'in place (orders; no path changed) `a` gains `b` (an aside). Second sentence.' }), '  - **Additive** · Orders: `a` gains `b`.');
  const long = entryLine({ label: 'Breaking', text: `(trades) ${'word '.repeat(19)}\`two words\` more.` });
  assert.ok(long.endsWith(' …') && !long.includes('`two'), long);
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
