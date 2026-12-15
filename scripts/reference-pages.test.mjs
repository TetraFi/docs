import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerLines, checkStructure, fieldLines, likelyErrorsTable, objectPage, otherMoves, shapesSchema, shapesTable, stateDiagram } from './reference-pages.mjs';

const schemas = {
  Body: { type: 'object', required: ['kind'], properties: {
    kind: { type: 'string', enum: ['market'], description: 'Always market.' },
    quoteId: { type: 'string', description: 'The quote.' },
    sell: { type: 'string', description: 'What you sell.' },
    amount: { type: 'string', pattern: '^(0|[1-9][0-9]*)(\\.[0-9]+)?$', maxLength: 96, description: 'How much.' },
  } },
  Order: { type: 'object', required: ['id', 'status'], properties: {
    id: { type: 'string', description: 'Its id.' },
    status: { $ref: '#/components/schemas/Status' },
    note: { type: 'string', description: 'A note.\n\n<details><summary>Rules</summary>\n\n- One.\n- Two.\n\n</details>' },
  } },
  Status: { type: 'string', enum: ['pending', 'working', 'filled', 'cancelled'], description: 'The status.' },
};
const doc = () => ({ openapi: '3.1.0', paths: {}, components: { schemas: structuredClone(schemas) } });
const resolve = (s) => { let c = s; while (c?.$ref) c = schemas[c.$ref.split('/').pop()]; return c; };
const states = {
  start: 'pending', final: ['filled', 'cancelled'],
  moves: [['pending', ['working', 'cancelled']], ['working', ['filled', 'cancelled']]],
  drawn: [['pending', ['working']], ['working', ['filled', 'cancelled']]],
};
const object = { page: '/o', title: 'The Order object', lead: 'An order.', essential: ['id', 'status'], statusSchema: 'Status', states };
const shapes = { rules: ['One amount.'], shapes: [
  { key: 'q', title: 'From a quote', send: '`quoteId`', required: ['kind', 'quoteId'], fields: [] },
  { key: 'd', title: 'Direct', send: '`sell` and `amount`', required: ['kind', 'sell'], fields: ['amount'] },
] };

test('a body with shapes becomes one named option per shape, each with its own required list', () => {
  const view = shapesSchema('Body', schemas.Body, shapes);
  assert.deepEqual(view.oneOf.map((o) => o.title), ['From a quote', 'Direct']);
  assert.deepEqual(view.oneOf[1].required, ['kind', 'sell']);
  assert.deepEqual(Object.keys(view.oneOf[1].properties).sort(), ['amount', 'kind', 'sell']);
  assert.deepEqual(shapesTable(shapes).slice(2), ['| From a quote | `quoteId` |', '| Direct | `sell` and `amount` |']);
});

test('a body that is a choice takes each shape\'s fields and ranks from its own option', () => {
  const options = { Pair: { properties: { kind: { const: 'pair' }, sell: { type: 'string' }, sellAmount: { type: 'string' }, buyAmount: { type: 'string' } }, additionalProperties: false },
    Again: { properties: { kind: { const: 'again' }, id: { type: 'string' } } } };
  const choice = { rules: [], shapes: [
    { key: 's', title: 'Sell exact', option: 'Pair', send: '`sellAmount`', required: ['kind', 'sell', 'sellAmount'], fields: [] },
    { key: 'b', title: 'Buy exact', option: 'Pair', send: '`buyAmount`', required: ['kind', 'sell', 'buyAmount'], fields: [] },
    { key: 'a', title: 'Again', option: 'Again', send: '`id`', required: ['kind', 'id'], fields: [] },
  ] };
  const view = shapesSchema('Body', { oneOf: [] }, choice, null, { optionOf: (n) => options[n], ranksOf: {} });
  assert.deepEqual(view.oneOf.map((o) => Object.keys(o.properties).sort()), [['kind', 'sell', 'sellAmount'], ['buyAmount', 'kind', 'sell'], ['id', 'kind']]);
  assert.deepEqual(view.oneOf[2].properties.kind, { const: 'again' });
  assert.equal(view.oneOf[0].additionalProperties, false);
  assert.equal(view.oneOf[2].additionalProperties, undefined);
});

test('a field says its format in words, a single value once, and toggles on their own lines', () => {
  const amount = fieldLines('body', 'amount', schemas.Body.properties.amount, { required: false, resolve }).join('\n');
  assert.match(amount, /Format: a decimal number written as a string, up to 96 characters\./);
  assert.doesNotMatch(amount, /pattern/);
  const kind = fieldLines('body', 'kind', { type: 'string', enum: ['market'], description: '`market`.' }, { required: true, resolve }).join('\n');
  assert.doesNotMatch(kind, /Always/);
  const note = fieldLines('response', 'note', schemas.Order.properties.note, { required: false, resolve }).join('\n');
  assert.match(note, /<details>\n\s*<summary>Rules<\/summary>/);
  const brief = fieldLines('response', 'note', schemas.Order.properties.note, { required: false, resolve, brief: true }).join('\n');
  assert.doesNotMatch(brief, /details/);
  assert.match(brief, /A note\./);
});

// Catches a long value list drawn inline (it wraps over lines) or dropped, and an answer that folds what a caller acts on.
test('a long value list folds with every value; an answer keeps what a caller acts on open', () => {
  const few = fieldLines('response', 'side', { type: 'string', enum: ['buy', 'sell'], description: 'The side.' }, { required: true, resolve }).join('\n');
  assert.match(few, /One of `buy` · `sell`\./);
  const values = Array.from({ length: 20 }, (_, i) => `v${i}`);
  const many = fieldLines('response', 'status', { type: 'string', enum: values, description: 'The status.' }, { required: true, resolve, brief: true }).join('\n');
  assert.match(many, /<summary>Every value \(20\)<\/summary>/);
  assert.ok(values.every((v) => many.includes(`\`${v}\``)));
  const flat = { properties: { orderId: {}, status: {}, fees: {}, createdAt: {} }, required: [] };
  const lines = answerLines(flat, { actOn: ['orderId', 'status'] }, (name) => [`<F ${name}/>`]).join('\n');
  assert.match(lines, /<F orderId\/>\n<F status\/>\n<Accordion title="Other essential fields \(2\)">[\s\S]*<F fees\/>[\s\S]*<F createdAt\/>[\s\S]*<\/Accordion>/);
  assert.doesNotMatch(answerLines(flat, null, (name) => [name]).join(' '), /Accordion/);
});

test('likely errors say whether anything was placed only for a write, from the catalogue', () => {
  const catalogue = new Map([['QUOTE_EXPIRED', { code: 'QUOTE_EXPIRED', status: [410], meaning: 'This quote has expired (it lived 30 s).', remedy: 'Request a new quote; then place.', retryable: false, definitelyNotSent: true }]]);
  const write = likelyErrorsTable(['QUOTE_EXPIRED'], catalogue, { write: true, href: (c) => `/e#${c}` });
  assert.match(write[0], /Placed anything\?/);
  assert.match(write[2], /This quote has expired\. Request a new quote\. \| No \| No \|$/);
  const read = likelyErrorsTable(['QUOTE_EXPIRED'], catalogue, { write: false, href: (c) => `/e#${c}` });
  assert.doesNotMatch(read[0], /Placed/);
});

test('the diagram draws the usual moves and the page lists the rest', () => {
  const diagram = stateDiagram(states).join('\n');
  assert.match(diagram, /pending --> working/);
  assert.doesNotMatch(diagram, /pending --> cancelled/);
  assert.deepEqual(otherMoves(states), ['- `pending` → `cancelled`']);
  const page = objectPage({ spec: doc(), name: 'Order', object, ranks: null, returnedBy: ['[Get](/g)'], webhooks: ['[`order.updated`](/w#order.updated)'] });
  assert.match(page, /```mermaid/);
  assert.match(page, /Moves the diagram leaves out:\n\n- `pending` → `cancelled`/);
  assert.match(page, /## Essentials \(2\)/);
  assert.match(page, /## Every field \(3\)/);
  assert.match(page, /\*\*Sent by\*\* \[`order.updated`\]/);
  // An object with no declared states has no lifecycle section, and its structure check skips the moves.
  const { states: _, statusSchema: __, ...flat } = object;
  const plain = objectPage({ spec: doc(), name: 'Order', object: flat, ranks: null, returnedBy: ['[Get](/g)'], webhooks: [] });
  assert.doesNotMatch(plain, /## How it moves|```mermaid/);
  assert.match(plain, /## Essentials \(2\)/);
  assert.deepEqual(checkStructure(doc(), { ranks: {}, objects: { Order: flat }, shapes: {}, endpoints: {}, examples: {}, operations: new Set(),
    events: new Set(), codesOf: () => ({ codes: new Set(), statuses: new Set() }), catalogue: new Map() }), []);
});

test('structure that names what the spec lacks is refused', () => {
  const ok = { ranks: { Body: { kind: 'required' } }, objects: { Order: object }, shapes: { Body: shapes }, endpoints: {}, examples: {},
    operations: new Set(), events: new Set(), codesOf: () => ({ codes: new Set(), statuses: new Set() }), catalogue: new Map() };
  assert.deepEqual(checkStructure(doc(), ok), []);
  const bad = (patch) => checkStructure(doc(), { ...ok, ...patch });
  assert.match(bad({ ranks: { Body: { nope: 'common' } } }).join(), /FIELD_TIER_UNKNOWN Body\.nope/);
  assert.match(bad({ ranks: { Gone: {} } }).join(), /FIELD_SCHEMA_UNKNOWN Gone/);
  assert.match(bad({ objects: { Order: { ...object, states: { ...states, drawn: [['pending', ['filled']], ['working', ['cancelled']]] } } } }).join(), /OBJECT_MOVE_UNKNOWN Order pending -> filled/);
  assert.match(bad({ objects: { Order: { ...object, states: { ...states, moves: [['pending', ['working']]], drawn: [['pending', ['working']]] } } } }).join(), /OBJECT_STATE_NOT_DRAWN Order filled/);
  assert.match(bad({ shapes: { Body: { ...shapes, shapes: [shapes.shapes[0]] } } }).join(), /SHAPE_FIELD_UNPLACED Body\.sell/);
  // A shape drawn from an option is checked against that option's fields.
  const fromOrder = { key: 'o', title: 'An order', option: 'Order', send: '`id`', required: ['id'], fields: ['status'] };
  assert.match(bad({ shapes: { Body: { rules: [], shapes: [fromOrder] } } }).join(), /SHAPE_FIELD_UNPLACED Order\.note/);
  assert.match(bad({ shapes: { Body: { rules: [], shapes: [{ ...fromOrder, fields: ['sell'] }] } } }).join(), /SHAPE_FIELD_UNKNOWN Order\.sell/);
  assert.match(bad({ endpoints: { 'GET /x': { purpose: 'x', useItTo: [], next: [], webhooks: [], likely: [] } } }).join(), /ENDPOINT_FACTS_UNKNOWN GET \/x/);
  assert.match(bad({ examples: { e: { value: { id: 'o', extra: 1 }, schema: { $ref: '#/components/schemas/Order' } } } }).join(), /EXAMPLE_FIELD_UNKNOWN e\.extra/);
  // A field of a choice merged through allOf, and a map's keys, are fields of the example's schema.
  const merged = { allOf: [{ oneOf: [{ type: 'object', properties: { method: { type: 'string' } } }, { type: 'object', properties: { rail: { type: 'string' } } }] },
    { type: 'object', properties: { timing: { type: 'string' }, byKind: { type: 'object', additionalProperties: { type: 'string' } } } }] };
  assert.deepEqual(bad({ examples: { e: { value: { method: 'x', timing: 'now', byKind: { orderBook: 'mq_1' } }, schema: merged } } }), []);
  assert.match(bad({ examples: { e: { value: { other: 1 }, schema: merged } } }).join(), /EXAMPLE_FIELD_UNKNOWN e\.other/);
  // A free-form object takes any key; an object that names its fields still refuses an unknown one.
  const open = { type: 'object', properties: { data: { type: 'object', description: 'Fields may be added.' } } };
  assert.deepEqual(bad({ examples: { e: { value: { data: { anything: 1, nested: { x: 2 } } }, schema: open } } }), []);
  assert.match(bad({ examples: { e: { value: { data: {}, extra: 1 }, schema: open } } }).join(), /EXAMPLE_FIELD_UNKNOWN e\.extra/);
});
