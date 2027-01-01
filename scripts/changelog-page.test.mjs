import assert from 'node:assert/strict';
import test from 'node:test';
import { changelogEntries, changelogPages, CUTOVER, datePages, END, entryLine, generatedUpdates, leftOutReason, leftOutReport, mdxText, publishedReference, readerEntries, START, withoutAdminRoutes } from './changelog-page.mjs';

const shown = (text) => changelogEntries(text).filter(({ date }) => date > CUTOVER);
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
  const led = changelog.replace('(orders) a new field', '(orders) a new field (KO-12, the change that keeps it)');
  assert.equal(changelogEntries(led)[1].text, '(orders) a new field (the change that keeps it) on two lines.');
  const ids = ['I' + 'B-212', 'I' + 'B-403a'];
  for (const [bracket, kept] of [[` (${ids.join(', ')})`, ''], [` (\`GET /x\`; ${ids[1]})`, ' (`GET /x`)'], [` (app; ${ids[0]} and more)`, ` (app; ${ids[0]} and more)`]])
    assert.equal(changelogEntries(changelog.replace('(orders) a new field', `(orders) a new field${bracket}`))[1].text, `(orders) a new field${kept} on two lines.`);
});

// Catches an entry lost from its date's page, a line with no label, a date out of order, or a link to no page.
test('one Update per date after the cutover: a line per breaking entry, the count of the rest, and the page with every entry in full', () => {
  const out = generatedUpdates(shown(changelog));
  assert.match(out, /<Update label="2026-12-14" description="1 breaking, 1 other changes">/);
  assert.match(out, /<Update label="2026-12-13" description="1 other change">/);
  assert.doesNotMatch(out, /2026-12-11/);
  assert.ok(out.indexOf('<Update label="2026-12-14"') < out.indexOf('<Update label="2026-12-13"'));
  assert.ok(out.includes('  - **Breaking** · Orders: `POST /api/v1/orders` answers within 15 s.\n\n  And 1 other change. [Read them all in full, with what to do](/changelog/2026-12-14).'));
  assert.ok(out.includes('  1 change, none Breaking. [Read it in full, with what to do](/changelog/2026-12-13).'));
  assert.ok(!out.includes('**Additive**') && !out.includes('<Accordion'));
  const pages = datePages(shown(changelog));
  assert.deepEqual(pages.map(([file]) => file), ['changelog/2026-12-14.mdx', 'changelog/2026-12-13.mdx']);
  const [, day] = pages[0];
  assert.ok(day.includes('  - **Breaking:** (orders) `POST /api/v1/orders` answers within 15 s. What to do: retry.\n  - **Additive:** (orders) a new field on two lines.'));
});

test('a date too long for one page is cut between entries, and every part is linked', () => {
  const pages = datePages(shown(changelog), 60);
  assert.deepEqual(pages.map(([file]) => file), ['changelog/2026-12-14.mdx', 'changelog/2026-12-14-2.mdx', 'changelog/2026-12-13.mdx']);
  assert.match(pages[1][1], /title: "Changes of 2026-12-14, part 2 of 2"/);
  assert.ok(generatedUpdates(shown(changelog), 60).includes('(/changelog/2026-12-14), [part 2](/changelog/2026-12-14-2).'));
});

test('an entry line drops asides and stops at twenty words with an ellipsis, never inside a code span', () => {
  assert.equal(entryLine({ label: 'Additive', text: 'in place (orders; no path changed) `a` gains `b` (an aside). Second sentence.' }), '  - **Additive** · Orders: `a` gains `b`.');
  const long = entryLine({ label: 'Breaking', text: `(trades) ${'word '.repeat(19)}\`two words\` more.` });
  assert.ok(long.endsWith(' …') && !long.includes('`two'), long);
});

// Each lead-in is one a real fragment used; the first four rendered as an empty or cut line on the page.
test('an entry line keeps its words whatever stands before them', () => {
  const line = (text) => entryLine({ date: '2026-12-22', label: 'Additive', text });
  assert.equal(line('(`cover`). A payout carries `cover`.'), '  - **Additive** · `cover`: A payout carries `cover`.');
  assert.equal(line('(behaviour in place) (Analytics; population). An account counts once.'), '  - **Additive** · Analytics: An account counts once.');
  assert.equal(line('(`POST /a` (a Run), and its steps). A payout is refused.'), '  - **Additive** · `POST /a` (a Run): A payout is refused.');
  assert.equal(line('app contract. The setting is retired.'), '  - **Additive** · The setting is retired.');
  assert.equal(line('code and behaviour change (`POST /quotes`, firm asks). A desk is left unasked.'), '  - **Additive** · `POST /quotes`: A desk is left unasked.');
  assert.equal(line('in place, a corrected meaning (orders) The order read changes.'), '  - **Additive** · Orders: The order read changes.');
  assert.equal(line('A sweep (one venue) with no limit runs under a ceiling.'), '  - **Additive** · A sweep with no limit runs under a ceiling.');
  const [colon, dash] = changelogEntries(changelog.replace('additive (orders) a new field', '**Additive** — a new field').replace('**Breaking** (orders)', '**Breaking**:')).map((e) => e.text);
  assert.ok(colon.startsWith('`POST') && dash.startsWith('a new field'), `${colon} | ${dash}`);
});

test('an entry with no words of its own stops the sync', () => {
  assert.throws(() => generatedUpdates(shown(changelog.replace('(orders) a new field\non two lines.', '(orders).'))), /CHANGELOG_ENTRY_EMPTY 2026-12-14 Additive/);
});

test('an admin-only entry is dropped; a mixed one loses only the admin route', () => {
  assert.equal(withoutAdminRoutes('(admin; app reference) `POST /api/v1/admin/a` replaces `POST /api/v1/orders`.'), null);
  assert.equal(withoutAdminRoutes('A decision moved. `GET /api/v1/admin/a` is removed.'), null);
  assert.equal(withoutAdminRoutes('(`GET /api/v1/admin/orders`, `GET /api/v1/orders`). A row reads.'), '(`GET /api/v1/orders`). A row reads.');
  assert.equal(withoutAdminRoutes('(`PATCH /api/v1/keys` for members, and `PUT /api/v1/admin/keys`; new). A key.'), '(`PATCH /api/v1/keys` for members; new). A key.');
  assert.equal(withoutAdminRoutes('(orders) A cancel ends. TetraFi closes it (`POST /api/v1/admin/a`). Retry.'), '(orders) A cancel ends. Retry.');
  assert.equal(withoutAdminRoutes('(orders) `GET /api/v1/orders` reads.'), '(orders) `GET /api/v1/orders` reads.');
});

test('a page that would still name an admin route is refused, curated entries included', () => {
  const page = '<Update label="2026-12-11" description="hand">\n`GET /api/v1/admin/orders`\n</Update>\n';
  assert.throws(() => changelogPages(page, shown(changelog)), /CHANGELOG_ADMIN_ROUTE changelog\.mdx:\d+/);
});

test('MDX hazards outside code spans become literal; code spans stay as written', () => {
  assert.equal(mdxText('a {b} <c> `{d} <e>`'), 'a &#123;b&#125; &lt;c> `{d} <e>`');
});

test('the generated region is inserted once, then replaced in place', () => {
  const page = '---\ntitle: "Changelog"\n---\n\nIntro.\n\n<Update label="2026-12-11" description="hand">\n</Update>\n';
  const [[file, once]] = changelogPages(page, shown(changelog));
  assert.equal(file, 'changelog.mdx');
  assert.ok(once.indexOf(START) < once.indexOf(END) && once.indexOf(END) < once.indexOf('label="2026-12-11"'));
  assert.equal(changelogPages(once, shown(changelog))[0][1], once);
});

const reference = publishedReference({
  spec: { paths: { '/api/v1/orders': { get: {}, post: {} }, '/api/v1/orders/{orderId}': { get: {} }, '/api/v1/workspaces/{workspaceId}/events': { get: {} } },
    components: { schemas: { Order: { properties: { endReason: { enum: ['KEY_REVOKED'] }, status: { type: 'string' } } } } } },
  errorCodes: { codes: [{ code: 'NOT_FOUND' }], sourceReasons: [{ reason: 'noFunds' }] }, webhookEvents: ['order.updated'] });

test('an entry stays when it names a published operation, and goes when every one it names is unpublished', () => {
  const why = (text) => leftOutReason(text, reference);
  assert.equal(why('(orders) `GET /api/v1/orders/{id}` reads more.'), null);
  assert.equal(why('An order (`POST /orders`) reads `GET /api/v1/treasury/x`.'), null);
  assert.equal(why('A change is told on `GET …/events`.'), null);
  assert.equal(why('(app contract) `DELETE /api/v1/workspaces/{workspaceId}/members/{userId}` names `endReason`.'), 'operationsUnpublished');
  assert.equal(why('`DELETE /api/v1/orders/{orderId}` is gone.'), 'operationsUnpublished');
  // `…/orders` here shortens /deferred/orders, whatever published path also ends so.
  assert.equal(why('`GET /api/v1/deferred/deposits` and `…/orders` changed.'), 'operationsUnpublished');
});

test('an entry naming no operation stays when it names a field, code, value or event a reader can look up', () => {
  const why = (text) => leftOutReason(text, reference);
  for (const name of ['endReason', 'KEY_REVOKED', 'NOT_FOUND', 'noFunds', 'order.updated']) assert.equal(why(`It carries \`${name}\`.`), null, name);
  assert.equal(why('A pod reads `status` again.'), 'namesNothingPublished');
  assert.equal(why('(API keys; integrator reference) Old keys are revoked.'), null);
});

test('a fragment that says it is not in the integrator reference is left out, wherever its lead says so', () => {
  for (const lead of ['(orders; not in the integrator reference) ', 'in place (absent from the integrator reference). ', '(full API only, not on the integrator reference) ', 'not in the integrator reference (`GET /api/v1/orders`): ', 'in place (protocol admin only): ', '(admin only): ']) {
    assert.equal(leftOutReason(`${lead}\`endReason\` changes.`, reference), 'markedInternal', lead);
  }
  assert.equal(leftOutReason('(orders) `endReason` changes; `x` is not in the integrator reference.', reference), null);
  assert.equal(leftOutReason('(workspace admin only) `endReason` changes.', reference), null);
});

test('the report counts what was left out by reason and lists every Breaking one', () => {
  const text = changelog.replace('(orders) `POST /api/v1/orders`', '(treasury) `POST /api/v1/treasury/x`');
  assert.deepEqual(leftOutReport(readerEntries(text, reference)), [
    'CHANGELOG 0 entries shown, 3 left out (operationsUnpublished 2, namesNothingPublished 1)',
    'CHANGELOG_BREAKING_LEFT_OUT 2026-12-14 operationsUnpublished (treasury) `POST /api/v1/treasury/x` answers within 15 s. What to do: retry.']);
});
