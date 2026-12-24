// Run with node scripts/sync-contract.test.mjs (not node --test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkReference } from './endpoint-names.mjs';

// Short names for every route the fixtures use; a fixture's names file holds only its own routes.
const NAMES = {
  'POST /api/v1/quotes': 'Request quotes',
  'GET /api/v1/assets': 'List assets',
  'GET /api/v1/me': 'Get current credential',
  'GET /api/v1/session': 'Get session',
  'POST /api/v1/oauth/token': 'Create access token',
  'GET /api/v1/orders/{orderId}': 'Get order',
};

const AUTH_CODES = [{ code: 'AUTH_REQUIRED', status: [401], meaning: 'Authentication is required.', remedy: 'Send credentials.', retryable: false }];

// A throwaway site and contract source. In fixture mode (TETRAFI_ENDPOINT_NAMES) the generator names
// operations from the fixture's names file, groups the reference tab by spec tag and links no guide.
// rfq's areas file, with the prefixes these fixtures' codes need.
const AREAS = [
  ['Requests, keys and access', ['AUTH', 'IDEMPOTENCY', 'INSUFFICIENT_PERMISSION', 'INSUFFICIENT_SCOPE', 'INVALID', 'RATE', 'STEP_UP', 'VALIDATION']],
  ['Quotes, prices and assets', ['ASSET', 'QUOTE', 'VENUE_QUOTE_RATE_LIMITED']],
  ['Orders', ['ORDER', 'TOO_MANY_OPEN_ORDERS']],
  ['Wallets and custody', ['API_KEY_ORGANISATION_WALLET', 'WALLET']],
  ['Webhooks', ['WEBHOOK']],
].map(([name, prefixes]) => ({ name, covers: `What ${name.toLowerCase()} covers.`, prefixes }));

function fixture(spec, names = NAMES, codes = AUTH_CODES, { files = {}, env = {}, readValues = [] } = {}) {
  const workspace = mkdtempSync(path.join(tmpdir(), 'contract-permissions-'));
  const site = path.join(workspace, 'docs');
  const source = path.join(workspace, 'contract');
  mkdirSync(path.join(site, 'scripts'), { recursive: true });
  mkdirSync(path.join(source, 'integrator'), { recursive: true });
  mkdirSync(path.join(workspace, 'tetrafi-docs/public-site'), { recursive: true });
  mkdirSync(path.join(site, 'scripts', 'structure'), { recursive: true });
  for (const script of ['sync-contract.mjs', 'leak-rules.mjs', 'endpoint-names.mjs', 'open-enum.mjs', 'changelog-page.mjs', 'spec-view.mjs',
    'reference-pages.mjs']) {
    copyFileSync(path.join(import.meta.dirname, script), path.join(site, 'scripts', script));
  }
  cpSync(path.join(import.meta.dirname, 'structure'), path.join(site, 'scripts', 'structure'), { recursive: true });
  const terms = path.join(workspace, 'tetrafi-docs/public-site/leak-terms.json');
  writeFileSync(terms, JSON.stringify({ terms: ['private.example'] }));
  writeFileSync(path.join(source, 'COMPATIBILITY.md'), '# Compatibility\n\nAdditions stay compatible.\n');
  // The fixture reference tab groups operations by tag; an untagged fixture operation joins the Quotes group.
  const keys = [];
  for (const [route, item] of Object.entries(spec.paths ?? {})) {
    for (const [method, operation] of Object.entries(item)) {
      operation.tags ??= ['quotes'];
      keys.push(`${method.toUpperCase()} ${route}`);
    }
  }
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(site, file)), { recursive: true });
    writeFileSync(path.join(site, file), text);
  }
  const namesFile = path.join(workspace, 'endpoint-names.json');
  writeFileSync(namesFile, JSON.stringify(Object.fromEntries(keys.filter((key) => names[key]).map((key) => [key, names[key]]))));
  writeFileSync(path.join(site, 'docs.json'), JSON.stringify({ navigation: { tabs: [{ tab: 'API reference', groups: [{ group: 'Endpoints', openapi: 'api-reference/openapi.json' }] }] } }));
  // Every published catalogue comes with the error body's schemas: the error page renders its fields from them.
  const field = (description) => ({ type: 'string', description });
  const errorSchemas = {
    ApiError: { type: 'object', required: ['error'], properties: Object.fromEntries(['error', 'message', 'retryable', 'docUrl', 'requestId', 'timestamp', 'next', 'details'].map((name) => [name, field(`The ${name}.`)])) },
    ApiErrorDetails: { type: 'object', description: 'Per code.', properties: Object.fromEntries(['field', 'value', 'reason', 'retryAfter', 'remediation', 'legId', 'stepId', 'venueId'].map((name) => [name, field(`The ${name}.`)])) },
  };
  writeFileSync(path.join(source, 'integrator/openapi.json'), JSON.stringify({ ...spec, components: { ...spec.components, schemas: { ...errorSchemas, ...spec.components?.schemas } } }));
  writeFileSync(path.join(source, 'integrator/error-codes.json'), JSON.stringify({
    version: '1',
    codes,
    readValues,
    sourceReasons: [{ reason: 'unavailable', meaning: 'No quote is available.', remedy: 'Try later.', retryable: true }],
  }));
  writeFileSync(path.join(source, 'integrator/error-code-areas.json'), JSON.stringify({ areas: AREAS }));
  const run = (...args) => {
    const result = spawnSync(process.execPath, [path.join(site, 'scripts/sync-contract.mjs'), ...args], {
      encoding: 'utf8',
      // A fixture publishes few codes, so the first-codes table names only AUTH_REQUIRED unless a test says otherwise.
      env: { ...process.env, TETRAFI_RFQ_API_DOCS: source, TETRAFI_LEAK_TERMS: terms, TETRAFI_ENDPOINT_NAMES: namesFile, TETRAFI_FIRST_CODES: 'AUTH_REQUIRED', ...env },
      cwd: site,
    });
    assert.ifError(result.error);
    return { status: result.status, output: result.stdout + result.stderr };
  };
  return { run, site, source, page: path.join(site, 'reference/permissions.mdx'), endpoints: path.join(site, 'reference/endpoints.mdx'),
    errorCodes: path.join(site, 'reference/error-codes.mdx') };
}

const scopedSpec = () => ({
  openapi: '3.1.0',
  security: [{ api_key: ['quotes:read'] }],
  paths: {
    '/api/v1/quotes': { post: { summary: 'Request quotes', security: [
      { api_key: ['quotes:read', 'orders:write'] }, { bearer_auth: ['quotes:read', 'orders:write'] },
    ] } },
    '/api/v1/assets': { get: { summary: 'List assets' } },
    '/api/v1/me': { get: { summary: 'Inspect this key', security: [{ api_key: [] }, { bearer_auth: [] }] } },
    '/api/v1/session': { get: { summary: 'Read the session', security: [{ bearer_auth: ['profile:read'] }] } },
    '/api/v1/oauth/token': { post: { summary: 'Exchange credentials', security: [{}] } },
  },
  components: { securitySchemes: { api_key: { type: 'apiKey', in: 'header', name: 'X-API-Key',
    'x-tetrafi-scopes': {
      'quotes:read': { label: 'Read quotes', description: 'Read assets and prices.' },
      'orders:write': { label: 'Submit orders', description: 'Place orders.' },
    },
  } },
  schemas: {
    AssetKind: { type: 'string', enum: ['stablecoin', 'crypto'], 'x-extensible-enum': true },
    AssetEntry: { type: 'object', properties: { kind: { $ref: '#/components/schemas/AssetKind' } } },
  } },
});

// Catches lost scope-to-checkbox associations, inherited security, and false API-key access.
test('scopes and app labels generate a row for every integrator operation', () => {
  const { run, page } = fixture(scopedSpec());
  const synced = run();
  assert.equal(synced.status, 0, synced.output);
  const text = readFileSync(page, 'utf8');
  for (const row of [
    '| List assets<br />GET `/api/v1/assets` | `quotes:read` | Read quotes |',
    '| Get current credential<br />GET `/api/v1/me` | None | None |',
    '| Create access token<br />POST `/api/v1/oauth/token` | No API key required | Not applicable |',
    '| Request quotes<br />POST `/api/v1/quotes` | `quotes:read`<br />`orders:write` | Read quotes<br />Submit orders |',
    '| Get session<br />GET `/api/v1/session` | Session only | Not applicable |',
  ]) assert.ok(text.includes(row), `Missing row: ${row}`);
  assert.ok(text.indexOf('`/api/v1/assets`') < text.indexOf('`/api/v1/quotes`'));
  // Every published scope is listed with its label and one-line description.
  assert.ok(text.includes('| `quotes:read` | Read quotes | Read assets and prices. |'));
  assert.ok(text.includes('| `orders:write` | Submit orders | Place orders. |'));
  assert.equal(run('--check').status, 0);
});

// Catches a developer choosing an app type without knowing its calls, a call listed for the wrong type, and
// an internal note or an unpublished route of the API's table reaching the page.
test("an app's key gets its own list of calls, by app type", () => {
  const { run, page, source } = fixture(scopedSpec());
  const routes = path.join(source, 'integrator/integration-routes.json');
  const allow = [
    { method: 'GET', template: '/api/v1/me', cell: null, types: ['customers', 'members'], note: 'internal note' },
    { method: 'POST', template: '/api/v1/quotes', cell: { resource: 'customer_wallets', level: 'write' }, types: ['customers'] },
    { method: 'GET', template: '/api/v1/assets', cell: null, types: ['members'] },
    { method: 'GET', template: '/api/v1/unpublished', cell: null, types: ['customers'] },
  ];
  writeFileSync(routes, JSON.stringify({ allow, refusals: [{ template: '/api/v1/session', reason: 'internal reason' }] }));
  const synced = run();
  assert.equal(synced.status, 0, synced.output);
  const text = readFileSync(page, 'utf8');
  const customer = text.split('<Accordion title="Customer app">')[1].split('</Accordion>')[0];
  const member = text.split('<Accordion title="Member app">')[1].split('</Accordion>')[0];
  assert.ok(customer.includes('| Get current credential<br />GET `/api/v1/me` | Any app key |'));
  assert.ok(customer.includes('| Request quotes<br />POST `/api/v1/quotes` | `customerWallets` at write |'));
  assert.ok(!customer.includes('/api/v1/assets'));
  assert.ok(member.includes('/api/v1/assets') && !member.includes('/api/v1/quotes'));
  assert.doesNotMatch(text, /internal|unpublished/);
  writeFileSync(routes, JSON.stringify({ allow: [{ ...allow[0], types: ['partners'] }] }));
  assert.match(run().output, /APP_ROUTES_INVALID GET \/api\/v1\/me/);
});

// Catches a generated page that search cannot find: each carries a title, a description and keywords.
test('every generated reference page has title, description and keywords frontmatter', () => {
  const { run, site } = fixture(scopedSpec());
  const synced = run();
  assert.equal(synced.status, 0, synced.output);
  for (const file of ['compatibility.mdx', 'reference/permissions.mdx', 'reference/endpoints.mdx', 'reference/error-codes.mdx']) {
    const head = (readFileSync(path.join(site, file), 'utf8').match(/^---\n([\s\S]*?)\n---/) ?? [])[1] ?? '';
    for (const key of ['title', 'description', 'keywords']) assert.match(head, new RegExp(`^${key}: \\S`, 'm'), `${file} lacks ${key}`);
    assert.ok(JSON.parse(head.match(/^keywords: (.*)$/m)[1]).length > 0, `${file} has empty keywords`);
  }
});

// Catches a fabricated no-permission matrix when the source has not exported scopes yet.
test('no scopes anywhere generates only an unavailable placeholder and an informational line', () => {
  const { run, page } = fixture({ openapi: '3.1.0', paths: {
    '/api/v1/assets': { get: { summary: 'List assets', security: [{ api_key: [] }, { bearer_auth: [] }] } },
  } });
  const synced = run();
  assert.equal(synced.status, 0, synced.output);
  assert.match(synced.output, /^SCOPES_NOT_EXPORTED\b/m);
  const text = readFileSync(page, 'utf8');
  assert.match(text, /permission matrix is not yet available/i);
  assert.doesNotMatch(text, /GET `/);
  const checked = run('--check');
  assert.equal(checked.status, 0, checked.output);
  assert.match(checked.output, /0 drifted/);
});

// Catches a used scope being published as if its app permission were known.
test('a missing scope label stays visible, is reported, and fails check even without drift', () => {
  for (const labels of [undefined, { 'quotes:read': { label: 'Read quotes' } }, {
    'quotes:read': { label: 'Read quotes' }, 'orders:write': { label: ' ' },
  }]) {
    const spec = scopedSpec();
    spec.components.securitySchemes.api_key['x-tetrafi-scopes'] = labels;
    const { run, page } = fixture(spec);
    const synced = run();
    assert.equal(synced.status, 0, synced.output);
    assert.match(synced.output, /^SCOPE_LABEL_MISSING orders:write$/m);
    assert.match(readFileSync(page, 'utf8'), /`orders:write`.*SCOPE_LABEL_MISSING/);
    const checked = run('--check');
    assert.equal(checked.status, 1, checked.output);
    assert.match(checked.output, /^SCOPE_LABEL_MISSING orders:write$/m);
    assert.match(checked.output, /0 drifted/);
  }
});

// Catches the matrix being omitted from the generator's managed drift outputs.
test('check reports a hand-edited permissions page and regeneration repairs it', () => {
  const { run, page } = fixture(scopedSpec());
  assert.equal(run().status, 0);
  assert.equal(run('--check').status, 0);
  writeFileSync(page, 'Hand-edited permission matrix.\n');
  const checked = run('--check');
  assert.equal(checked.status, 1, checked.output);
  assert.match(checked.output, /^CONTRACT_DRIFT reference\/permissions.mdx$/m);
  assert.equal(run().status, 0);
  assert.equal(run('--check').status, 0);
});

// Catches an operation published under its spec summary, or with no name at all.
test('operations are named by their short name, and a missing name fails the sync', () => {
  const { run, page, endpoints } = fixture(scopedSpec());
  assert.equal(run().status, 0);
  assert.ok(readFileSync(page, 'utf8').includes('| Request quotes<br />POST `/api/v1/quotes` |'));
  assert.match(readFileSync(endpoints, 'utf8'), /^\| \[Request quotes\]\(\/api-reference\/quotes\/request-quotes\) \| POST `\/api\/v1\/quotes` \|/m);
  const spec = scopedSpec();
  spec.paths['/api/v1/orders/{orderId}'] = { get: { summary: 'Read an order', security: [{ api_key: ['quotes:read'] }] } };
  const unnamed = fixture(spec, Object.fromEntries(Object.entries(NAMES).filter(([key]) => key !== 'GET /api/v1/orders/{orderId}')));
  const failed = unnamed.run();
  assert.notEqual(failed.status, 0);
  assert.match(failed.output, /ENDPOINT_NAME_MISSING GET \/api\/v1\/orders\/\{orderId\}/);
});

// Catches description text Mintlify would drop as MDX: a bare {param}, <https://…> or <placeholder>.
test('a description with a bare brace or angle bracket fails the sync; backticked ones pass', () => {
  for (const text of ['Read it with GET /orders/{orderId}.', 'Guide: <https://example.com/guide>.', 'Send client_id=<UUID>.']) {
    const spec = scopedSpec();
    spec.paths['/api/v1/assets'].get.description = text;
    const failed = fixture(spec).run();
    assert.notEqual(failed.status, 0, text);
    assert.match(failed.output, /SPEC_DESCRIPTION_MDX_HAZARD 1 descriptions/);
  }
  const spec = scopedSpec();
  spec.paths['/api/v1/assets'].get.description = 'Read it with `GET /orders/{orderId}`; send `client_id=<UUID>`. Guide: [how it works](https://example.com/guide).';
  const synced = fixture(spec).run();
  assert.equal(synced.status, 0, synced.output);
});

// Catches codes leaving their product area, a lost docUrl anchor, a dropped status, and a code
// silently filed under a catch-all.
test('error codes get one page per product area, linked from the overview in the order an integration meets them', () => {
  const row = (code, status, extra = {}) => ({ code, status, meaning: `${code} meaning.`, remedy: 'Do this.', retryable: false, ...extra });
  const { run, site, errorCodes } = fixture(scopedSpec(), NAMES, [
    row('WEBHOOK_NOT_FOUND', [404]), row('QUOTE_EXPIRED', [410], { definitelyNotSent: true }), row('AUTH_REQUIRED', [401]),
    row('API_KEY_ORGANISATION_WALLET_SCOPE_REQUIRED', [403]), row('ORDER_NOT_FOUND', [404, 410]),
  ]);
  const synced = run();
  assert.equal(synced.status, 0, synced.output);
  const text = readFileSync(errorCodes, 'utf8');
  const area = (slug) => readFileSync(path.join(site, `reference/errors/${slug}.mdx`), 'utf8');
  // The overview is the group's Overview and lists every area page, in journey order, with its count; it holds no entry.
  assert.match(text, /^sidebarTitle: "Overview"$/m);
  const at = (name, slug) => text.indexOf(`| [${name}](/reference/errors/${slug}) | 1 |`);
  assert.ok(at('Requests, keys and access', 'requests-keys-and-access') > 0 && at('Requests, keys and access', 'requests-keys-and-access') < at('Quotes, prices and assets', 'quotes-prices-and-assets'));
  assert.ok(at('Quotes, prices and assets', 'quotes-prices-and-assets') < at('Orders', 'orders') && at('Orders', 'orders') < at('Wallets and custody', 'wallets-and-custody') && at('Wallets and custody', 'wallets-and-custody') < at('Webhooks', 'webhooks'));
  assert.ok(text.indexOf('| [Source reasons](/reference/source-reasons) |') > at('Webhooks', 'webhooks'));
  assert.ok(!text.includes('<span id=') && !text.includes('<Accordion'));
  // The longest prefix wins: API_KEY_ORGANISATION_WALLET is a wallet code, not an API-key code.
  assert.ok(area('wallets-and-custody').includes('<span id="API_KEY_ORGANISATION_WALLET_SCOPE_REQUIRED"'));
  assert.ok(!area('requests-keys-and-access').includes('API_KEY_ORGANISATION_WALLET_SCOPE_REQUIRED'));
  // The docUrl anchor stays on the row, clear of the sticky header, and the status keeps every value. Each
  // area page is a lookup page: one table per HTTP status with the same columns, no prose between tables.
  const orders = area('orders');
  assert.ok(orders.includes(`\n| <span id="ORDER_NOT_FOUND" style={{ scrollMarginTop: '10rem' }}></span><code style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>ORDER_<wbr />NOT_<wbr />FOUND</code><br />404, 410 | ORDER_NOT_FOUND meaning. **Do:** Do this. | Check | No |\n`));
  assert.ok(orders.includes('## 404 Not found\n\n| Code | What happened, what to do | Placed anything? | Retry? |\n'));
  assert.ok(area('quotes-prices-and-assets').includes('QUOTE_<wbr />EXPIRED</code><br />410 | QUOTE_EXPIRED meaning. **Do:** Do this. | No | No |'));
  // A row that shows its whole text has no toggle.
  assert.ok(!orders.includes('<Accordion'));
  assert.match(orders, /^title: "Orders error codes"$/m);
  assert.match(orders, /^sidebarTitle: "Orders"$/m);
  assert.match(orders, /\n\nThis page lists the 1 refusal code for orders by HTTP status, most used first\. /);
  assert.equal(run('--check').status, 0);
  // An area page no area produces any more (renamed or merged) fails the check until it is archived.
  writeFileSync(path.join(site, 'reference/errors/retired-area.mdx'), 'old\n');
  const stale = run('--check');
  assert.equal(stale.status, 1);
  assert.match(stale.output, /CONTRACT_DRIFT reference\/errors\/retired-area\.mdx/);
});

// Catches an old docUrl (/reference/error-codes#<CODE>) that no longer lands on its code.
test('error-anchor.js moves an old #<CODE> link to the code on its area page, and nothing else', () => {
  const row = (code, status) => ({ code, status, meaning: `${code} meaning.`, remedy: 'Do this.', retryable: false });
  const { run, site } = fixture(scopedSpec(), NAMES, [row('AUTH_REQUIRED', [401]), row('ORDER_NOT_FOUND', [404])]);
  assert.equal(run().status, 0);
  const script = readFileSync(path.join(site, 'error-anchor.js'), 'utf8');
  const visit = (pathname, hash) => {
    const moved = [];
    const listeners = [];
    const window = { location: { pathname, hash, replace: (to) => moved.push(to) }, history: { pushState: () => {} },
      addEventListener: (type) => listeners.push(type) };
    new Function('window', 'setTimeout', script)(window, (fn) => fn());
    return moved;
  };
  assert.deepEqual(visit('/reference/error-codes', '#ORDER_NOT_FOUND'), ['/reference/errors/orders#ORDER_NOT_FOUND']);
  assert.deepEqual(visit('/reference/error-codes/', '#AUTH_REQUIRED'), ['/reference/errors/requests-keys-and-access#AUTH_REQUIRED']);
  // An old section anchor opens its page; a site under a base path keeps it.
  assert.deepEqual(visit('/reference/error-codes', '#source-reasons'), ['/reference/source-reasons']);
  assert.deepEqual(visit('/docs/reference/error-codes', '#orders'), ['/docs/reference/errors/orders']);
  // Negative controls: another page, no hash, an overview heading and an unknown name stay where they are.
  assert.deepEqual(visit('/trade/orders', '#ORDER_NOT_FOUND'), []);
  assert.deepEqual(visit('/reference/error-codes', ''), []);
  assert.deepEqual(visit('/reference/error-codes', '#retry-safely'), []);
  assert.deepEqual(visit('/reference/error-codes', '#NOT_A_CODE'), []);
});

test('the first-codes table names its codes with their contract status and links each to its row', () => {
  const row = (code, status) => ({ code, status, meaning: `${code} meaning.`, remedy: 'Do this.', retryable: false });
  const codes = [row('AUTH_REQUIRED', [401]), row('RATE_LIMITED', [429]), row('ORDER_NOT_FOUND', [404])];
  const { run, errorCodes } = fixture(scopedSpec(), NAMES, codes, { env: { TETRAFI_FIRST_CODES: 'RATE_LIMITED,AUTH_REQUIRED' } });
  const synced = run();
  assert.equal(synced.status, 0, synced.output);
  const text = readFileSync(errorCodes, 'utf8');
  // The area table comes first; the first codes run to the end of the overview.
  assert.ok(text.indexOf('## Refusal codes') < text.indexOf('## Codes you will meet first'));
  const first = text.slice(text.indexOf('## Codes you will meet first'));
  assert.ok(text.indexOf('## Codes you will meet first') > 0);
  // In the listed order, with the contract's status, linking to the row's anchor; unlisted codes stay out. The table
  // has the area pages' columns.
  const name = (code) => `<code style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>${code.replace(/_/g, '_<wbr />')}</code>`;
  assert.ok(first.includes('| Code | What happened, what to do | Placed anything? | Retry? |'));
  assert.ok(first.indexOf(`| [${name('RATE_LIMITED')}](/reference/errors/requests-keys-and-access#RATE_LIMITED)<br />429 | Wait \`Retry-After\` seconds`) > 0);
  assert.ok(first.indexOf(`| [${name('RATE_LIMITED')}]`) < first.indexOf(`| [${name('AUTH_REQUIRED')}](/reference/errors/requests-keys-and-access#AUTH_REQUIRED)<br />401 | `));
  const firstTable = first.slice(0, first.indexOf('\n## ', 5));
  assert.ok(!firstTable.includes('ORDER_NOT_FOUND') && !firstTable.includes('<span'));
  // A listed code the contract does not publish refuses the page instead of dropping out of the table.
  const missing = fixture(scopedSpec(), NAMES, codes, { env: { TETRAFI_FIRST_CODES: 'AUTH_REQUIRED,QUOTE_EXPIRED' } }).run();
  assert.notEqual(missing.status, 0);
  assert.match(missing.output, /ERROR_CODE_FIRST_UNKNOWN QUOTE_EXPIRED/);
  // A code with no What to do line refuses too.
  const unnamed = fixture(scopedSpec(), NAMES, codes, { env: { TETRAFI_FIRST_CODES: 'ZEBRA_STRIPES_MISSING' } }).run();
  assert.match(unnamed.output, /ERROR_CODE_FIRST_UNNAMED ZEBRA_STRIPES_MISSING/);
});

test('--only writes and checks just the named output and leaves every other generated file alone', () => {
  const { run, site, errorCodes, page } = fixture(scopedSpec());
  assert.equal(run().status, 0);
  writeFileSync(page, 'hand edit\n');
  writeFileSync(errorCodes, 'hand edit\n');
  const synced = run('--only', 'reference/error-codes.mdx');
  assert.equal(synced.status, 0, synced.output);
  assert.match(synced.output, /sync-contract --only: wrote 1 files/);
  assert.notEqual(readFileSync(errorCodes, 'utf8'), 'hand edit\n');
  assert.equal(readFileSync(page, 'utf8'), 'hand edit\n');
  // --check --only judges only the named file: clean here although permissions.mdx drifted.
  const only = run('--check', '--only=./reference/error-codes.mdx');
  assert.equal(only.status, 0, only.output);
  assert.ok(!only.output.includes('permissions.mdx'));
  const whole = run('--check');
  assert.equal(whole.status, 1);
  assert.match(whole.output, /CONTRACT_DRIFT reference\/permissions\.mdx/);
  // A name that is not an output, or a missing value, refuses the run and writes nothing.
  writeFileSync(path.join(site, 'compatibility.mdx'), 'hand edit\n');
  const unknown = run('--only', 'reference/error-code.mdx');
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.output, /SYNC_ONLY_UNKNOWN_OUTPUT reference\/error-code\.mdx/);
  assert.match(run('--only').output, /SYNC_ONLY_VALUE_MISSING/);
  assert.equal(readFileSync(path.join(site, 'compatibility.mdx'), 'utf8'), 'hand edit\n');
});

test('compatibility keeps its intro rules table open and folds every section under its heading', () => {
  const { run, site, source } = fixture(scopedSpec());
  const detail = Array.from({ length: 45 }, (_, i) => `word${i}`).join(' ');
  writeFileSync(path.join(source, 'COMPATIBILITY.md'), [
    '# Policy', '', 'Lead sentence.', '', '| | |', '|---|---|', '| **Rule** | One line ([Versioning](#versioning)). |', '',
    '## Versioning', '', 'Versions are dated.', '', `- ${detail}`, '',
    '## What we promise', '', 'Changes are additive.', '', detail, '',
    '## Short', '', 'One line only.', '',
  ].join('\n'));
  const synced = run('--only', 'compatibility.mdx');
  assert.equal(synced.status, 0, synced.output);
  const text = readFileSync(path.join(site, 'compatibility.mdx'), 'utf8');
  // The rules table is never folded; each long section keeps heading and lead outside its accordion.
  assert.ok(text.indexOf('| **Rule** |') < text.indexOf('## Versioning') && !text.slice(0, text.indexOf('## Versioning')).includes('<Accordion'));
  assert.ok(text.includes('## Versioning\n\nVersions are dated.\n\n<Accordion title="More on versioning">'));
  assert.ok(text.includes('## What we promise\n\nChanges are additive.\n\n<Accordion title="More on what we promise">'));
  // A section with nothing to fold stays as it is.
  assert.ok(text.includes('## Short\n\nOne line only.') && (text.match(/<Accordion /g) ?? []).length === 2);
});

test('a code no area claims refuses the page', () => {
  const { run } = fixture(scopedSpec(), NAMES, [
    { code: 'ZEBRA_STRIPES_MISSING', status: [400], meaning: 'Unmapped.', remedy: 'Map it.', retryable: false },
  ]);
  const failed = run();
  assert.notEqual(failed.status, 0);
  assert.match(failed.output, /ERROR_CODE_AREA_UNMAPPED ZEBRA_STRIPES_MISSING/);
});

test('a lower-case read value in codes refuses the page; in readValues it gets its own section', () => {
  const stale = { code: 'stale', status: [], meaning: 'The balance answer was out of date.', remedy: 'Read again.', retryable: true };
  const misfiled = fixture(scopedSpec(), NAMES, [...AUTH_CODES, stale]).run();
  assert.notEqual(misfiled.status, 0);
  assert.match(misfiled.output, /ERROR_CODE_READ_VALUE_IN_CODES stale/);
  const { run, site } = fixture(scopedSpec(), NAMES, AUTH_CODES, { readValues: [stale] });
  assert.equal(run().status, 0);
  // Read values get their own page, linked from the overview after the source reasons.
  assert.match(readFileSync(path.join(site, 'reference/read-values.mdx'), 'utf8'), /^\| <span id="stale"[^\n]* \| The balance answer was out of date\. \*\*Do:\*\* Read again\. \| Yes, see \*\*Do\*\* \|$/m);
  const overview = readFileSync(path.join(site, 'reference/error-codes.mdx'), 'utf8');
  assert.ok(overview.indexOf('| [Read values](/reference/read-values) | 1 |') > overview.indexOf('| [Source reasons](/reference/source-reasons) |'));
  // Without read values there is no page and no row.
  const none = fixture(scopedSpec());
  assert.equal(none.run().status, 0);
  assert.ok(!existsSync(path.join(none.site, 'reference/read-values.mdx')));
});

// Catches an endpoint page that loses what the call needs, whether a retry is safe or whether it pages.
// Fixture mode links no guide (endpointGuide is null), so the row ends at the last spec fact.
test('each endpoint page opens with one fact row read from the spec', () => {
  const spec = scopedSpec();
  spec.paths['/api/v1/quotes'].post.parameters = [{ in: 'header', name: 'Idempotency-Key', schema: { type: 'string' } }];
  spec.paths['/api/v1/assets'].get.parameters = [{ in: 'query', name: 'cursor', schema: { type: 'string' } }];
  const { run, site } = fixture(spec);
  const synced = run();
  assert.equal(synced.status, 0, synced.output);
  const stub = (slug) => readFileSync(path.join(site, `api-reference/quotes/${slug}.mdx`), 'utf8');
  assert.match(stub('request-quotes'), /^\*\*Needs\*\* Read quotes and Submit orders · \*\*Retry-safe\*\* with `Idempotency-Key`$/m);
  assert.match(stub('list-assets'), /^\*\*Needs\*\* Read quotes · \*\*Paged\*\* by `cursor`$/m);
  assert.match(stub('get-current-credential'), /^\*\*Needs\*\* any valid API key or token$/m);
  assert.match(stub('create-access-token'), /^\*\*Needs\*\* your service account's client id and secret$/m);
  assert.match(stub('get-session'), /^\*\*Needs\*\* a signed-in member$/m);
  for (const slug of ['request-quotes', 'list-assets']) {
    assert.ok(!/Guide|Step \d|Walkthrough/.test(stub(slug)), `${slug} carries a guide link or breadcrumb in fixture mode`);
  }
});

// Catches a fixture tab that nests a group in a group, or that a second run cannot find to replace.
test('the reference tab is one flat group per spec tag, replaced in place on every run', () => {
  const spec = scopedSpec();
  spec.paths['/api/v1/orders/{orderId}'] = { get: { summary: 'Read an order', tags: ['orders'], security: [{ api_key: ['quotes:read'] }] } };
  const { run, site } = fixture(spec);
  assert.equal(run().status, 0);
  const groups = () => JSON.parse(readFileSync(path.join(site, 'docs.json'), 'utf8')).navigation.tabs[0].groups;
  assert.deepEqual(groups(), [
    { group: 'Quotes', pages: ['api-reference/quotes/request-quotes', 'api-reference/quotes/list-assets', 'api-reference/quotes/get-current-credential', 'api-reference/quotes/get-session', 'api-reference/quotes/create-access-token'] },
    { group: 'Orders', pages: ['api-reference/orders/get-order'] },
  ]);
  const again = run();
  assert.equal(again.status, 0, again.output);
  assert.equal(groups().length, 2);
  assert.equal(run('--check').status, 0);
});

// Catches the declaration's own rules (placement, verb order) going unchecked once fixtures bypass them.
test('the declaration places every operation once and orders each resource by verb', () => {
  const ops = [{ method: 'GET', route: '/a' }, { method: 'POST', route: '/a' }, { method: 'GET', route: '/a/{id}/items' }];
  const declare = (resourceOps) => [{ section: 'S', items: [{ resource: 'A', ops: resourceOps }] }];
  const good = [['POST /a', 'Create thing'], ['GET /a', 'List things'], ['GET /a/{id}/items', 'List thing items', { sub: true }]];
  assert.doesNotThrow(() => checkReference(declare(good), ops));
  assert.throws(() => checkReference(declare([good[1], good[0], good[2]]), ops), /ENDPOINT_ORDER A: put "Create thing" before "List things"/);
  // A sub-collection read goes after the resource's own operations, even after its actions.
  assert.throws(() => checkReference(declare([good[0], good[2], good[1]]), ops), /ENDPOINT_ORDER A: put "List things" before "List thing items"/);
  assert.throws(() => checkReference(declare(good.slice(0, 2)), ops), /ENDPOINT_NAME_MISSING GET \/a\/\{id\}\/items/);
  assert.throws(() => checkReference(declare([...good, ['DELETE /a', 'Delete thing']]), ops), /ENDPOINT_NAME_STALE DELETE \/a/);
  assert.throws(() => checkReference(declare([good[0], ['GET /a', 'the things']]), ops.slice(0, 2)), /ENDPOINT_NAME_FORM the things/);
  assert.throws(() => checkReference([...declare(good), { section: 'T', items: [{ resource: 'B', ops: [['GET /a', 'List other things']] }] }], ops), /ENDPOINT_PLACED_TWICE GET \/a/);
});

// Catches a lone page beside the collapsible resource groups: the section's overview goes in `overview`,
// a hand page in a resource; a section of hand pages only is fine.
test('a section with resource groups holds no other top-level page', () => {
  const ops = [{ method: 'GET', route: '/a' }];
  const resource = { resource: 'A', ops: [['GET /a', 'List things']] };
  assert.doesNotThrow(() => checkReference([{ section: 'S', overview: 'intro', items: [resource] }, { section: 'C', items: ['notes', 'history'] }], ops));
  assert.doesNotThrow(() => checkReference([{ section: 'S', items: [{ resource: 'Basics', ops: [], pages: ['rules'] }, resource] }], ops));
  assert.throws(() => checkReference([{ section: 'S', items: ['rules', resource] }], ops), /REFERENCE_LONE_PAGE S: rules/);
});

// Catches a Guides sidebar that stops skimming: a lone page between groups, a page with no sidebar name,
// or a sentence where a short noun belongs.
test('the Guides tab holds groups with at most a leading overview, each page named in three words', () => {
  const page = (title) => `---\ntitle: "Place it"\n${title ? `sidebarTitle: "${title}"\n` : ''}---\n\nBody.\n`;
  const files = { 'intro.mdx': page('Trade flow'), 'gtd.mdx': page('Good till date (GTD)'), 'cancel.mdx': page('Cancel or adjust'),
    'bare.mdx': page(null), 'long.mdx': page('Sweep or take the best venue') };
  const { run, site } = fixture(scopedSpec(), NAMES, AUTH_CODES, { files });
  const withGuides = (pages) => {
    const doc = JSON.parse(readFileSync(path.join(site, 'docs.json'), 'utf8'));
    doc.navigation.tabs = [doc.navigation.tabs.find((t) => t.tab === 'API reference'), { tab: 'Guides', groups: [{ group: 'Concepts', pages }] }];
    writeFileSync(path.join(site, 'docs.json'), JSON.stringify(doc));
  };
  const orders = { group: 'Orders', pages: ['gtd', 'cancel'] };
  withGuides(['intro', orders]);
  const ok = run();
  assert.equal(ok.status, 0, ok.output);
  withGuides([orders, 'intro']);
  assert.match(run().output, /GUIDES_LONE_PAGE Concepts: intro/);
  withGuides(['intro', orders, 'gtd']);
  assert.match(run().output, /GUIDES_LONE_PAGE Concepts: intro, gtd/);
  withGuides(['intro', { group: 'Orders', pages: ['bare'] }]);
  assert.match(run().output, /GUIDES_SIDEBAR_TITLE_MISSING bare/);
  withGuides([{ group: 'Orders', pages: ['long'] }]);
  assert.match(run().output, /GUIDES_SIDEBAR_TITLE_LONG long: "Sweep or take the best venue"/);
});

// Catches an endpoint page whose errors drift from the spec and the catalogue: a code the operation never
// names, a cross-reference to another status, an uncatalogued token, or an unescaped remedy.
test('an endpoint page lists the catalogued codes its error responses name, by status then code', () => {
  const row = (code, status, remedy = `Fix ${code}.`) => ({ code, status, meaning: `${code} meaning.`, remedy, retryable: false });
  const codes = [...AUTH_CODES, row('QUOTE_EXPIRED', [410]), row('QUOTE_NOT_FOUND', [404]), row('INVALID_REQUEST', [400]),
    row('ASSET_UNKNOWN', [400], 'Use a | listed {asset}.'), row('RATE_LIMITED', [429])];
  const spec = scopedSpec();
  spec.paths['/api/v1/quotes'].post.responses = {
    200: { description: 'QUOTE_NOT_FOUND in a 2xx is never an error.' },
    410: { description: 'QUOTE_EXPIRED: the quote lapsed.' },
    400: { description: 'INVALID_REQUEST, or ASSET_UNKNOWN; NOT_A_CATALOGUED_CODE stays out. INVALID_REQUEST again. An unknown id answers 404 QUOTE_NOT_FOUND.' },
    404: { description: 'Not found. An expired quote answers 410 QUOTE_EXPIRED instead; QUOTE_EXPIRED is never a 404.' },
    // A response's example error counts under that response's status.
    429: { description: 'Too many requests.', content: { 'application/json': { example: { error: 'RATE_LIMITED' } } } },
  };
  spec.paths['/api/v1/assets'].get.responses = { 400: { description: 'The request could not be read.' }, 500: { description: 'Internal error' } };
  const { run, site } = fixture(spec, NAMES, codes);
  const synced = run();
  assert.equal(synced.status, 0, synced.output);
  const quotes = readFileSync(path.join(site, 'api-reference/quotes/request-quotes.mdx'), 'utf8');
  // Each code links its entry on its area's page, which carries the code as an anchor.
  const hrefOf = (code) => {
    const href = (quotes.match(new RegExp(`\\]\\((/reference/errors/[a-z-]+)#${code}\\)`)) ?? [])[1];
    assert.ok(href && readFileSync(path.join(site, `${href.slice(1)}.mdx`), 'utf8').includes(`<span id="${code}"`), `${code} links no entry`);
    return `${href}#${code}`;
  };
  const entry = (code, remedy) => `- [<code style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>${code.replace(/_/g, '_<wbr />')}</code>](${hrefOf(code)})<br />${remedy}`;
  assert.ok(quotes.endsWith([
    '**Needs** Read quotes and Submit orders', '',
    '<Accordion title="Errors (5)">', '',
    '**400**', '',
    entry('ASSET_UNKNOWN', 'Use a &#124; listed &#123;asset&#125;.'),
    entry('INVALID_REQUEST', 'Fix INVALID_REQUEST.'), '',
    '**404**', '', entry('QUOTE_NOT_FOUND', 'Fix QUOTE_NOT_FOUND.'), '',
    '**410**', '', entry('QUOTE_EXPIRED', 'Fix QUOTE_EXPIRED.'), '',
    '**429**', '', entry('RATE_LIMITED', 'Fix RATE_LIMITED.'), '',
    '</Accordion>', '',
  ].join('\n')), quotes);
  // An operation that names no catalogued code gets no accordion.
  assert.ok(!readFileSync(path.join(site, 'api-reference/quotes/list-assets.mdx'), 'utf8').includes('<Accordion'));
  // With notes, the errors follow them.
  const withNotes = fixture(spec, NAMES, codes, { files: { 'snippets/endpoints/quotes/request-quotes.mdx': 'A rule.\n' } });
  assert.equal(withNotes.run().status, 0);
  const noted = readFileSync(path.join(withNotes.site, 'api-reference/quotes/request-quotes.mdx'), 'utf8');
  assert.ok(noted.indexOf('<Notes />') > 0 && noted.indexOf('<Notes />') < noted.indexOf('<Accordion title="Errors (5)">'));
  assert.equal(run('--check').status, 0);
});

test('a snippet is imported into its stub; a stub without one still renders', () => {
  const files = { 'snippets/endpoints/quotes/request-quotes.mdx': '| | |\n| --- | --- |\n| **Once** | A rule. |\n' };
  const { run, page } = fixture(scopedSpec(), NAMES, AUTH_CODES, { files });
  assert.equal(run().status, 0);
  const site = path.dirname(path.dirname(page));
  const quotes = readFileSync(path.join(site, 'api-reference/quotes/request-quotes.mdx'), 'utf8');
  assert.match(quotes, /^import Notes from '\/snippets\/endpoints\/quotes\/request-quotes\.mdx'$/m);
  assert.match(quotes, /^<Notes \/>$/m);
  const assets = readFileSync(path.join(site, 'api-reference/quotes/list-assets.mdx'), 'utf8');
  assert.ok(!assets.includes('import Notes') && !assets.includes('<Notes'));
});

// A kind-tagged request body split into one page per kind (endpoint-names.mjs ORDER_KINDS).
const SPLIT = { by: 'kind', schema: 'OrderRequestBody', noun: 'order type', kinds: [
  { kind: 'market', name: 'Market', title: 'Place a market order', guide: '/trade/market-orders' },
  { kind: 'takeProfit', name: 'Take profit', title: 'Place a take-profit order' },
] };
const splitSpec = (extraKind = false) => ({
  openapi: '3.1.0',
  security: [{ api_key: ['orders:write'] }],
  paths: { '/api/v1/orders': { post: {
    summary: 'Place an order', description: 'Places an order.', tags: ['orders'],
    parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } }],
    requestBody: { required: true, description: 'Every kind, at length.', content: { 'application/json': {
      schema: { $ref: '#/components/schemas/OrderRequestBody' },
      example: { kind: 'takeProfit', trigger: { price: '1.01' } },
    } } },
    responses: { 200: { description: 'The order.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } } },
  } } },
  components: {
    securitySchemes: { api_key: { type: 'apiKey', in: 'header', name: 'X-API-Key', 'x-tetrafi-scopes': { 'orders:write': { label: 'Write orders' } } } },
    schemas: {
      OrderRequestBody: {
        oneOf: [{ $ref: '#/components/schemas/OrderRequestBodyMarket' }, { $ref: '#/components/schemas/OrderRequestBodyTakeProfit' },
          ...(extraKind ? [{ $ref: '#/components/schemas/OrderRequestBodyIceberg' }] : [])],
        discriminator: { propertyName: 'kind', mapping: {
          market: '#/components/schemas/OrderRequestBodyMarket', takeProfit: '#/components/schemas/OrderRequestBodyTakeProfit',
          ...(extraKind ? { iceberg: '#/components/schemas/OrderRequestBodyIceberg' } : {}),
        } },
      },
      OrderRequestBodyMarket: { type: 'object', description: 'Trade now at the best price.', example: { kind: 'market', marketQuoteId: 'mq_1' },
        properties: { kind: { type: 'string', enum: ['market'] }, marketQuoteId: { $ref: '#/components/schemas/MarketQuoteId' } } },
      OrderRequestBodyTakeProfit: { type: 'object', description: 'Sell when the price rises to | your trigger.',
        properties: { kind: { type: 'string', enum: ['takeProfit'] }, trigger: { $ref: '#/components/schemas/Trigger' } } },
      OrderRequestBodyIceberg: { type: 'object', properties: { kind: { type: 'string', enum: ['iceberg'] } } },
      MarketQuoteId: { type: 'string' },
      Trigger: { type: 'object', properties: { price: { type: 'string' } } },
      Order: { type: 'object', properties: { id: { type: 'string' } } },
      Unrelated: { type: 'string' },
    },
  },
});
const splitNames = (split = SPLIT) => ({ 'POST /api/v1/orders': { name: 'Place order', split } });
const SPLIT_FILES = { 'trade/market-orders.mdx': '---\ntitle: "Place a market order"\n---\n' };

// Catches a choice page that shows every kind's fields, an example invented for a kind the spec gives none,
// a component the page does not reach, and a nav that loses the group.
test('a split operation gets an overview and one page and one pruned spec per kind', () => {
  const files = { ...SPLIT_FILES, 'snippets/endpoints/orders/place-order.mdx': '| | |\n| --- | --- |\n| **Once** | A rule. |\n' };
  const { run, site } = fixture(splitSpec(), splitNames(), AUTH_CODES, { files });
  const synced = run();
  assert.equal(synced.status, 0, synced.output);
  const overview = readFileSync(path.join(site, 'api-reference/orders/place-order.mdx'), 'utf8');
  assert.doesNotMatch(overview, /^openapi:/m, 'the overview is not an OpenAPI page');
  assert.match(overview, /^sidebarTitle: "Overview"$/m);
  assert.match(overview, /^\{\/\* operation: POST \/api\/v1\/orders \*\/\}$/m);
  assert.ok(overview.includes('**`POST /api/v1/orders`** · Places an order.'));
  assert.ok(overview.includes('| Order type | What it does |\n| :--- | :--- |'));
  assert.ok(overview.includes('| [Market](/api-reference/orders/place-market)<br />[Guide](/trade/market-orders) | Trade now at the best price. |'));
  assert.ok(overview.includes('| [Take profit](/api-reference/orders/place-take-profit) | Sell when the price rises to \\| your trigger. |'));
  assert.match(overview, /^## What every order type shares$/m);
  assert.ok(overview.indexOf('{/* /split-table */}') < overview.indexOf('<Notes />'));
  const market = readFileSync(path.join(site, 'api-reference/orders/place-market.mdx'), 'utf8');
  assert.match(market, /^title: "Place a market order"$/m);
  assert.match(market, /^sidebarTitle: "Market"$/m);
  assert.match(market, /^openapi: "api-reference\/place-order\/market\.json POST \/api\/v1\/orders"$/m);
  assert.ok(market.includes('**Guide** [Place a market order](/trade/market-orders) · **Every order type** [Place order](/api-reference/orders/place-order)'));
  const spec = JSON.parse(readFileSync(path.join(site, 'api-reference/place-order/market.json'), 'utf8'));
  const op = spec.paths['/api/v1/orders'].post;
  assert.deepEqual(Object.keys(spec.paths), ['/api/v1/orders']);
  assert.equal(op.description, 'Trade now at the best price.');
  assert.deepEqual(op.requestBody, { required: true, content: { 'application/json': {
    schema: { $ref: '#/components/schemas/OrderRequestBodyMarket' }, example: { kind: 'market', marketQuoteId: 'mq_1' } } } });
  assert.deepEqual(Object.keys(spec.components.schemas).sort(), ['MarketQuoteId', 'Order', 'OrderRequestBodyMarket']);
  assert.deepEqual(op.responses, splitSpec().paths['/api/v1/orders'].post.responses);
  assert.deepEqual(spec.security, [{ api_key: ['orders:write'] }]);
  assert.ok(spec.components.securitySchemes.api_key);
  // The body's own example is a take-profit, so that kind takes it; the market kind keeps its schema example.
  const takeProfit = JSON.parse(readFileSync(path.join(site, 'api-reference/place-order/take-profit.json'), 'utf8'));
  assert.deepEqual(takeProfit.paths['/api/v1/orders'].post.requestBody.content['application/json'].example, { kind: 'takeProfit', trigger: { price: '1.01' } });
  // The nav nests the kinds under the operation, overview first.
  const nav = JSON.stringify(JSON.parse(readFileSync(path.join(site, 'docs.json'), 'utf8')).navigation);
  assert.ok(nav.includes('{"group":"Place order","pages":["api-reference/orders/place-order","api-reference/orders/place-market","api-reference/orders/place-take-profit"]}'), nav);
  assert.equal(run('--check').status, 0);
});

// Catches an invented example: a kind whose schema and body name none is reported, and its spec carries none.
test('a kind with no example in the spec is reported and gets none', () => {
  const spec = splitSpec();
  delete spec.paths['/api/v1/orders'].post.requestBody.content['application/json'].example;
  const { run, site } = fixture(spec, splitNames(), AUTH_CODES, { files: SPLIT_FILES });
  const synced = run();
  assert.equal(synced.status, 0, synced.output);
  assert.match(synced.output, /^SPLIT_EXAMPLE_MISSING POST \/api\/v1\/orders kind takeProfit\b/m);
  assert.doesNotMatch(synced.output, /SPLIT_EXAMPLE_MISSING POST \/api\/v1\/orders kind market\b/);
  const takeProfit = JSON.parse(readFileSync(path.join(site, 'api-reference/place-order/take-profit.json'), 'utf8'));
  assert.equal(takeProfit.paths['/api/v1/orders'].post.requestBody.content['application/json'].example, undefined);
});

// Catches a new kind that silently vanishes from the reference, and a declared kind the spec dropped.
test('a kind the spec has and the declaration lacks fails the sync; so does a declared kind the spec dropped', () => {
  const undeclared = fixture(splitSpec(true), splitNames(), AUTH_CODES, { files: SPLIT_FILES }).run();
  assert.notEqual(undeclared.status, 0);
  assert.match(undeclared.output, /ENDPOINT_SPLIT_UNDECLARED POST \/api\/v1\/orders kind iceberg/);
  const stale = fixture(splitSpec(), splitNames({ ...SPLIT, kinds: [...SPLIT.kinds, { kind: 'twap', name: 'TWAP', title: 'Place a TWAP order' }] })).run();
  assert.notEqual(stale.status, 0);
  assert.match(stale.output, /ENDPOINT_SPLIT_STALE POST \/api\/v1\/orders kind twap/);
  const wrongSchema = fixture(splitSpec(), splitNames({ ...SPLIT, schema: 'OrderBody' })).run();
  assert.notEqual(wrongSchema.status, 0);
  assert.match(wrongSchema.output, /ENDPOINT_SPLIT_SCHEMA_MISMATCH POST \/api\/v1\/orders/);
});

// Catches a kind page or spec left behind when its kind leaves the declaration and the spec.
test('a split page or spec no current kind produces is stale on --check', () => {
  const { run, site } = fixture(splitSpec(), splitNames(), AUTH_CODES, { files: SPLIT_FILES });
  assert.equal(run().status, 0);
  writeFileSync(path.join(site, 'api-reference/place-order/iceberg.json'), '{}\n');
  writeFileSync(path.join(site, 'api-reference/orders/place-iceberg.mdx'), '---\ntitle: "Old"\n---\n');
  const checked = run('--check');
  assert.equal(checked.status, 1);
  assert.match(checked.output, /^CONTRACT_DRIFT api-reference\/place-order\/iceberg\.json \(no current operation/m);
  assert.match(checked.output, /^CONTRACT_DRIFT api-reference\/orders\/place-iceberg\.mdx \(no current operation/m);
});

// Catches a declaration that names one kind twice or leaves out what a page needs.
test('the declaration refuses a split with a repeated or incomplete kind', () => {
  const ops = [{ method: 'POST', route: '/api/v1/orders' }];
  const declare = (split) => [{ section: 'Trading', items: [{ resource: 'Orders', ops: [['POST /api/v1/orders', 'Place order', { split }]] }] }];
  assert.doesNotThrow(() => checkReference(declare(SPLIT), ops));
  assert.throws(() => checkReference(declare({ ...SPLIT, kinds: [...SPLIT.kinds, { kind: 'market', name: 'Again', title: 'Again' }] }), ops), /ENDPOINT_SPLIT_DUPLICATE POST \/api\/v1\/orders kind market/);
  assert.throws(() => checkReference(declare({ ...SPLIT, kinds: [{ kind: 'market', name: 'Market' }] }), ops), /ENDPOINT_SPLIT_INVALID POST \/api\/v1\/orders an entry lacks title/);
});

// Catches a hand table drifting from the spec: the error page's body fields come from ApiError and ApiErrorDetails,
// a description on an allOf branch counts, and a field the spec leaves undescribed refuses the page.
test('the error body table renders each ApiError field and details key from the spec, and refuses an undescribed one', () => {
  const spec = scopedSpec();
  spec.components.schemas = { ...spec.components.schemas,
    ApiError: { type: 'object', required: ['error', 'message', 'retryable', 'docUrl', 'timestamp'], properties: {
      error: { type: 'string', description: 'The machine-readable code.' }, message: { type: 'string', description: 'For people.' },
      retryable: { type: 'boolean', description: 'Whether it may succeed later.' }, docUrl: { type: 'string', description: 'Its entry.' },
      requestId: { type: ['string', 'null'], description: 'The X-Request-Id\nvalue.' }, timestamp: { type: 'string', description: 'RFC 3339 UTC.' },
      next: { allOf: [{ $ref: '#/components/schemas/X', description: 'The way forward.' }] }, details: { allOf: [{ description: 'Per code.' }] } } },
    ApiErrorDetails: { type: 'object', description: 'Keys may grow.\n\nMore.', properties: Object.fromEntries(['field', 'value', 'reason', 'retryAfter', 'remediation', 'legId', 'stepId', 'venueId']
      .map((name) => [name, { oneOf: [{ type: 'null' }, { type: 'string', description: `The ${name}.\n\nTokens: a, b.` }] }])) } };
  const { run, errorCodes } = fixture(spec);
  const synced = run();
  assert.equal(synced.status, 0, synced.output);
  const text = readFileSync(errorCodes, 'utf8');
  assert.ok(text.includes('| `requestId` | The X-Request-Id value. Optional. |'), text.slice(0, 1500));
  assert.ok(text.includes('| `next` | The way forward. Optional. |'));
  assert.ok(text.includes('| `details.legId` | The legId. |') && !text.includes('Tokens: a, b.'));
  delete spec.components.schemas.ApiError.properties.timestamp.description;
  const refused = fixture(spec).run();
  assert.notEqual(refused.status, 0);
  assert.match(refused.output, /ERROR_BODY_FIELD_UNDESCRIBED timestamp/);
});
