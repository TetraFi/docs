// Short names for the API reference sidebar, the endpoint map and the Postman collection. The spec's
// summaries are sentences; these are the names people skim. One form for every name:
//   List <records>        a collection (paged)
//   Get <record or view>  one record, or one computed view such as balances or a plan
//   Create / Update / Delete <record>
//   <Action> <record>     a transition or a call that does something: Place, Cancel, Request, Stream…
// No articles, about 2 to 4 words, unique across the API. A new operation fails the sync until it has
// a name here, and a name whose operation is gone fails it too. A name scoped to one venue account
// says "account", so it reads right in Postman's flat list as well as under its sidebar group.
import { readFileSync } from 'node:fs';

const NAMES = {
  'GET /api/v1/me': 'Get current credential',
  'POST /api/v1/oauth/token': 'Create access token',

  'GET /api/v1/assets': 'List assets',
  'GET /api/v1/pairs': 'List pairs',
  'GET /api/v1/venues': 'List venues',
  'GET /api/v1/venues/{venueId}': 'Get venue',
  'GET /api/v1/prices': 'Get prices',
  'GET /api/v1/prices/stream': 'Stream prices',
  'GET /api/v1/prices/corridors': 'Get corridor estimates',

  'POST /api/v1/quotes': 'Request quotes',
  'GET /api/v1/quotes/requests/{quoteRequestId}': 'Get quote request',

  'GET /api/v1/orders': 'List orders',
  'GET /api/v1/workspaces/{workspaceId}/events': 'List order history',
  'POST /api/v1/orders': 'Place order',
  'GET /api/v1/orders/by-quote/{quoteId}': 'Get order by quote',
  'GET /api/v1/orders/{orderId}': 'Get order',
  'GET /api/v1/orders/{orderId}/fills': 'List order fills',
  'POST /api/v1/orders/{orderId}/retry': 'Retry held route',
  'GET /api/v1/ws': 'Stream order changes',
  'POST /api/v1/orders/{orderId}/cancel': 'Cancel order',
  'POST /api/v1/orders/{orderId}/adjust': 'Adjust order',
  'POST /api/v1/orders:cancel': 'Cancel working orders',
  'POST /api/v1/orders/{orderId}/steps/{stepId}': 'Send order step',

  'GET /api/v1/workspaces/{workspaceId}/trades': 'List trades',
  'GET /api/v1/workspaces/{workspaceId}/trades/{tradeId}': 'Get trade',
  'GET /api/v1/workspaces/{workspaceId}/trades/{tradeId}/settlement': 'Get trade settlement',
  'GET /api/v1/workspaces/{workspaceId}/trades/{tradeId}/settlement/obligations': 'List trade obligations',

  'GET /api/v1/workspaces/{workspaceId}/settlement/plan': 'Get settlement plan',
  'GET /api/v1/workspaces/{workspaceId}/venue-accounts/{venueAccountId}/settlement/obligations': 'List account obligations',
  'GET /api/v1/workspaces/{workspaceId}/venue-accounts/{venueAccountId}/settlement/obligations/{obligationId}': 'Get account obligation',
  'GET /api/v1/workspaces/{workspaceId}/venue-accounts/{venueAccountId}/settlement/schedule-selection': 'Get schedule selection',
  'GET /api/v1/workspaces/{workspaceId}/venue-accounts/{venueAccountId}/settlement/schedules': 'List account schedules',
  'GET /api/v1/workspaces/{workspaceId}/venue-accounts/{venueAccountId}/settlement/windows': 'List account windows',
  'GET /api/v1/workspaces/{workspaceId}/venue-accounts/{venueAccountId}/settlement/windows/{windowId}': 'Get account window',
  'GET /api/v1/workspaces/{workspaceId}/venue-accounts/{venueAccountId}/settlement/windows/{windowId}/matches': 'List account window matches',

  'GET /api/v1/workspaces/{workspaceId}/balances': 'List workspace balances',
  'GET /api/v1/workspaces/{workspaceId}/accounts': 'List accounts',
  'GET /api/v1/workspaces/{workspaceId}/accounts/{accountId}': 'Get account',
  'GET /api/v1/workspaces/{workspaceId}/movements': 'List movements',
  'GET /api/v1/workspaces/{workspaceId}/movements/{movementId}': 'Get movement',
  'GET /api/v1/workspaces/{workspaceId}/credit': 'Get workspace credit',
  'GET /api/v1/workspaces/{workspaceId}/venue-account-credit': 'List account credit',
  'GET /api/v1/workspaces/{workspaceId}/venue-accounts/{venueAccountId}/credit': 'Get account credit',
  'GET /api/v1/workspaces/{workspaceId}/venue-accounts/{venueAccountId}/deposit-history': 'List account deposits',
  'GET /api/v1/workspaces/{workspaceId}/venue-accounts/{venueAccountId}/deposit-instructions': 'Get deposit instructions',
  'GET /api/v1/workspaces/{workspaceId}/venue-accounts/{venueAccountId}/ledger': 'Get account ledger',
  'GET /api/v1/workspaces/{workspaceId}/venue-connections/{connectionId}': 'Get venue connection',
  'GET /api/v1/workspaces/{workspaceId}/capabilities': 'Get capabilities',
  'GET /api/v1/workspaces/{workspaceId}/fee-schedule': 'Get fee schedule',

  'GET /api/v1/workspaces/{workspaceId}/wallets': 'List wallet creations',
  'POST /api/v1/workspaces/{workspaceId}/wallets': 'Create a wallet',
  'GET /api/v1/workspaces/{workspaceId}/wallets/{walletId}': 'Get wallet creation',
  'POST /api/v1/workspaces/{workspaceId}/wallets/{walletId}/cancel': 'Cancel wallet creation',

  'GET /api/v1/workspaces/{workspaceId}/webhooks': 'List webhooks',
  'POST /api/v1/workspaces/{workspaceId}/webhooks': 'Create webhook',
  'GET /api/v1/workspaces/{workspaceId}/webhooks/{webhookId}': 'Get webhook',
  'PATCH /api/v1/workspaces/{workspaceId}/webhooks/{webhookId}': 'Update webhook',
  'DELETE /api/v1/workspaces/{workspaceId}/webhooks/{webhookId}': 'Delete webhook',
  'GET /api/v1/workspaces/{workspaceId}/webhooks/{webhookId}/deliveries': 'List deliveries',
  'POST /api/v1/workspaces/{workspaceId}/webhooks/{webhookId}/deliveries': 'Send test delivery',
  'POST /api/v1/workspaces/{workspaceId}/webhooks/{webhookId}/deliveries/{deliveryId}/retry': 'Retry delivery',
  'POST /api/v1/workspaces/{workspaceId}/webhooks/{webhookId}/resume': 'Resume webhook',
  'POST /api/v1/workspaces/{workspaceId}/webhooks/{webhookId}/rotate': 'Rotate webhook secret',

  'POST /api/v1/batch': 'Batch reads',
};

// Letters only, 2 to 4 words: safe in YAML frontmatter, Markdown tables and Postman.
const FORM = /^(List|Get|Create|Update|Delete|Place|Cancel|Adjust|Request|Stream|Send|Retry|Resume|Rotate|Batch) [A-Za-z]+( [A-Za-z]+){0,2}$/;

// Generator tests point TETRAFI_ENDPOINT_NAMES at a JSON map that names their fixture spec.
function names() {
  const file = process.env.TETRAFI_ENDPOINT_NAMES;
  return file ? JSON.parse(readFileSync(file, 'utf8')) : NAMES;
}

export function endpointName(method, route) {
  const name = names()[`${method.toUpperCase()} ${route}`];
  if (!name) throw new Error(`ENDPOINT_NAME_MISSING ${method.toUpperCase()} ${route} (add it to scripts/endpoint-names.mjs)`);
  return name;
}

// Every operation has a name, every name an operation, each name fits the form and none repeats.
export function checkEndpointNames(operations) {
  const ENDPOINT_NAMES = names();
  const keys = new Set(operations.map(({ method, route }) => `${method.toUpperCase()} ${route}`));
  for (const key of keys) if (!ENDPOINT_NAMES[key]) throw new Error(`ENDPOINT_NAME_MISSING ${key} (add it to scripts/endpoint-names.mjs)`);
  for (const key of Object.keys(ENDPOINT_NAMES)) if (!keys.has(key)) throw new Error(`ENDPOINT_NAME_STALE ${key} (the spec no longer has it)`);
  const seen = new Set();
  for (const name of Object.values(ENDPOINT_NAMES)) {
    if (!FORM.test(name)) throw new Error(`ENDPOINT_NAME_FORM ${name}`);
    if (seen.has(name)) throw new Error(`ENDPOINT_NAME_DUPLICATE ${name}`);
    seen.add(name);
  }
}
