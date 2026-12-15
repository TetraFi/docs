// Run with node scripts/field-coverage.test.mjs (not node --test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { main, jqReads, pageReads, sampleReads, responseSchemas, tsReads } from './field-coverage.mjs';

function fixture(sample, schema = { type: 'object', properties: { dispatch: { type: 'object', properties: { venueOrderId: { type: 'string' } } } } }) {
  const root = mkdtempSync(path.join(tmpdir(), 'field-coverage-'));
  for (const dir of ['samples/http', 'contract/integrator']) mkdirSync(path.join(root, dir), { recursive: true });
  writeFileSync(path.join(root, 'docs.json'), JSON.stringify({ navigation: { pages: ['response'] } }));
  writeFileSync(path.join(root, 'response.mdx'), '# Example\n');
  writeFileSync(path.join(root, 'samples/http/example.sh'), sample);
  const spec = { paths: { '/orders': { get: { responses: { 200: { content: { 'application/json': { schema } } } } } } } };
  writeFileSync(path.join(root, 'contract/integrator/openapi.json'), JSON.stringify(spec));
  return { root, env: { TETRAFI_RFQ_API_DOCS: path.join(root, 'contract') } };
}

test('a sample reading an undocumented dispatch field fails', () => {
  const input = fixture(`response=$(tetrafi GET /orders)\njq '.dispatch.inputSpent' <<<"$response"\n`);
  const output = [];
  assert.equal(main({ ...input, log: (line) => output.push(line) }), 1);
  assert.ok(output.some((line) => /FIELD_UNDOCUMENTED samples\/http\/example.sh:2 \.dispatch\.inputSpent/.test(line)), output.join('\n'));
});

test('a documented sample field passes', () => {
  const input = fixture(`response=$(tetrafi GET /orders)\njq '.dispatch.venueOrderId' <<<"$response"\n`);
  const output = [];
  assert.equal(main({ ...input, log: (line) => output.push(line) }), 0, output.join('\n'));
});

test('a missing spec fails closed', () => {
  const input = fixture(''); const output = [];
  assert.equal(main({ ...input, env: { TETRAFI_RFQ_API_DOCS: path.join(input.root, 'missing') }, log: (line) => output.push(line) }), 1);
  assert.match(output[0], /^FIELD_SPEC_MISSING /);
});

test('jq follows arrays, pipes, select, aliases, interpolation and shorthand keys', () => {
  const fields = jqReads('.quotes[] | select(.next.kind == "order") | {id, venue: .legs[0].venue.id, amount: "\\(.pay.amount)"}').map((read) => read.parts.join('.'));
  for (const field of ['quotes.[]', 'quotes.[].next.kind', 'quotes.[].id', 'quotes.[].legs.[].venue.id', 'quotes.[].pay.amount']) assert.ok(fields.includes(field), `${field}: ${fields}`);
  const aliases = jqReads('.quotes[] as $q | $q.bindingOptions[] | .candidates[] | {id: $q.id, label}').map((read) => read.parts.join('.'));
  assert.ok(aliases.includes('quotes.[].id'));
  assert.ok(aliases.includes('quotes.[].bindingOptions.[].candidates.[].label'));
  // The stage after `E as $v` reads E's input, not E's result.
  const bound = jqReads('.items[] | .displayName as $account | .connections[]? | [.connectionId, $account]').map((read) => read.parts.join('.'));
  assert.ok(bound.includes('items.[].connections.[].connectionId'), `${bound}`);
  assert.ok(!bound.some((field) => field.startsWith('items.[].displayName.connections')), `${bound}`);
});

test('request builders and reads of local output are not API readers', () => {
  const fields = sampleReads(`request=$(jq -n '{madeUp: "request"}')\nsummary=$(jq -n '{madeUp: "local"}')\njq '.madeUp' <<<"$summary"\njq '.dispatch.venueOrderId' <<<"$response"`).map((read) => read.parts.join('.'));
  assert.deepEqual(fields, ['dispatch.venueOrderId']);
});

test('response JSON includes every nested key but not requests or script projections', () => {
  const page = '## Response\n```json\n{"dispatch":{"venueOrderId":"x","missing":"x"}}\n```\n## Request\n```json Request\n{"notAResponse":true}\n```\n```json Output\n{"localProjection":true}\n```';
  assert.deepEqual(pageReads(page).map((read) => read.parts.join('.')), ['dispatch', 'dispatch.venueOrderId', 'dispatch.missing']);
});

test('an unlabelled block is a response even in a section that says send or summary', () => {
  const page = '## Specific venues\nSend this id:\n\n```json\n{"venue":{"id":"x","madeUp":1}}\n```\n\nThe script\'s last line is a summary:\n\n```json\n{"localOnly":true}\n```';
  assert.deepEqual(pageReads(page).map((read) => read.parts.join('.')), ['venue', 'venue.id', 'venue.madeUp', 'localOnly']);
});

test('resolution follows response refs, composition and explicit maps, not unused schemas', () => {
  const spec = { paths: { '/x': { get: { responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Response' } } } } } } } }, components: { schemas: {
    Response: { allOf: [{ properties: { id: { type: 'string' } } }, { oneOf: [{ properties: { map: { additionalProperties: { anyOf: [{ properties: { amount: { type: 'string' } } }] } } } }] }] },
    Unused: { properties: { undocumented: { type: 'string' } } },
  } } };
  const documented = responseSchemas(spec);
  assert.equal(documented(['id']), true);
  assert.equal(documented(['map', 'anyKey', 'amount']), true);
  assert.equal(documented(['map', 'anyKey', 'missing']), false);
  assert.equal(documented(['undocumented']), false);
});

// Catches a response alias (`{$ref, description}`, valid beside $ref in OpenAPI 3.1) hiding its target's fields.
test('resolution follows a chain of refs and fails closed on a ref cycle', () => {
  const spec = { paths: { '/q': { post: { responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Body' } } } } } } } }, components: { schemas: {
    Body: { $ref: '#/components/schemas/Set', description: 'The quote set.' },
    Set: { properties: { quotes: { items: { properties: { id: { type: 'string' } } } } } },
  } } };
  const documented = responseSchemas(spec);
  assert.equal(documented(['quotes', '[]', 'id']), true);
  assert.equal(documented(['quotes', '[]', 'id'], 'POST /q'), true);
  assert.equal(documented(['quotes', '[]', 'missing'], 'POST /q'), false);
  assert.throws(() => responseSchemas({ paths: { '/c': { get: { responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/A' } } } } } } } },
    components: { schemas: { A: { $ref: '#/components/schemas/B' }, B: { $ref: '#/components/schemas/A' } } } }), /reference cycle/);
});

test('an open detail map cannot document arbitrary fields elsewhere', () => {
  const spec = { paths: { '/x': { get: { responses: { 200: { content: { 'application/json': { schema: {
    oneOf: [{ properties: { dispatch: { properties: { venueOrderId: { type: 'string' } } } } },
      { properties: { details: { properties: { reason: { type: 'string' } }, additionalProperties: {} } } }],
  } } } } } } } } };
  const documented = responseSchemas(spec);
  assert.equal(documented(['details', 'codeSpecific', 'nested']), true);
  assert.equal(documented(['dispatch', 'inputSpent']), false);
  assert.equal(documented(['totallyUndocumented']), false);
});

test('real shell comments, capture results and local builders preserve reader coverage', () => {
  const sample = `# This account's response stays a response.\nresponse=$(tetrafi GET /orders)\nrequest=$(jq -n '{madeUp: true}')\njq 'select(.error == "LIMITED") | .details.retryAfter | capture("(?<s>[0-9]+)").s' <<<"$response"\njq '.dispatch.inputSpent' <<<"$response"`;
  const fields = sampleReads(sample).map((read) => read.parts.join('.'));
  assert.deepEqual(fields, ['error', 'details.retryAfter', 'dispatch.inputSpent']);
});

test('a published response block fails for a nested undocumented key', () => {
  const input = fixture(''); const output = [];
  writeFileSync(path.join(input.root, 'response.mdx'), '## Response\n```json\n{"dispatch":{"inputSpent":"1"}}\n```');
  assert.equal(main({ ...input, log: (line) => output.push(line) }), 1);
  assert.ok(output.some((line) => /FIELD_UNDOCUMENTED response.mdx:3 \.dispatch\.inputSpent/.test(line)), output.join('\n'));
});

test('unreadable specs and unresolved refs fail closed', () => {
  const input = fixture(''); const output = [];
  writeFileSync(path.join(input.env.TETRAFI_RFQ_API_DOCS, 'integrator/openapi.json'), '{');
  assert.equal(main({ ...input, log: (line) => output.push(line) }), 1);
  assert.match(output[0], /^FIELD_COVERAGE_UNREADABLE /);
  assert.throws(() => responseSchemas({ paths: { '/x': { get: { responses: { 200: { $ref: '#/missing' } } } } } }), /unresolved reference/);
});

// Two operations whose fields must not document each other: GET /orders has no `message`, and
// only POST /quotes's refusal does.
const twoOperations = { paths: {
  '/orders': { get: { responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties: {
    id: { type: 'string' }, dispatch: { type: 'object', properties: { venueOrderId: { type: 'string' } } } } } } } } } } },
  '/quotes': { post: { responses: {
    200: { content: { 'application/json': { schema: { type: 'object', properties: {
      quotes: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, next: { type: 'object', properties: { kind: { type: 'string' } } } } } } } } } } },
    400: { content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } } } } },
  } } },
} };

function site({ page = '# Example\n', sample = '', spec = twoOperations, sdk = null } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'field-coverage-'));
  for (const dir of ['samples/http', 'contract/integrator', 'snippets/samples']) mkdirSync(path.join(root, dir), { recursive: true });
  writeFileSync(path.join(root, 'docs.json'), JSON.stringify({ navigation: { pages: ['response'] } }));
  writeFileSync(path.join(root, 'response.mdx'), page);
  if (sample !== null) writeFileSync(path.join(root, 'samples/http/example.sh'), sample);
  writeFileSync(path.join(root, 'contract/integrator/openapi.json'), JSON.stringify(spec));
  const env = { TETRAFI_RFQ_API_DOCS: path.join(root, 'contract') };
  if (sdk) {
    const examples = path.join(root, 'sdk', 'examples');
    mkdirSync(examples, { recursive: true }); mkdirSync(path.join(root, 'sdk', 'src'));
    writeFileSync(path.join(examples, '01-example.ts'), sdk.example);
    writeFileSync(path.join(root, 'sdk', 'src', 'client.ts'), sdk.client);
    writeFileSync(path.join(root, 'samples', 'sdk-regions.json'), JSON.stringify({ regions: { example: 'example' } }));
    writeFileSync(path.join(root, 'snippets/samples/example.mdx'), sdk.snippet);
    env.TETRAFI_SDK_EXAMPLES = examples;
  }
  const output = [];
  const status = main({ root, env, log: (line) => output.push(line) });
  return { status, output: output.join('\n') };
}

test('a sample read is rooted at the operation that produced it, not at any schema', () => {
  const wrong = site({ sample: `orders=$(tetrafi GET /orders)\njq -r '.message' <<<"$orders"\n` });
  assert.equal(wrong.status, 1, wrong.output);
  assert.match(wrong.output, /FIELD_UNDOCUMENTED samples\/http\/example.sh:2 \.message/);
  const right = site({ sample: `if refusal=$(tetrafi POST /quotes '{}'); then exit 1; fi\njq -r '.message' <<<"$refusal"\n` });
  assert.equal(right.status, 0, right.output);
  assert.match(right.output, /1 at their operation's response/);
});

test('a derived variable keeps its prefix, and a helper function carries its operation', () => {
  const sample = `quote_request() {\n  tetrafi POST /quotes "$1"\n}\nquotes=$(quote_request '{}')\nbest=$(jq -c '.quotes[0]' <<<"$quotes")\njq -r '.next.kind, .message' <<<"$best"\n`;
  const result = site({ sample });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /FIELD_UNDOCUMENTED samples\/http\/example.sh:6 \.quotes\[\]\.message/);
  assert.doesNotMatch(result.output, /\.quotes\[\]\.next\.kind/);
});

test('a read whose operation cannot be known falls back to any response, and is counted', () => {
  const result = site({ sample: `check() { jq -r '.dispatch.venueOrderId' <<<"$1"; }\n` });
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /1 on any response \(operation unknown\)/);
});

test('a page block is rooted at the operation its paragraph names', () => {
  const page = '## Read an order\n\n`GET /orders` answers:\n\n```json\n{"id":"o_1","message":"x"}\n```\n';
  const result = site({ page });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /FIELD_UNDOCUMENTED response.mdx:6 \.message/);
});

test('a block whose operation is unknown must still fit one object', () => {
  const page = '## Mixed\n\n```json\n{"quotes":[],"message":"x"}\n```\n';
  const result = site({ page });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /FIELD_UNDOCUMENTED response.mdx:4 \.(quotes|message)/);
  assert.match(result.output, /on any response \(operation unknown\)/);
});

test('a paragraph that says summary does not exempt the block; only its own label does', () => {
  const page = 'The script\'s last line is a summary:\n\n```json\n{"madeUp":true}\n```\n\n```json Output\n{"localProjection":true}\n```\n';
  const result = site({ page });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /FIELD_UNDOCUMENTED response.mdx:4 \.madeUp/);
  assert.doesNotMatch(result.output, /localProjection/);
});

// Catches a region's recovery helper (a second operation) leaving the region's operation unknown, so
// the block below its snippet fell back to an operation the section mentioned earlier.
test('a block below a snippet is rooted at the request the region sends itself, not at its helpers', () => {
  const sample = 'recover() {\n  tetrafi GET /orders\n}\n# region place\nif ! placed=$(tetrafi POST /quotes \'{}\'); then\n  recover\n  exit 1\nfi\n# endregion\n';
  const page = (body) => `import Place from '/snippets/samples/place.mdx'\n\n## Place\n\nRead \`GET /orders\` first.\n\n<Place />\n\n\`\`\`json\n${body}\n\`\`\`\n`;
  const right = site({ sample, page: page('{"quotes":[{"id":"q_1","next":{"kind":"order"}}]}') });
  assert.equal(right.status, 0, right.output);
  assert.match(right.output, /4 inside their operation's response/);
  const wrong = site({ sample, page: page('{"quotes":[{"id":"q_1","madeUp":true}]}') });
  assert.equal(wrong.status, 1, wrong.output);
  assert.match(wrong.output, /FIELD_UNDOCUMENTED response.mdx:10 \.quotes\[\]\.madeUp/);
  assert.doesNotMatch(wrong.output, /\.quotes\[\]\.id\b/);
});

// Catches compatibility.mdx's open-enum example (anyOf, x-extensible-enum) read as response fields.
test('a block showing a spec schema fragment is not a response; a response beside it still is', () => {
  const page = '## Open enums\n\n```json\n{"anyOf":[{"type":"string","enum":["a"]},{"type":"string"}],"x-extensible-enum":true}\n```\n\n```json\n{"madeUp":true}\n```\n';
  const result = site({ page });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /FIELD_UNDOCUMENTED response.mdx:8 \.madeUp/);
  assert.doesNotMatch(result.output, /anyOf|x-extensible-enum|\.enum|\.type/);
});

// Catches an SDK-added discriminant (`unknownKind`, never on the wire) read as an undocumented field.
test('a field the SDK client adds is not a response read; a read beside it still is', () => {
  const source = "const read = await client.getOrder(id);\nconst a = read.unknownMode !== true ? read.madeUp : null;\n"
    + "const done = await client.cancelOrder(id);\nconst k = { key: done.idempotencyKey, again: done.replayed, s: done.status };\n";
  const reads = tsReads(source, new Map([['getOrder', 'GET /orders/{id}']])).map((r) => r.parts.join('.'));
  assert.deepEqual(reads, ['madeUp', 'status']);
});

test('an SDK view is read through the wire paths it copies; its own fields are not reads', () => {
  const source = [
    'const answer = await client.getTradeOptions(request);',
    "const best = answer.best.find((option) => option.next.kind === 'order' && option.kind === 'market');",
    'const ids = answer.options.map((option) => option.id);',
    'const set = answer.set; const sent = answer.set.quoteRequestId; const madeUp = answer.madeUp;',
  ].join('\n');
  const reads = tsReads(source, new Map([['quote', 'POST /quotes']]));
  const next = reads.find((read) => read.parts.join('.') === 'best.[].next.kind');
  assert.equal(next.operation, 'POST /quotes');
  assert.deepEqual(next.paths, [['quotes', '[]', 'next', 'kind'], ['marketQuotes', '[]', 'next', 'kind']]);
  assert.ok(!reads.some((read) => read.parts.join('.') === 'best.[].kind'), 'kind is the SDK\'s own');
  assert.deepEqual(reads.find((read) => read.parts.join('.') === 'options.[].id').paths, [['quotes', '[]', 'quoteId'], ['marketQuotes', '[]', 'marketQuoteId']]);
  assert.deepEqual(reads.find((read) => read.parts.join('.') === 'set.quoteRequestId').paths, [['quoteRequestId']]);
  assert.equal(reads.find((read) => read.parts.join('.') === 'madeUp').paths, undefined, 'a field the view lacks is read as is');
});

test('a WebSocket upgrade is rooted at the frame schemas its 101 names; a named schema the spec lacks fails', () => {
  const ws = (description) => ({ paths: { '/ws': { get: { responses: { 101: { description }, 401: { content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } } } } } },
    components: { schemas: { ApiError: { properties: { error: { type: 'string' } } }, Frame: { properties: { seq: { type: 'integer' }, data: { properties: { orderId: { type: 'string' } } } } } } } });
  const documented = responseSchemas(ws('Switching Protocols: the server sends `Frame`; `WS_TICKET_REQUIRED` refuses.'));
  assert.equal(documented(['seq'], 'GET /ws'), true);
  assert.equal(documented.fragment([['seq'], ['data', 'orderId']], 'GET /ws').length, 0);
  assert.equal(documented(['madeUp'], 'GET /ws'), false);
  assert.equal(responseSchemas(ws('Switching Protocols.'))(['seq'], 'GET /ws'), false);
  assert.throws(() => responseSchemas(ws('the server sends `Missing`')), /unresolved reference/);
});

test('JSON blocks are scanned whatever the fence case', () => {
  const result = site({ page: '`GET /orders` answers:\n\n```JSON\n{"madeUp":true}\n```\n' });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /FIELD_UNDOCUMENTED response.mdx:4 \.madeUp/);
});

test('TypeScript SDK tabs are scanned for response reads, rooted at the SDK method\'s operation', () => {
  const example = [
    'async function main() {',
    '  // #region example',
    '  const set = await client.quote({ amount: \'1\' });',
    '  // Comments name `set.notRead`, and strings say "set.notRead".',
    '  const ids = set.quotes.filter((quote) => quote.next.kind === \'order\').map((quote) => quote.id);',
    '  const best = set.quotes.find((quote) => quote.madeUp);',
    '  console.log(best?.id, best.inventedToo);',
    '  // #endregion example',
    '}',
  ].join('\n');
  const client = "  return {\n    async quote(body) {\n      return unwrap(await raw.POST('/quotes', { body }));\n    },\n  };\n";
  const snippet = "{/* Generated */}\n\n<CodeGroup>\n\n```typescript TypeScript SDK\nconst set = await client.quote({ amount: '1' });\n// Comments\nconst ids = x;\nconst best = y;\nconsole.log();\n```\n\n</CodeGroup>\n";
  const result = site({ sdk: { example, client, snippet } });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /FIELD_UNDOCUMENTED snippets\/samples\/example.mdx:9 \.quotes\[\]\.madeUp/);
  assert.match(result.output, /FIELD_UNDOCUMENTED snippets\/samples\/example.mdx:10 \.quotes\[\]\.inventedToo/);
  assert.doesNotMatch(result.output, /notRead|\.quotes\[\]\.next|\.quotes\[\]\.id\b/);
});

test('no reads at all is a failure, never a pass', () => {
  const result = site({ page: '# Nothing here\n', sample: '#!/usr/bin/env bash\necho hi\n' });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /^FIELD_NO_READS/m);
});

// Endpoint notes (snippets/endpoints/**) are read against the operation of the one page importing them.
function noteSite({ note, importers = 1, openapi = 'GET /orders', overview = false } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'field-coverage-'));
  for (const dir of ['samples/http', 'contract/integrator', 'snippets/endpoints/orders', 'api-reference/orders']) mkdirSync(path.join(root, dir), { recursive: true });
  writeFileSync(path.join(root, 'docs.json'), JSON.stringify({ navigation: { pages: ['response'] } }));
  writeFileSync(path.join(root, 'response.mdx'), '# Example\n');
  writeFileSync(path.join(root, 'snippets/endpoints/orders/list-orders.mdx'), note);
  for (let i = 0; i < importers; i++) {
    writeFileSync(path.join(root, `api-reference/orders/page-${i}.mdx`),
      `---\n${overview ? 'title: "Overview"' : `openapi: "api-reference/openapi.json ${openapi}"`}\n---\n\nimport Notes from '/snippets/endpoints/orders/list-orders.mdx'\n\n${overview ? `{/* operation: ${openapi} */}\n\n` : ''}<Notes />\n`);
  }
  writeFileSync(path.join(root, 'contract/integrator/openapi.json'), JSON.stringify(twoOperations));
  const output = [];
  const status = main({ root, env: { TETRAFI_RFQ_API_DOCS: path.join(root, 'contract') }, log: (line) => output.push(line) });
  return { status, output: output.join('\n') };
}

test('an endpoint note JSON block with an undocumented key fails at its line', () => {
  const bad = noteSite({ note: 'Example:\n\n```json\n{ "dispatch": { "venueOrderId": "v-1" }, "isTerminal": true }\n```\n' });
  assert.equal(bad.status, 1, bad.output);
  assert.match(bad.output, /FIELD_UNDOCUMENTED snippets\/endpoints\/orders\/list-orders.mdx:4 \.isTerminal/);
  const good = noteSite({ note: 'Example:\n\n```json\n{ "dispatch": { "venueOrderId": "v-1" } }\n```\n' });
  assert.equal(good.status, 0, good.output);
  assert.match(good.output, /1 endpoint notes/);
});

test('an endpoint note "Fields to read" row naming an undocumented field fails; prose rows are not reads', () => {
  const table = (row) => `<Accordion title="Fields to read">\n| Field | What it tells you |\n| --- | --- |\n| \`dispatch.venueOrderId\` | The venue's id. |\n| Any other text | Prose. |\n${row}</Accordion>\n`;
  const bad = noteSite({ note: table('| `chainRef` | Not in the spec. |\n') });
  assert.equal(bad.status, 1, bad.output);
  assert.match(bad.output, /FIELD_UNDOCUMENTED snippets\/endpoints\/orders\/list-orders.mdx:\d+ \.chainRef/);
  const good = noteSite({ note: table('') });
  assert.equal(good.status, 0, good.output);
});

test('an endpoint note no page imports, two pages import, or whose page names no operation is unbound', () => {
  for (const options of [{ importers: 0 }, { importers: 2 }, { openapi: 'GET /nowhere' }]) {
    const run = noteSite({ note: '# Note\n', ...options });
    assert.equal(run.status, 1, run.output);
    assert.match(run.output, /FIELD_NOTE_UNBOUND snippets\/endpoints\/orders\/list-orders.mdx/);
  }
});

// Catches a split operation's overview (not an OpenAPI page) leaving its notes unbound: its generated
// `{/* operation: METHOD /path */}` line binds them.
test('an endpoint note on a split overview binds through its operation line', () => {
  const bound = noteSite({ note: 'Example:\n\n```json\n{ "dispatch": { "venueOrderId": "v-1" } }\n```\n', overview: true });
  assert.equal(bound.status, 0, bound.output);
  assert.match(bound.output, /1 endpoint notes/);
  const wrong = noteSite({ note: '# Note\n', overview: true, openapi: 'GET /nowhere' });
  assert.match(wrong.output, /FIELD_NOTE_UNBOUND snippets\/endpoints\/orders\/list-orders.mdx/);
});
