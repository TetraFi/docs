import assert from 'node:assert/strict';
import test from 'node:test';
import { duplicateLabels, headingFindings, isTaskPage } from './heading-lint.mjs';
import { fixture, run } from './lint-fixture.mjs';

const page = (title, body, extra = '') => `---\ntitle: "${title}"${extra}\n---\n${body}\n`;
const rules = (entry) => headingFindings({ page: 'p', tab: 'Guides', file: 'p.mdx', ...entry }).map((f) => f.rule);

// Draft §9a: "Steps", "Result" and "Overview" say nothing about the section.
test('a bare Steps, Result or Overview H2 is flagged on any page; an H3 or a named heading is not', () => {
  assert.deepEqual(rules({ tab: 'Discover', text: page('Netting', '## Overview\n\n## Steps\n\n## Result\n\n### Steps\n\n## Send the order') }), ['HEADING_BARE', 'HEADING_BARE', 'HEADING_BARE']);
});

test('a task page H2 with no verb is flagged; Next, verb headings and concept pages are not', () => {
  const body = '## Your bound\n\n## Place the order\n\n## Check it worked\n\n## Next';
  assert.deepEqual(rules({ text: page('Place a market order', body) }), ['HEADING_NO_VERB']);
  assert.deepEqual(rules({ text: page('Order types', body) }), []);
  assert.deepEqual(rules({ text: page('Order types', body, '\npageType: task') }), ['HEADING_NO_VERB']);
  assert.equal(isTaskPage({ tab: 'Guides', text: page('Order a firm quote', '') }), true);
  assert.equal(isTaskPage({ tab: 'Guides', text: page('Price books', '') }), false);
  assert.equal(isTaskPage({ tab: 'Discover', text: page('Place a market order', '') }), false);
});

test('two pages in one tab with one sidebar label are both flagged; other tabs and snippets are not', () => {
  const entries = [
    { page: 'a', tab: 'Discover', file: 'a.mdx', text: page('A', '', '\nsidebarTitle: "Overview"') },
    { page: 'b', tab: 'Discover', file: 'b.mdx', text: page('overview', '') },
    { page: 'c', tab: 'Guides', file: 'c.mdx', text: page('Overview', '') },
    { page: null, tab: 'Discover', file: 'snippets/d.mdx', text: page('Overview', '') },
  ];
  assert.deepEqual(duplicateLabels(entries).map((f) => f.file), ['a.mdx', 'b.mdx']);
});

test('the check reports and exits 0, and fails under --strict', () => {
  const root = fixture({ 'trade/a': { title: 'Place a market order', body: '## Steps\n\nDo it.\n\n## Your bound\n\nOne.' } });
  const report = run('heading-lint.mjs', root);
  assert.equal(report.status, 0, report.output);
  assert.match(report.output, /heading-lint \(C6, report\): 2 findings on 1 of 1 files, 1 task pages without verb headings/);
  assert.equal(run('heading-lint.mjs', root, '--strict').status, 1);
});
