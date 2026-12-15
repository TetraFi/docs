// The Place orders guides' calls: market, request for quote, limit, end at a set time, stop and
// trailing stop, order lists, TWAP and a sweep across venues. Each region is one step a guide
// shows; `call` is the request helper (request-helper.mjs), shown once per page in "Set up the
// request helper".
//
// Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is optional. Every call that
// places an order runs only with TETRAFI_PLACE_ORDER=1; without it the script reads the pair and
// asks for quotes, then stops. TETRAFI_ACCOUNT_ID names your exchange account (acct_…).
import { randomBytes } from 'node:crypto';
import { call, stream } from './request-helper.mjs';

process.env.TETRAFI_ACCOUNT_ID ??= 'acct_0123456789abcdef0123456789abcdef';

// #region market-order-quote
const quotes = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDC' }, buy: { asset: 'USDT' },
  sellAmount: '10', types: ['market'], slippageBps: 50,
});
console.log(JSON.stringify(quotes, null, 2));
// #endregion

// #region rfq-quotes
const firm = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'AAVE' }, buy: { asset: 'USD' },
  sellAmount: '0.0221', types: ['firm'],
});
console.log(JSON.stringify(firm, null, 2));
// #endregion

// #region pair-order-types
const pairs = await call('GET', '/api/v1/pairs?sellAsset=ETH&buyAsset=USDT');
console.log(JSON.stringify(pairs, null, 2));
// #endregion

if (process.env.TETRAFI_PLACE_ORDER !== '1') {
  console.error('Stopped before ordering: set TETRAFI_PLACE_ORDER=1 to place orders.');
  process.exit(0);
}

// #region market-order-place
// The first market quote you can order now. Save the key with the body
// before you send: a retry sends exactly these.
const quote = quotes.marketQuotes.find((q) => q.next.kind === 'order');
const body = {
  kind: 'market', marketQuoteId: quote.marketQuoteId, slippageBps: 50,
};
const key = randomBytes(16).toString('hex');
const order = await call('POST', '/api/v1/orders', body, {
  'Idempotency-Key': key,
});
console.log(JSON.stringify(order, null, 2));
// #endregion

// #region rfq-order
const firmQuote = firm.quotes.find((q) => q.next.kind === 'order');
const accepted = await call('POST', '/api/v1/orders', {
  kind: 'quote', quoteId: firmQuote.quoteId,
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(accepted, null, 2));
// #endregion

// #region limit-order-place
const limit = await call('POST', '/api/v1/orders', {
  kind: 'limit', base: 'ETH', quote: 'USDT', side: 'buy',
  quantity: '0.002', limitPrice: '1449.4', timeInForce: 'gtc',
  venues: [process.env.TETRAFI_ACCOUNT_ID],
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(limit, null, 2));
// #endregion

// #region limit-order-expire-at
const dated = await call('POST', '/api/v1/orders', {
  kind: 'limit', base: 'ETH', quote: 'USDT', side: 'buy',
  quantity: '0.002', limitPrice: '1385', timeInForce: 'gtc',
  expireAt: '2026-12-14T20:34:00Z', venues: [process.env.TETRAFI_ACCOUNT_ID],
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(dated, null, 2));
// #endregion

// #region stop-order-place
let stop = await call('POST', '/api/v1/orders', {
  kind: 'stop', sell: { asset: 'ETH' }, buy: { asset: 'USDT' },
  sellAmount: '0.002', venues: [process.env.TETRAFI_ACCOUNT_ID],
  trigger: { price: '1436.9', reference: 'bid' },
  then: { kind: 'market' },
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(stop, null, 2));
// #endregion

// #region stop-order-read
stop = await call('GET', stop.statusUrl);
console.log(JSON.stringify(stop, null, 2));
// #endregion

// #region trailing-stop-place
const trailing = await call('POST', '/api/v1/orders', {
  kind: 'trailingStop', sell: { asset: 'ETH' }, buy: { asset: 'USDT' },
  sellAmount: '0.002', venues: [process.env.TETRAFI_ACCOUNT_ID],
  trigger: { trailing: { offsetBps: 9 }, reference: 'bid' },
  then: { kind: 'market' },
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(trailing, null, 2));
// #endregion

// #region order-list-place
// A bracket: buy at a limit, then sell above (takeProfit) or below
// (stopLoss), whichever triggers first.
const exitLeg = {
  sell: { asset: 'ETH' }, buy: { asset: 'USDC' }, sellAmount: '0.00499',
  venues: [process.env.TETRAFI_ACCOUNT_ID],
  then: { kind: 'market', slippageBps: 20 },
};
const bracket = await call('POST', '/api/v1/orders', {
  kind: 'bracket',
  entry: {
    kind: 'limit', base: 'ETH', quote: 'USDC', side: 'buy',
    quantity: '0.005', limitPrice: '1419.09', timeInForce: 'gtc',
    venues: [process.env.TETRAFI_ACCOUNT_ID],
  },
  takeProfit: { ...exitLeg, trigger: { price: '1420.59', reference: 'bid' } },
  stopLoss: {
    kind: 'stop', ...exitLeg,
    trigger: { price: '1417.18', reference: 'bid' },
  },
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(bracket, null, 2));
// #endregion

// #region twap-place
const twap = await call('POST', '/api/v1/orders', {
  kind: 'twap', sell: { asset: 'USDT' }, buy: { asset: 'ETH' },
  buyAmount: '0.004', venues: [process.env.TETRAFI_ACCOUNT_ID],
  schedule: { durationSeconds: 120, intervalSeconds: 60 },
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(twap, null, 2));
// #endregion

// #region sweep-place
let sweep = await call('POST', '/api/v1/orders', {
  kind: 'market', sell: { asset: 'USDC' }, buy: { asset: 'USDT' },
  sellAmount: '6', slippageBps: 50, routing: 'smart', timeInForce: 'ioc',
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(sweep, null, 2));
// #endregion

// #region sweep-read
sweep = await call('GET', sweep.statusUrl);
console.log(JSON.stringify(sweep, null, 2));
// #endregion

// #region quote-subscribe-best
// Subscribe for 20 seconds; order the first quote a summary names as
// executableNow.
let best;
const pushes = stream('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDC' }, buy: { asset: 'USDT' },
  sellAmount: '10', subscribe: 'PT20S', throttle: 'PT0.25S',
});
for await (const { event, data } of pushes) {
  best = event === 'summary' ? data.best[0]?.executableNow : undefined;
  if (best) break;
}
const bestOrder = await call('POST', '/api/v1/orders', {
  kind: 'market', marketQuoteId: best, slippageBps: 30,
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(bestOrder, null, 2));
// #endregion
process.env.TETRAFI_MARKET_QUOTE_ID ??= best;

// #region slippage-order-latest
// The latest marketQuoteId your subscription pushed, at 30 basis points.
const latestOrder = await call('POST', '/api/v1/orders', {
  kind: 'market', marketQuoteId: process.env.TETRAFI_MARKET_QUOTE_ID,
  slippageBps: 30,
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(latestOrder, null, 2));
// #endregion

// #region slippage-pay-exact
// Quote 1,000 USDC to receive, keep a quote that delivers exactly that, and
// order it at 30 basis points: the slippage moves what you pay.
const payOut = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDT' }, buy: { asset: 'USDC' },
  buyAmount: '1000',
});
const exact = payOut.marketQuotes.find((q) => q.exactness?.kind === 'exact');
const exactOrder = await call('POST', '/api/v1/orders', {
  kind: 'market', marketQuoteId: exact.marketQuoteId, slippageBps: 30,
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(exactOrder, null, 2));
// #endregion
