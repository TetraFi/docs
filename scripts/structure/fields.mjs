// Field ranks, purpose groups, request shapes and object pages for the API reference (presentation data only:
// nothing here changes what the API accepts or returns). scripts/spec-view.mjs orders every object's properties by
// these ranks (an unranked object derives them: required is essential, the rest common), trims an answer that has
// an object page to that object's essentials, and scripts/reference-pages.mjs draws shapes and object pages from it.
// sync-contract refuses a name here that the spec does not have (FIELD_TIER_UNKNOWN, SHAPE_FIELD_UNKNOWN …).
//
// Ranks (docs-readability v1, draft-reference-lists §3.1): essential = needed to identify the thing, know what was
// asked, what happened or the next step (8 to 12); common = many integrations read it in some flows; rare =
// diagnostic, display-only, audience-limited, one venue type or edge case. Required in the schema does not make a
// response field essential. A request body's `required` tier means "the server refuses the body without it".

// Purpose group → tier → fields, compiled below into { field: { tier, group } }.
const ranked = (table) => Object.fromEntries(Object.entries(table).flatMap(([group, tiers]) =>
  Object.entries(tiers).flatMap(([tier, fields]) => fields.map((field) => [field, { tier, group }]))));

// The Order (draft-reference-lists §3.2), with the trading-source, credit and signing blocks the flattened object
// also carries ranked rare (one funding model or venue type each).
const ORDER = ranked({
  identity: { essential: ['orderId', 'clientOrderId'], common: ['quoteId', 'marketQuoteId', 'quoteRequestId', 'version', 'origin'], rare: ['mode', 'replacedOrderIds', 'placedBy'] },
  what: { essential: ['kind'], common: ['sell', 'buy', 'base', 'quote', 'side', 'then', 'trigger', 'legs', 'list'], rare: ['askedThen', 'quantityAsset', 'placedAs'] },
  howMuch: { essential: ['asked', 'done', 'filledQuantity'], common: ['quantity', 'remainingQuantity', 'sellAmount', 'buyAmount', 'filledQuoteAmount'], rare: ['quotedBuyAmount', 'residual', 'creditPortion'] },
  price: { essential: ['averagePrice'], common: ['limitPrice', 'minReceive', 'maxPay', 'slippage'], rare: ['limitPriceBasis', 'priceTick', 'protectionBasis', 'reference'] },
  status: { essential: ['status', 'terminal'], common: ['endReason', 'pendingAction', 'lastAction', 'refusalCode', 'schedule'], rare: ['review', 'outcomeCheck', 'coverage', 'preTradeCheck', 'expiryCause', 'creditCheck'] },
  fills: { common: ['fills', 'fillCount', 'fillsScope'], rare: ['fillsRecorded', 'firstFillAt', 'attempts'] },
  fees: { essential: ['fees'], rare: ['feesInPrice', 'unrecordedFees'] },
  settlement: { common: ['settlementStatus', 'settlesBy'], rare: ['settlementStatement', 'settlementCarriedInto', 'settlementUntrackedReason', 'fundingModel', 'settlement', 'fundingAccount', 'creditReservation', 'payIn'] },
  when: { essential: ['createdAt'], common: ['updatedAt', 'endedAt', 'timeInForce', 'expireAt'], rare: ['sendBy', 'nextAttemptAt', 'verifiedAt'] },
  how: { common: ['venue', 'venues', 'parts', 'routing'], rare: ['postOnly', 'route', 'executionMethod', 'handledBy', 'handledByReason', 'quoteWatch', 'operation', 'tradingSource', 'deliverTo'] },
  links: { essential: ['next'], common: ['actions', 'statusUrl'], rare: ['signing'] },
  diagnostics: { rare: ['refusalDetailCode', 'refusalOtherOrderId', 'refusalRetryAfter', 'refusalFix', 'travelRule'] },
});

// The market order body (draft-reference-lists §4.1).
const MARKET_BODY = ranked({
  identity: { required: [], essential: ['marketQuoteId'], common: ['clientOrderId'], rare: ['continuesOrderId', 'fundingDepositId', 'settlementWindowId', 'sourceAuthorizationId', 'tradePreparationId'] },
  what: { required: ['kind'], essential: ['sell', 'buy'] },
  howMuch: { essential: ['sellAmount', 'buyAmount'] },
  price: { essential: ['slippageBps'], common: ['minReceive', 'maxPay', 'slippageReference', 'acknowledgeHighSlippage'] },
  when: { common: ['timeInForce'] },
  how: { essential: ['venues'], common: ['routing', 'filters'], rare: ['wallet', 'payingWallets', 'receivingWallets', 'funding', 'onBehalfOf', 'ownerAuthorization'] },
  links: { rare: ['firstStep', 'signature', 'sourceTransaction', 'stepUpProof'] },
  diagnostics: { common: ['travelRule'] },
});

// The other order types' bodies (draft-reference-lists §4.2 to §4.9, checked against the rfq admission rules).
const QUOTE_BODY = ranked({
  identity: { required: ['kind', 'quoteId'], essential: ['clientOrderId'], rare: ['continuesOrderId', 'onBehalfOf', 'customerRequest', 'tradePreparationId', 'sourceAuthorizationId'] },
  settlement: { common: ['settlementWindowId'], rare: ['funding', 'fundingDepositId', 'wallet'] },
  links: { common: ['signature', 'stepUpProof'], rare: ['firstStep', 'ownerAuthorization', 'signOn', 'returnUrl', 'returnsBy', 'sourceTransaction'] },
  diagnostics: { common: ['travelRule'] },
});
const LIMIT_BODY = ranked({
  identity: { essential: ['clientOrderId'] },
  what: { required: ['kind', 'base', 'quote', 'side'] },
  howMuch: { essential: ['quantity', 'quoteAmount'] },
  price: { required: ['limitPrice'], rare: ['limitPriceBasis', 'peg', 'maxGasShareBps'] },
  when: { essential: ['timeInForce'], common: ['expireAt'] },
  how: { essential: ['venues'], common: ['postOnly', 'routing', 'filters'], rare: ['sellNetwork', 'buyNetwork', 'payingWallets', 'receivingWallets'] },
  diagnostics: { rare: ['travelRule'] },
});
// Stop and take-profit share one body.
const STOP_BODY = ranked({
  identity: { common: ['clientOrderId'] },
  what: { required: ['kind', 'sell', 'buy'] },
  howMuch: { essential: ['sellAmount', 'buyAmount'] },
  price: { required: ['trigger', 'then'] },
  when: { common: ['expireAt'] },
  how: { essential: ['venues'], rare: ['routing'] },
});
const TWAP_BODY = ranked({
  identity: { common: ['clientOrderId'] },
  what: { required: ['kind', 'sell', 'buy'] },
  howMuch: { essential: ['sellAmount', 'buyAmount'] },
  price: { essential: ['slippageBps'], common: ['protection'] },
  when: { required: ['schedule'] },
  how: { essential: ['venues'], rare: ['routing'] },
});
const OCO_BODY = ranked({ what: { required: ['kind', 'legs'] } });
const OTO_BODY = ranked({ what: { required: ['kind', 'first', 'then'] }, howMuch: { common: ['thenSizing'] } });
const BRACKET_BODY = ranked({ what: { required: ['kind', 'entry', 'takeProfit', 'stopLoss'] } });

export const RANKS = { Order: ORDER, OrderRequestBodyMarket: MARKET_BODY, OrderRequestBodyQuote: QUOTE_BODY, OrderRequestBodyLimit: LIMIT_BODY,
  OrderRequestBodyStop: STOP_BODY, OrderRequestBodyTakeProfit: STOP_BODY, OrderRequestBodyTrailingStop: STOP_BODY, OrderRequestBodyTwap: TWAP_BODY,
  OrderRequestBodyOco: OCO_BODY, OrderRequestBodyOto: OTO_BODY, OrderRequestBodyBracket: BRACKET_BODY };

// Objects with their own page. An answer that is one of these (or a list of them) shows its essentials and links
// the page; the page itself lists every field by purpose. `states`: the lifecycle the page draws, from
// trade/order-status (the status table and "Every other transition"); sync-contract checks it names every status
// the spec's `statusSchema` lists, and nothing else. `webhooks`: the events that carry it. `actOn`: the essentials a write's
// answer keeps open on a page generated whole (route b).
export const OBJECTS = {
  Order: {
    page: '/api-reference/orders/order-object',
    title: 'The Order object',
    lead: 'An order you placed, or one TetraFi saw at your venue account: what you asked, what happened, and what to do next.',
    essential: Object.entries(ORDER).filter(([, rank]) => rank.tier === 'essential').map(([field]) => field),
    // What a caller acts on right after placing or changing an order: which order, where it stands, what to do next. A
    // page generated whole (route b) keeps these open and folds the other essentials.
    actOn: ['orderId', 'clientOrderId', 'status', 'terminal', 'next'],
    statusSchema: 'PublicOrderStatus',
    states: {
      start: 'pending',
      final: ['filled', 'unfilled', 'cancelled', 'refused', 'expired', 'failed', 'refunded'],
      moves: [
        ['pending', ['working', 'waiting', 'refused', 'cancelled', 'unfilled', 'reviewRequired']],
        ['waiting', ['working']],
        ['working', ['partiallyFilled', 'filled', 'unfilled', 'outcomeUnknown', 'cancelled', 'expired', 'failed', 'refunded', 'reviewRequired']],
        ['partiallyFilled', ['filled', 'cancelled', 'expired']],
        ['reviewRequired', ['working']],
        ['outcomeUnknown', ['working', 'filled', 'unfilled', 'failed', 'refunded', 'reviewRequired']],
        ['filled', ['failed', 'reviewRequired']],
      ],
      // The moves the diagram draws: the usual path, each status once (a subset of `moves`, checked). The rest are
      // listed under the diagram, so every move stays on the page without a line for each.
      drawn: [
        ['pending', ['working', 'waiting', 'refused']],
        ['waiting', ['working']],
        ['working', ['partiallyFilled', 'filled', 'unfilled', 'cancelled', 'expired', 'failed', 'refunded', 'outcomeUnknown', 'reviewRequired']],
        ['partiallyFilled', ['filled']],
      ],
    },
    webhooks: ['order.updated'],
  },
};

// A request body the API accepts as one object but that works in a few named shapes. Each shape says what it sends
// (`send`, one line), lists what it must send (`required`) and every other field it takes; every body field belongs to at least one shape (checked), so
// none is lost. Source: draft-reference-lists §4.1, from the market order validator's checks.
const QUOTE_CONTEXT = ['signature', 'onBehalfOf', 'funding', 'fundingDepositId', 'stepUpProof', 'continuesOrderId', 'ownerAuthorization', 'settlementWindowId', 'sourceAuthorizationId', 'sourceTransaction', 'tradePreparationId', 'firstStep', 'wallet'];
// Rules a waiting order (stop, take-profit, trailing stop) follows, from the rfq admission of waiting orders
// and the spec's field texts.
const WAITING_RULES = [
  'Send exactly one of `sellAmount` and `buyAmount`.',
  'Name one venue account in `venues`: a waiting order works at one account.',
  '`trigger.reference` is `bid`, `ask`, `mid` or `last`, among those the route offers. Absent: the route\'s first.',
  '`then.kind` is `market` or `limit`. A limit `then` also sends `limitPrice` and `timeInForce`.',
  'A market `then` is protected by the workspace\'s default slippage, or `then.slippageBps` (1 to 9999). `then.protection: none` never goes with `slippageBps`, and is refused on a buy.',
  '`expireAt` is at most the route\'s `maxExpirySeconds` ahead. Absent: it waits until it triggers or you cancel it.',
];

const LIMIT_TERMS = ['quantity', 'quoteAmount', 'clientOrderId', 'travelRule'];
export const SHAPES = {
  OrderRequestBodyQuote: {
    rules: [
      'Send only what the quote\'s `next` asks for: `signature` exactly when `next` was `sign`.',
      '`ownerAuthorization` never goes with `signature`.',
      '`onBehalfOf`, if sent, must match the quote\'s client workspace (DIRECT_USER_MISMATCH).',
      'After 409 SETTLEMENT_WINDOW_CHANGED, send the window it names in `settlementWindowId`.',
      '`funding: depositFirst` is for people (members), not API keys.',
    ],
    shapes: [
      { key: 'venue', title: 'Venue quote', send: '`quoteId`, and only what its `next` asks for',
        required: ['kind', 'quoteId'], fields: ['clientOrderId', 'signature', 'settlementWindowId', 'stepUpProof', 'travelRule', 'onBehalfOf', 'funding', 'fundingDepositId', 'tradePreparationId', 'wallet', 'customerRequest', 'signOn', 'returnUrl', 'returnsBy'] },
      { key: 'advanced', title: 'Advanced quote', send: '`quoteId`, and the signature, approval or transaction its `next` asks for',
        required: ['kind', 'quoteId'], fields: ['clientOrderId', 'signature', 'settlementWindowId', 'travelRule', 'onBehalfOf', 'firstStep', 'ownerAuthorization', 'sourceAuthorizationId', 'sourceTransaction', 'continuesOrderId'] },
    ],
  },
  OrderRequestBodyLimit: {
    // The rfq routing table (a limit order and a smart sweep) and the limit fields' own texts.
    rules: [
      'Send exactly one of `quantity` and `quoteAmount`.',
      'With `routing: venues` (the default), `venues` names exactly one venue account.',
      '`routing: smart` takes no `venues`. With `gtc` (the default) what is left rests; with `ioc` it is cancelled; `fok` is refused.',
      '`routing: smart` refuses `postOnly`, `maxGasShareBps` and `limitPriceBasis: venue`: its limit is all-in.',
      '`peg` goes only with `routing: smart`, `gtc` and `quantity`, and without `sellNetwork` and `buyNetwork`.',
      '`sellNetwork` and `buyNetwork` go only with `routing: smart`; with `gtc`, send both, and `quantity`.',
      '`routing: best` is refused: it places a market order.',
      '`filters` goes only with `routing: smart`.',
      '`timeInForce` defaults to `gtc`. `postOnly` and `expireAt` (at most 30 days ahead) go only with `gtc`, where the route offers them.',
      '`limitPrice` sits on the venue\'s price tick, `quantity` on its lot step.',
    ],
    shapes: [
      { key: 'account', title: 'One account', send: '`venues` with one account id; it can rest (`gtc`)',
        required: ['kind', 'base', 'quote', 'side', 'limitPrice', 'venues'], fields: [...LIMIT_TERMS, 'timeInForce', 'expireAt', 'postOnly', 'limitPriceBasis', 'maxGasShareBps'] },
      { key: 'smart', title: 'Smart sweep', send: '`routing: smart`; it sweeps venues at your price or better, then rests (`gtc`) or cancels (`ioc`) what is left',
        required: ['kind', 'base', 'quote', 'side', 'limitPrice', 'routing'], fields: [...LIMIT_TERMS, 'timeInForce', 'expireAt', 'limitPriceBasis', 'filters', 'peg', 'sellNetwork', 'buyNetwork', 'payingWallets', 'receivingWallets'] },
    ],
  },
  OrderRequestBodyStop: { rules: ['`trigger.price` must not already be on the wrong side of the market (TRIGGER_PRICE_INVALID).', ...WAITING_RULES] },
  OrderRequestBodyTakeProfit: { rules: ['`trigger.price` must not already be on the wrong side of the market (TRIGGER_PRICE_INVALID).', ...WAITING_RULES] },
  OrderRequestBodyTrailingStop: {
    rules: [
      'Send exactly one of `trigger.trailing.offsetBps` (1 to 9999) and `offsetPrice` (TRAILING_OFFSET_INVALID). A venue may hold only a larger distance.',
      'Without `trigger.activationPrice` it trails from placement.',
      ...WAITING_RULES,
    ],
  },
  OrderRequestBodyTwap: {
    // The rfq TWAP admission and its schedule check.
    rules: [
      'Send the base asset\'s amount: `sellAmount` on a sell, `buyAmount` on a buy, never the quote asset\'s. It is the total over the schedule.',
      '`schedule.intervalSeconds` runs from 10 to 86400 and at most `schedule.durationSeconds`, which is at most 604800 (seven days).',
      'A schedule makes at most 10000 slices, each at or above the venue\'s minimum order (TWAP_SCHEDULE_INVALID).',
      'Every slice is protected: `slippageBps` (1 to 9999), or the workspace\'s default. `protection: none` is refused.',
      'Name 1 to 8 venue accounts in `venues`, at venues whose routes offer TWAP. Each slice goes to whichever gives the best price when it is due, or is split between them. A desk that quotes its own price takes a TWAP alone.',
      '`limitPrice` is optional: the worst price any slice may fill at, fees counted. A slice that cannot fill within it is skipped.',
    ],
  },
  AdjustOrderRequest: {
    rules: [
      'Send only what the order\'s `actions.adjust.fields` lists.',
      'A limit order takes `limitPrice` and `quantity`; a waiting order `trigger` and `then`; a running TWAP `schedule` alone.',
      '`quantity` is the new total, what already filled included, and must be above what filled (ADJUST_BELOW_FILLED).',
      '`schedule` takes one or two of `endAt`, `slicesLeft` and `intervalSeconds`; the third follows from them.',
    ],
  },
  OrderCancelAllRequest: {
    rules: [
      'Send `{}` to cancel every working order; each field narrows the set.',
      '`clientOrderId` goes alone, and cancels the one order holding it.',
      '`accountId` is the `acct_…` id; a connection id or a venue-accounts UUID is refused.',
      'At most 500 orders per call: call again until `remaining` is 0.',
      'Orders placed outside TetraFi are never touched.',
    ],
  },
  OrderRequestBodyOco: {
    rules: [
      'Send exactly two `legs`, each a `limit`, `stop`, `takeProfit` or `trailingStop` body with its own `kind` (LIST_LEGS_INVALID).',
      'Both legs trade one pair at one venue account, on the same side and for the same amount.',
      'The list is named by its first leg\'s `clientOrderId`: send none on the other leg.',
    ],
  },
  OrderRequestBodyOto: {
    rules: [
      '`first` and `then` are single orders (`market`, `limit`, `stop`, `takeProfit`, `trailingStop` or `twap`), never a list, on one pair.',
      '`thenSizing: matchFill` works only when `then` sells what `first` buys (LIST_LEGS_INVALID naming `thenSizing`).',
      'Absent `thenSizing`: `matchFill` when `then` sells what `first` buys, else `fixed`.',
      'On a venue account that trades on credit, a `first` that sells is refused when some of the sale could stay owed ([Sell first](/trade/order-lists#sell-first)).',
      'The list is named by `first`\'s `clientOrderId`: send none on `then`.',
    ],
  },
  OrderRequestBodyBracket: {
    rules: [
      '`entry` is a `limit`, `market`, `stop`, `takeProfit` or `trailingStop` body.',
      '`takeProfit` is a take-profit body without `kind`; `stopLoss` is a `stop` or `trailingStop` body with its `kind`.',
      'Both exits trade the other side on the same pair: they sell what the entry bought, or buy back what it sold.',
      'An entry that sells: `useExtraFunds: true` lets either exit buy back all of it ([Sell first](/trade/order-lists#sell-first)).',
      'A market entry fills now at about the venue\'s price. An entry that buys takes its take-profit above that price and its stop-loss below it; one that sells, the other way round.',
      'The list is named by `entry`\'s `clientOrderId`: send none on the exits.',
    ],
  },
  OrderRequestBodyMarket: {
    rules: [
      'Send exactly one of `sellAmount` and `buyAmount` (direct shape).',
      'Send at most one protection: `minReceive`, `maxPay` or `slippageBps`. None means no price limit at the venue.',
      'A sweep (`routing: smart`) may send two: `slippageBps` with `minReceive` or `maxPay` for the whole order.',
      '`minReceive` goes with `sellAmount`, `maxPay` with `buyAmount`.',
      '`slippageReference` goes only with `slippageBps`, which runs from 1 to 9999.',
      '`timeInForce` is `fok` or `ioc`. Without it, an order with a protection is `fok`, one without is `ioc`.',
      '`venues` names one account with `routing: venues` (the default), never with `smart` or `best`.',
      '`filters` goes only with `routing: smart` or `best`; `smart` never with `fok`.',
      'Amounts carry no more decimals than the asset takes.',
    ],
    shapes: [
      { key: 'fromQuote', title: 'From a market quote', send: '`marketQuoteId` and one protection',
        required: ['kind', 'marketQuoteId'], fields: ['clientOrderId', 'slippageBps', 'minReceive', 'maxPay', 'slippageReference', 'acknowledgeHighSlippage', 'timeInForce', ...QUOTE_CONTEXT] },
      { key: 'direct', title: 'Direct', send: '`sell`, `buy`, one amount, `venues` (or `routing`) and one protection',
        required: ['kind', 'sell', 'buy'], fields: ['sellAmount', 'buyAmount', 'venues', 'routing', 'filters', 'slippageBps', 'minReceive', 'maxPay', 'slippageReference', 'acknowledgeHighSlippage', 'timeInForce', 'payingWallets', 'receivingWallets', 'clientOrderId', 'travelRule'] },
    ],
  },
};

// Query parameters in purpose order (what, when, who, identity, paging last), for list pages.
export const PARAMETER_ORDER = {
  'GET /api/v1/orders:aggregate': ['status', 'terminal', 'kind', 'sell', 'buy', 'base', 'quote', 'timeInForce', 'routing', 'mode',
    'from', 'to', 'accountId', 'owner', 'origin', 'clientOrderId', 'quoteRequestId', 'metric'],
  'GET /api/v1/orders/{orderId}/fills': ['childId', 'sort', 'limit', 'cursor'],
  'GET /api/v1/orders': ['status', 'terminal', 'kind', 'sell', 'buy', 'base', 'quote', 'timeInForce', 'routing', 'mode',
    'from', 'to', 'endedFrom', 'endedTo', 'accountId', 'owner', 'origin', 'clientOrderId', 'quoteRequestId', 'sort', 'fields', 'limit', 'cursor'],
};

// Headers an API key never sends: kept off API-key pages (draft-reference-lists §5.2). Members read them on
// reference/conventions (workspace) and Authentication (step-up).
export const MEMBER_ONLY_HEADERS = ['X-Workspace-Id', 'X-Step-Up-Proof'];
