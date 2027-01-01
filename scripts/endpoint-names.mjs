// The API reference tab, declared once: its sections, the resources in each, and every operation's short
// name, in the order the sidebar shows them. The sidebar, the "Endpoints at a glance" page, the endpoint
// pages and the Postman collection all read this, so they never disagree.
//
// Shape. A section is a sidebar heading: an optional overview page, then resources. Every resource is a
// collapsible group, even one with a single page, and its intro shows as "Overview"; a resource with an
// `object` page (generated from scripts/structure/fields.mjs OBJECTS) lists it next. A section with
// resources holds no other top-level page: a hand page goes in a resource (`ops: []` plus `pages`) or is
// the section's overview (checked). A section of hand pages only (Changes) lists them as strings.
//
// Names. The spec's summaries are sentences; these are the names people skim. One form for every name:
//   Create / Place / Request <record>   the write that makes it
//   Get <record or view>                 one record, or one computed view such as balances or a plan
//   List <records>                       a collection (paged)
//   Count <records>                      a collection's :aggregate
//   Update / Delete <record>
//   <Action> <record>                    a transition: Adjust, Cancel, Close, Decide, Pause, Resume, Retry, Revoke, Rotate, Send, Batch
//   Stream <records>                     a long-lived connection
// No articles, 2 to 4 words, unique across the API. Inside a resource the operations follow that order
// (checked); an operation on a sub-collection of the resource (`sub`) comes after the resource's own.
// A new operation fails the sync until it is placed here, and a placed operation the spec no longer has
// fails it too.
import { readFileSync } from 'node:fs';

const W = '/api/v1/workspaces/{workspaceId}';
const ACCOUNT = `${W}/venue-accounts/{venueAccountId}`;
const SUB = { sub: true };

// Split pages. An operation whose request body is a choice tagged by one field (`by`, such as `kind`) can be
// split: its page becomes an overview (a table of the choices, then what every choice shares) and each choice
// gets its own reference page whose body shows only that choice's fields, pitch and example. `schema` names the
// union in the spec; `noun` is what the overview calls a choice. Each entry names the tag value, its sidebar name
// (as the guide's sidebar names it), its page title and its guide. Every value the spec's union has must be
// declared here, and every declared value must still be in the spec (sync-contract checks both), so a new
// choice can never vanish from the reference.
const ORDER_KINDS = { by: 'kind', schema: 'OrderRequestBody', noun: 'order type', kinds: [
  { kind: 'market', name: 'Market', title: 'Place a market order', guide: '/trade/market-orders' },
  { kind: 'quote', name: 'Firm quote (RFQ)', title: 'Order a firm quote', guide: '/trade/request-for-quote' },
  { kind: 'limit', name: 'Limit', title: 'Place a limit order', guide: '/trade/limit-orders' },
  { kind: 'stop', name: 'Stop', title: 'Place a stop order', guide: '/trade/stop-orders' },
  { kind: 'takeProfit', name: 'Take profit', title: 'Place a take-profit order', guide: '/trade/stop-orders' },
  { kind: 'trailingStop', name: 'Trailing stop', title: 'Place a trailing stop', guide: '/trade/stop-orders#trailing-stop' },
  { kind: 'twap', name: 'TWAP', title: 'Place a TWAP order', guide: '/trade/twap' },
  { kind: 'oco', name: 'OCO', title: 'Place an OCO order list', guide: '/trade/order-lists' },
  { kind: 'oto', name: 'OTO', title: 'Place an OTO order list', guide: '/trade/order-lists' },
  { kind: 'bracket', name: 'Bracket', title: 'Place a bracket order', guide: '/trade/order-lists' },
] };

export const REFERENCE = [
  { section: 'Get started', overview: 'reference/introduction', purpose: 'How to call the API, and the rules every call follows.', items: [
    { resource: 'Authentication', intro: 'api-reference/intros/authentication', guide: '/authentication', ops: [
      ['POST /api/v1/oauth/token', 'Create access token', { guide: '/service-account-tokens' }],
      ['GET /api/v1/me', 'Get current credential'],
    ] },
    { resource: 'Basics', ops: [], pages: ['reference/conventions', 'reference/rate-limits', 'reference/permissions', 'reference/endpoints'] },
    // Generated from the error-code catalogue: the overview, one page per product area in the
    // generator's area order, then the source reasons. sync-contract refuses a list that differs.
    { resource: 'Errors', intro: 'reference/error-codes', ops: [], pages: [
      'reference/errors/requests-keys-and-access',
      'reference/errors/quotes-prices-and-assets',
      'reference/errors/orders',
      'reference/errors/signing-and-grants',
      'reference/errors/venues-and-accounts',
      'reference/errors/wallets-and-custody',
      'reference/errors/funding-balances-and-treasury',
      'reference/errors/settlement-credit-and-trades',
      'reference/errors/webhooks',
      'reference/errors/compliance',
      'reference/errors/availability',
      'reference/errors/other-execution',
      'reference/source-reasons',
    ] },
  ] },
  { section: 'Market data', overview: 'api-reference/intros/assets-and-prices', purpose: 'What you can trade, where, and at what indicative price, before you ask for a quote.', items: [
    { resource: 'Assets', guide: '/search/pairs-and-assets', ops: [['GET /api/v1/assets', 'List assets']] },
    { resource: 'Pairs', guide: '/search/pairs-and-assets', ops: [['GET /api/v1/pairs', 'List pairs']] },
    { resource: 'Prices', guide: '/search/prices', ops: [
      ['GET /api/v1/prices', 'Get prices'],
      ['GET /api/v1/prices/corridors', 'Get corridor estimates'],
      ['GET /api/v1/prices/stream', 'Stream prices'],
    ] },
    { resource: 'Venues', guide: '/search/filter-and-sort#venues', ops: [
      ['GET /api/v1/venues/{venueId}', 'Get venue'],
      ['GET /api/v1/venues', 'List venues'],
    ] },
  ] },
  { section: 'Trading', purpose: 'Ask for quotes, place and follow orders, and read what happened to them.', items: [
    { resource: 'Quotes', intro: 'api-reference/intros/quotes', object: 'api-reference/quotes/market-quote-object', pages: ['api-reference/quotes/firm-quote-object'], guide: '/search/how-it-works', ops: [
      ['POST /api/v1/quotes', 'Request quotes'],
      ['GET /api/v1/quotes/requests/{quoteRequestId}', 'Get quote request'],
    ] },
    { resource: 'Orders', intro: 'api-reference/intros/orders', object: 'api-reference/orders/order-object', guide: '/trade/orders', ops: [
      ['POST /api/v1/orders', 'Place order', { guide: '/trade/orders', split: ORDER_KINDS }],
      ['GET /api/v1/orders/{orderId}', 'Get order', { guide: '/trade/read-orders' }],
      ['GET /api/v1/orders/by-quote/{quoteId}', 'Get order by quote'],
      ['POST /api/v1/orders/preflight', 'Get order plan', { guide: '/trade/orders' }],
      ['GET /api/v1/orders', 'List orders', { guide: '/trade/read-orders' }],
      ['GET /api/v1/orders:aggregate', 'Count orders', { guide: '/trade/read-orders' }],
      ['POST /api/v1/orders/{orderId}/adjust', 'Adjust order', { guide: '/trade/adjust-order' }],
      ['POST /api/v1/orders/{orderId}/cancel', 'Cancel order', { guide: '/trade/cancel-order' }],
      ['POST /api/v1/orders:cancel', 'Cancel orders', { guide: '/trade/cancel-order' }],
      ['POST /api/v1/orders/{orderId}/retry', 'Retry order', { guide: '/trade/cancel-order' }],
      ['POST /api/v1/orders/{orderId}/steps/{stepId}', 'Send order step', { guide: '/trade/sign-with-your-own-wallet' }],
      ['POST /api/v1/orders/{orderId}/decisions', 'Decide order review'],
      ['GET /api/v1/orders/{orderId}/fills', 'List order fills', SUB],
      [`GET /api/v1/orders/{orderId}/token-approval`, 'List token approvals', { sub: true, guide: '/trade/cancel-order#when-a-token-approval-stays-open' }],
      ['GET /api/v1/ws', 'Stream order changes', { guide: '/trade/streaming' }],
    ] },
    { resource: 'Events', guide: '/trade/read-orders', ops: [[`GET ${W}/events`, 'List events']] },
  ] },
  { section: 'Trades and settlement', overview: 'api-reference/intros/trades-and-settlement', purpose: 'Your trades, what each one owes, and when and how each venue account settles.', items: [
    { resource: 'Trades', guide: '/trade/trade-history', ops: [
      [`GET ${W}/trades/{tradeId}`, 'Get trade'],
      [`GET ${W}/trades`, 'List trades'],
      [`PATCH ${W}/trades/{tradeId}`, 'Update trade'],
      [`GET ${W}/trades/{tradeId}/settlement`, 'Get trade settlement', { sub: true, guide: '/trade/trade-history#read-one-trade' }],
      [`PUT ${W}/trades/{tradeId}/marks/{side}`, 'Update trade mark', SUB],
      [`DELETE ${W}/trades/{tradeId}/marks/{side}`, 'Delete trade mark', SUB],
    ] },
    { resource: 'Obligations', object: 'api-reference/settlements/obligation-object', guide: '/trade/trade-history#follow-what-an-account-owes', ops: [
      [`GET ${ACCOUNT}/settlement/obligations/{obligationId}`, 'Get account obligation'],
      [`GET ${ACCOUNT}/settlement/obligations`, 'List account obligations'],
      [`GET ${W}/trades/{tradeId}/settlement/obligations`, 'List trade obligations'],
    ] },
    { resource: 'Settlement windows', object: 'api-reference/settlements/settlement-window-object', guide: '/trade/trade-history#follow-what-an-account-owes', ops: [
      [`GET ${ACCOUNT}/settlement/windows/{windowId}`, 'Get settlement window'],
      [`GET ${ACCOUNT}/settlement/windows`, 'List settlement windows'],
      [`GET ${ACCOUNT}/settlement/windows/{windowId}/matches`, 'List window matches', SUB],
    ] },
    { resource: 'Settlement schedules', guide: '/trade/trade-history#follow-what-an-account-owes', ops: [
      [`GET ${ACCOUNT}/settlement/schedule-selection`, 'Get schedule selection'],
      [`GET ${ACCOUNT}/settlement/schedules`, 'List settlement schedules'],
    ] },
    { resource: 'Settlement plan', guide: '/trade/trade-history#follow-what-an-account-owes', ops: [[`GET ${W}/settlement/plan`, 'Get settlement plan']] },
  ] },
  { section: 'Balances and accounts', overview: 'api-reference/intros/balances-and-accounts', purpose: 'What each account holds, what moved, how to deposit, and the credit you trade on.', items: [
    { resource: 'Balances', guide: '/trade/balances', ops: [[`GET ${W}/balances`, 'List balances']] },
    { resource: 'Accounts', guide: '/trade/balances#list-your-exchange-accounts', ops: [
      [`GET ${W}/accounts/{accountId}`, 'Get account'],
      [`GET ${W}/accounts`, 'List accounts'],
      [`GET ${W}/accounts/{accountId}/history`, 'Get account history', SUB],
    ] },
    { resource: 'Movements', guide: '/trade/trade-history#follow-what-an-account-owes', ops: [
      [`GET ${W}/movements/{movementId}`, 'Get movement'],
      [`GET ${W}/movements`, 'List movements'],
      [`GET ${W}/treasury/transfers/{transferId}`, 'Get treasury transfer', SUB],
    ] },
    { resource: 'Venue accounts', guide: '/trade/balances', ops: [
      [`GET ${ACCOUNT}/deposit-instructions`, 'Get deposit instructions', { guide: '/before-you-trade' }],
      [`GET ${ACCOUNT}/ledger`, 'Get account ledger', { guide: '/trade/trade-history#read-the-ledger' }],
      [`GET ${ACCOUNT}/deposit-history`, 'List account deposits', { guide: '/before-you-trade' }],
    ] },
    { resource: 'Credit', guide: '/trade/trade-history#monitor-credit-per-account', ops: [
      [`GET ${W}/credit`, 'Get workspace credit'],
      [`GET ${ACCOUNT}/credit`, 'Get account credit'],
      [`GET ${W}/venue-account-credit`, 'List account credit'],
    ] },
  ] },
  { section: 'Workspace', purpose: 'Your workspaces, what each can do, its venue connections, wallets and webhooks.', items: [
    { resource: 'Workspaces', guide: '/integrations/customers', ops: [
      ['POST /api/v1/workspaces', 'Create workspace'],
      [`GET ${W}`, 'Get workspace'],
      ['GET /api/v1/workspaces', 'List workspaces'],
      [`PATCH ${W}`, 'Update workspace'],
      [`POST ${W}/pause`, 'Pause workspace'],
      [`POST ${W}/resume`, 'Resume workspace'],
      [`POST ${W}/close`, 'Close workspace'],
      [`POST ${W}/erasure-requests`, 'Create erasure request', SUB],
      [`GET ${W}/erasure-requests/{requestId}`, 'Get erasure request', SUB],
      [`GET ${W}/erasure-requests`, 'List erasure requests', SUB],
    ] },
    { resource: 'Identity evidence', guide: '/integrations/customers', ops: [
      [`POST ${W}/evidence`, 'Create identity evidence'],
      [`GET ${W}/evidence/{evidenceId}`, 'Get identity evidence'],
      [`GET ${W}/evidence`, 'List identity evidence'],
      [`POST ${W}/evidence/{evidenceId}/revoke`, 'Revoke identity evidence'],
    ] },
    { resource: 'Members', guide: '/recipes/your-own-team', ops: [
      [`POST ${W}/members`, 'Create member'],
      [`GET ${W}/members`, 'List members'],
      [`PATCH ${W}/members/{userId}`, 'Update member'],
      [`DELETE ${W}/members/{userId}`, 'Delete member'],
      [`POST ${W}/invitations`, 'Create member invitation', SUB],
      [`GET ${W}/members/{userId}/pause`, 'Get member pause', SUB],
      [`POST ${W}/members/{userId}/pause`, 'Pause member', SUB],
      [`POST ${W}/members/{userId}/resume`, 'Resume member', SUB],
    ] },
    { resource: 'Apps', guide: '/integrations/overview', ops: [
      [`GET ${W}/integrations/{integrationId}/analytics`, 'Get trading figures', { guide: '/monetize#books-for-your-app' }],
      [`POST ${W}/integrations/{integrationId}/pause`, 'Pause app trading'],
      [`POST ${W}/integrations/{integrationId}/resume`, 'Resume app trading'],
    ] },
    { resource: 'Price policy', guide: '/monetize', ops: [
      [`GET ${W}/integrations/{integrationId}/price-policy`, 'Get price policy'],
      [`POST ${W}/integrations/{integrationId}/price-policy/preview`, 'Get rule preview'],
      [`PATCH ${W}/integrations/{integrationId}/price-policy`, 'Update price policy'],
      [`GET ${W}/integrations/{integrationId}/price-policy/versions`, 'List policy versions', SUB],
    ] },
    { resource: 'Price rules', guide: '/monetize#prices-per-group-and-customer', ops: [
      [`POST ${W}/integrations/{integrationId}/price-policy/rules`, 'Create price rule'],
      [`GET ${W}/integrations/{integrationId}/price-policy/rules/{ruleId}`, 'Get price rule'],
      [`GET ${W}/integrations/{integrationId}/price-policy/rules`, 'List price rules'],
      [`PUT ${W}/integrations/{integrationId}/price-policy/rules/{ruleId}`, 'Update price rule'],
      [`DELETE ${W}/integrations/{integrationId}/price-policy/rules/{ruleId}`, 'Delete price rule'],
    ] },
    { resource: 'Customer groups', guide: '/monetize#prices-per-group-and-customer', ops: [
      [`POST ${W}/integrations/{integrationId}/customer-groups`, 'Create customer group'],
      [`GET ${W}/integrations/{integrationId}/customer-groups`, 'List customer groups'],
      [`PATCH ${W}/integrations/{integrationId}/customer-groups/{groupId}`, 'Update customer group'],
      [`DELETE ${W}/integrations/{integrationId}/customer-groups/{groupId}`, 'Delete customer group'],
    ] },
    { resource: 'Unpaid limits', guide: '/integrations/customers', ops: [
      [`GET ${W}/integrations/{integrationId}/unpaid-limit`, 'Get unpaid limit'],
      [`PATCH ${W}/integrations/{integrationId}/unpaid-limit`, 'Update unpaid limit'],
      [`GET ${W}/integrations/{integrationId}/customer-accounts/{customerId}/unpaid-limit`, 'Get customer limit', SUB],
      [`PATCH ${W}/integrations/{integrationId}/customer-accounts/{customerId}/unpaid-limit`, 'Update customer limit', SUB],
    ] },
    { resource: 'Site access', guide: '/recipes/open-your-customer-site', ops: [
      [`GET ${W}/site-access`, 'Get site access'],
      [`DELETE ${W}/site-access`, 'Delete site access'],
      [`POST ${W}/site-access/invitations`, 'Create site invitation', SUB],
      [`DELETE ${W}/site-access/invitations/{invitationId}`, 'Delete site invitation', SUB],
    ] },
    { resource: 'Capabilities', guide: '/before-you-trade', ops: [[`GET ${W}/capabilities`, 'Get capabilities']] },
    { resource: 'Fee schedule', guide: '/trade/fees', ops: [[`GET ${W}/fee-schedule`, 'Get fee schedule']] },
    { resource: 'Venue connections', guide: '/trade/balances#read-a-venue-connection', ops: [[`GET ${W}/venue-connections/{connectionId}`, 'Get venue connection']] },
    { resource: 'Wallets', intro: 'api-reference/intros/wallets', object: 'api-reference/wallets/wallet-creation-object', guide: '/trade/create-wallet', ops: [
      [`POST ${W}/wallet-creations`, 'Create wallet'],
      [`GET ${W}/wallet-creations/{walletId}`, 'Get wallet creation'],
      [`GET ${W}/wallet-creations`, 'List wallet creations'],
      [`POST ${W}/wallet-creations/{walletId}/cancel`, 'Cancel wallet creation'],
      [`GET ${W}/wallets`, 'List customer wallets', SUB],
    ] },
    { resource: 'Webhooks', intro: 'api-reference/intros/webhooks', guide: '/trade/webhooks', ops: [
      [`POST ${W}/webhooks`, 'Create webhook'],
      [`GET ${W}/webhooks/{webhookId}`, 'Get webhook'],
      [`GET ${W}/webhooks`, 'List webhooks'],
      [`PATCH ${W}/webhooks/{webhookId}`, 'Update webhook'],
      [`DELETE ${W}/webhooks/{webhookId}`, 'Delete webhook'],
      [`POST ${W}/webhooks/{webhookId}/resume`, 'Resume webhook'],
      [`POST ${W}/webhooks/{webhookId}/rotate`, 'Rotate webhook secret'],
      [`POST ${W}/webhooks/{webhookId}/rotation/cancel`, 'Cancel secret rotation'],
      [`GET ${W}/webhooks/{webhookId}/deliveries`, 'List deliveries', SUB],
      [`POST ${W}/webhooks/{webhookId}/deliveries`, 'Send test delivery', SUB],
      [`POST ${W}/webhooks/{webhookId}/deliveries/{deliveryId}/retry`, 'Retry delivery', SUB],
    ], pages: ['reference/webhook-events'] },
  ] },
  { section: 'Tools', purpose: 'Several reads in one request.', items: [
    { resource: 'Batch', intro: 'api-reference/intros/batch', guide: '/reference/conventions#read-several-resources-at-once', ops: [['POST /api/v1/batch', 'Batch reads']] },
  ] },
  { section: 'Changes', purpose: 'What changed, and how the API changes.', items: ['release-notes', 'changelog', 'compatibility'] },
];

// Where a name's first word puts its operation inside a resource.
const RANK = { Create: 0, Place: 0, Request: 0, Get: 1, List: 2, Count: 3, Update: 4, Delete: 5, Adjust: 6, Cancel: 6, Close: 6, Decide: 6, Pause: 6, Resume: 6, Retry: 6, Revoke: 6, Rotate: 6, Send: 6, Batch: 6, Stream: 9 };
const SUB_RANK = 7;

// Letters only, 2 to 4 words: safe in YAML frontmatter, Markdown tables and Postman.
const FORM = new RegExp(`^(${Object.keys(RANK).join('|')}) [A-Za-z]+( [A-Za-z]+){0,2}$`);

// Generator tests point TETRAFI_ENDPOINT_NAMES at a JSON map that names their fixture spec; the
// reference tab is then grouped by spec tag (referenceNav returns null). A value is the name, or
// `{ name, split }` for an operation the fixture splits.
function testFile() {
  const file = process.env.TETRAFI_ENDPOINT_NAMES;
  return file ? JSON.parse(readFileSync(file, 'utf8')) : null;
}
function testNames() {
  const map = testFile();
  return map ? Object.fromEntries(Object.entries(map).map(([key, value]) => [key, typeof value === 'string' ? value : value.name])) : null;
}

const resources = (reference = REFERENCE) => reference.flatMap((s) => s.items.filter((item) => typeof item === 'object').map((r) => ({ ...r, section: s.section })));
const placed = (reference = REFERENCE) => resources(reference).flatMap((r) => r.ops.map(([key, name, extra = {}]) => ({ key, name, resource: r, ...extra })));

function names() {
  return testNames() ?? Object.fromEntries(placed().map(({ key, name }) => [key, name]));
}

export function referenceNav() {
  return testNames() ? null : REFERENCE;
}

// Each resource with its operations in reference order: `[{ resource, keys: ['GET /api/v1/…'] }]`. A fixture is one group.
export function endpointResources() {
  const fixture = testNames();
  if (fixture) return [{ resource: 'Fixture', keys: Object.keys(fixture) }];
  return resources().filter((r) => r.ops.length).map((r) => ({ resource: r.resource, keys: r.ops.map(([key]) => key) }));
}

// The guide that walks through an operation: its own, else its resource's.
export function endpointGuide(method, route) {
  if (testNames()) return null;
  const op = placed().find(({ key }) => key === `${method.toUpperCase()} ${route}`);
  return op ? (op.guide ?? op.resource.guide) : null;
}

// The split an operation declares (see ORDER_KINDS), or null.
export function endpointSplit(method, route) {
  const key = `${method.toUpperCase()} ${route}`;
  const fixture = testFile();
  if (fixture) return typeof fixture[key] === 'object' ? fixture[key].split ?? null : null;
  return placed().find((op) => op.key === key)?.split ?? null;
}

// A split's page slug for one tag value: `takeProfit` → `take-profit`.
export const splitSlug = (value) => String(value).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// A split declaration against the tag values the spec's union has: every value declared once, none missing,
// none left over. Throws ENDPOINT_SPLIT_UNDECLARED for a value the spec has and the declaration lacks.
export function checkSplit(key, split, specValues) {
  const declared = split.kinds.map((entry) => entry.kind);
  const missing = specValues.filter((value) => !declared.includes(value));
  if (missing.length) throw new Error(`ENDPOINT_SPLIT_UNDECLARED ${key} ${split.by} ${missing.join(', ')} (declare each in scripts/endpoint-names.mjs with its sidebar name, title and guide)`);
  const stale = declared.filter((value) => !specValues.includes(value));
  if (stale.length) throw new Error(`ENDPOINT_SPLIT_STALE ${key} ${split.by} ${stale.join(', ')} (the spec no longer has it)`);
}

function checkSplitShape(key, split) {
  if (!split) return;
  if (typeof split.by !== 'string' || typeof split.schema !== 'string' || typeof split.noun !== 'string' || !Array.isArray(split.kinds) || !split.kinds.length) {
    throw new Error(`ENDPOINT_SPLIT_INVALID ${key} (needs by, schema, noun and kinds)`);
  }
  for (const field of ['kind', 'name', 'title']) {
    for (const entry of split.kinds) if (typeof entry[field] !== 'string' || !entry[field]) throw new Error(`ENDPOINT_SPLIT_INVALID ${key} an entry lacks ${field}`);
    const values = split.kinds.map((entry) => (field === 'kind' ? splitSlug(entry.kind) : entry[field]));
    const twice = values.find((value, i) => values.indexOf(value) !== i);
    if (twice) throw new Error(`ENDPOINT_SPLIT_DUPLICATE ${key} ${field} ${twice}`);
  }
}

export function endpointName(method, route) {
  const name = names()[`${method.toUpperCase()} ${route}`];
  if (!name) throw new Error(`ENDPOINT_NAME_MISSING ${method.toUpperCase()} ${route} (place it in scripts/endpoint-names.mjs)`);
  return name;
}

// Every operation is placed once, every placed operation exists, each name fits the form and none
// repeats, and each resource lists its operations in the canonical order.
export function checkEndpointNames(operations) {
  const fixture = testFile();
  if (fixture) {
    checkNames(testNames(), operations);
    for (const [key, value] of Object.entries(fixture)) if (typeof value === 'object') checkSplitShape(key, value.split);
  } else checkReference(REFERENCE, operations);
}

function checkNames(ENDPOINT_NAMES, operations) {
  const keys = new Set(operations.map(({ method, route }) => `${method.toUpperCase()} ${route}`));
  for (const key of keys) if (!ENDPOINT_NAMES[key]) throw new Error(`ENDPOINT_NAME_MISSING ${key} (place it in scripts/endpoint-names.mjs)`);
  for (const key of Object.keys(ENDPOINT_NAMES)) if (!keys.has(key)) throw new Error(`ENDPOINT_NAME_STALE ${key} (the spec no longer has it)`);
  const seen = new Set();
  for (const name of Object.values(ENDPOINT_NAMES)) {
    if (!FORM.test(name)) throw new Error(`ENDPOINT_NAME_FORM ${name}`);
    if (seen.has(name)) throw new Error(`ENDPOINT_NAME_DUPLICATE ${name}`);
    seen.add(name);
  }
}

// The declaration's own checks, on any declaration shaped like REFERENCE (the tests pass a small one).
export function checkReference(reference, operations) {
  checkNames(Object.fromEntries(placed(reference).map(({ key, name }) => [key, name])), operations);
  for (const { key, split } of placed(reference)) checkSplitShape(key, split);
  // A lone page beside collapsible groups reads as a stray: every resource is a group, so a section with
  // one may hold no other top-level page; its overview goes in `overview`.
  for (const s of reference) {
    const lone = s.items.filter((item) => typeof item === 'string');
    if (lone.length && lone.length < s.items.length) throw new Error(`REFERENCE_LONE_PAGE ${s.section}: ${lone.join(', ')} (put it in a resource, or make it the section's overview)`);
  }
  const twice = placed(reference).map(({ key }) => key).filter((key, i, all) => all.indexOf(key) !== i);
  if (twice.length) throw new Error(`ENDPOINT_PLACED_TWICE ${twice.join(', ')}`);
  for (const r of resources(reference)) {
    const ranks = r.ops.map(([, name, extra = {}]) => {
      const verb = RANK[name.split(' ')[0]];
      return verb === RANK.Stream ? verb : extra.sub ? SUB_RANK + verb / 10 : verb;
    });
    const at = ranks.findIndex((rank, i) => i > 0 && rank < ranks[i - 1]);
    if (at > 0) throw new Error(`ENDPOINT_ORDER ${r.resource}: put "${r.ops[at][1]}" before "${r.ops[at - 1][1]}" (Create, Get, List, Count, Update, Delete, actions, sub-collections, Stream)`);
  }
}
