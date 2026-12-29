// What an endpoint page says above and after its fields (docs-readability v1, template T1), for the pages that
// have it. Editorial data: the spec cannot carry it. Keyed by operation (`METHOD path`), and for a split operation by
// its choice (`METHOD path kind=<value>`). sync-contract checks every name here against the spec: next calls are
// declared operations, webhooks are catalogue events, likely errors are codes the operation answers (or the
// catalogue code of a status it answers), so a renamed code or call fails the sync (ENDPOINT_FACTS_UNKNOWN).
//
//   purpose    one sentence, verb first, 20 words at most; the page's subtitle
//   useItTo    up to 3 bullets (a body with named shapes shows its shapes instead)
//   notThis    one line, "For X, use Y", linking the sibling call; omitted when there is none
//   rate       the limit this call counts against (reference/rate-limits), in two or three words
//   next       calls a reader makes after this one, each with why
//   webhooks   events this call makes TetraFi send (none for a read)
//   likely     up to 8 codes a first integration meets here, most likely first (judgment picks until a refusal
//              counter exists; draft-reference-lists §7). "Placed anything?" and "Safe to retry?" come from the error
//              catalogue (definitelyNotSent, retryable), never from here.

export const ENDPOINTS = {
  'POST /api/v1/orders kind=market': {
    purpose: 'Trade now at the venue\'s price, within your price protection, or not at all.',
    // The body's shapes (fields.mjs SHAPES) are this page's "use it to": one row each, with what it sends.
    useItTo: [],
    notThis: 'Your own price? Use [Place a limit order](/api-reference/orders/place-limit).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'follow it until `terminal` is true'],
      ['GET /api/v1/orders/by-quote/{quoteId}', 'find it when the answer was lost'],
      ['GET /api/v1/workspaces/{workspaceId}/trades', 'see the trade it made'],
    ],
    webhooks: ['order.updated'],
    likely: ['INVALID_REQUEST', 'PROTECTION_REQUIRED', 'INSUFFICIENT_SCOPE', 'FUNDING_SHORTFALL', 'QUOTE_EXPIRED', 'VENUE_QUOTE_OUTSIDE_BOUNDS', 'IDEMPOTENCY_CONFLICT', 'ORDER_IN_PROGRESS'],
  },
  'POST /api/v1/orders/preflight': {
    purpose: 'Preview an order or a change without placing it or reserving funds.',
    useItTo: [
      'Check a limit (including smart routing), market or quote order. Read `notComputed` for steps left to placement.',
      'See how much each exit of a sell-entry bracket would buy back.',
      'Compare quantities before and after a change to an order TetraFi watches.',
    ],
    notThis: 'A lone stop is not checked. See [which bodies to send](/trade/orders#check-before-you-send).',
    rate: 'per key',
    next: [
      ['POST /api/v1/orders', 'place a new order once the plan is what you want'],
      ['POST /api/v1/orders/{orderId}/adjust', 'apply the change without `kind` or `orderId` in the body'],
    ],
    webhooks: [],
    likely: ['INVALID_REQUEST', 'PRICE_NOT_ON_TICK', 'QUANTITY_NOT_ON_LOT', 'INSUFFICIENT_BALANCE', 'CLIENT_ORDER_ID_IN_USE', 'INTEGRATION_ROUTE_NOT_ALLOWED'],
  },
  'GET /api/v1/orders/{orderId}': {
    purpose: 'Follow one order until it is final, and see what to do next.',
    useItTo: [
      'Follow an order you placed until `terminal` is true.',
      'Read what it spent, received and paid in fees.',
      'See the next step it asks for.',
    ],
    notThis: 'Several orders? Use [List orders](/api-reference/orders/list-orders).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}/fills', 'read every fill past the latest 50'],
      ['POST /api/v1/orders/{orderId}/cancel', 'stop it while it works'],
    ],
    webhooks: [],
    likely: ['ORDER_NOT_FOUND', 'ORDER_REPLACED', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  'GET /api/v1/orders': {
    purpose: 'List your workspace\'s orders, newest first, by status, pair, account or time.',
    useItTo: [
      'Find open orders with `terminal=false`.',
      'Find one order by your `clientOrderId`.',
      'Page through history with `cursor`.',
    ],
    notThis: 'One order? Use [Get order](/api-reference/orders/get-order).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'read one order in full'],
      ['GET /api/v1/orders:aggregate', 'count orders instead of listing them'],
    ],
    webhooks: [],
    likely: ['INVALID_REQUEST', 'CURSOR_INVALID', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },

  // ---- The other order types: one page each, under Place order ----
  'POST /api/v1/orders kind=quote': {
    purpose: 'Take a firm quote you hold, on exactly its terms.',
    useItTo: [
      'Take a firm quote from `POST /quotes` before it expires.',
      'Send the signature or approval the quote\'s `next` asks for.',
      'Consent to the settlement window a delayed-settlement quote names.',
    ],
    notThis: 'A market quote (`mq_…`)? Use [Place a market order](/api-reference/orders/place-market).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'follow it until `terminal` is true'],
      ['GET /api/v1/orders/by-quote/{quoteId}', 'find it when the answer was lost'],
      ['POST /api/v1/orders/{orderId}/steps/{stepId}', 'hand back a step your own wallet signed'],
    ],
    webhooks: ['order.updated'],
    likely: ['INVALID_REQUEST', 'QUOTE_EXPIRED', 'QUOTE_ALREADY_ORDERED', 'QUOTE_KIND_MISMATCH', 'SIGNATURE_NOT_ACCEPTED', 'FUNDING_SHORTFALL', 'INSUFFICIENT_SCOPE', 'IDEMPOTENCY_CONFLICT'],
  },
  'POST /api/v1/orders kind=limit': {
    purpose: 'Buy or sell at your price or better, resting until it fills or you cancel.',
    // Its shapes (fields.mjs SHAPES) are this page's "use it to".
    useItTo: [],
    notThis: 'Trade now at the venue\'s price? Use [Place a market order](/api-reference/orders/place-market).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'follow it until `terminal` is true'],
      ['POST /api/v1/orders/{orderId}/adjust', 'change its price or quantity while it works'],
      ['POST /api/v1/orders/{orderId}/cancel', 'stop it while it works'],
    ],
    webhooks: ['order.updated'],
    likely: ['INVALID_REQUEST', 'PRICE_NOT_ON_TICK', 'QUANTITY_NOT_ON_LOT', 'POST_ONLY_WOULD_TAKE', 'TIME_IN_FORCE_UNSUPPORTED', 'INSUFFICIENT_BALANCE', 'IDEMPOTENCY_CONFLICT'],
  },
  'POST /api/v1/orders kind=stop': {
    purpose: 'Wait for the market to reach a price, then send an order to cap a loss.',
    useItTo: [
      'Cap a loss: sell once the price falls to your trigger.',
      'Enter on a breakout: buy once the price rises to your trigger.',
      'Send a market order, or a limit order, when it triggers.',
    ],
    notThis: 'A trigger that follows the price? Use [Place a trailing stop](/api-reference/orders/place-trailing-stop).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'see its `trigger` and follow it until `terminal` is true'],
      ['POST /api/v1/orders/{orderId}/adjust', 'move its trigger while it waits'],
      ['POST /api/v1/orders/{orderId}/cancel', 'stop it while it waits'],
    ],
    webhooks: ['order.updated'],
    likely: ['INVALID_REQUEST', 'TRIGGER_PRICE_INVALID', 'TRIGGER_REFERENCE_UNSUPPORTED', 'ORDER_TYPE_UNSUPPORTED', 'PRICE_NOT_ON_TICK', 'INSUFFICIENT_BALANCE', 'IDEMPOTENCY_CONFLICT'],
  },
  'POST /api/v1/orders kind=takeProfit': {
    purpose: 'Wait for the market to reach your target, then send an order to lock in a gain.',
    useItTo: [
      'Sell once the price rises to your target.',
      'Send a limit order at your price, or a market order, when it triggers.',
    ],
    notThis: 'Cap a loss instead? Use [Place a stop order](/api-reference/orders/place-stop).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'see its `trigger` and follow it until `terminal` is true'],
      ['POST /api/v1/orders/{orderId}/adjust', 'move its trigger while it waits'],
      ['POST /api/v1/orders/{orderId}/cancel', 'stop it while it waits'],
    ],
    webhooks: ['order.updated'],
    likely: ['INVALID_REQUEST', 'TRIGGER_PRICE_INVALID', 'TRIGGER_REFERENCE_UNSUPPORTED', 'ORDER_TYPE_UNSUPPORTED', 'PRICE_NOT_ON_TICK', 'INSUFFICIENT_BALANCE', 'IDEMPOTENCY_CONFLICT'],
  },
  'POST /api/v1/orders kind=trailingStop': {
    purpose: 'Follow the best price at a set distance, then send an order once the price turns.',
    useItTo: [
      'Protect a gain while the market runs in your favour.',
      'Start trailing only once the price reaches `trigger.activationPrice`.',
    ],
    notThis: 'A fixed trigger price? Use [Place a stop order](/api-reference/orders/place-stop).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'see where its `trigger` stands and follow it until `terminal` is true'],
      ['POST /api/v1/orders/{orderId}/adjust', 'change its distance while it waits'],
      ['POST /api/v1/orders/{orderId}/cancel', 'stop it while it waits'],
    ],
    webhooks: ['order.updated'],
    likely: ['INVALID_REQUEST', 'TRAILING_OFFSET_INVALID', 'TRIGGER_REFERENCE_UNSUPPORTED', 'ORDER_TYPE_UNSUPPORTED', 'INSUFFICIENT_BALANCE', 'IDEMPOTENCY_CONFLICT'],
  },
  'POST /api/v1/orders kind=twap': {
    purpose: 'Split a large trade into equal slices sent over a set time.',
    useItTo: [
      'Trade size without moving the price.',
      'Spread a buy or a sell over minutes, hours or up to seven days.',
    ],
    notThis: 'Trade the whole amount now? Use [Place a market order](/api-reference/orders/place-market).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'read its `schedule`: slices sent, skipped and left'],
      ['POST /api/v1/orders/{orderId}/adjust', 'change its schedule while it runs'],
      ['POST /api/v1/orders/{orderId}/cancel', 'stop the slices still to come'],
    ],
    webhooks: ['order.updated'],
    likely: ['INVALID_REQUEST', 'TWAP_SCHEDULE_INVALID', 'ORDER_TYPE_UNSUPPORTED', 'INSUFFICIENT_BALANCE', 'IDEMPOTENCY_CONFLICT'],
  },
  'POST /api/v1/orders kind=oco': {
    purpose: 'Place two orders on one pair where the first to fill cancels the other.',
    useItTo: [
      'Take a profit or stop a loss, whichever comes first.',
      'Hold both exits for a position you already have.',
    ],
    notThis: 'Exits placed only once an entry fills? Use [Place a bracket order](/api-reference/orders/place-bracket).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'read both legs in `legs`, each with its own id'],
      ['POST /api/v1/orders/{orderId}/cancel', 'cancel the list, or one leg by its own id'],
    ],
    webhooks: ['order.updated'],
    likely: ['INVALID_REQUEST', 'LIST_LEGS_INVALID', 'ORDER_TYPE_UNSUPPORTED', 'TRIGGER_PRICE_INVALID', 'PRICE_NOT_ON_TICK', 'INSUFFICIENT_BALANCE', 'IDEMPOTENCY_CONFLICT'],
  },
  'POST /api/v1/orders kind=oto': {
    purpose: 'Place an order that sends a follow-up only once it fills.',
    useItTo: [
      'Place an exit only after your entry fills.',
      'Size the follow-up by what the first order filled.',
    ],
    notThis: 'A take-profit and a stop-loss together? Use [Place a bracket order](/api-reference/orders/place-bracket).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'read both orders in `legs`, each with its own id'],
      ['POST /api/v1/orders/{orderId}/cancel', 'cancel the list, or one order by its own id'],
    ],
    webhooks: ['order.updated'],
    likely: ['INVALID_REQUEST', 'LIST_LEGS_INVALID', 'ORDER_TYPE_UNSUPPORTED', 'PRICE_NOT_ON_TICK', 'INSUFFICIENT_BALANCE', 'IDEMPOTENCY_CONFLICT'],
  },
  'POST /api/v1/orders kind=bracket': {
    purpose: 'Enter a position with its take-profit and stop-loss set in one call.',
    useItTo: [
      'Enter now with a market entry, or wait with a limit or a trigger.',
      'Place both exits once the entry fills; the first exit to fill cancels the other.',
    ],
    notThis: 'Exits for a position you already hold? Use [Place an OCO order list](/api-reference/orders/place-oco).',
    rate: 'per key',
    next: [
      ['GET /api/v1/orders/{orderId}', 'read the entry and both exits in `legs`'],
      ['POST /api/v1/orders/{orderId}/cancel', 'cancel the list, or one exit by its own id'],
    ],
    webhooks: ['order.updated'],
    likely: ['INVALID_REQUEST', 'LIST_LEGS_INVALID', 'ORDER_TYPE_UNSUPPORTED', 'TRIGGER_PRICE_INVALID', 'PRICE_NOT_ON_TICK', 'INSUFFICIENT_BALANCE', 'IDEMPOTENCY_CONFLICT'],
  },

  // ---- Follow and change orders ----
  'GET /api/v1/orders:aggregate': {
    purpose: 'Count the orders that match your filters without listing them.',
    useItTo: [
      'Count open orders with `terminal=false`.',
      'Count one venue account\'s orders with `accountId`.',
    ],
    notThis: 'The orders themselves? Use [List orders](/api-reference/orders/list-orders).',
    rate: 'per key',
    next: [['GET /api/v1/orders', 'list the orders you counted, with the same filters']],
    webhooks: [],
    likely: ['INVALID_REQUEST', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  'GET /api/v1/orders/{orderId}/fills': {
    purpose: 'Page through every fill of one order, newest first.',
    useItTo: [
      'Read every fill past the latest 50 the order holds.',
      'Read one child order\'s fills with `childId`.',
    ],
    notThis: 'The order itself? Use [Get order](/api-reference/orders/get-order).',
    rate: 'per key',
    next: [['GET /api/v1/workspaces/{workspaceId}/trades', 'see the trades the fills made']],
    webhooks: [],
    likely: ['ORDER_NOT_FOUND', 'ORDER_REPLACED', 'CURSOR_INVALID', 'LIMIT_INVALID', 'INSUFFICIENT_SCOPE', 'ORDER_FILLS_UNAVAILABLE', 'RATE_LIMITED'],
  },
  'GET /api/v1/orders/by-quote/{quoteId}': {
    purpose: 'Find the order a quote produced when the answer to placing it was lost.',
    useItTo: [
      'Recover an order after a lost answer.',
      'Check whether a quote can still be ordered.',
    ],
    notThis: 'You have the order id? Use [Get order](/api-reference/orders/get-order).',
    rate: 'per key',
    next: [['GET /api/v1/orders/{orderId}', 'read the order it found']],
    webhooks: [],
    likely: ['QUOTE_NOT_FOUND', 'QUOTE_ORDER_UNAVAILABLE', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  'POST /api/v1/orders/{orderId}/cancel': {
    purpose: 'Stop one order that has not finished, at its venue if it works there.',
    useItTo: [
      'Stop a working limit order, a waiting stop, or a pay-in still waiting for funds.',
      'Choose what a held two-leg route does with the asset it holds.',
    ],
    notThis: 'Several orders at once? Use [Cancel orders](/api-reference/orders/cancel-orders).',
    rate: 'per key',
    next: [['GET /api/v1/orders/{orderId}', 'follow it until `terminal` is true: a fill can still arrive first']],
    webhooks: ['order.updated'],
    likely: ['ORDER_NOT_CANCELLABLE', 'ORDER_NOT_FOUND', 'ORDER_REPLACED', 'IDEMPOTENCY_KEY_REQUIRED', 'ROUTE_NOT_HELD', 'ROUTE_HELD_BELOW_MINIMUM', 'SIGNING_STEP_UNAVAILABLE'],
  },
  'POST /api/v1/orders/{orderId}/adjust': {
    purpose: 'Change a working order\'s price, size, trigger or schedule without cancelling it.',
    useItTo: [
      'Move a limit order\'s price, or change its total quantity.',
      'Move a waiting order\'s trigger.',
      'Change a running TWAP\'s schedule.',
    ],
    notThis: 'Change anything else? Use [Cancel order](/api-reference/orders/cancel-order), then place it again.',
    rate: 'per key',
    next: [['GET /api/v1/orders/{orderId}', 'see `pendingAction` clear once the venue confirms']],
    webhooks: ['order.updated'],
    likely: ['ORDER_NOT_ADJUSTABLE', 'PRICE_NOT_ON_TICK', 'QUANTITY_NOT_ON_LOT', 'ADJUST_BELOW_FILLED', 'TRIGGER_PRICE_INVALID', 'POST_ONLY_WOULD_TAKE', 'INSUFFICIENT_BALANCE', 'IDEMPOTENCY_CONFLICT'],
  },
  'POST /api/v1/orders/{orderId}/retry': {
    purpose: 'Send a held two-leg route\'s second leg again, from the asset it now holds.',
    useItTo: [
      'Finish a two-leg route whose second leg did not fill.',
      'Set a new bound for that leg with `minReceive` or `slippageBps`.',
    ],
    notThis: 'Sell the held asset back instead? Use [Cancel order](/api-reference/orders/cancel-order) with `heldAsset: sellBack`.',
    rate: 'per key',
    next: [['GET /api/v1/orders/{orderId}', 'follow it until `terminal` is true']],
    webhooks: ['order.updated'],
    likely: ['ROUTE_NOT_HELD', 'ROUTE_HELD_BELOW_MINIMUM', 'PROTECTION_NOT_ACCEPTED', 'INVALID_REQUEST', 'ORDER_NOT_FOUND', 'IDEMPOTENCY_CONFLICT'],
  },
  'POST /api/v1/orders:cancel': {
    purpose: 'Stop all working orders, or one venue account\'s on one pair, in one call.',
    useItTo: [
      'Cancel every working order with `{}`.',
      'Cancel one account\'s orders on one pair.',
      'Cancel one order by your `clientOrderId`.',
    ],
    notThis: 'One order by its id? Use [Cancel order](/api-reference/orders/cancel-order).',
    rate: 'per key',
    next: [
      ['POST /api/v1/orders:cancel', 'call again until `remaining` is 0'],
      ['GET /api/v1/orders', 'check what still works with `terminal=false`'],
    ],
    webhooks: ['order.updated'],
    likely: ['INVALID_REQUEST', 'VENUE_ACCOUNT_NOT_FOUND', 'CLIENT_ORDER_ID_INVALID', 'ORDER_IN_PROGRESS', 'IDEMPOTENCY_KEY_REQUIRED', 'IDEMPOTENCY_CONFLICT'],
  },
  'POST /api/v1/orders/{orderId}/steps/{stepId}': {
    purpose: 'Hand back a step you signed with your own wallet so the order can continue.',
    useItTo: [
      'Send a signed transaction for TetraFi to relay.',
      'Report a transaction your wallet already broadcast.',
      'Refuse a step you will not sign.',
    ],
    notThis: null,
    rate: 'per key',
    next: [['GET /api/v1/orders/{orderId}', 'see its next step, or follow it until `terminal` is true']],
    webhooks: ['order.updated'],
    likely: ['SIGNING_STEP_NOT_OPEN', 'SIGNING_STEP_EXPIRED', 'SIGNING_STEP_MISMATCH', 'SIGNING_TRANSACTION_REJECTED', 'SIGNING_WALLET_FUNDS_SHORT', 'SIGNER_NOT_QUOTED_WALLET', 'SIGNING_STEP_NOT_FOUND', 'SIGNING_STEP_UNAVAILABLE'],
  },
  'GET /api/v1/ws': {
    purpose: 'Receive order changes, quotes and prices on one live connection, resuming without gaps after a drop.',
    useItTo: [
      'Follow your orders live instead of polling.',
      'Resume after a drop from the last change you saw.',
      'Stream quotes and prices on the same socket.',
    ],
    notThis: 'A server that cannot hold a connection open? Use [webhooks](/reference/webhook-events).',
    rate: 'per key',
    next: [['GET /api/v1/orders/{orderId}', 'read an order in full after a change']],
    webhooks: [],
    likely: ['WS_TICKET_REQUIRED', 'INSUFFICIENT_SCOPE', 'CONNECTION_LIMIT', 'AUTHORIZATION_UNAVAILABLE', 'AUTH_REQUIRED'],
  },
};
