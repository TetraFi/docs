// The Manage orders guides' calls: read, list and trace an order; cancel one or several; settle a
// held route; adjust; retry a placement safely and recover an order by its quote. Each region is
// one step a guide shows; `call` is the request helper (request-helper.mjs), shown once per page in
// "Set up the request helper".
//
// Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET, TETRAFI_WORKSPACE_ID, TETRAFI_ORDER_ID (an order of
// yours) and TETRAFI_QUOTE_ID (a quote of yours); TETRAFI_BASE_URL is optional. Calls that cancel,
// adjust or place run only with TETRAFI_PLACE_ORDER=1.
import { randomBytes } from 'node:crypto';
import { call } from './request-helper.mjs';

// #region order-status
const id = process.env.TETRAFI_ORDER_ID;
const order = await call('GET', `/api/v1/orders/${id}`);
console.log(JSON.stringify(order, null, 2));
// #endregion

// #region orders-list
// Newest first, a page at a time, until nextCursor reads null.
let path = '/api/v1/orders?limit=20';
while (path) {
  const page = await call('GET', path);
  console.log(JSON.stringify(page, null, 2));
  path = page.nextCursor && `/api/v1/orders?limit=20&cursor=${page.nextCursor}`;
}
// #endregion

// #region order-history
const workspace = process.env.TETRAFI_WORKSPACE_ID;
const history = await call('GET', `/api/v1/workspaces/${workspace}/events`
  + `?subjectType=order&subjectId=${order.orderId}`);
console.log(JSON.stringify(history, null, 2));
// #endregion

// #region order-recover-by-quote
const byQuote = `/api/v1/orders/by-quote/${process.env.TETRAFI_QUOTE_ID}`;
const found = await call('GET', byQuote);
console.log(JSON.stringify(found, null, 2));
// #endregion

if (process.env.TETRAFI_PLACE_ORDER !== '1') {
  console.error('Stopped before changing orders: set TETRAFI_PLACE_ORDER=1.');
  process.exit(0);
}

// #region order-cancel
const orderId = process.env.TETRAFI_ORDER_ID;
const cancelKey = randomBytes(16).toString('hex'); // a cancel takes its own key
const cancelled = await call('POST', `/api/v1/orders/${orderId}/cancel`,
  undefined, { 'Idempotency-Key': cancelKey });
console.log(JSON.stringify(cancelled, null, 2));
// #endregion

// #region order-cancel-replay
// Sent again under the same key: the first answer again, nothing cancelled
// twice.
const again = await call('POST', `/api/v1/orders/${orderId}/cancel`,
  undefined, { 'Idempotency-Key': cancelKey });
console.log(JSON.stringify(again, null, 2));
// #endregion

// #region order-cancel-refused
// A new cancel of an order that already ended is refused.
try {
  await call('POST', `/api/v1/orders/${orderId}/cancel`, undefined, {
    'Idempotency-Key': randomBytes(16).toString('hex'),
  });
} catch (refused) {
  console.log(refused.message);
}
// #endregion

// #region orders-cancel-many
// Every working order holding your reference, even one whose placement
// timed out. {} cancels every working order of the workspace.
const result = await call('POST', '/api/v1/orders:cancel', {
  clientOrderId: 'bot-0001',
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(result, null, 2));
// #endregion

// #region order-held-route
// Only a held two-leg route can be completed (retry) or sold back.
try {
  await call('POST', `/api/v1/orders/${orderId}/retry`, undefined, {
    'Idempotency-Key': randomBytes(16).toString('hex'),
  });
} catch (refused) {
  console.log(refused.message);
}
// #endregion

// #region order-adjust
// A new price on a working limit order: the new total quantity and
// price, on the venue's lot step and tick.
const adjustPath = `/api/v1/orders/${process.env.TETRAFI_ORDER_ID}/adjust`;
const adjusted = await call('POST', adjustPath, {
  limitPrice: '1450.1', quantity: '0.003',
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(adjusted, null, 2));
// #endregion

// #region order-idempotent-replay
// A timeout, a 5xx, 409 IDEMPOTENCY_* or an unreadable answer does not
// prove the order failed: send the same key and body again.
const key = randomBytes(16).toString('hex');
const body = { kind: 'quote', quoteId: process.env.TETRAFI_QUOTE_ID };
const first = await call('POST', '/api/v1/orders', body, {
  'Idempotency-Key': key,
});
// The same body and key again: the same order, and nothing else placed.
const replayed = await call('POST', '/api/v1/orders', body, {
  'Idempotency-Key': key,
});
console.log(replayed.orderId === first.orderId, JSON.stringify(replayed));
// #endregion

// #region order-idempotency-conflict
// The same key with a different body places nothing.
try {
  await call('POST', '/api/v1/orders', { ...body, clientOrderId: 'bot-0002' }, {
    'Idempotency-Key': key,
  });
} catch (refused) {
  console.log(refused.message);
}
// #endregion
