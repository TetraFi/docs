// The Conventions page's calls: page through the asset list, send your own X-Request-Id and read
// the rate-limit headers, and read a price as a decimal string. Each region is one example the
// page shows; `call` is the request helper (request-helper.mjs), shown once per page in "Set up
// the request helper". Every call is a read.
//
// Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is optional.
import { call } from './request-helper.mjs';

// #region conventions-paging
// Pass nextCursor back as cursor until it is null. After the list changes, a
// cursor answers 409 CURSOR_STALE: start again from the first page.
const first = '/api/v1/assets?limit=5';
let path = first;
while (path) {
  let page;
  try {
    page = await call('GET', path);
  } catch (refused) {
    if (!refused.message.includes('CURSOR_STALE')) throw refused;
    path = first;
    continue;
  }
  console.log(JSON.stringify(page, null, 2));
  path = page.nextCursor && `${first}&cursor=${page.nextCursor}`;
}
// #endregion

// #region conventions-request-id
// The answer's x-request-id echoes yours; RateLimit-Policy and RateLimit say
// how much this key has left before a 429. call.headers holds them.
const assets = await call('GET', '/api/v1/assets?limit=1', undefined,
  { 'X-Request-Id': 'my-req-0001' });
for (const name of ['x-request-id', 'RateLimit-Policy', 'RateLimit']) {
  console.log(`${name}: ${call.headers.get(name)}`);
}
console.log(JSON.stringify(assets, null, 2));
// #endregion

// #region conventions-values
// Prices and amounts are decimal strings, never JSON numbers: keep them as
// strings or use a decimal library, never Number(). Times are RFC 3339 UTC.
const prices = await call('GET', '/api/v1/prices?base=USDC&quote=USDT');
console.log(JSON.stringify(prices, null, 2));
const mid = prices.referenceMid.price; // a string: keep it one
// #endregion
