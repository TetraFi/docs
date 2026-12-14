// The Credit accounts guide's calls: quote on a credit account, read a credit refusal, order
// inside the quote's settlement window, read an order refusal, then read the trade's obligations
// and the account's credit. Each region is one step the guide shows; `call` is the request helper
// (request-helper.mjs), shown once per page in "Set up the request helper".
//
// Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET and TETRAFI_WORKSPACE_ID; TETRAFI_BASE_URL is
// optional. The quotes are reads of a price; the order runs only with TETRAFI_PLACE_ORDER=1.
import { randomBytes } from 'node:crypto';
import { call } from './request-helper.mjs';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// #region credit-quote-funding
// Each market quote says how it is funded (fundingModel, creditPortion,
// creditCheck) and, when it settles later, its settlement.window.
const quotes = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDT' }, buy: { asset: 'BTC' },
  sellAmount: '10', filters: { venues: { include: ['selini-rfq'] } },
});
console.log(JSON.stringify(quotes, null, 2));
// #endregion

await sleep(Number(process.env.TETRAFI_PACE_SECONDS ?? 2) * 1000);

// #region credit-quote-refusal
// A quote that cannot be ordered says why in sourceRefusal. On a credit
// account, creditRefusal.fix is the way forward.
const large = await call('POST', '/api/v1/quotes', {
  kind: 'pair', sell: { asset: 'USDT' }, buy: { asset: 'BTC' },
  sellAmount: '1000', filters: { venues: { include: ['selini-rfq'] } },
});
for (const quote of large.marketQuotes) {
  if (quote.sourceRefusal) {
    console.log(JSON.stringify(quote.sourceRefusal, null, 2));
  }
}
// #endregion

if (process.env.TETRAFI_PLACE_ORDER !== '1') {
  console.error('Stopped before ordering: set TETRAFI_PLACE_ORDER=1 to place orders.');
  process.exit(0);
}

// #region credit-order-window
// Consent to the quote's window (undefined: the quote's own). If it changed
// first, the answer is 409 SETTLEMENT_WINDOW_CHANGED and nothing was sent.
const quote = quotes.marketQuotes.find((q) => q.next.kind === 'order');
const window = quote.settlement.window?.windowId;

async function order(settlementWindowId) {
  const body = { kind: 'market', marketQuoteId: quote.marketQuoteId,
    slippageBps: 30, ...(settlementWindowId && { settlementWindowId }) };
  const key = randomBytes(16).toString('hex');
  try {
    return await call('POST', '/api/v1/orders', body,
      { 'Idempotency-Key': key });
  } catch (refused) { // "409 {…}": the status, then the body
    return JSON.parse(refused.message.slice(refused.message.indexOf(' ')));
  }
}

let placed = await order(window);
if (placed.error === 'SETTLEMENT_WINDOW_CHANGED') {
  const current = placed.details.currentWindow;
  console.log(JSON.stringify(current, null, 2)); // show whoever decides
  placed = await order(current.windowId);
}
console.log(JSON.stringify(placed, null, 2));
// #endregion

// #region credit-order-refusals
// Nothing was sent on any of these; each names what passes.
const details = placed.details ?? {};
switch (placed.error) {
  case 'CREDIT_LIMIT_BREACH':
  case 'CREDIT_READ_UNAVAILABLE':
    console.log(JSON.stringify(details.creditRefusal.fix, null, 2));
    break;
  case 'VENUE_PREFUNDED_BALANCE_INSUFFICIENT':
    console.log(details.maxAmount, details.maxAmountAsset);
    break;
  case 'LP_CREDIT_EXHAUSTED':
    console.log('Lower the amount, or choose another quote.');
    break;
  case 'SETTLEMENT_WINDOW_CHANGED':
    console.log(JSON.stringify(details.currentWindow, null, 2));
    break;
}
// #endregion
if (placed.error) process.exit(1);

// #region credit-trade-readback
// After the fill: the obligations covering the trade, and the account's
// credit now including it. A venue trade's tradeId is its operation id.
let read = await call('GET', `/api/v1/orders/${placed.orderId}`);
while (!read.operation?.operationId) {
  await new Promise((done) => setTimeout(done, 2000));
  read = await call('GET', `/api/v1/orders/${placed.orderId}`);
}
const trade = read.operation.operationId;
const ws = `/api/v1/workspaces/${process.env.TETRAFI_WORKSPACE_ID}`;
const due = await call('GET', `${ws}/trades/${trade}/settlement/obligations`);
console.log(JSON.stringify(due, null, 2));
const account = quote.creditCheck.venueAccountId;
const credit = await call('GET', `${ws}/venue-accounts/${account}/credit`);
console.log(JSON.stringify(credit, null, 2));
// #endregion
