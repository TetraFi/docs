// The Quickstart's four calls: check the API key, request quotes, order the first orderable quote,
// and read the order until it is final. Node.js 18 or later, no packages.
//
// Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is optional
// (https://api.tetrafi.io when unset). TETRAFI_PLACE_ORDER=1 places the order; without it the
// script stops after quoting. `node first-calls.mjs --self-test` checks the signing against the
// published test values offline.
import assert from 'node:assert/strict';

const selfTest = process.argv.includes('--self-test');
const sent = [];
if (selfTest) {
  // Offline: a fixed clock, the example secret, and no network.
  process.env.TETRAFI_API_KEY = 'example';
  process.env.TETRAFI_SIGNING_SECRET = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
  Date.now = () => 1795000000 * 1000;
  globalThis.fetch = async (url, init) => {
    sent.push({ url, ...init });
    return new Response('{}', { status: 200 });
  };
}

// #region first-call-me
import { createHash, createHmac, randomBytes } from 'node:crypto';

const BASE = process.env.TETRAFI_BASE_URL ?? 'https://api.tetrafi.io';
const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE'];

async function call(method, path, body, extra = {}) {
  const data = body === undefined ? '' : JSON.stringify(body);
  const ts = String(Math.floor(Date.now() / 1000));
  const headers = {
    'X-API-Key': process.env.TETRAFI_API_KEY, 'X-Timestamp': ts, ...extra,
  };
  const lines = [ts];
  if (WRITES.includes(method)) {
    headers['X-Nonce'] = randomBytes(18).toString('base64url');
    lines.push(headers['X-Nonce']);
  }
  lines.push(method, path, createHash('sha256').update(data).digest('hex'));
  const secret = Buffer.from(process.env.TETRAFI_SIGNING_SECRET, 'hex');
  headers['X-Signature'] = createHmac('sha256', secret)
    .update(lines.join('\n')).digest('hex');
  if (data) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, {
    method, headers, body: data || undefined,
  });
  call.headers = res.headers; // the last answer's headers
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text}`);
  return JSON.parse(text);
}

console.log(JSON.stringify(await call('GET', '/api/v1/me'), null, 2));
// #endregion

if (selfTest) {
  // The published test values (sign-requests.mdx, Test values): the signed read, and the
  // signed write's exact body bytes. Its nonce is random here, so the write is checked by
  // its string to sign rather than the published signature.
  sent.length = 0;
  await call('GET', '/api/v1/orders?limit=5');
  const example = { kind: 'market', marketQuoteId: 'mq_example', minReceive: { asset: 'USDT', amount: '9.95' } };
  await call('POST', '/api/v1/orders', example);
  const [read, write] = sent;
  assert.equal(read.headers['X-Signature'], '29c51b5c2e63a4c97526add948df624234cc531952995ebb761bd1c50be47e54');
  assert.equal(read.headers['X-Nonce'], undefined);
  assert.equal(write.body, '{"kind":"market","marketQuoteId":"mq_example","minReceive":{"asset":"USDT","amount":"9.95"}}');
  const digest = createHash('sha256').update(write.body).digest('hex');
  assert.equal(digest, '4eb7fe23d1b0f5d2e382379927b2416eff0fd9b073ce6a8ab1a77ad0f93beb9d');
  const expected = createHmac('sha256', Buffer.from(process.env.TETRAFI_SIGNING_SECRET, 'hex'))
    .update(['1795000000', write.headers['X-Nonce'], 'POST', '/api/v1/orders', digest].join('\n')).digest('hex');
  assert.equal(write.headers['X-Signature'], expected);
  assert.match(write.headers['X-Nonce'], /^[A-Za-z0-9_-]{16,128}$/);
  console.log('Node.js first calls: signing vectors pass');
  process.exit(0);
}

// #region first-call-quotes
const request = {
  kind: 'pair',
  sell: { asset: 'USDC' },
  buy: { asset: 'USDT' },
  sellAmount: '10',
};
const quotes = await call('POST', '/api/v1/quotes', request);
console.log(JSON.stringify(quotes, null, 2));
// #endregion

if (process.env.TETRAFI_PLACE_ORDER !== '1') {
  console.error('Stopped before ordering: set TETRAFI_PLACE_ORDER=1 to place the order.');
  process.exit(0);
}

// #region first-call-order
import { writeFileSync } from 'node:fs';

// The first quote you can order now, firm before market. A market order
// sends the quote's own minReceive as its protection.
const quote = [...quotes.quotes, ...quotes.marketQuotes]
  .find((q) => q.next.kind === 'order');
const body = quote.quoteId
  ? { kind: 'quote', quoteId: quote.quoteId }
  : {
    kind: 'market',
    marketQuoteId: quote.marketQuoteId,
    minReceive: quote.minReceive,
  };
const key = randomBytes(16).toString('hex');
// Save the key and body before you send: a retry sends exactly these.
const record = { idempotencyKey: key, body };
writeFileSync(`order-${key}.json`, JSON.stringify(record));
let order = await call('POST', '/api/v1/orders', body, {
  'Idempotency-Key': key,
});
console.log(JSON.stringify(order, null, 2));
// #endregion

// #region first-call-status
while (!order.terminal) {
  await new Promise((resolve) => setTimeout(resolve, 2000));
  order = await call('GET', order.statusUrl);
}
console.log(JSON.stringify(order, null, 2));
// #endregion
