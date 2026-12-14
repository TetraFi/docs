// node scripts/refusal-coverage.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { declaredCodes, documentedCodes, documentedSiteCodes, generatedCodes, main, withheldCodes } from './refusal-coverage.mjs';

// A hand-written refusal table of the shape the guides use, so the rules are tested apart from any page's
// current wording (a page trimmed to its budget once took every test's rows with it).
const page = ['## Errors you may see', '', '| Code | What it means and what to do |', '| --- | --- |',
  ...['WORKSPACE_REQUIRED', 'AUTH_REQUIRED', 'RATE_LIMITED', 'IP_NOT_ALLOWED', 'QUOTE_ALREADY_ORDERED']
    .map((code, i) => `| \`${[403, 401, 429, 403, 409][i]} ${code}\` | Why, and what to do. |`), ''].join('\n');
const rows = [...documentedCodes(page)];
// One entry per code, as scripts/sync-contract.mjs writes it on an area page (reference/errors/<area>.mdx).
const entry = (code, shown = code, sent = '') => `<span id="${code}" style={{ scrollMarginTop: '10rem' }}></span><code style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>${shown.replace(/_/g, '_<wbr />')}</code> · 400 · Retry: no${sent}<br />Meaning.<br />**Do:** Fix it.`;
const generatedPage = (codes) => ['Area lead.', '', ...codes.flatMap((code) => [entry(code), ''])].join('\n');
// The codes split over two area pages; a source reason on its own page is never read.
function writeReference(fixture, codes) {
  mkdirSync(path.join(fixture, 'reference', 'errors'), { recursive: true });
  const half = Math.ceil(codes.length / 2);
  writeFileSync(path.join(fixture, 'reference', 'errors', 'first.mdx'), generatedPage(codes.slice(0, half)));
  writeFileSync(path.join(fixture, 'reference', 'errors', 'second.mdx'), generatedPage(codes.slice(half)));
  writeFileSync(path.join(fixture, 'reference', 'error-codes.mdx'), '## Refusal codes\n\n| Area | Codes |\n');
  writeFileSync(path.join(fixture, 'reference', 'source-reasons.mdx'), generatedPage(['NOT_A_REFUSAL']));
}

// Isolated sources and pages prove that the reference, not the hand-written subset, covers codes.
function run(codes, { generated = rows, documented = page } = {}) {
  const fixture = mkdtempSync(path.join(tmpdir(), 'refusal-coverage-'));
  const docs = path.join(fixture, 'api');
  mkdirSync(path.join(docs, 'integrator'), { recursive: true });
  mkdirSync(path.join(fixture, 'trade'));
  mkdirSync(path.join(fixture, 'reference'));
  if (codes !== null) writeFileSync(path.join(docs, 'integrator', 'error-codes.json'), JSON.stringify(codes));
  writeFileSync(path.join(fixture, 'trade', 'errors.mdx'), documented);
  if (generated !== null) writeReference(fixture, generated);
  const output = [];
  const status = main({ env: { TETRAFI_RFQ_API_DOCS: docs }, siteRoot: fixture, log: (line) => output.push(line) });
  return { status, stdout: output.join('\n') };
}

test('the guides have refusal rows to compare', () => {
  for (const code of ['WORKSPACE_REQUIRED', 'AUTH_REQUIRED', 'RATE_LIMITED', 'IP_NOT_ALLOWED']) assert.ok(rows.includes(code), code);
  // The site itself still has hand-written refusal rows for the gate to compare.
  assert.ok(documentedSiteCodes(path.join(import.meta.dirname, '..')).size > 0);
});

test('a refusal table on any guide page is checked', () => {
  const fixture = mkdtempSync(path.join(tmpdir(), 'refusal-pages-'));
  mkdirSync(path.join(fixture, 'search'));
  mkdirSync(path.join(fixture, 'reference'));
  writeFileSync(path.join(fixture, 'search', 'page.mdx'), '## Refusals\n| Code | Why |\n| --- | --- |\n| `400 GUIDE_ONLY_CODE` | x |\n## Next\n| `NOT_COUNTED_CODE` | x |');
  writeFileSync(path.join(fixture, 'reference', 'error-codes.mdx'), '## Refusals\n| `GENERATED_PAGE_CODE` | x |');
  assert.deepEqual([...documentedSiteCodes(fixture)], ['GUIDE_ONLY_CODE']);
  assert.throws(() => documentedSiteCodes(mkdtempSync(path.join(tmpdir(), 'refusal-none-'))), /REFUSAL_TABLES_MISSING/);
});

test('a declared code with no row fails, naming it', () => {
  const result = run({ codes: [...rows, 'BRAND_NEW_REFUSAL'].map((code) => ({ code, status: 400 })) });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /^REFUSAL_UNDOCUMENTED BRAND_NEW_REFUSAL$/m);
  assert.doesNotMatch(result.stdout, /REFUSAL_UNKNOWN/);
});

test('a row the API no longer declares fails, naming it', () => {
  const result = run({ codes: rows.filter((code) => code !== 'IP_NOT_ALLOWED').map((code) => ({ code })) });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /^REFUSAL_UNKNOWN IP_NOT_ALLOWED$/m);
});

test('every declared code with a row passes', () => {
  const result = run({ codes: rows.map((code) => ({ code, status: 400, meaning: 'x' })) });
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /0 undocumented, 0 unknown/);
});

test('the reference covers declared codes omitted from the hand-written subset', () => {
  const result = run({ codes: [...rows, 'REFERENCE_ONLY_CODE'].map((code) => ({ code })) }, { generated: [...rows, 'REFERENCE_ONLY_CODE'] });
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /0 undocumented, 0 unknown/);
});

test('a generated row is required even when the hand-written page covers the code', () => {
  const result = run({ codes: rows.map((code) => ({ code })) }, { generated: rows.filter((code) => code !== 'IP_NOT_ALLOWED') });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /^REFUSAL_UNDOCUMENTED IP_NOT_ALLOWED$/m);
});

test('a missing or withheld reference fails closed and still reports unknown hand-written codes', () => {
  const result = run({ codes: rows.filter((code) => code !== 'IP_NOT_ALLOWED') }, { generated: null });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /^REFUSAL_COVERAGE_UNREADABLE reference\/errors and reference\/error-codes.mdx$/m);
  assert.match(result.stdout, /^REFUSAL_UNKNOWN IP_NOT_ALLOWED$/m);
});

test('source reasons and prose never count as generated refusal codes', () => {
  assert.deepEqual([...generatedCodes(`${generatedPage(['ASSET_UNKNOWN'])}\nMention \`PROSE_ONLY_CODE\`.`)], ['ASSET_UNKNOWN']);
  assert.throws(() => generatedCodes('no table'), /REFUSAL_TABLES_MISSING/);
  // A source reason's page is not an area page: a refusal only it names stays undocumented.
  const result = run({ codes: [...rows, 'NOT_A_REFUSAL'].map((code) => ({ code })) });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /^REFUSAL_UNDOCUMENTED NOT_A_REFUSAL$/m);
});

test('an entry marked Nothing sent still counts', () => {
  assert.deepEqual([...generatedCodes(entry('NOT_SENT_CODE', 'NOT_SENT_CODE', ' · Nothing sent'))], ['NOT_SENT_CODE']);
});

// Catches a code counted from an entry's text, from an old table row, or from a head that shows another name.
test('only an entry head whose shown name is its anchor counts as a generated code', () => {
  const page = ['## Refusal codes', '', entry('SHOWN_CODE').replace('Meaning.', 'Unlike `TEXT_ONLY_CODE`.'), '',
    '| <span id="TABLE_ROW_CODE"></span>`TABLE_ROW_CODE` | 400 | x | No |', '', `x ${entry('INLINE_CODE')}`, ''].join('\n');
  assert.deepEqual([...generatedCodes(page)], ['SHOWN_CODE']);
  assert.throws(() => generatedCodes(['## Refusal codes', '', entry('ANCHOR_CODE', 'OTHER_CODE')].join('\n')), /REFUSAL_ENTRY_MISMATCH ANCHOR_CODE/);
  // The area pages as generated today parse to every code they show (a code needs an underscore, as declared codes do).
  const dir = path.join(import.meta.dirname, '..', 'reference', 'errors');
  let heads = 0;
  let parsed = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.mdx'))) {
    const real = readFileSync(path.join(dir, file), 'utf8');
    heads += (real.match(/^<span id="[A-Z0-9]+_[A-Z0-9_]+"/gm) ?? []).length;
    parsed += generatedCodes(real).size;
  }
  assert.ok(heads > 100 && parsed === heads, `${heads} heads, ${parsed} parsed`);
});

test('hand-written refusal tables are checked, but source reasons and prose are not', () => {
  const documented = `${page}\n## Refusals on any request\n| Code | Meaning |\n| --- | --- |\n| \`EXTRA_TABLE_CODE\` | x |\n`;
  const result = run({ codes: rows }, { documented: `${documented}\nMention \`PROSE_ONLY_CODE\`.` });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /^REFUSAL_UNKNOWN EXTRA_TABLE_CODE$/m);
  assert.doesNotMatch(result.stdout, /REFUSAL_UNKNOWN (PROSE_ONLY_CODE|API_KEY_ORGANISATION_WALLET_SCOPE_REQUIRED)/);
});

test('an "If it fails" heading or a toggle titled "If it fails…" or "Refusals…" is a refusal section; other toggles are not', () => {
  const table = (code) => `| Code | Meaning |\n| --- | --- |\n| \`${code}\` | x |\n`;
  const found = documentedCodes([
    `## If it fails\n${table('HEADING_CODE')}`,
    `## Next\n<Accordion title="If it fails while signing">\n${table('FAILS_TOGGLE_CODE')}</Accordion>`,
    `<Accordion title="Refusals on a cancel">\n${table('REFUSALS_TOGGLE_CODE')}</Accordion>`,
    `<Accordion title="More on fields">\n${table('OTHER_TOGGLE_CODE')}</Accordion>`,
    `## Check it worked\n${table('RESULT_CODE')}`,
  ].join('\n'));
  assert.deepEqual([...found].sort(), ['FAILS_TOGGLE_CODE', 'HEADING_CODE', 'REFUSALS_TOGGLE_CODE']);
});

test('no published file is pending, never a pass on an invented list', () => {
  const result = run(null);
  assert.equal(result.status, 0, result.stdout);
  assert.equal(result.stdout.trim(), 'REFUSAL_COVERAGE_PENDING error-codes.json not published');
});

test('a file with no readable codes is refused, never read as empty', () => {
  for (const shape of [{}, { codes: [] }, { something: 'else' }]) {
    const result = run(shape);
    assert.equal(result.status, 1, JSON.stringify(shape));
    assert.match(result.stdout, /^REFUSAL_COVERAGE_UNREADABLE /m);
  }
});

test('accepted shapes', () => {
  const want = ['ASSET_UNKNOWN', 'QUOTE_EXPIRED'];
  for (const shape of [want, want.map((code) => ({ code })), { codes: want }, { errors: Object.fromEntries(want.map((c) => [c, {}])) }])
    assert.deepEqual([...declaredCodes(shape)].sort(), want, JSON.stringify(shape));
});

test('a code the generator withheld under the leak rules counts as generated; others still need a row', () => {
  const overview = '{/* Withheld by the leak rules until the API changes its text: HIDDEN_CODE, OTHER_HIDDEN */}\n## Refusal codes\n';
  assert.deepEqual([...withheldCodes(overview)].sort(), ['HIDDEN_CODE', 'OTHER_HIDDEN']);
  assert.deepEqual([...withheldCodes('## Refusal codes\n')], []);
  const fixture = mkdtempSync(path.join(tmpdir(), 'refusal-withheld-'));
  const docs = path.join(fixture, 'api');
  mkdirSync(path.join(docs, 'integrator'), { recursive: true });
  mkdirSync(path.join(fixture, 'trade'));
  writeFileSync(path.join(docs, 'integrator', 'error-codes.json'), JSON.stringify([...rows, 'HIDDEN_CODE', 'UNLISTED_CODE']));
  writeFileSync(path.join(fixture, 'trade', 'errors.mdx'), page);
  writeReference(fixture, rows);
  writeFileSync(path.join(fixture, 'reference', 'error-codes.mdx'), overview);
  const output = [];
  assert.equal(main({ env: { TETRAFI_RFQ_API_DOCS: docs }, siteRoot: fixture, log: (line) => output.push(line) }), 1);
  assert.match(output.join('\n'), /^REFUSAL_UNDOCUMENTED UNLISTED_CODE$/m);
  assert.doesNotMatch(output.join('\n'), /HIDDEN_CODE/);
});

// Catches an endpoint page's Refusals toggle naming a code the API does not have.
test('a code in an endpoint snippet Refusals toggle is checked against the declared codes', () => {
  const fixture = mkdtempSync(path.join(tmpdir(), 'refusal-snippet-'));
  const docs = path.join(fixture, 'api');
  mkdirSync(path.join(docs, 'integrator'), { recursive: true });
  for (const dir of ['trade', 'reference', 'snippets/endpoints/orders', 'snippets/samples']) mkdirSync(path.join(fixture, dir), { recursive: true });
  writeFileSync(path.join(docs, 'integrator', 'error-codes.json'), JSON.stringify(rows));
  writeFileSync(path.join(fixture, 'trade', 'errors.mdx'), page);
  writeReference(fixture, rows);
  writeFileSync(path.join(fixture, 'snippets', 'samples', 'x.mdx'), '## Refusals\n| `IGNORED_SAMPLE_CODE` | 400 |\n');
  writeFileSync(path.join(fixture, 'snippets', 'endpoints', 'orders', 'place-order.mdx'),
    '<Accordion title="Refusals">\n  | Code | Status |\n  | --- | --- |\n  | `NOT_A_REAL_CODE` | 400 |\n</Accordion>\n');
  const output = [];
  const status = main({ env: { TETRAFI_RFQ_API_DOCS: docs }, siteRoot: fixture, log: (line) => output.push(line) });
  assert.notEqual(status, 0);
  assert.match(output.join('\n'), /NOT_A_REAL_CODE/);
  assert.doesNotMatch(output.join('\n'), /IGNORED_SAMPLE_CODE/);
});
