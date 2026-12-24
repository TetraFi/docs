// One shared fixture story for the API reference's examples, so an id in one answer is the id in the next request
// (docs-readability v1, draft-reference-lists §8.2): one workspace buys 0.00045 BTC with USDT on one Binance venue
// account, from a market quote, and follows the order to the end.
//
// The order answer is a real answer: GET /api/v1/orders/{orderId} on a TetraFi test stack, 2026-12-13 (Binance
// testnet), with its ids replaced by the story's ids, the
// placer shown as an API key (these pages are for keys) and the venue's testnet labels kept as returned. Nothing
// else is changed. sync-contract checks every key of every example against the spec (EXAMPLE_FIELD_UNKNOWN).

export const IDS = {
  // The story's workspace: every `{workspaceId}` path and `workspaceId` field in the examples.
  workspace: '6f1c2a7e-3b4d-4c8e-9a51-2d7e0b9c4f10',
  account: 'acct_7c1e9a40b2d35f6e8a01c4d79b2e3f58',
  quoteRequest: 'rq_01JH8Z3K5M7N9P1Q3R5S7T9V1W',
  marketQuote: 'mq_01JH8Z3K6A2B4C6D8E0F2G4H6J',
  order: '0193c4b2-7e15-7a3c-9d2e-5f8a1b6c4e70',
  child: '0193c4b2-7e16-7c55-8a40-1d9e3b7f2a61',
  part: '4d0c8f27-91ab-5e36-8b7d-2f6a9c1e5b40',
  fill: '0193c4b2-7e2a-79d0-b3c1-6e5f4a8d9c02',
  venueAccount: '8f3a2c71-5d4e-4b09-a6c8-2e1f7d9b0c35',
  apiKey: 'a1b2c3d4',
  preTradeEvidence: '0193c4b2-7e14-7f20-a1b5-4c3d2e1f0a98',
  clientOrderId: 'bot-0001',
  // The venue connection of that account (the same id the Accounts section's examples use).
  connection: 'c41d7e2a-9b85-4f06-a3e1-7d2c5b9f0e64',
  // A price level's id is opaque; this one has the format GET /prices returns.
  level: 'lv_v1~binance-orderbook~6f1c2a7e-3b4d-4c8e-9a51-2d7e0b9c4f10~BTC~USDT~a~0.00045~47926.76~9b1f…',
};

const VENUE = { id: 'binance-orderbook-testnet', executionTypeId: 'binance-orderbook', name: 'Binance Exchange (testnet)', venueId: 'binance',
  venueName: 'Binance Exchange (testnet)', modality: 'orderBook', protocolVersion: null, logoUrl: null, networkClass: 'testnet' };
const PRICE = { amount: '47926.76', base: 'BTC', quote: 'USDT' };

// The market order body, one per shape (the keys are the shape titles: the example picker shows the key).
export const MARKET_REQUESTS = {
  'From a market quote': { kind: 'market', marketQuoteId: IDS.marketQuote, slippageBps: 50, clientOrderId: IDS.clientOrderId },
  'At a price level': { kind: 'market', levelId: IDS.level, buyAmount: '0.00045', clientOrderId: IDS.clientOrderId },
  Direct: { kind: 'market', sell: { asset: 'USDT' }, buy: { asset: 'BTC' }, buyAmount: '0.00045', venues: [IDS.account], slippageBps: 50, clientOrderId: IDS.clientOrderId },
};

// The order the first request placed, as Get order reads it once it is final.
export const MARKET_ORDER = {
  mode: 'basic', orderId: IDS.order, kind: 'market', status: 'filled', terminal: true, pendingAction: null, timeInForce: 'ioc', limitPrice: null,
  priceTick: { base: 'BTC', quote: 'USDT', tick: '0.01' }, quantity: '0.00045', quantityAsset: { asset: 'BTC' },
  asked: { side: 'receive', amount: { asset: 'BTC', amount: '0.00045' } },
  filledQuantity: '0.00045', filledQuoteAmount: { asset: 'USDT', amount: '21.567042' }, remainingQuantity: '0', averagePrice: PRICE,
  parts: [{ partId: IDS.part, executorKind: 'exchange', detailKind: 'exchange', venue: VENUE,
    location: { kind: 'venueAccount', venueAccountId: IDS.venueAccount, accountId: IDS.account }, status: 'filled', priceKind: 'firm',
    quantity: { asset: 'BTC', amount: '0.00045' }, filled: { asset: 'BTC', amount: '0.00045' }, averagePrice: PRICE, averagePriceBasis: 'allIn',
    fees: [{ kind: 'trading', amount: '0', asset: 'BTC', includedInPrice: false, takenFrom: 'receive', usd: { valuation: 'pending' } }],
    limitedBy: null, reason: null, watch: null, triesShown: 1, triesTotal: 1,
    detail: { detailKind: 'exchange', venueOrders: [{ childId: IDS.child, attempt: 1, venueOrderId: '3929189', replaced: [], side: 'buy',
      quantity: '0.00045', limitPrice: '48166.39', restingQuantity: '0', sentAs: 'protectiveLimit', boundBy: 'size', timeInForce: 'ioc', status: 'filled',
      filledQuantity: '0.00045', averagePrice: PRICE,
      fees: [{ kind: 'trading', amount: '0', asset: 'BTC', includedInPrice: false, takenFrom: 'receive', usd: { valuation: 'pending' } }],
      acknowledgedAt: '2026-12-13T15:42:27.335749Z' }], moves: { count: 0 } } }],
  marketQuoteId: IDS.marketQuote, quoteRequestId: IDS.quoteRequest, clientOrderId: IDS.clientOrderId, createdAt: '2026-12-13T15:42:26.702740Z',
  base: 'BTC', quote: 'USDT', side: 'buy', statusUrl: `/api/v1/orders/${IDS.order}`, verifiedAt: '2026-12-13T15:42:27.036209Z', origin: 'tetrafi',
  placedBy: { kind: 'apiKey', keyId: IDS.apiKey, name: 'trading-bot' },
  preTradeCheck: { result: 'passed', at: '2026-12-13T15:42:26.829721Z', evidenceId: IDS.preTradeEvidence },
  reference: { kind: 'marketQuote', id: IDS.marketQuote, price: { amount: '47926.76000000000000000001043', base: 'BTC', quote: 'USDT' }, observedAt: '2026-12-13T15:42:25.316Z' },
  updatedAt: '2026-12-13T15:42:27.472397Z', version: 4, endedAt: '2026-12-13T15:42:27.317500Z', endReason: 'ORDER_FILLED', fundingModel: 'prefunded',
  venue: VENUE, venues: [VENUE], executionMethod: 'Order book',
  fills: [{ fillId: IDS.fill, childId: IDS.child, partId: IDS.part, venueOrderId: '3929189', legId: 'leg_0', quantity: { asset: 'BTC', amount: '0.00045' },
    quoteAmount: { asset: 'USDT', amount: '21.567042' }, side: 'buy', price: PRICE, venue: VENUE, at: '2026-12-13T15:42:27.168Z', basis: 'trade',
    tradeId: '888924', fee: { amount: '0', asset: 'BTC', takenFrom: 'receive', usd: { valuation: 'pending' } }, liquidity: 'taker' }],
  fillsScope: 'all', fillCount: 1, fillsRecorded: true, firstFillAt: '2026-12-13T15:42:27.168Z', quotedBuyAmount: null, done: { spent: { asset: 'USDT', amount: '21.567042' }, received: { asset: 'BTC', amount: '0.00045' } },
  fees: [{ kind: 'trading', amount: '0', asset: 'BTC', includedInPrice: false, takenFrom: 'receive', usd: { valuation: 'pending' } }],
  unrecordedFees: [], feesInPrice: [], settlesBy: null,
  routing: 'venues', sell: { asset: 'USDT' }, buy: { asset: 'BTC' }, buyAmount: '0.00045',
  slippage: { requestedBps: 50, appliedBps: 50, appliedFrom: 'order', realisedBps: 0, against: 'quoted' },
  maxPay: { asset: 'USDT', amount: '21.674877' }, protectionBasis: { asset: 'USDT', amount: '21.567042' },
};

// List orders: a first page holding that order, the last page (no next cursor).
export const ORDER_PAGE = { items: [MARKET_ORDER], nextCursor: null };

// ---- The other order types (Place order pages) -----------------------------------------------------------------
// The same workspace, account and pair (BTC/USDT on the one Binance venue account), each order its own id and
// clientOrderId. Prices sit either side of the story's fill at 47926.76. The answers are what a placement answers
// while the order keeps working (202, `pending`), cut to the Order's essentials: built from the spec and the rfq
// admission rules, not captured. Read the order with Get order for everything else.
export const KIND_IDS = {
  firmQuote: 'q_01JH8Z3K7B3C5D7E9F1G3H5J7K',
  limit: '0193c4b2-8a01-7b10-9c21-3d4e5f6a7b81',
  stop: '0193c4b2-8a02-7c20-8d31-4e5f6a7b8c92',
  takeProfit: '0193c4b2-8a03-7d30-9e41-5f6a7b8c9da3',
  trailingStop: '0193c4b2-8a04-7e40-8f51-6a7b8c9d0eb4',
  twap: '0193c4b2-8a05-7f50-9a61-7b8c9d0e1fc5',
  oco: '0193c4b2-8a06-7a60-8b71-8c9d0e1f2ad6',
  oto: '0193c4b2-8a07-7b70-9c81-9d0e1f2a3be7',
  bracket: '0193c4b2-8a08-7c80-8d91-0e1f2a3b4cf8',
};

const SELL_BTC = { sell: { asset: 'BTC' }, buy: { asset: 'USDT' }, sellAmount: '0.00045', venues: [IDS.account] };
const BUY_LIMIT = { kind: 'limit', base: 'BTC', quote: 'USDT', side: 'buy', limitPrice: '47000.00', quantity: '0.00045', venues: [IDS.account], timeInForce: 'gtc' };
const SELL_LIMIT = { kind: 'limit', base: 'BTC', quote: 'USDT', side: 'sell', limitPrice: '50300.00', quantity: '0.00045', venues: [IDS.account], timeInForce: 'gtc' };
const STOP_LOSS = { ...SELL_BTC, trigger: { price: '45500.00' }, then: { kind: 'market', slippageBps: 50 } };
const TAKE_PROFIT = { ...SELL_BTC, trigger: { price: '50300.00' }, then: { kind: 'limit', limitPrice: '50250.00', timeInForce: 'gtc' } };

// One request per order type (a limit order has two: its shapes). Keys are the example picker's names.
export const KIND_REQUESTS = {
  quote: { 'Take a firm quote': { kind: 'quote', quoteId: KIND_IDS.firmQuote, clientOrderId: 'bot-0002' } },
  limit: {
    'One account': { ...BUY_LIMIT, clientOrderId: 'bot-0003' },
    'Smart sweep': { kind: 'limit', base: 'BTC', quote: 'USDT', side: 'buy', limitPrice: '47950.00', quantity: '0.00045', routing: 'smart', timeInForce: 'ioc', clientOrderId: 'bot-0004' },
  },
  stop: { 'Sell if the price falls': { kind: 'stop', ...STOP_LOSS, clientOrderId: 'bot-0005' } },
  takeProfit: { 'Sell at your target': { kind: 'takeProfit', ...TAKE_PROFIT, clientOrderId: 'bot-0006' } },
  trailingStop: { 'Trail 2% below the best price': { kind: 'trailingStop', ...SELL_BTC, trigger: { trailing: { offsetBps: 200 } }, then: { kind: 'market' }, clientOrderId: 'bot-0007' } },
  twap: { 'Buy over an hour': { kind: 'twap', sell: { asset: 'USDT' }, buy: { asset: 'BTC' }, buyAmount: '0.009', venues: [IDS.account],
    schedule: { durationSeconds: 3600, intervalSeconds: 300 }, slippageBps: 30, clientOrderId: 'bot-0008' } },
  oco: { 'Take profit or stop the loss': { kind: 'oco', legs: [{ ...SELL_LIMIT, clientOrderId: 'bot-0009' }, { kind: 'stop', ...STOP_LOSS }] } },
  oto: { 'Buy, then sell what filled': { kind: 'oto', first: { ...BUY_LIMIT, clientOrderId: 'bot-0010' },
    then: { ...SELL_LIMIT, limitPrice: '49500.00' }, thenSizing: 'matchFill' } },
  bracket: { 'Buy with both exits': { kind: 'bracket', entry: { ...BUY_LIMIT, clientOrderId: 'bot-0011' }, takeProfit: TAKE_PROFIT, stopLoss: { kind: 'stop', ...STOP_LOSS } } },
};

// What placing it answers while it works (202): the Order's essentials.
const pending = (kind, clientOrderId, extra = {}) => ({ orderId: KIND_IDS[kind], clientOrderId, kind, status: 'pending', terminal: false,
  filledQuantity: '0', averagePrice: null, fees: [], createdAt: '2026-12-13T15:50:04.118204Z', ...extra, statusUrl: `/api/v1/orders/${KIND_IDS[kind]}` });
export const KIND_ANSWERS = {
  limit: pending('limit', 'bot-0003', { base: 'BTC', quote: 'USDT', side: 'buy', quantity: '0.00045', limitPrice: '47000.00', timeInForce: 'gtc' }),
  stop: pending('stop', 'bot-0005'),
  takeProfit: pending('takeProfit', 'bot-0006', { limitPrice: '50250.00' }),
  trailingStop: pending('trailingStop', 'bot-0007'),
  twap: pending('twap', 'bot-0008'),
  oco: pending('oco', 'bot-0009'),
  oto: pending('oto', 'bot-0010'),
  bracket: pending('bracket', 'bot-0011'),
};

// ---- Follow and change orders -------------------------------------------------------------------------------------
// Count orders: the story's one order, in the one bucket an unbucketed count answers.
export const ORDER_COUNT = { buckets: [{ key: {}, start: null, end: null, values: { count: 1 } }], readAt: '2026-12-13T15:52:10.204118Z' };
// List order fills: the story order's one fill, the last page.
export const FILL_PAGE = { items: MARKET_ORDER.fills, nextCursor: null };
// Get order by quote: the market quote produced the story's order (an order-book market order has no operationId).
export const QUOTE_RECOVERY = { status: 'ordered', orderId: IDS.order, statusUrl: `/api/v1/orders/${IDS.order}`, order: { mode: 'basic', connectionId: IDS.connection } };
// Cancel and adjust the working limit order: the venue confirms later (202, pendingAction).
export const CANCELLING_LIMIT = { ...KIND_ANSWERS.limit, status: 'working', pendingAction: 'cancel' };
export const ADJUST_REQUESTS = { 'New price': { limitPrice: '47100.00' } };
export const ADJUSTING_LIMIT = { ...KIND_ANSWERS.limit, status: 'working', pendingAction: 'adjust' };
// Cancel orders: the account's orders on BTC/USDT; the limit order was the one working.
export const CANCEL_ALL_REQUESTS = { 'One account, one pair': { accountId: IDS.account, base: 'BTC', quote: 'USDT' }, Everything: {} };
export const CANCEL_ALL_ANSWER = { orderIds: [KIND_IDS.limit], alreadyWaiting: [], underReview: [], refused: [], skipped: [], remaining: 0 };
// Retry order: a held route's second leg sent again within 50 basis points of its quoted rate.
export const RETRY_REQUESTS = { 'New bound': { slippageBps: 50 }, 'Its own bound': {} };
