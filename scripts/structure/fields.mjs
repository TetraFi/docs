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
  how: { common: ['venue', 'venues', 'children', 'routing'], rare: ['postOnly', 'route', 'executionMethod', 'handledBy', 'handledByReason', 'quoteWatch', 'excluded', 'operation', 'tradingSource', 'deliverTo'] },
  links: { essential: ['next'], common: ['actions', 'statusUrl'], rare: ['signing'] },
  diagnostics: { rare: ['refusalDetailCode', 'refusalOtherOrderId', 'refusalRetryAfter', 'refusalFix', 'travelRule'] },
});

// The market order body (draft-reference-lists §4.1).
const MARKET_BODY = ranked({
  identity: { required: [], essential: ['marketQuoteId'], common: ['clientOrderId', 'levelId'], rare: ['continuesOrderId', 'fundingDepositId', 'settlementWindowId', 'sourceAuthorizationId', 'tradePreparationId'] },
  what: { required: ['kind'], essential: ['sell', 'buy'] },
  howMuch: { essential: ['sellAmount', 'buyAmount'] },
  price: { essential: ['slippageBps'], common: ['minReceive', 'maxPay', 'slippageReference', 'acknowledgeHighSlippage'] },
  when: { common: ['timeInForce'] },
  how: { essential: ['venues'], common: ['routing', 'filters'], rare: ['wallet', 'funding', 'onBehalfOf', 'ownerAuthorization'] },
  links: { rare: ['firstStep', 'signature', 'sourceTransaction', 'stepUpProof'] },
  diagnostics: { common: ['travelRule'] },
});

export const RANKS = { Order: ORDER, OrderRequestBodyMarket: MARKET_BODY };

// Objects with their own page. An answer that is one of these (or a list of them) shows its essentials and links
// the page; the page itself lists every field by purpose. `states`: the lifecycle the page draws, from
// trade/order-status (the status table and "Every other transition"); sync-contract checks it names every status
// the spec's `statusSchema` lists, and nothing else. `webhooks`: the events that carry it.
export const OBJECTS = {
  Order: {
    page: '/api-reference/orders/order-object',
    title: 'The Order object',
    lead: 'An order you placed, or one TetraFi saw at your venue account: what you asked, what happened, and what to do next.',
    essential: Object.entries(ORDER).filter(([, rank]) => rank.tier === 'essential').map(([field]) => field),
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
export const SHAPES = {
  OrderRequestBodyMarket: {
    rules: [
      'Send exactly one of `sellAmount` and `buyAmount` (direct and price-level shapes).',
      'Send at most one protection: `minReceive`, `maxPay` or `slippageBps`. None means no price limit at the venue.',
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
      { key: 'atLevel', title: 'At a price level', send: '`levelId` and one amount; it fills in full or not at all',
        required: ['kind', 'levelId'], fields: ['sellAmount', 'buyAmount', 'clientOrderId', 'timeInForce'] },
      { key: 'direct', title: 'Direct', send: '`sell`, `buy`, one amount, `venues` (or `routing`) and one protection',
        required: ['kind', 'sell', 'buy'], fields: ['sellAmount', 'buyAmount', 'venues', 'routing', 'filters', 'slippageBps', 'minReceive', 'maxPay', 'slippageReference', 'acknowledgeHighSlippage', 'timeInForce', 'clientOrderId', 'travelRule'] },
    ],
  },
};

// Query parameters in purpose order (what, when, who, identity, paging last), for list pages.
export const PARAMETER_ORDER = {
  'GET /api/v1/orders': ['status', 'terminal', 'kind', 'sell', 'buy', 'base', 'quote', 'timeInForce', 'routing', 'mode',
    'from', 'to', 'endedFrom', 'endedTo', 'accountId', 'owner', 'origin', 'clientOrderId', 'quoteRequestId', 'sort', 'fields', 'limit', 'cursor'],
};

// Headers an API key never sends: kept off API-key pages (draft-reference-lists §5.2). Members read them on
// reference/conventions (workspace) and Authentication (step-up).
export const MEMBER_ONLY_HEADERS = ['X-Workspace-Id', 'X-Step-Up-Proof'];
