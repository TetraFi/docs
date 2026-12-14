// API reference presentation data: Quotes. Keys and their meaning: ../index.mjs.
//
// Examples continue the shared story (../examples.mjs): the workspace asks for a market quote to buy 0.00045 BTC
// with USDT at its Binance venue account, and its market order executes that quote. The answers are real: POST
// /api/v1/quotes and GET /api/v1/quotes/requests/{quoteRequestId} on a TetraFi test stack, 2026-12-14 (Binance
// testnet), with the story's ids, amounts and times put in so they match the order on the Orders pages. The
// answer's venue list is cut to two of its sixteen rows, and its wallet list to one wallet with a made-up address.
import { IDS } from '../examples.mjs';

const ranked = (table) => Object.fromEntries(Object.entries(table).flatMap(([group, tiers]) =>
  Object.entries(tiers).flatMap(([tier, fields]) => fields.map((field) => [field, { tier, group }]))));

// ---- Ranks (draft-reference-lists §3.3, §4.11) ------------------------------------------------------------------

// A fresh quote request (`kind: pair`).
const PAIR_REQUEST = ranked({
  identity: { rare: ['integrationAppId', 'onBehalfOf', 'trigger'] },
  what: { required: ['kind', 'sell', 'buy'], essential: ['types'] },
  howMuch: { essential: ['sellAmount', 'buyAmount'] },
  price: { essential: ['slippageBps'] },
  settlement: { common: ['deliverTo'] },
  when: { common: ['timeout'], rare: ['subscribe', 'throttle', 'updates'] },
  how: { common: ['filters', 'source', 'intent'], rare: ['composites', 'preferredWallets', 'chosenWalletNetworks'] },
  other: { common: ['sort'] },
});
const REQUOTE_REQUEST = ranked({
  identity: { required: ['kind', 'requote'], rare: ['trigger'] },
  what: { essential: ['types'], common: ['variant'] },
  price: { common: ['slippageBps'] },
  settlement: { rare: ['deliverTo'] },
  how: { common: ['route', 'intent'], rare: ['source'] },
});
const VENUE_ASK_REQUEST = ranked({
  identity: { required: ['kind', 'request', 'venue'] },
  what: { essential: ['types'] },
  price: { common: ['slippageBps'] },
  when: { rare: ['subscribe', 'throttle', 'updates'] },
  how: { common: ['route', 'intent'], rare: ['source'] },
});

// The answer to Request quotes.
const QUOTE_SET = ranked({
  identity: { essential: ['quoteRequestId'], rare: ['askedWithin'] },
  what: { essential: ['marketQuotes', 'quotes'], rare: ['composites'] },
  price: { essential: ['summary'], common: ['referenceMid'] },
  how: { common: ['sources', 'answeredFrom'], rare: ['sourceOptions'] },
  diagnostics: { common: ['hint'] },
});

// Every quote's shared fields, then what only a firm or a market quote carries.
const QUOTE_COMMON = ranked({
  what: { essential: ['sell', 'buy'], common: ['legs', 'location'], rare: ['variantOptions', 'corridors', 'routeChoice'] },
  howMuch: { rare: ['residual', 'exactness', 'sizeLimits', 'creditPortion'] },
  price: { essential: ['netReceived', 'vsMid'], common: ['rank'], rare: ['priceTick', 'confidence'] },
  status: { essential: ['readiness'], common: ['executable', 'reasons', 'sourceRefusal'], rare: ['screening', 'creditCheck'] },
  fees: { essential: ['fees'] },
  settlement: { essential: ['settles'], common: ['deliverTo'], rare: ['assurance', 'failureHandling', 'refundClaimableAfter', 'settlement', 'fundingModel', 'fundingAccount', 'creditReservation', 'payIn'] },
  how: { common: ['tradingSource', 'sourceOptions'], rare: ['walletSelection', 'signaturesRequired'] },
  links: { essential: ['next'], rare: ['requoteOf', 'signing'] },
  diagnostics: { rare: ['mechanism', 'advisories', 'sourceHealth', 'dayBudget', 'firmQuoteDailyWarning'] },
});
const FIRM_QUOTE = ranked({
  identity: { essential: ['quoteId'] },
  when: { essential: ['expiresAt'] },
  how: { common: ['lastLook', 'executionStyle'], rare: ['orderStepUp'] },
  links: { common: ['refresh'] },
  diagnostics: { rare: ['fairValue'] },
});
const MARKET_QUOTE = ranked({
  identity: { essential: ['marketQuoteId'] },
  price: { essential: ['minReceive', 'maxPay'], common: ['slippageBps', 'risk'], rare: ['priceImpactBps', 'priceImpactUnavailable', 'referenceBand'] },
  when: { essential: ['orderableUntil'], rare: ['observedAt', 'block'] },
  how: { common: ['executionStyle', 'marketKind'], rare: ['lastLook', 'firmAsk'] },
  links: { common: ['refresh'] },
});

// The answer to Get quote request.
const QUOTE_RECORD = ranked({
  identity: { essential: ['quoteRequestId'] },
  what: { essential: ['marketQuotes', 'quotes', 'orders'], common: ['request', 'requestedByYou'] },
  how: { common: ['sources'], rare: ['answeredFrom'] },
  when: { essential: ['requestedAt'] },
});

// ---- Examples ------------------------------------------------------------------------------------------------------

const QUOTE_REQUEST = { kind: 'pair', sell: { asset: 'USDT' }, buy: { asset: 'BTC' }, buyAmount: '0.00045', types: ['market'],
  filters: { venues: { include: ['binance-orderbook-testnet'] } } };
const MARKET_QUOTE_EXAMPLE = {
  marketQuoteId: IDS.marketQuote,
  sizeLimits: {
    fixedAmount: 'buyAmount',
    read: {
      status: 'observed',
      observedAt: '2026-12-13T15:41:21.679Z',
      minimum: { amount: '5', unit: { kind: 'asset', asset: 'USDT' } },
      maximum: null,
      bands: [],
      pairRefusal: null,
    },
  },
  advisories: [],
  sell: { asset: 'USDT', network: null, variant: { kind: 'native', name: 'USDT' }, amount: '21.567042' },
  buy: { asset: 'BTC', network: null, variant: { kind: 'native', name: 'BTC' }, amount: '0.00045' },
  legs: [
    {
      legId: 'leg_0',
      sell: { asset: 'USDT', amount: '21.567042' },
      buy: { asset: 'BTC', amount: '0.00045' },
      source: {
        kind: 'venueAccount',
        venueEnablementId: IDS.venueAccount,
        financialAccountId: IDS.account,
        owner: { kind: 'workspace', id: IDS.workspace },
      },
      venue: {
        id: 'binance-orderbook-testnet',
        executionTypeId: 'binance-orderbook',
        name: 'Binance Exchange (testnet)',
        venueId: 'binance',
        venueName: 'Binance Exchange (testnet)',
        modality: 'orderBook',
        protocolVersion: null,
        logoUrl: null,
        integrationMode: 'basic',
        networkClass: 'testnet',
      },
      location: {
        kind: 'offChain',
        tradingSource: {
          kind: 'venueAccount',
          venueEnablementId: IDS.venueAccount,
          financialAccountId: IDS.account,
          owner: { kind: 'workspace', id: IDS.workspace },
        },
      },
      fundingModel: null,
      expectedArrivalAt: null,
      execution: {
        stage: { kind: 'live' },
        providerSite: 'testnet',
        status: { kind: 'executable', withinLimit: true },
      },
    },
  ],
  location: { kind: 'offChain' },
  netReceived: { kind: 'known', amount: { asset: 'BTC', amount: '0.00045' } },
  fees: [
    {
      kind: 'provider',
      rate: '0',
      amount: '0',
      asset: 'BTC',
      network: null,
      included: true,
      paidBy: 'taker',
      legId: 'leg_0',
    },
    {
      kind: 'platform',
      amount: '0.00000004',
      asset: 'BTC',
      network: null,
      included: false,
      paidBy: 'takerStatement',
      legId: 'leg_0',
    },
  ],
  vsMid: { kind: 'allIn', bps: '-0.4' },
  settles: { kind: 'immediate', expected: 'PT1S' },
  tradingSource: {
    kind: 'venueAccount',
    venueEnablementId: IDS.venueAccount,
    financialAccountId: IDS.account,
    owner: { kind: 'workspace', id: IDS.workspace },
  },
  fundingModel: 'prefunded',
  settlement: { method: 'venueLedger', timing: 'immediate' },
  fundingAccount: { financialAccountId: IDS.account, kind: 'venueAccount' },
  deliverTo: {
    kind: 'financialAccount',
    financialAccountId: IDS.account,
    accountKind: 'venueAccount',
    displayName: 'Binance Exchange account',
    isDefault: true,
  },
  sourceOptions: [
    {
      kind: 'venueAccount',
      candidates: [
        {
          financialAccountId: IDS.account,
          kind: 'venueAccount',
          displayName: 'Binance Exchange account',
          isDefault: true,
          owner: { kind: 'workspace', id: IDS.workspace },
          balance: { kind: 'known', amount: '2380.0124973', asset: 'USDT', variant: { kind: 'native', name: 'USDT' } },
        },
      ],
    },
  ],
  readiness: { kind: 'funded' },
  next: { kind: 'order' },
  exactness: { kind: 'exact' },
  priceTick: { base: 'BTC', quote: 'USDT', tick: '0.01' },
  executable: 'now',
  reasons: [],
  rank: 1,
  executionStyle: 'fillWithinLimit',
  marketKind: 'bookIocFok',
  maxPay: { asset: 'USDT', amount: '21.674877' },
  slippageBps: 50,
  observedAt: '2026-12-13T15:42:25.316Z',
  orderableUntil: '2026-12-13T15:43:25.316Z',
  risk: ['bookMoves'],
  refresh: 'push',
};
// Read back after the story's market order executed the quote: the quote is no longer held.
const RECORDED_MARKET_QUOTE = { ...MARKET_QUOTE_EXAMPLE, liveState: { status: 'notHeld', reason: 'This quote has already been claimed by an order.' } };
const QUOTE_SET_EXAMPLE = {
  quoteRequestId: IDS.quoteRequest,
  quotes: [],
  marketQuotes: [MARKET_QUOTE_EXAMPLE],
  summary: {
    best: [
      {
        networkClass: 'testnet',
        overall: IDS.marketQuote,
        executableNow: IDS.marketQuote,
        byKind: { orderBook: IDS.marketQuote },
        priceGap: null,
      },
    ],
  },
  sources: [
    {
      status: 'filteredOut',
      fix: { kind: 'none' },
      venue: {
        id: 'uniswap-v3-testnet',
        executionTypeId: 'dex-base-sepolia',
        name: 'Uniswap v3 (testnet)',
        venueId: 'uniswap-v3',
        venueName: 'Uniswap v3 (testnet)',
        modality: 'amm',
        protocolVersion: null,
        logoUrl: null,
        integrationMode: 'advanced',
        networkClass: 'testnet',
      },
      detail: null,
      asked: 'notConsulted',
    },
    {
      status: 'answered',
      offer: 'market',
      venue: {
        id: 'binance-orderbook-testnet',
        executionTypeId: 'binance-orderbook',
        name: 'Binance Exchange (testnet)',
        venueId: 'binance',
        venueName: 'Binance Exchange (testnet)',
        modality: 'orderBook',
        protocolVersion: null,
        logoUrl: null,
        integrationMode: 'basic',
        networkClass: 'testnet',
      },
      detail: null,
      asked: 'consulted',
    },
  ],
  answeredFrom: 'venues',
  referenceMid: { sellUsd: '0.99908', buyUsd: '47884.6', buyPerSell: '0.00002086432798853911', method: 'usdCross' },
  sourceOptions: [
    {
      kind: 'wallet',
      family: 'evm',
      network: 'eip155:1',
      candidates: [
        {
          financialAccountId: 'acct_2b4e6a8c0d1f3e5a7c9b1d3f5e7a9c0b',
          kind: 'wallet',
          network: 'eip155:1',
          displayName: 'Treasury wallet',
          address: '0x5B3a9e1C7d2F4A6b8E0c1D3f5A7b9C2e4F6a8B0d',
          isDefault: false,
          owner: { kind: 'workspace', id: IDS.workspace },
          balance: { kind: 'known', amount: '0', asset: 'USDT', variant: { kind: 'native', name: 'USDT' } },
        },
      ],
    },
  ],
};
const QUOTE_RECORD_EXAMPLE = {
  quoteRequestId: IDS.quoteRequest,
  requestedAt: '2026-12-13T15:42:25.978104Z',
  request: {
    types: ['market'],
    filters: { venues: { include: ['binance-orderbook-testnet'], exclude: [] } },
    sell: { asset: 'USDT' },
    buy: { asset: 'BTC' },
    buyAmount: '0.00045',
  },
  quotes: [],
  marketQuotes: [RECORDED_MARKET_QUOTE],
  sources: [
    {
      status: 'filteredOut',
      fix: { kind: 'none' },
      venue: {
        id: 'uniswap-v3-testnet',
        executionTypeId: 'dex-base-sepolia',
        name: 'Uniswap v3 (testnet)',
        venueId: 'uniswap-v3',
        venueName: 'Uniswap v3 (testnet)',
        modality: 'amm',
        protocolVersion: null,
        logoUrl: null,
        integrationMode: 'advanced',
        networkClass: 'testnet',
      },
      detail: null,
      asked: 'notConsulted',
    },
    {
      status: 'answered',
      offer: 'market',
      venue: {
        id: 'binance-orderbook-testnet',
        executionTypeId: 'binance-orderbook',
        name: 'Binance Exchange (testnet)',
        venueId: 'binance',
        venueName: 'Binance Exchange (testnet)',
        modality: 'orderBook',
        protocolVersion: null,
        logoUrl: null,
        integrationMode: 'basic',
        networkClass: 'testnet',
      },
      detail: null,
      asked: 'consulted',
    },
  ],
  answeredFrom: 'venues',
  orders: [{ quoteId: IDS.marketQuote, orderId: IDS.order }],
  requestedByYou: true,
};

export default {
  endpoints: {
    'POST /api/v1/quotes': {
      purpose: 'Ask every venue you can use for a price on one trade, and get their quotes ranked best first.',
      useItTo: [
        'Get market quotes for an exact amount to sell or to buy.',
        'Refresh one earlier quote with `kind: requote`.',
        'Keep fresh prices coming with `subscribe` and an event-stream answer.',
      ],
      notThis: 'Prices only, with nothing to order? Use [Get prices](/api-reference/trading/get-prices).',
      rate: 'one every 3 seconds',
      next: [
        ['POST /api/v1/orders', 'order a quote before its `orderableUntil` or `expiresAt`'],
        ['GET /api/v1/quotes/requests/{quoteRequestId}', 'read this answer again later'],
      ],
      webhooks: [],
      likely: ['INVALID_REQUEST', 'QUOTE_REQUEST_KIND_REQUIRED', 'ASSET_UNKNOWN', 'AMOUNT_INVALID', 'INSUFFICIENT_SCOPE', 'RATE_LIMITED', 'QUOTE_EXPIRED', 'QUOTE_CATALOGUE_UNAVAILABLE'],
    },
    'GET /api/v1/quotes/requests/{quoteRequestId}': {
      purpose: 'Read back a quote request\'s answer and the orders placed on its quotes.',
      useItTo: [
        'Recover the quotes when the first answer was lost.',
        'See which orders were placed on these quotes.',
        'Check whether each market quote is still held for an order.',
      ],
      notThis: 'Fresh prices? Use [Request quotes](/api-reference/quotes/request-quotes).',
      rate: 'per key',
      next: [
        ['GET /api/v1/orders/{orderId}', 'follow an order listed in `orders`'],
        ['POST /api/v1/quotes', 'ask again when the quotes have expired'],
      ],
      webhooks: [],
      likely: ['QUOTE_REQUEST_NOT_FOUND', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED', 'QUOTE_REQUEST_UNAVAILABLE'],
    },
  },
  ranks: {
    PairQuoteRequest: PAIR_REQUEST, RequoteRequest: REQUOTE_REQUEST, VenueAskRequest: VENUE_ASK_REQUEST,
    PairQuoteSet: QUOTE_SET, QuoteCommon: QUOTE_COMMON, FirmQuote: FIRM_QUOTE, MarketQuote: MARKET_QUOTE, QuoteRequestRecord: QUOTE_RECORD,
  },
  pageExamples: {
    'POST /api/v1/quotes': { requests: { 'Buy an exact amount': QUOTE_REQUEST }, answer: QUOTE_SET_EXAMPLE, answerName: 'One market quote' },
    'GET /api/v1/quotes/requests/{quoteRequestId}': { answer: QUOTE_RECORD_EXAMPLE, answerName: 'Ordered from' },
  },
  exampleChecks: {
    QUOTE_REQUEST: { value: QUOTE_REQUEST, schema: { $ref: '#/components/schemas/PairQuoteRequest' } },
    QUOTE_SET_EXAMPLE: { value: QUOTE_SET_EXAMPLE, schema: { $ref: '#/components/schemas/PairQuoteSet' } },
    QUOTE_RECORD_EXAMPLE: { value: QUOTE_RECORD_EXAMPLE, schema: { $ref: '#/components/schemas/QuoteRequestRecord' } },
  },
};
