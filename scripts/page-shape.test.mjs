import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { endpointVisibleWords, facts, guideWords, stripSpecDescriptions, totalWords, visibleWords, wideLines } from './page-shape.mjs';

test('accordion bodies, code blocks and frontmatter are not visible words; tables and titles are', () => {
  const page = ['---', 'title: "T"', '---', 'import X from "/x.mdx"', 'One two three.', '| A | B |', '| --- | --- |', '| four | five |',
    '```bash', 'hidden code words', '```', '<Accordion title="Six seven">', 'hidden body words here', '</Accordion>'].join('\n');
  assert.equal(visibleWords(page), 9);
});

test('a page with views counts its shared text plus its longest view, not both views', () => {
  const page = ['Shared one two.', '<View title="In the app" icon="browser">', 'App three four.', '</View>',
    '<View title="With the API" icon="code">', 'Api three four five six.', '</View>'].join('\n');
  assert.equal(visibleWords(page), 3 + 5);
});

test('facts are backticked tokens, error codes and numbers with units', () => {
  const found = facts('Send `minReceive` or get QUOTE_EXPIRED within 300 seconds, at 50 bps.');
  assert.deepEqual([...found].sort(), ['300 seconds', '50 bps', 'QUOTE_EXPIRED', 'minReceive']);
});

test('only code lines over 80 columns count as wide, never prose', () => {
  const long = 'x'.repeat(81);
  assert.equal(wideLines([long, '```bash', 'short', long, '```', long].join('\n')), 1);
});

// Catches an endpoint page counted without its lead, or with its folded toggle bodies.
test('an endpoint page counts its lead, fits line, table and toggle titles, not toggle bodies', () => {
  const stub = ['---', 'title: "Place order"', 'openapi: "api-reference/openapi.json POST /api/v1/orders"', '---', '',
    "import Notes from '/snippets/endpoints/orders/place-order.mdx'", '', 'Needs Submit orders · Walkthrough: [Place an order](/trade/orders)', '', '<Notes />'].join('\n');
  const snippet = ['| | |', '| --- | --- |', '| **Once** | One order per quote. |', '<Accordion title="Refusals">', 'many hidden words in the body', '</Accordion>'].join('\n');
  const lead = 'Place an order on a quote you hold.';
  assert.equal(endpointVisibleWords(stub, lead, snippet), 8 + visibleWords(stub) + 5 + 1);
  // The walkthrough link counts its label only: "Needs Submit orders · Walkthrough: Place an order".
  assert.equal(visibleWords(stub), 7);
});

test('stripping the spec descriptions removes operation and API-key text only', () => {
  const spec = { paths: { '/a': { get: { description: 'Uses `fooBar`.', summary: 'S' } } },
    components: { securitySchemes: { api_key: { type: 'apiKey', description: 'Send `X-API-Key`.' } }, schemas: { A: { description: 'kept `fooBar`' } } } };
  const out = JSON.stringify(stripSpecDescriptions(spec));
  assert.ok(!out.includes('Uses') && !out.includes('Send') && out.includes('kept') && out.includes('"summary":"S"'));
});

// Catches a spec description cut that drops a fact no page holds.
function site({ lead, snippet = null, specFacts, guide = '---\ntitle: "G"\n---\nA short guide.\n' }) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'page-shape-')));
  mkdirSync(path.join(dir, 'scripts'));
  mkdirSync(path.join(dir, 'samples'));
  mkdirSync(path.join(dir, 'snippets', 'samples'), { recursive: true });
  mkdirSync(path.join(dir, 'api-reference', 'orders'), { recursive: true });
  // The fixture site has none of the real guides, so the real pending list would read as stale.
  writeFileSync(path.join(dir, 'scripts', 'page-shape.mjs'), readFileSync(path.join(import.meta.dirname, 'page-shape.mjs'), 'utf8')
    .replace(/const PENDING_TRIM = \{[^}]*\};/, 'const PENDING_TRIM = {};'));
  writeFileSync(path.join(dir, 'docs.json'), JSON.stringify({ navigation: { tabs: [{ tab: 'Guides', groups: [{ group: 'How-to', pages: ['guide'] }] }] } }));
  writeFileSync(path.join(dir, 'guide.mdx'), guide);
  writeFileSync(path.join(dir, 'scripts', 'page-facts.json'), JSON.stringify({ facts: {} }));
  writeFileSync(path.join(dir, 'samples', 'wide-lines.json'), JSON.stringify({ snippets: {} }));
  writeFileSync(path.join(dir, 'scripts', 'spec-facts.json'), JSON.stringify({ facts: specFacts, removed: {} }));
  writeFileSync(path.join(dir, 'api-reference', 'openapi.json'), JSON.stringify({ paths: { '/api/v1/orders': { post: { description: lead } } } }));
  const stub = ['---', 'title: "Place order"', 'openapi: "api-reference/openapi.json POST /api/v1/orders"', '---', '',
    ...(snippet ? ["import Notes from '/snippets/endpoints/orders/place-order.mdx'", ''] : []), 'Needs Submit orders', ...(snippet ? ['', '<Notes />'] : [])].join('\n');
  writeFileSync(path.join(dir, 'api-reference', 'orders', 'place-order.mdx'), stub);
  if (snippet) {
    mkdirSync(path.join(dir, 'snippets', 'endpoints', 'orders'), { recursive: true });
    writeFileSync(path.join(dir, 'snippets', 'endpoints', 'orders', 'place-order.mdx'), snippet);
  }
  const run = (...args) => {
    const r = spawnSync(process.execPath, [path.join(dir, 'scripts', 'page-shape.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, TETRAFI_DOCS_ROOT: dir } });
    return { status: r.status, output: r.stdout + r.stderr };
  };
  run.dir = dir;
  return run;
}

// Catches a split operation's pages counted wrong: a choice page takes its lead from its own pruned spec, and the
// overview's table of choices (spec text, budgeted per pitch by spec-budget) never counts against its notes budget.
test('a split choice page reads its lead from its own spec; the overview counts its notes, not its table', () => {
  const run = site({ lead: 'Places an order.', specFacts: {}, snippet: '| | |\n| --- | --- |\n| **Once** | A rule. |\n' });
  const long = Array.from({ length: 60 }, (_, i) => `w${i}`).join(' ');
  mkdirSync(path.join(run.dir, 'api-reference', 'place-order'));
  writeFileSync(path.join(run.dir, 'api-reference', 'place-order', 'market.json'), JSON.stringify({ paths: { '/api/v1/orders': { post: { description: long } } } }));
  writeFileSync(path.join(run.dir, 'api-reference', 'orders', 'place-market.mdx'),
    ['---', 'title: "Place a market order"', 'openapi: "api-reference/place-order/market.json POST /api/v1/orders"', '---', '', 'Needs Write orders'].join('\n'));
  const table = Array.from({ length: 200 }, (_, i) => `| [K${i}](/k) | pitch word word word | [G](/g) |`).join('\n');
  writeFileSync(path.join(run.dir, 'api-reference', 'orders', 'place-order.mdx'), ['---', 'title: "Place order"', '---', '',
    "import Notes from '/snippets/endpoints/orders/place-order.mdx'", '', '{/* Generated by a script, with many words in this comment that nobody sees */}',
    '', 'Places an order.', '', '{/* split-table */}', '| Kind | What | Guide |', '| --- | --- | --- |', table, '{/* /split-table */}', '', '<Notes />'].join('\n'));
  const counted = run();
  assert.equal(counted.status, 0, counted.output);
  // The 60-word lead comes from market.json: without a snippet the choice page is pending, not passed or failed.
  assert.match(counted.output, /1 endpoint pages pending/);
  writeFileSync(path.join(run.dir, 'api-reference', 'orders', 'place-order.mdx'), `${readFileSync(path.join(run.dir, 'api-reference', 'orders', 'place-order.mdx'), 'utf8')}\n${long} ${long}\n`);
  assert.match(run().output, /ENDPOINT_OVER_BUDGET api-reference\/orders\/place-order\.mdx/);
});

test('a long lead fails only once the page has a snippet; without one it is pending', () => {
  const long = Array.from({ length: 60 }, (_, i) => `w${i}`).join(' ');
  const pending = site({ lead: long, specFacts: {} })();
  assert.equal(pending.status, 0, pending.output);
  assert.match(pending.output, /1 endpoint pages pending/);
  const migrated = site({ lead: long, snippet: '| | |\n| --- | --- |\n| **A** | B. |\n', specFacts: {} })();
  assert.notEqual(migrated.status, 0);
  assert.match(migrated.output, /LEAD_TOO_LONG POST \/api\/v1\/orders 60 words/);
});

test('without the spec descriptions, a fact only the description held is lost; a snippet keeps it', () => {
  const specFacts = { QUOTE_ALREADY_ORDERED: 'POST /api/v1/orders' };
  const lead = 'Orders once: QUOTE_ALREADY_ORDERED.';
  const lost = site({ lead, specFacts })('--without-spec-descriptions');
  assert.notEqual(lost.status, 0);
  assert.match(lost.output, /SPEC_FACT_LOST "QUOTE_ALREADY_ORDERED" \(POST \/api\/v1\/orders\)/);
  assert.equal(site({ lead, specFacts })().status, 0);
  const kept = site({ lead, snippet: '| | |\n| --- | --- |\n| **Once** | `QUOTE_ALREADY_ORDERED`. |\n', specFacts })('--without-spec-descriptions');
  assert.equal(kept.status, 0, kept.output);
});

test('total words count toggle bodies but not code', () => {
  const page = ['---', 'title: "T"', '---', 'One two.', '<Accordion title="Three">', 'four five', '</Accordion>', '```bash', 'no code words', '```'].join('\n');
  assert.equal(totalWords(page), 4);
});

// Catches the old loophole: folding prose into an accordion hid it from the budget.
test('a guide counts accordion bodies and its longest view, never code', () => {
  const page = ['---', 'title: "T"', '---', 'One two.', '<Accordion title="Three">', 'four five', '</Accordion>', '```bash', 'no code words', '```',
    '<View title="With the API" icon="code">', 'Api six seven.', '</View>', '<View title="In the app" icon="browser">', 'App six.', '</View>'].join('\n');
  assert.equal(guideWords(page), 4 + 3);
});

test('a how-to over 600 words, with field tags or too many accordions fails', () => {
  const long = `---\ntitle: "G"\n---\n${Array.from({ length: 601 }, (_, i) => `w${i}`).join(' ')}\n`;
  const over = site({ lead: '', specFacts: {}, guide: long })();
  assert.match(over.output, /PAGE_OVER_BUDGET guide 601 words, how-to budget 600/);
  const fields = site({ lead: '', specFacts: {}, guide: '<ParamField body="a" type="string">A.</ParamField>\n' })();
  assert.match(fields.output, /GUIDE_FIELD_TAG guide 1/);
  const folded = site({ lead: '', specFacts: {}, guide: '<Accordion title="a">b</Accordion>\n'.repeat(5) })();
  assert.match(folded.output, /TOO_MANY_ACCORDIONS guide 5, limit 4/);
});
