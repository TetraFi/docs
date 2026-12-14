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
};
