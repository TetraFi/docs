import assert from 'node:assert/strict';
import test from 'node:test';
import { dottedValuesOf, pairsOf, unknownFields } from './field-check.mjs';

const spec = { components: { schemas: {
  Quote: { properties: { source: { $ref: '#/components/schemas/Source' }, details: { properties: { field: {} } }, type: { enum: ['order.updated'] } } },
  Source: { oneOf: [{ properties: { accountId: {} } }, { properties: { tradingWallets: { additionalProperties: { properties: { wallet: {} } } } } }] },
} } };

test('a field under a parent that does not have it is named; one it has, an open parent and an event are not', () => {
  const read = (line) => unknownFields(line, pairsOf(spec), dottedValuesOf(spec)).map(([, field]) => field);
  assert.deepEqual(read('Send `source.preferredWallets` or `source.tradingWallets.signer`.'), ['source.preferredWallets', 'source.tradingWallets.signer']);
  assert.deepEqual(read('`source.accountId`, `source.tradingWallets.wallet`, `details.anything`, `order.updated`, `jq.exe`'), []);
});
