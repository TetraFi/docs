// The Prices and quotes guides' calls: pairs and assets, prices and their stream, quote requests
// with each filter, the quote stream and subscription, and requotes. Each region is one step a
// guide shows; `call` and `stream` are the request and stream helpers (request-helper.mjs), shown
// once per page in "Set up the request helper" and "Set up the stream helper".
//
// Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET and TETRAFI_QUOTE_ID (a quote your key requested,
// q_… or mq_…); TETRAFI_BASE_URL is optional. A key sends one live quote request every 3 seconds,
// so the script waits between them (TETRAFI_PACE_SECONDS). Nothing here places an order: the one
// order request is for a quote that already expired.
import { randomBytes } from 'node:crypto';
import { call, stream } from './request-helper.mjs';

const paceMs = Number(process.env.TETRAFI_PACE_SECONDS ?? 3) * 1000;
const pace = () => new Promise((done) => setTimeout(done, paceMs));

// #region pairs-list
const pairs = await call('GET', '/api/v1/pairs?sellAsset=USDC&buyAsset=USDT');
console.log(JSON.stringify(pairs, null, 2));
// #endregion

// #region assets-list
const assets = await call('GET', '/api/v1/assets');
console.log(JSON.stringify(assets, null, 2));
// #endregion

// #region search-prices
const prices = await call('GET', '/api/v1/prices?base=USDC&quote=USDT');
console.log(JSON.stringify(prices, null, 2));
// #endregion

// #region prices-by-kind
const byKind = await call('GET',
  '/api/v1/prices?base=USDC&quote=USDT&priceKind=firm,executable');
console.log(JSON.stringify(byKind, null, 2));
// #endregion

// #region price-stream
// Two markets on one stream. Print ten frames, then close it.
const path = '/api/v1/prices/stream?pairs=BTC~USDT,ETH~USDC&depth=1'
  + '&throttleMs=1000';
let frames = 0;
for await (const { event, data } of stream('GET', path)) {
  console.log(event, data.seq, data.computedAt);
  if (++frames === 10) break;
}
// #endregion

// #region search-sell-exact
const sellExact = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDC' }, buy: { asset: 'USDT' },
  sellAmount: '10',
});
console.log(JSON.stringify(sellExact, null, 2));
// #endregion
await pace();

// #region search-buy-exact
const buyExact = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDT' }, buy: { asset: 'BTC' },
  buyAmount: '0.0002',
});
console.log(JSON.stringify(buyExact, null, 2));
// #endregion
await pace();

// #region search-stream
// Each quote arrives as its own event; `complete` carries the whole set.
const streamed = stream('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDC' }, buy: { asset: 'USDT' },
  sellAmount: '10',
});
for await (const { event, data } of streamed) {
  if (event === 'quote' || event === 'marketQuote') {
    console.log(event, data.quoteId ?? data.marketQuoteId);
  } else if (event === 'complete') {
    console.log(JSON.stringify(data, null, 2));
  }
}
// #endregion
await pace();

// #region search-firm-only
const firmOnly = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDC' }, buy: { asset: 'USDT' },
  sellAmount: '10', types: ['firm'],
});
console.log(JSON.stringify(firmOnly, null, 2));
// #endregion
await pace();

// #region search-single-chain
const singleChain = await call('POST', '/api/v1/quotes', {
  kind: 'pair',
  sell: { asset: 'USDC', network: 'eip155:1' },
  buy: { asset: 'USDT', network: 'eip155:1' },
  sellAmount: '10',
  filters: { locations: ['singleChain'] },
});
console.log(JSON.stringify(singleChain, null, 2));
// #endregion
await pace();

// #region search-cross-chain
const crossChain = await call('POST', '/api/v1/quotes', {
  kind: 'pair',
  sell: { asset: 'USDC', network: 'eip155:1' },
  buy: { asset: 'USDC', network: 'eip155:8453' },
  sellAmount: '40',
  filters: { locations: ['crossChain'] },
});
console.log(JSON.stringify(crossChain, null, 2));
// #endregion
await pace();

// #region search-off-chain
const offChain = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USD' }, buy: { asset: 'BTC' },
  sellAmount: '60000', filters: { locations: ['offChain'] },
});
console.log(JSON.stringify(offChain, null, 2));
// #endregion
await pace();

// #region venues-list
const venues = await call('GET', '/api/v1/venues?limit=100');
console.log(JSON.stringify(venues, null, 2));
// #endregion

// #region search-modalities
const byModality = await call('POST', '/api/v1/quotes', {
  kind: 'pair',
  sell: { asset: 'USDC', network: 'eip155:1' },
  buy: { asset: 'USDT', network: 'eip155:1' },
  sellAmount: '15',
  filters: { locations: ['singleChain'], modalities: ['amm'] },
});
console.log(JSON.stringify(byModality, null, 2));
// #endregion
await pace();

// #region search-venue-include
const onlyKraken = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDC' }, buy: { asset: 'USDT' },
  sellAmount: '10',
  filters: { venues: { include: ['kraken-orderbook'] } },
});
console.log(JSON.stringify(onlyKraken, null, 2));
// #endregion
await pace();

// #region search-venue-exclude
const withoutSelini = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDC' }, buy: { asset: 'USDT' },
  sellAmount: '20',
  filters: { venues: { exclude: ['selini-rfq'] } },
});
console.log(JSON.stringify(withoutSelini, null, 2));
// #endregion
await pace();

// #region search-native-only
// Each quote's sell.variant and buy.variant name the form it trades;
// ETH on the buy side stays ETH, never WETH.
const nativeOnly = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDC' }, buy: { asset: 'ETH' },
  sellAmount: '10', filters: { variants: { buy: 'nativeOnly' } },
});
console.log(JSON.stringify(nativeOnly, null, 2));
// #endregion
await pace();

// #region search-sort-fastest
const fastest = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDC' }, buy: { asset: 'ETH' },
  sellAmount: '10', sort: 'fastest',
});
console.log(JSON.stringify(fastest, null, 2));
// #endregion
await pace();

// #region search-price-protection
// Buy exactly 20 USDT: maxPay is each market quote's estimate plus 0.5%.
// On a sellAmount request, the same field sets minReceive.
const protectedBuy = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'ETH' }, buy: { asset: 'USDT' },
  buyAmount: '20', slippageBps: 50,
});
console.log(JSON.stringify(protectedBuy, null, 2));
// #endregion
await pace();

// #region quote-subscribe
// A window ends after 60 seconds with subscriptionEnded: subscribe again.
const subscription = {
  kind: 'pair', sell: { asset: 'USDC' }, buy: { asset: 'USDT' },
  sellAmount: '10', subscribe: 'PT60S',
};
for (let window = 0; window < 3; window += 1) {
  const events = stream('POST', '/api/v1/quotes', subscription);
  for await (const { event, data } of events) {
    console.log(event, JSON.stringify(data).slice(0, 100));
  }
}
// #endregion
await pace();

// #region requote-again
// The same venue, pair and amount: a new quote whose requoteOf names yours.
const fresh = await call('POST', '/api/v1/quotes', {
  kind: 'requote', requote: process.env.TETRAFI_QUOTE_ID,
});
console.log(JSON.stringify(fresh, null, 2));
// #endregion
await pace();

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
