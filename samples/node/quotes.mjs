// The Prices and quotes guides' calls. Each region is one step a guide shows; `call` is the
// request helper (request-helper.mjs), shown once per page in "Set up the request helper".
//
// Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET and TETRAFI_QUOTE_ID (a quote your key requested,
// q_… or mq_…); TETRAFI_BASE_URL is optional. Nothing here places an order: the one order request
// is for a quote that already expired.
import { randomBytes } from 'node:crypto';
import { call } from './request-helper.mjs';

// #region requote-again
// The same venue, pair and amount: a new quote whose requoteOf names yours.
const fresh = await call('POST', '/api/v1/quotes', {
  kind: 'requote', requote: process.env.TETRAFI_QUOTE_ID,
});
console.log(JSON.stringify(fresh, null, 2));
// #endregion

// #region requote-protection
// A market quote requoted at 50 basis points: minReceive 0.5% below the
// estimate, rounded up.
const protectedQuote = await call('POST', '/api/v1/quotes', {
  kind: 'requote', requote: process.env.TETRAFI_QUOTE_ID, slippageBps: 50,
});
console.log(JSON.stringify(protectedQuote, null, 2));
// #endregion

// #region requote-expired
// Ordering a market quote after its orderableUntil is refused; nothing is
// sent. Requote the same id instead (above).
try {
  await call('POST', '/api/v1/orders', {
    kind: 'market', marketQuoteId: process.env.TETRAFI_QUOTE_ID,
    slippageBps: 50,
  }, { 'Idempotency-Key': randomBytes(16).toString('hex') });
} catch (refused) {
  console.log(refused.message);
}
// #endregion
