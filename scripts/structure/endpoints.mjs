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
    likely: ['INVALID_REQUEST', 'PRICE_NOT_ON_TICK', 'QUANTITY_NOT_ON_LOT', 'POST_ONLY_WOULD_TAKE', 'TIME_IN_FORCE_UNSUPPORTED', 'SMART_ROUTING_UNAVAILABLE', 'INSUFFICIENT_BALANCE', 'IDEMPOTENCY_CONFLICT'],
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
};
