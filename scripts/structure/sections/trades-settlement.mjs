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

// ---- Settlement ----------------------------------------------------------------------------------------------------
// A credit venue account settles in windows: each window's statement turns into obligations, and movements are matched
// to them. The story's Binance account is prefunded and never has a window, so these pages keep the spec's own
// examples (one B2C2 credit account) instead of a story example.
const A = `${W}/venue-accounts/{venueAccountId}/settlement`;

const WINDOW = ranked({
  identity: { essential: ['windowId'], common: ['scheduleId', 'scheduleVersion'] },
  what: { essential: ['kind'] },
  howMuch: { essential: ['residuals'] },
  status: { essential: ['status', 'dueStatus'], common: ['releaseStatus', 'failure', 'dueRefusal'], rare: ['remindersPaused', 'consequencePolicy'] },
  settlement: { essential: ['statement'], common: ['counterparty', 'lpDelivery'] },
  when: { essential: ['snapshotAt', 'dueAt'], common: ['cutoffAt', 'paymentDeadlineAt', 'completionAt', 'overdueSince'], rare: ['readAt'] },
});

const OBLIGATION = ranked({
  identity: { essential: ['obligationId'], common: ['tradeId', 'windowId', 'venueAccountId', 'originalWindowId'], rare: ['workspaceId', 'revision', 'policyVersion'] },
  what: { essential: ['asset', 'payer', 'payee'], common: ['origin'] },
  howMuch: { essential: ['amount', 'remainingAmount'], common: ['metAmount', 'disputedAmount'], rare: ['lateFundsAmount', 'payInDifference'] },
  status: { essential: ['status', 'dueStatus'], common: ['consequence', 'latePayment', 'needsReview', 'dueRefusal'], rare: ['remindersPaused', 'closure', 'consequencePolicy'] },
  settlement: { rare: ['lpDelivery'] },
  when: { essential: ['dueAt'], common: ['metAt', 'overdueSince', 'dueBasis', 'arrivalAt'], rare: ['observedAt', 'readAt'] },
});

const essentials = (table) => Object.entries(table).filter(([, rank]) => rank.tier === 'essential').map(([field]) => field);
const SETTLEMENT_OBJECTS = {
  SnapshotWindow: {
    page: '/api-reference/settlements/settlement-window-object',
    title: 'The Settlement window object',
    lead: 'One period whose trades on a venue account are netted and paid together, with its statement and deadline.',
    essential: essentials(WINDOW),
  },
  SettlementObligation: {
    page: '/api-reference/settlements/obligation-object',
    title: 'The Obligation object',
    lead: 'One amount you or the LP owe on a venue account, with its deadline and how much is still due.',
    essential: essentials(OBLIGATION),
  },
};

const SETTLEMENT = {
  [`GET ${A}/windows`]: {
    purpose: 'List one venue account\'s settlement windows, newest first, with their statements.',
    useItTo: [
      'Find the window whose statement you need to agree or pay.',
      'Filter by window status with `status`.',
      'Page through older windows with `cursor`.',
    ],
    notThis: 'One window in full? Use [Get settlement window](/api-reference/settlements/get-settlement-window).',
    rate: 'per key',
    next: [
      [`GET ${A}/windows/{windowId}`, 'read one window with its obligations'],
      [`GET ${A}/obligations`, 'list what is still owed'],
    ],
    webhooks: [],
    likely: ['INSUFFICIENT_SCOPE', 'SETTLEMENT_VIEW_PERMISSION_REQUIRED', 'CURSOR_INVALID', 'LIMIT_INVALID', 'SETTLEMENT_SNAPSHOT_READ_UNAVAILABLE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${A}/windows/{windowId}`]: {
    purpose: 'Read one window\'s statement, its obligations and the movements matched to them.',
    useItTo: [
      'Read what the statement says each side owes.',
      'See which obligations are met and which are still open.',
    ],
    notThis: 'Every window? Use [List settlement windows](/api-reference/settlements/list-settlement-windows).',
    rate: 'per key',
    next: [
      [`GET ${A}/windows/{windowId}/matches`, 'page through every matched movement'],
      [`GET ${A}/obligations/{obligationId}`, 'read one obligation in full'],
    ],
    webhooks: [],
    likely: ['SETTLEMENT_WINDOW_NOT_FOUND', 'INSUFFICIENT_SCOPE', 'SETTLEMENT_VIEW_PERMISSION_REQUIRED', 'INCLUDE_SIGNED_REQUEST_UNSUPPORTED', 'INCLUDE_UNKNOWN',
      'SETTLEMENT_SNAPSHOT_READ_UNAVAILABLE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${A}/windows/{windowId}/matches`]: {
    purpose: 'Page through the movements matched to one window\'s obligations, oldest first.',
    useItTo: [
      'See which deposit or withdrawal met which obligation.',
      'Reconcile a window movement by movement.',
    ],
    notThis: 'The window itself? Use [Get settlement window](/api-reference/settlements/get-settlement-window).',
    rate: 'per key',
    next: [
      [`GET ${A}/obligations/{obligationId}`, 'read the obligation a movement met'],
      [`GET ${A}/windows/{windowId}`, 'read the window\'s statement'],
    ],
    webhooks: [],
    likely: ['SETTLEMENT_WINDOW_NOT_FOUND', 'SETTLEMENT_MATCH_CURSOR_INVALID', 'SETTLEMENT_MATCH_PAGE_INVALID', 'SETTLEMENT_MATCHING_RULE_UNCONFIRMED',
      'SETTLEMENT_MATCH_READ_UNAVAILABLE', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${A}/obligations`]: {
    purpose: 'See what you and the LP owe each other on one venue account.',
    useItTo: [
      'Find what is still due, with each deadline.',
      'Narrow it to one window with `windowId`, or one trade with `tradeId`.',
      'Page through them with `cursor`.',
    ],
    notThis: 'One obligation? Use [Get account obligation](/api-reference/settlements/get-account-obligation).',
    rate: 'per key',
    next: [
      [`GET ${A}/obligations/{obligationId}`, 'read one obligation with its matched movements'],
      [`GET ${A}/windows/{windowId}`, 'read the window it belongs to'],
    ],
    webhooks: [],
    likely: ['SETTLEMENT_PERMISSION_REQUIRED', 'INSUFFICIENT_SCOPE', 'SETTLEMENT_WINDOW_NOT_FOUND', 'SETTLEMENT_TRADE_NOT_FOUND',
      'SETTLEMENT_OBLIGATION_READ_UNAVAILABLE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${A}/obligations/{obligationId}`]: {
    purpose: 'Read one obligation\'s amount, deadline, status and the movements matched to it.',
    useItTo: [
      'Check how much is still due, and by when.',
      'See which movements met it.',
      'Read what happened to it, in `events`.',
    ],
    notThis: 'Every obligation? Use [List account obligations](/api-reference/settlements/list-account-obligations).',
    rate: 'per key',
    next: [
      [`GET ${A}/windows/{windowId}`, 'read the window it belongs to'],
      [`GET ${A}/windows/{windowId}/matches`, 'page through the window\'s matched movements'],
    ],
    webhooks: [],
    likely: ['SETTLEMENT_OBLIGATION_NOT_FOUND', 'SETTLEMENT_PERMISSION_REQUIRED', 'INSUFFICIENT_SCOPE', 'SETTLEMENT_OBLIGATION_READ_UNAVAILABLE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${A}/schedules`]: {
    purpose: 'See the settlement schedules an LP offers on one venue account.',
    useItTo: [
      'Compare each schedule\'s cadence, trade cutoff and payment deadline.',
      'Find the schedule version your account selected.',
    ],
    notThis: 'The schedule in effect now? Use [Get schedule selection](/api-reference/settlements/get-schedule-selection).',
    rate: 'per key',
    next: [
      [`GET ${A}/schedule-selection`, 'see which schedule applies now'],
      [`GET ${A}/windows`, 'list the windows a schedule produced'],
    ],
    webhooks: [],
    likely: ['SETTLEMENT_VIEW_PERMISSION_REQUIRED', 'INSUFFICIENT_SCOPE', 'CURSOR_INVALID', 'LIMIT_INVALID', 'SETTLEMENT_SCHEDULE_READ_UNAVAILABLE', 'INVALID_REQUEST',
      'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${A}/schedule-selection`]: {
    purpose: 'See which schedule applies to a venue account now, and any change waiting.',
    useItTo: [
      'Read the schedule in effect and when the next window closes.',
      'See a schedule change that waits on the LP.',
    ],
    notThis: 'Every schedule the LP offers? Use [List settlement schedules](/api-reference/settlements/list-settlement-schedules).',
    rate: 'per key',
    next: [
      [`GET ${A}/schedules`, 'compare the schedules on offer'],
      [`GET ${A}/windows`, 'list the account\'s windows'],
    ],
    webhooks: [],
    likely: ['SETTLEMENT_SCHEDULE_UNAVAILABLE', 'SETTLEMENT_VIEW_PERMISSION_REQUIRED', 'INSUFFICIENT_SCOPE', 'SETTLEMENT_SCHEDULE_READ_UNAVAILABLE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${W}/settlement/plan`]: {
    purpose: 'See everything due across your venue accounts over the coming days.',
    useItTo: [
      'Plan the funds each coming deadline needs.',
      'Narrow it to one account with `venueAccountId`.',
      'Choose how many days ahead with `horizonDays`.',
    ],
    notThis: 'One account\'s windows? Use [List settlement windows](/api-reference/settlements/list-settlement-windows).',
    rate: 'per key',
    next: [
      [`GET ${A}/windows`, 'list one account\'s windows'],
      [`GET ${A}/obligations`, 'list what one account owes'],
    ],
    webhooks: [],
    likely: ['SETTLEMENT_PLAN_HORIZON_INVALID', 'SETTLEMENT_PLAN_VIEW_PERMISSION_REQUIRED', 'VENUE_ACCOUNT_NOT_FOUND', 'SETTLEMENT_PLAN_TOO_LARGE',
      'SETTLEMENT_PLAN_READ_UNAVAILABLE', 'SETTLEMENT_PLAN_ACCOUNTS_UNAVAILABLE', 'INSUFFICIENT_SCOPE', 'RATE_LIMITED'],
  },
};

const SETTLEMENT_PARAMETERS = {
  [`GET ${A}/windows`]: ['status', 'limit', 'cursor'],
  [`GET ${A}/obligations`]: ['windowId', 'tradeId', 'limit', 'cursor'],
  [`GET ${W}/settlement/plan`]: ['horizonDays', 'venueAccountId', 'perspective'],
};

// ---- Activity ------------------------------------------------------------------------------------------------------
// The story order's history: a real answer (GET …/events?subjectType=order&subjectId=…&sort=occurredAt on a TetraFi
// test stack, 2026-12-14, the same Binance testnet order), with the story's ids, its placer shown as the story's API
// key (how order history records a key: `{kind: apiKey, id: <keyId>}`) and nothing else changed.
const EVENT = ranked({
  identity: { essential: ['id'], rare: ['workspaceId'] },
  what: { essential: ['type', 'data'], common: ['subject'], rare: ['source'] },
  when: { essential: ['occurredAt'] },
  other: { essential: ['actor'] },
});
const KEY = { kind: 'apiKey', id: IDS.apiKey };
const event = (seq, type, at, actor, data) => ({
  id: `orderHistory:${IDS.order}:${seq}`, type, occurredAt: at, actor: actor.kind === 'apiKey' ? KEY : { kind: actor.kind },
  subject: { entityType: 'order', entityId: IDS.order }, source: 'orderHistory',
  data: { seq, type, at, data: { ...data, actor: actor.inner } },
});
const STORY_EVENTS = {
  items: [
    event(1, 'placed', '2026-12-13T15:42:26.711081Z', { kind: 'apiKey', inner: KEY }, { kind: 'market', side: 'buy', timeInForce: 'ioc', version: 1 }),
    event(2, 'childQueued', '2026-12-13T15:42:26.764154Z', { kind: 'apiKey', inner: KEY },
      { site: 'testnet', venue: 'binance-orderbook', action: 'place', version: 1, childId: IDS.child }),
    event(3, 'childSent', '2026-12-13T15:42:27.001066Z', { kind: 'system', inner: { kind: 'system' } },
      { action: 'place', version: 3, childId: IDS.child, stageMs: { admitted: 58, prepared: 140, fundsRead: 197, keyOpened: 196, claimLocked: 256 } }),
    event(4, 'childAcknowledged', '2026-12-13T15:42:27.338190Z', { kind: 'provider', inner: { kind: 'venue' } },
      { action: 'place', outcome: 'acknowledged', executor: 'exchange', commandId: '5e0b7c42-9d1a-4f36-8b27-c3a9e6d14f05', version: 4, childId: IDS.child,
        stageMs: { paced: 357, claimed: 313, handOff: 358, admitted: 58, answered: 577, prepared: 140, recorded: 633, fundsRead: 197, keyOpened: 196, sendReady: 336, claimLocked: 256, guardPassed: 357 } }),
    event(5, 'filled', '2026-12-13T15:42:27.428633Z', { kind: 'provider', inner: { kind: 'venue' } },
      { price: '47926.76', source: 'ack', quantity: '0.00045', liquidity: 'taker', venueOrderId: '3929189', venueTradeId: '888924', version: 4, childId: IDS.child, fillId: IDS.fill }),
    event(6, 'ended', '2026-12-13T15:42:27.473513Z', { kind: 'system', inner: { kind: 'system' } }, { status: 'filled', version: 4 }),
  ],
  nextCursor: null,
};

const ACTIVITY = {
  [`GET ${W}/events`]: {
    purpose: 'Read every change one order went through, in order, with no gaps.',
    useItTo: [
      'Replay an order\'s history oldest first with `sort=occurredAt`.',
      'See when it was sent, acknowledged and filled.',
      'Check that no change is missing: `data.seq` runs from 1 with no gaps.',
    ],
    notThis: 'The order as it is now? Use [Get order](/api-reference/orders/get-order).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'read the order as it is now'],
      ['GET /api/v1/ws', 'follow new changes as they happen'],
    ],
    webhooks: [],
    likely: ['ORDER_NOT_FOUND', 'INVALID_REQUEST', 'CURSOR_INVALID', 'LIMIT_INVALID', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
};

export default {
  endpoints: { ...TRADES, ...SETTLEMENT, ...ACTIVITY },
  ranks: {
    TradeDetail: TRADE_ENVELOPE, TradeRecord: TRADE_ENVELOPE, TradeList: TRADE_LIST,
    CompanyVenueOrderListItem: VENUE_ORDER, CompanyVenueTradeListItem: VENUE_TRADE,
    CompanyTradeDetail: ORDER_TRADE_DETAIL, CompanyTradeListItem: ORDER_TRADE_ROW,
    SnapshotWindow: WINDOW, SettlementObligation: OBLIGATION, Event: EVENT,
  },
  objects: SETTLEMENT_OBJECTS,
  parameterOrder: { ...TRADE_PARAMETERS, ...SETTLEMENT_PARAMETERS,
    [`GET ${W}/events`]: ['subjectType', 'subjectId', 'source', 'sort', 'limit', 'cursor'] },
  pageExamples: {
    [`GET ${W}/trades`]: { answer: TRADE_PAGE, answerName: 'One page, the last' },
    [`GET ${W}/trades/{tradeId}`]: { answer: STORY_TRADE, answerName: 'A filled market order' },
    [`GET ${W}/events`]: { answer: STORY_EVENTS, answerName: 'A filled market order\'s history' },
  },
  exampleChecks: {
    STORY_TRADE: { value: STORY_TRADE, schema: { $ref: '#/components/schemas/TradeDetail' } },
    TRADE_PAGE: { value: TRADE_PAGE, schema: { $ref: '#/components/schemas/TradeList' } },
    STORY_EVENTS: { value: STORY_EVENTS, schema: { $ref: '#/components/schemas/EventPage' } },
  },
};
