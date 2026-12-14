// API reference presentation data: Trades and settlement (trades, obligations, settlement windows, credit, activity). Keys and their meaning: ../index.mjs.
import { IDS, MARKET_ORDER } from '../examples.mjs';

// Field ranks by purpose group, compiled to { field: { tier, group } } (the same helper as fields.mjs).
const ranked = (table) => Object.fromEntries(Object.entries(table).flatMap(([group, tiers]) =>
  Object.entries(tiers).flatMap(([tier, fields]) => fields.map((field) => [field, { tier, group }]))));

const W = '/api/v1/workspaces/{workspaceId}';

// ---- Trades ------------------------------------------------------------------------------------------------------
// A trade is one of three kinds (`order`, `venueTrade`, `venueOrder`) in one of two projections (`mine`, `workspace`):
// a two-level union, so it has no object page (the object page draws one flat object). Each kind's component is
// ranked instead, and Mintlify draws the kinds as tabs. Ranks: draft-reference-lists §3.4.
const TRADE_ENVELOPE = ranked({ identity: { essential: ['tradeId'] }, what: { essential: ['kind'], rare: ['projection'] } });

const VENUE_ORDER = ranked({
  identity: { common: ['connectionId'], rare: ['apiKey', 'placedBy', 'submittedByYou'] },
  what: { essential: ['order', 'sell', 'buy'], common: ['pair'] },
  howMuch: { essential: ['inputSpent', 'outputReceived'], common: ['valueUsd'], rare: ['valueUsdBasis', 'usdPrice'] },
  status: { essential: ['lifecycleStatus'] },
  settlement: { essential: ['settlementFacts'] },
  when: { essential: ['createdAt'] },
  how: { common: ['venueId', 'venueName', 'venueAccountName'], rare: ['executionTypeId', 'executionMethod', 'providerSite'] },
});

const VENUE_TRADE = ranked({
  identity: { essential: ['orderId'], common: ['operationId'], rare: ['apiKey', 'placedBy', 'submittedByYou'] },
  what: { essential: ['sell', 'buy'], common: ['pair'], rare: ['receiptBinding', 'placedFrom'] },
  howMuch: { essential: ['inputSpent', 'outputReceived'], common: ['valueUsd'], rare: ['valueUsdBasis', 'usdPrice', 'financials'] },
  price: { common: ['statedExecutionPrice'] },
  status: { essential: ['executionStatus', 'lifecycleStatus'], common: ['outcomeCode', 'notSentReason'],
    rare: ['notSentCause', 'notSentDetailCode', 'uncertainCode', 'outcomeRecordedBy', 'stepReviews'] },
  fees: { common: ['feesPaid', 'tetrafiFee'] },
  settlement: { essential: ['settlementStatus'], common: ['settlementFacts', 'settlement'],
    rare: ['settlementStatement', 'settlementCarriedInto', 'settlementUntrackedReason', 'fillProof', 'transferMode', 'debitExpirySignature'] },
  when: { essential: ['createdAt'] },
  how: { common: ['venueId', 'venueName', 'venueAccountName'], rare: ['connectionId', 'providerSite', 'executionTypeId', 'executionMethod'] },
});

// The order kind: Get trade answers CompanyTradeDetail, List trades CompanyTradeListItem (their own parts; the
// venue identity part is TradeVenueIdentity's).
const ORDER_TRADE_DETAIL = ranked({
  what: { essential: ['trade'], common: ['orderKind'] },
  status: { rare: ['substatus', 'substatusMessage'] },
  fees: { common: ['fees'] },
  settlement: { common: ['settlement'] },
  how: { common: ['lp'], rare: ['legs'] },
});

const ORDER_TRADE_ROW = ranked({
  identity: { essential: ['orderId'], common: ['submittedByYou'], rare: ['apiKey', 'linkedWalletId'] },
  what: { essential: ['route'], common: ['orderKind', 'pair'] },
  howMuch: { common: ['valueUsd'] },
  price: { essential: ['executionPrice'], rare: ['slippageBps', 'deliveredBuyProvenance'] },
  status: { essential: ['status', 'lifecycleStatus'], common: ['failureReason', 'nextActor'] },
  links: { common: ['nextAction', 'actionRequired'] },
  settlement: { essential: ['settlementStatus'], common: ['settlementFacts'], rare: ['deferredSettlement', 'settlementSpeedSeconds', 'custodyVaultAddress'] },
  when: { essential: ['createdAt'] },
  how: { rare: ['lpName', 'lpSource', 'lpVenueId', 'routingPath', 'routingPathLabel', 'makerAttribution', 'channel'] },
});

const TRADE_LIST = ranked({ other: { essential: ['items', 'unreachable'], common: ['totalCount'], rare: ['included'] }, paging: { essential: ['nextCursor'] } });

// The story's trade: the market order of examples.mjs, as trade history lists it (a venue order: TetraFi placed it
// and it worked at the venue). A real answer (GET …/trades/{tradeId} on a TetraFi test stack, 2026-12-14, the same
// Binance testnet order), with the story's ids and API-key placer, and `order` as the story's Get order answer.
const STORY_TRADE = {
  tradeId: IDS.order, kind: 'venueOrder', projection: 'workspace', order: MARKET_ORDER, pair: 'BTC/USDT',
  connectionId: '2b7d4e91-6c3a-4f08-b5d2-9e1a7c40f6b3', executionTypeId: 'binance-orderbook', venueId: 'binance',
  venueName: 'Binance Exchange (testnet)', executionMethod: 'Order book', venueAccountName: 'Binance Exchange account',
  providerSite: 'testnet', createdAt: MARKET_ORDER.createdAt, submittedByYou: true,
  apiKey: { keyId: IDS.apiKey, name: 'trading-bot' }, placedBy: { kind: 'apiKey', keyId: IDS.apiKey, name: 'trading-bot' },
  sell: { asset: 'USDT' }, buy: { asset: 'BTC', amount: '0.00045' },
  inputSpent: { asset: 'USDT', amount: '21.567042' }, outputReceived: { asset: 'BTC', amount: '0.00045' },
  lifecycleStatus: { flowKind: 'venueAccount', primary: { key: 'completed', label: 'Filled', tone: 'positive' }, bucket: 'completed',
    execution: { key: 'completed', label: 'Filled', tone: 'positive' }, terminal: true },
  settlementFacts: { status: 'settled', settledAt: '2026-12-13T15:42:27.168Z', settledAtFill: true },
  valueUsd: '21.54720032', valueUsdBasis: 'executed',
  usdPrice: { status: 'retained', pricedAt: '2026-12-14T22:07:02+00:00', unitPriceUsd: '0.99908', source: 'market-data' },
};
const TRADE_PAGE = { totalCount: 1, items: [STORY_TRADE], unreachable: [], nextCursor: null };

const TRADES = {
  [`GET ${W}/trades`]: {
    purpose: 'List your workspace\'s trades, newest first, including trades made directly on your venue accounts.',
    useItTo: [
      'Filter by kind, settlement status, venue or time.',
      'Export them as CSV with `format=csv`.',
      'Page through history with `cursor`.',
    ],
    notThis: 'One trade? Use [Get trade](/api-reference/trades/get-trade).',
    rate: 'per key',
    next: [
      [`GET ${W}/trades/{tradeId}`, 'read one trade in full'],
      [`GET ${W}/trades/{tradeId}/settlement`, 'follow one trade\'s settlement'],
    ],
    webhooks: [],
    likely: ['INVALID_REQUEST', 'CURSOR_INVALID', 'LIMIT_INVALID', 'INCLUDE_UNKNOWN', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${W}/trades/{tradeId}`]: {
    purpose: 'Read one trade: what was sold and bought, at what price, and where settlement stands.',
    useItTo: [
      'Read what a trade spent and received.',
      'Check its settlement before you reconcile it.',
      'Read the order behind a venue order, in `order`.',
    ],
    notThis: 'Several trades? Use [List trades](/api-reference/trades/list-trades).',
    rate: 'per key',
    next: [
      [`GET ${W}/trades/{tradeId}/settlement`, 'follow its settlement stage by stage'],
      [`GET ${W}/trades/{tradeId}/settlement/obligations`, 'see what a venue trade left owed'],
      ['GET /api/v1/orders/{orderId}', 'read the order behind it'],
    ],
    webhooks: [],
    likely: ['TRADE_NOT_FOUND', 'INSUFFICIENT_SCOPE', 'RECORDS_OUT_OF_SCOPE', 'INVALID_REQUEST', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${W}/trades/{tradeId}/settlement`]: {
    purpose: 'Follow one filled trade\'s settlement stages, their transactions and the LP\'s response.',
    useItTo: [
      'See which stage settlement has reached.',
      'Read the transaction behind each stage.',
      'See which venue filled a venue trade.',
    ],
    notThis: 'What it left owed? Use [List trade obligations](/api-reference/trades/list-trade-obligations).',
    rate: 'per key',
    next: [
      [`GET ${W}/trades/{tradeId}/settlement/obligations`, 'see what it left owed'],
      [`GET ${W}/trades/{tradeId}`, 'read the trade itself'],
    ],
    webhooks: [],
    likely: ['SETTLEMENT_NOT_FOUND', 'INSUFFICIENT_SCOPE', 'INVALID_REQUEST', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${W}/trades/{tradeId}/settlement/obligations`]: {
    purpose: 'See what one venue trade left owed between you and the LP.',
    useItTo: [
      'Find the obligations one trade created on a credit venue account.',
      'See each obligation\'s state and the window it settles in.',
    ],
    notThis: 'Everything one account owes? Use [List account obligations](/api-reference/settlements/list-account-obligations).',
    rate: 'per key',
    next: [
      [`GET ${W}/venue-accounts/{venueAccountId}/settlement/obligations/{obligationId}`, 'read one obligation with its matched movements'],
      [`GET ${W}/venue-accounts/{venueAccountId}/settlement/windows/{windowId}`, 'read the window it settles in'],
    ],
    webhooks: [],
    likely: ['SETTLEMENT_PERMISSION_REQUIRED', 'INSUFFICIENT_SCOPE', 'CURSOR_INVALID', 'INVALID_REQUEST', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
};

// List filters in purpose order: what, when, who, identity, then shaping and paging last.
const TRADE_PARAMETERS = {
  [`GET ${W}/trades`]: ['kind', 'status', 'settlementStatus', 'lifecycle', 'fillOutcome', 'settlementStage', 'actionRequired', 'nextActor',
    'asset', 'corridor', 'routingPath', 'valueUsdMin', 'valueUsdMax',
    'from', 'to', 'minAgeSeconds',
    'scope', 'perspective', 'venueId', 'counterpartyId', 'lpId', 'client', 'walletId', 'address',
    'ids', 'format', 'include', 'sort', 'fields', 'limit', 'cursor'],
};

export default {
  endpoints: { ...TRADES },
  ranks: {
    TradeDetail: TRADE_ENVELOPE, TradeRecord: TRADE_ENVELOPE, TradeList: TRADE_LIST,
    CompanyVenueOrderListItem: VENUE_ORDER, CompanyVenueTradeListItem: VENUE_TRADE,
    CompanyTradeDetail: ORDER_TRADE_DETAIL, CompanyTradeListItem: ORDER_TRADE_ROW,
  },
  parameterOrder: { ...TRADE_PARAMETERS },
  pageExamples: {
    [`GET ${W}/trades`]: { answer: TRADE_PAGE, answerName: 'One page, the last' },
    [`GET ${W}/trades/{tradeId}`]: { answer: STORY_TRADE, answerName: 'A filled market order' },
  },
  exampleChecks: {
    STORY_TRADE: { value: STORY_TRADE, schema: { $ref: '#/components/schemas/TradeDetail' } },
    TRADE_PAGE: { value: TRADE_PAGE, schema: { $ref: '#/components/schemas/TradeList' } },
  },
};
