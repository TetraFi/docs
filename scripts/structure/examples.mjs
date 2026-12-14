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
  fill: '0193c4b2-7e2a-79d0-b3c1-6e5f4a8d9c02',
  venueAccount: '8f3a2c71-5d4e-4b09-a6c8-2e1f7d9b0c35',
  apiKey: 'a1b2c3d4',
  preTradeEvidence: '0193c4b2-7e14-7f20-a1b5-4c3d2e1f0a98',
  clientOrderId: 'bot-0001',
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
  children: [{ childId: IDS.child, venue: VENUE, venueAccountId: IDS.venueAccount, accountId: IDS.account, venueOrderId: '3929189', replacedVenueOrders: [], side: 'buy',
    quantity: '0.00045', limitPrice: '48166.39', sentAs: 'protectiveLimit', boundBy: 'size', timeInForce: 'ioc', status: 'filled', filledQuantity: '0.00045',
    averagePrice: PRICE, fees: [{ kind: 'trading', amount: '0', asset: 'BTC', includedInPrice: false, takenFrom: 'receive', usd: { valuation: 'pending' } }],
    acknowledgedAt: '2026-12-13T15:42:27.335749Z' }],
  marketQuoteId: IDS.marketQuote, quoteRequestId: IDS.quoteRequest, clientOrderId: IDS.clientOrderId, createdAt: '2026-12-13T15:42:26.702740Z',
  base: 'BTC', quote: 'USDT', side: 'buy', statusUrl: `/api/v1/orders/${IDS.order}`, verifiedAt: '2026-12-13T15:42:27.036209Z', origin: 'tetrafi',
  placedBy: { kind: 'apiKey', keyId: IDS.apiKey, name: 'trading-bot' },
  preTradeCheck: { result: 'passed', at: '2026-12-13T15:42:26.829721Z', evidenceId: IDS.preTradeEvidence },
  reference: { kind: 'marketQuote', id: IDS.marketQuote, price: { amount: '47926.76000000000000000001043', base: 'BTC', quote: 'USDT' }, observedAt: '2026-12-13T15:42:25.316Z' },
  updatedAt: '2026-12-13T15:42:27.472397Z', version: 4, endedAt: '2026-12-13T15:42:27.317500Z', endReason: 'ORDER_FILLED', fundingModel: 'prefunded',
  venue: VENUE, venues: [VENUE], executionMethod: 'Order book',
  fills: [{ fillId: IDS.fill, childId: IDS.child, venueOrderId: '3929189', legId: 'leg_0', quantity: { asset: 'BTC', amount: '0.00045' },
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
