import { test } from 'node:test';
import assert from 'node:assert/strict';
import { derivedGroup, essentialsOf, flattenObject, humanize, layerDescription, orderProperties, specView, splitSentences, unfold, unwrapProse } from './spec-view.mjs';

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

test('X or null shows as X | null, keeping the field\'s own description and its reference', () => {
  const view = specView(base());
  const venue = view.components.schemas.Order.properties.venue;
  assert.deepEqual(venue.allOf, [{ $ref: '#/components/schemas/Venue' }]);
  assert.deepEqual(venue.type, ['object', 'null']);
  assert.equal(venue.description, 'The venue, or null.');
  assert.equal(venue.oneOf, undefined);
  assert.deepEqual(view.components.schemas.Order.properties.note, { type: ['string', 'null'], description: 'A note.' });
});

test('X or null of an open value set keeps both the known values and the null', () => {
  const spec = base();
  spec.components.schemas.Order.properties.reason = { oneOf: [{ type: 'null' }, { anyOf: [{ type: 'string', enum: ['a', 'b'] }, { type: 'string' }] }] };
  const reason = specView(spec).components.schemas.Order.properties.reason;
  assert.deepEqual(reason.enum, ['a', 'b']);
  assert.deepEqual(reason.type, ['string', 'null']);
  assert.equal(reason.anyOf, undefined);
});

test('a referenced open value set or null is a string | null, never an object (Mintlify refuses a mismatched type)', () => {
  const spec = base();
  spec.components.schemas.KeyUse = { anyOf: [{ type: 'string', enum: ['notRead'] }, { type: 'string' }] };
  spec.components.schemas.Order.properties.keyUse = { oneOf: [{ type: 'null' }, { $ref: '#/components/schemas/KeyUse' }] };
  assert.deepEqual(specView(spec).components.schemas.Order.properties.keyUse.type, ['string', 'null']);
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

test('a one-option choice is inlined: no tab, its tag property kept', () => {
  const spec = base();
  spec.components.schemas.One = { oneOf: [{ $ref: '#/components/schemas/OneBasic' }], description: 'An order.', discriminator: { propertyName: 'mode', mapping: { basic: '#/components/schemas/OneBasic' } } };
  spec.components.schemas.OneBasic = { type: 'object', properties: { mode: { type: 'string', enum: ['basic'] } } };
  const view = specView(spec).components.schemas;
  assert.deepEqual(view.One, { allOf: [{ $ref: '#/components/schemas/OneBasic' }], description: 'An order.' });
  assert.deepEqual(view.OneBasic.properties.mode.enum, ['basic']);
});

test('a validation-only branch is hidden and the block it guarded is kept, marked whole-or-none', () => {
  const spec = base();
  spec.components.schemas.Common = { allOf: [{ anyOf: [{ $ref: '#/components/schemas/Venue' }, { not: { anyOf: [{ required: ['id'] }] }, 'x-undiscriminated-union-reason': 'Negated field-presence predicates' }], 'x-undiscriminated-union-reason': 'Optional flattened object: validates either the full block or absence' }, { type: 'object', properties: { x: { type: 'string' } } }] };
  const common = specView(spec).components.schemas.Common;
  assert.deepEqual(common.allOf[0], { $ref: '#/components/schemas/Venue', 'x-tetrafi-constraints': [{ wholeBlockOrNone: 'Venue' }] });
  assert.equal(common.allOf[1].properties.x.type, 'string');
});

test('properties read required, then essential, common, rare, and by purpose inside a rank; hand ranks win', () => {
  const props = { zeta: { type: 'string' }, createdAt: { type: 'string', format: 'date-time' }, status: { type: 'string' }, orderId: { type: 'string' }, sellAmount: { type: 'string' }, kind: { type: 'string' }, limit: { type: 'integer' } };
  assert.deepEqual(Object.keys(orderProperties(props, ['kind', 'createdAt'])), ['kind', 'createdAt', 'orderId', 'sellAmount', 'status', 'zeta', 'limit']);
  const ranks = { zeta: 'rare', status: 'essential', kind: { tier: 'required' }, orderId: { tier: 'essential', group: 'identity' } };
  assert.deepEqual(Object.keys(orderProperties(props, ['kind', 'createdAt'], ranks)), ['kind', 'orderId', 'status', 'createdAt', 'sellAmount', 'limit', 'zeta']);
  assert.throws(() => orderProperties(props, [], { zeta: 'sometimes' }), /FIELD_TIER_UNKNOWN zeta/);
  const spec = base();
  spec.components.schemas.Order.required = ['status'];
  const view = specView(spec, { ranks: { Order: { note: 'essential', venue: 'rare' } } });
  assert.deepEqual(Object.keys(view.components.schemas.Order.properties), ['status', 'note', 'venue']);
});

test('purpose groups come from the field name and type', () => {
  assert.equal(derivedGroup('orderId'), 'identity');
  assert.equal(derivedGroup('sell'), 'what');
  assert.equal(derivedGroup('buyAmount'), 'howMuch');
  assert.equal(derivedGroup('minReceive'), 'price');
  assert.equal(derivedGroup('endReason'), 'status');
  assert.equal(derivedGroup('expireAt'), 'when');
  assert.equal(derivedGroup('routing'), 'how');
  assert.equal(derivedGroup('nextCursor'), 'paging');
  assert.equal(derivedGroup('x', { $ref: '#/components/schemas/DecimalAmount' }), 'howMuch');
});

test('sentences split at their ends, never inside code, links or abbreviations', () => {
  assert.deepEqual(splitSentences('One `a. B` two. See [x. Y](/p) e.g. this. Three!'), ['One `a. B` two.', 'See [x. Y](/p) e.g. this.', 'Three!']);
});

test('a long description keeps its lead and folds the rest, one bullet per sentence; nothing is lost', () => {
  const text = 'The least you accept back, in the buy asset. Only with sellAmount on a direct order. Never with maxPay or slippageBps. A quote order refuses it with a named code.';
  const out = layerDescription(text);
  assert.equal(out, 'The least you accept back, in the buy asset.\n\n<details><summary>Rules</summary>\n\n- Only with sellAmount on a direct order.\n- Never with maxPay or slippageBps.\n- A quote order refuses it with a named code.\n\n</details>');
  for (const sentence of splitSentences(text)) assert.ok(out.includes(sentence), sentence);
  // Short, one-sentence and already-layered text is left alone.
  assert.equal(layerDescription('The order to read.'), 'The order to read.');
  const oneLong = 'A single sentence that goes on and on with many words in it but has no second sentence at all to fold away now.';
  assert.equal(layerDescription(oneLong), oneLong);
  assert.equal(layerDescription(out), out);
});

test('the closing "Null when"/"Absent when" sentence stays visible and last; a toggle of values is titled so', () => {
  const text = 'The single venue the order went to, the same reference its children and fills carry. It names the venue by id and display name. Absent on an order that used several venues.';
  assert.equal(layerDescription(text), 'The single venue the order went to, the same reference its children and fills carry.\n\nAbsent on an order that used several venues.\n\n<details><summary>Rules</summary>\n\nIt names the venue by id and display name.\n\n</details>');
  const only = 'The average price of the fills, in the same orientation as every fill price in the list. Null before the first fill or while it is not recorded.';
  assert.equal(layerDescription(only), 'The average price of the fills, in the same orientation as every fill price in the list.\n\nNull before the first fill or while it is not recorded.');
  const values = 'Where the order is now, as the latest read saw it at the venue. `working` rests at the venue. `filled` filled in full and is final.';
  assert.match(layerDescription(values, ['working', 'filled']), /<summary>What each value means<\/summary>/);
  const codes = 'Refused before anything was sent, for one of several causes. QUOTE_EXPIRED: the quote lapsed before you placed it. QUOTE_NOT_HELD: the venue no longer holds the price.';
  assert.match(layerDescription(codes), /<summary>What each code means<\/summary>/);
});

test('a list or table after the lead folds as it is', () => {
  const text = 'How the order is routed to venue accounts for this placement.\n\n| Value | Means |\n| --- | --- |\n| `venues` | the named account |\n| `smart` | a sweep across accounts |';
  assert.equal(layerDescription(text), 'How the order is routed to venue accounts for this placement.\n\n<details><summary>Rules</summary>\n\n| Value | Means |\n| --- | --- |\n| `venues` | the named account |\n| `smart` | a sweep across accounts |\n\n</details>');
});

test('an operation description (the page subtitle) is joined, never folded', () => {
  const spec = base();
  spec.paths['/api/v1/orders'].post.description = 'Places an order of any kind at a venue account you hold, within the protection you send. It answers the order as placed, and a retry with the same key answers the same order again.';
  assert.equal(specView(spec).paths['/api/v1/orders'].post.description, spec.paths['/api/v1/orders'].post.description);
});

const answers = () => {
  const spec = base();
  spec.components.schemas.Order.required = ['status'];
  spec.components.schemas.Page = { type: 'object', properties: { items: { type: 'array', items: { $ref: '#/components/schemas/Order' } }, nextCursor: { type: ['string', 'null'] } } };
  spec.paths['/api/v1/orders/{orderId}'] = { get: { responses: { 200: { description: 'The order.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } } } } };
  spec.paths['/api/v1/orders/list'] = { get: { responses: { 200: { description: 'A page.\n\nMore about the page.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } } } } };
  return spec;
};
const ORDER_OBJECT = { Order: { page: '/api-reference/orders/order-object', title: 'The Order object', essential: ['status', 'note'] } };

test('an answer with an object page shows the essentials and links the page; a list shows one item so', () => {
  const view = specView(answers(), { objects: ORDER_OBJECT });
  const one = view.paths['/api/v1/orders/{orderId}'].get.responses[200];
  assert.deepEqual(Object.keys(one.content['application/json'].schema.properties), ['status', 'note']);
  assert.deepEqual(one.content['application/json'].schema.required, ['status']);
  assert.equal(one.description, 'The order.\n\nEssential fields only. [The Order object](/api-reference/orders/order-object) has every field.');
  const page = view.paths['/api/v1/orders/list'].get.responses[200];
  assert.deepEqual(Object.keys(page.content['application/json'].schema.properties.items.items.properties), ['status', 'note']);
  assert.ok(page.content['application/json'].schema.properties.nextCursor);
  assert.equal(page.description, 'A page.\n\nEssential fields only. [The Order object](/api-reference/orders/order-object) has every field.\n\nMore about the page.');
  // The full object stays in components.
  assert.deepEqual(Object.keys(view.components.schemas.Order.properties).sort(), ['note', 'status', 'venue']);
  assert.throws(() => specView(answers(), { objects: { Order: { ...ORDER_OBJECT.Order, essential: ['nope'] } } }), /FIELD_TIER_UNKNOWN Order essential nope/);
  // Without an object page, the answer is the whole object.
  assert.deepEqual(specView(answers()).paths['/api/v1/orders/{orderId}'].get.responses[200].content['application/json'].schema, { $ref: '#/components/schemas/Order' });
});

test('an object is flattened through allOf, references and one-option choices', () => {
  const schemas = { A: { oneOf: [{ $ref: '#/components/schemas/B' }] }, B: { allOf: [{ $ref: '#/components/schemas/C' }, { type: 'object', required: ['b'], properties: { b: { type: 'string' } } }] }, C: { type: 'object', required: ['c'], properties: { c: { type: 'string' } } } };
  const resolve = (s) => { let c = s; while (c?.$ref) c = schemas[c.$ref.split('/').pop()]; return c; };
  const flat = flattenObject({ $ref: '#/components/schemas/A' }, resolve);
  assert.deepEqual(Object.keys(flat.properties), ['c', 'b']);
  assert.deepEqual(flat.required.sort(), ['b', 'c']);
  assert.deepEqual(Object.keys(essentialsOf('A', { essential: ['b', 'c'] }, resolve).properties), ['b', 'c']);
});

test('unfold rejoins a folded description into one paragraph with every word', () => {
  const text = 'A limit order rests at your price until it fills or is cancelled on the venue account you chose, or fills now with ioc or fok. Use it to control your price. It never pays more.';
  const folded = layerDescription(text);
  assert.match(folded, /<details>/);
  assert.equal(unfold(folded), text);
  assert.equal(unfold('Plain.'), 'Plain.');
});

test('an answer named as an alias of its envelope is trimmed through it, and every object it holds is linked', () => {
  const spec = answers();
  spec.components.schemas.Fill = { type: 'object', properties: { price: { type: 'string' }, venue: { type: 'string' } } };
  spec.components.schemas.Set = { type: 'object', properties: { orders: { type: 'array', items: { $ref: '#/components/schemas/Order' } }, fills: { type: 'array', items: { $ref: '#/components/schemas/Fill' } } } };
  spec.components.schemas.SetBody = { description: 'The set.', $ref: '#/components/schemas/Set' };
  spec.paths['/api/v1/sets'] = { post: { responses: { 200: { description: 'A set.', content: { 'application/json': { schema: { $ref: '#/components/schemas/SetBody' } } } } } } };
  const objects = { ...ORDER_OBJECT, Fill: { page: '/api-reference/orders/fill-object', title: 'The Fill object', essential: ['price'] } };
  const answer = specView(spec, { objects }).paths['/api/v1/sets'].post.responses[200];
  const schema = answer.content['application/json'].schema;
  assert.deepEqual(Object.keys(schema.properties.fills.items.properties), ['price']);
  assert.equal(schema.properties.orders.items['x-tetrafi-object'], 'Order');
  assert.equal(schema.description, 'The set.');
  assert.equal(answer.description, 'A set.\n\nEssential fields only. [The Fill object](/api-reference/orders/fill-object) and [The Order object](/api-reference/orders/order-object) have every field.');
});
