import { test } from 'node:test';
import assert from 'node:assert/strict';
import { humanize, specView, unwrapProse } from './spec-view.mjs';

test('hard-wrapped prose joins into one paragraph; paragraphs, lists, tables and code keep their breaks', () => {
  assert.equal(unwrapProse('The single-venue summary: the order\'s one venue, the same reference its children and fills\ncarry. Absent on an order.'),
    'The single-venue summary: the order\'s one venue, the same reference its children and fills carry. Absent on an order.');
  assert.equal(unwrapProse('One.\n\nTwo\nthree.'), 'One.\n\nTwo three.');
  assert.equal(unwrapProse('Kinds:\n- `stop` waits\n  for its trigger\n- `twap` slices'), 'Kinds:\n- `stop` waits for its trigger\n- `twap` slices');
  assert.equal(unwrapProse('| a | b |\n| --- | --- |\n| 1 | 2 |'), '| a | b |\n| --- | --- |\n| 1 | 2 |');
  assert.equal(unwrapProse('```json\n{\n "a": 1\n}\n```'), '```json\n{\n "a": 1\n}\n```');
});

test('names read as words, acronyms stay capitals', () => {
  assert.equal(humanize('takeProfit'), 'Take profit');
  assert.equal(humanize('twap'), 'TWAP');
  assert.equal(humanize('trailingStop'), 'Trailing stop');
  assert.equal(humanize('Quote'), 'Quote');
});

const base = () => ({
  openapi: '3.1.0',
  paths: {
    '/api/v1/orders': { post: {
      security: [{ api_key: ['orders_write'] }, { bearer_auth: ['orders_write'] }],
      requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Body' } } } },
      responses: { 200: { description: 'The order\nas placed.' } },
    } },
    '/api/v1/session': { get: { security: [{ bearer_auth: [] }], responses: { 200: { description: 'ok' } } } },
  },
  components: { schemas: {
    Body: { oneOf: [{ $ref: '#/components/schemas/BodyMarket' }, { $ref: '#/components/schemas/BodyTakeProfit' }, { $ref: '#/components/schemas/BodyOther' }] },
    BodyMarket: { type: 'object', properties: { kind: { type: 'string', enum: ['market'] } } },
    BodyTakeProfit: { type: 'object', properties: { kind: { type: 'string', const: 'takeProfit' } } },
    BodyOther: { type: 'object', properties: { x: { type: 'string' } } },
    Order: { type: 'object', properties: {
      venue: { oneOf: [{ type: 'null' }, { $ref: '#/components/schemas/Venue' }], description: 'The venue,\nor null.' },
      note: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'A note.' },
      status: { anyOf: [{ type: 'string', enum: ['working', 'filled'] }, { type: 'string' }], description: 'Its status.' },
    } },
    Venue: { type: 'object', properties: { id: { type: 'string' } } },
  } },
});

test('X or null shows as X, keeping the field\'s own description', () => {
  const view = specView(base());
  const venue = view.components.schemas.Order.properties.venue;
  assert.deepEqual(venue.allOf, [{ $ref: '#/components/schemas/Venue' }]);
  assert.equal(venue.description, 'The venue, or null.');
  assert.equal(venue.oneOf, undefined);
  assert.deepEqual(view.components.schemas.Order.properties.note, { type: 'string', description: 'A note.' });
});

test('an open value set shows its known values', () => {
  const status = specView(base()).components.schemas.Order.properties.status;
  assert.deepEqual(status.enum, ['working', 'filled']);
  assert.equal(status.type, 'string');
  assert.equal(status.anyOf, undefined);
});

test('a real choice names each option by its kind, else by its name without the parent prefix', () => {
  const schemas = specView(base()).components.schemas;
  assert.equal(schemas.BodyMarket.title, 'Market');
  assert.equal(schemas.BodyTakeProfit.title, 'Take profit');
  assert.equal(schemas.BodyOther.title, 'Other');
  assert.equal(schemas.Body.oneOf.length, 3);
});

test('an operation that takes an API key shows only the key; one that does not keeps its scheme', () => {
  const view = specView(base());
  assert.deepEqual(view.paths['/api/v1/orders'].post.security, [{ api_key: ['orders_write'] }]);
  assert.deepEqual(view.paths['/api/v1/session'].get.security, [{ bearer_auth: [] }]);
  assert.equal(view.paths['/api/v1/orders'].post.responses[200].description, 'The order as placed.');
});

test('the input spec is never changed', () => {
  const input = base();
  const before = JSON.stringify(input);
  specView(input);
  assert.equal(JSON.stringify(input), before);
});
