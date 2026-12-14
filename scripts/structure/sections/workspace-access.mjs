// API reference presentation data: Workspace, authentication and batch. Keys and their meaning: ../index.mjs.
//
// Examples continue the shared story (../examples.mjs): the story's API key (`trading-bot`) checks itself with Get
// current credential. That answer is real: GET /api/v1/me with a member's API key on a TetraFi test stack, 2026-12-14,
// with the story's key id, name, workspace and member id put in. Its `caller` block is left out: the spec does not
// declare it. The token answer is the spec's own example, a placeholder that is obviously not a token. The batch,
// fee schedule and capabilities answers are real too (POST /api/v1/batch, GET …/fee-schedule and GET …/capabilities on
// the same stack and day) with the story's ids: the batch reads the story's order and its trade; the fee schedule
// leaves out one internal test venue's row; the capabilities answer shows the spec example's screening sources in
// place of the test stack's.
import { IDS, MARKET_ORDER } from '../examples.mjs';

const ranked = (table) => Object.fromEntries(Object.entries(table).flatMap(([group, tiers]) =>
  Object.entries(tiers).flatMap(([tier, fields]) => fields.map((field) => [field, { tier, group }]))));

// ---- Get current credential --------------------------------------------------------------------------------------
// 14 fields, under the 15 an object page needs: the page shows the essentials first.
const CREDENTIAL = ranked({
  identity: { essential: ['keyId', 'name', 'workspaceId'], common: ['origin'], rare: ['authKind'] },
  what: { essential: ['scopes', 'permissions'] },
  how: { essential: ['auth', 'rateLimits'], common: ['organisationWallets', 'venueAccounts', 'dataScope'] },
  when: { essential: ['expiresAt'] },
  other: { rare: ['included'] },
});

const STORY_KEY = {
  authKind: 'apiKey', keyId: IDS.apiKey, name: 'trading-bot', origin: 'user_api', auth: 'apiKey', workspaceId: IDS.workspace,
  scopes: ['access_requests_read', 'access_requests_write', 'orders_read', 'orders_write', 'prices_read', 'quotes_read', 'quotes_write', 'trades_read', 'webhooks_write'],
  permissions: ['ManageWebhooks', 'ReadOrders', 'ReadQuotes', 'ReadTrades', 'SubmitOrders'],
  rateLimits: { requestsPerMinute: 1000, burstSize: 100 }, expiresAt: '2027-03-13T15:00:00Z', dataScope: 'live',
  organisationWallets: { venueTradeScope: false, venueTradeEnabled: false, requestSigningRequired: false, blockedBy: 'VENUE_TRADE_SCOPE_REQUIRED', grants: [],
    clientSigned: { blockedBy: 'VENUE_TRADE_SCOPE_REQUIRED', wallets: [], truncated: false } },
  venueAccounts: { kind: 'all' },
};

// ---- Create access token -----------------------------------------------------------------------------------------
// The token exchange answers RFC 6749 error bodies, not the API's error body: its likely errors are the standard's
// codes, with what the spec's answers say about each.
const RFC_ERRORS = 'https://www.rfc-editor.org/rfc/rfc6749#section-5.2';
const TOKEN = { access_token: 'EXAMPLE_ACCESS_TOKEN', token_type: 'Bearer', expires_in: 900, scope: 'orders_read trades_read' };

// ---- Run batch reads ---------------------------------------------------------------------------------------------
const W = `/api/v1/workspaces/${IDS.workspace}`;
const BATCH_BODY = { items: [
  { id: 'order', method: 'GET', url: `/api/v1/orders/${IDS.order}` },
  { id: 'trade', method: 'GET', url: `${W}/trades?ids=${IDS.order}&fields=pair,inputSpent,outputReceived` },
] };
const BATCH_ANSWER = { items: [
  { id: 'order', httpStatus: 200, etag: 'B1dKEckH-LGuVry0OmMoOQ', body: MARKET_ORDER },
  { id: 'trade', httpStatus: 200, etag: 'TfO3X8cLLVJetfwAs3w-Gw', body: { items: [{ tradeId: IDS.order, kind: 'venueOrder', projection: 'workspace',
    pair: 'BTC/USDT', inputSpent: { asset: 'USDT', amount: '21.567042' }, outputReceived: { asset: 'BTC', amount: '0.00045' } }],
    nextCursor: null, totalCount: 1, unreachable: [] } },
] };

// ---- Get fee schedule --------------------------------------------------------------------------------------------
const RATE = (ratePpm, effectiveFrom) => ({ ratePpm, effectiveFrom });
const FEES = {
  workspaceId: IDS.workspace,
  current: {
    defaultRates: { platform: RATE('50', '2026-11-01T00:00:00Z'), grossPlatform: RATE('100', '2026-10-28T14:17:33.946154Z'),
      takerIncentive: RATE('500000', '2026-11-01T00:00:00Z'), makerShare: null },
    venues: [], partnerArrangementApplies: false,
  },
  upcoming: [],
};

// ---- Get capabilities --------------------------------------------------------------------------------------------
// 15 fields, returned by this call only: the page shows the essentials first.
const CAPABILITIES = ranked({
  identity: { essential: ['workspaceId', 'workspaceType'] },
  status: { essential: ['capabilities', 'platformStatus', 'lifecycle', 'account', 'workspace', 'screening'],
    common: ['marketTriggers', 'holdsAdvanced', 'informationNeeded', 'bookAccountsEnabled'], rare: ['analytics', 'liquidityProviders'] },
});
const READY = {
  bookAccountsEnabled: true, marketTriggers: 'available', workspaceId: IDS.workspace, workspaceType: 'broker', platformStatus: 'active',
  account: { kycStatus: 'verified', walletVerifiedCount: 2, sanctionsScreening: 'clear' },
  workspace: { nameScreening: 'clear', kybStatus: 'approved', kybRecord: { status: 'recorded', verifiedAt: '2026-07-21T06:40:00.496111Z', review: { outcome: 'none' } } },
  screening: { walletScreeningProvider: 'chainalysis', geoSource: 'edgeHeader' },
  capabilities: {
    view_indicative_quotes: { allowed: true }, request_quotes: { allowed: true }, submit_order: { allowed: true },
    establish_counterparty_relationship: { allowed: true }, onboard_direct_users: { allowed: true }, execute_value_movement: { allowed: true },
    create_signing_authority: { allowed: true }, provision_wallet: { allowed: true },
    activate_solver: { allowed: false, blockers: [{ code: 'WORKSPACE_TYPE_UNSUPPORTED', message: 'This action is not available for this type of workspace',
      unlockStep: 'none', currentlyDue: [], estimate: 'notUnlockable' }] },
  },
  lifecycle: 'active', informationNeeded: [], holdsAdvanced: true,
};

export default {
  endpoints: {
    'GET /api/v1/me': {
      purpose: 'Check what your key or token can do right now, and which workspace it acts in.',
      useItTo: [
        'Check a new key or token before you trade.',
        'Read its live scopes and permissions: they can shrink while a token is still valid.',
        'Read the rate limits it is held to.',
      ],
      rate: 'per key',
      next: [
        ['GET /api/v1/workspaces/{workspaceId}/capabilities', 'check what the workspace may do now'],
      ],
      webhooks: [],
      likely: ['AUTH_REQUIRED', 'RATE_LIMITED', 'API_KEY_ORGANISATION_WALLET_AUTHORITY_UNAVAILABLE', 'INVALID_REQUEST'],
    },
    'POST /api/v1/oauth/token': {
      purpose: 'Exchange a service account\'s id and secret for a token of at most 900 seconds.',
      useItTo: [
        'Use the client-credentials grant your OAuth library already sends.',
      ],
      notThis: 'Signing key? [Sign each request](/sign-requests) instead.',
      rate: 'per address',
      places: false,
      next: [
        ['GET /api/v1/me', 'check what the token can do'],
      ],
      webhooks: [],
      likely: ['invalid_client', 'SIGNED_KEY_NOT_EXCHANGEABLE', 'invalid_grant', 'unsupported_grant_type', 'temporarily_unavailable'],
      ownErrors: {
        invalid_client: { status: 401, retryable: false, href: RFC_ERRORS,
          meaning: 'The client id or secret is wrong, or the key is not an active service account\'s.',
          remedy: 'Check the id and secret, and use an active service account\'s key.' },
        invalid_grant: { status: 400, retryable: false, href: RFC_ERRORS,
          meaning: 'The form has no `grant_type`, or TetraFi could not read it.',
          remedy: 'Send a form-encoded body with `grant_type=client_credentials`.' },
        unsupported_grant_type: { status: 400, retryable: false, href: RFC_ERRORS,
          meaning: 'The grant is not `client_credentials`, the only one TetraFi takes.',
          remedy: 'Send `grant_type=client_credentials`.' },
        temporarily_unavailable: { status: 503, retryable: true, href: RFC_ERRORS,
          meaning: 'TetraFi could not read the client\'s current authority.',
          remedy: 'Wait a moment, then request the token again.' },
      },
    },
    'POST /api/v1/batch': {
      purpose: 'Run up to 20 GET reads in one request.',
      useItTo: [
        'Read an order and its trade in one round trip.',
      ],
      rate: 'per key, each item',
      places: false,
      next: [
        ['GET /api/v1/orders/{orderId}', 'read an item again on its own when it timed out'],
      ],
      webhooks: [],
      likely: ['BATCH_SIGNED_REQUEST_UNSUPPORTED', 'BATCH_METHOD_NOT_ALLOWED', 'BATCH_UNKNOWN_ROUTE', 'BATCH_ITEM_NOT_BATCHABLE', 'BATCH_TOO_MANY_ITEMS', 'BATCH_EXCEEDS_RATE_BURST', 'BATCH_INVALID', 'RATE_LIMITED'],
    },
    'GET /api/v1/workspaces/{workspaceId}/fee-schedule': {
      purpose: 'Read the fees your workspace pays now, and every change already scheduled.',
      useItTo: [
        'Read the platform fee you pay now.',
        'See a scheduled change and the time it starts.',
      ],
      notThis: 'The fees on one trade? Use [Get trade](/api-reference/trades/get-trade).',
      rate: 'per key',
      next: [
        ['GET /api/v1/workspaces/{workspaceId}/trades', 'see the fee charged on each trade'],
      ],
      webhooks: [],
      likely: ['INSUFFICIENT_SCOPE', 'FEE_SCHEDULE_UNAVAILABLE', 'WORKSPACE_NOT_FOUND', 'AUTH_REQUIRED', 'RATE_LIMITED'],
    },
    'GET /api/v1/workspaces/{workspaceId}/capabilities': {
      purpose: 'Check whether your workspace may quote and trade now, and what blocks it.',
      useItTo: [
        'Check that `request_quotes` and `submit_order` are allowed.',
        'Show each blocker and the `unlockStep` that clears it.',
      ],
      notThis: 'Your key\'s rights? See [Get current credential](/api-reference/auth/get-current-credential).',
      rate: 'per key',
      next: [
        ['POST /api/v1/quotes', 'request quotes once `request_quotes` is allowed'],
      ],
      webhooks: [],
      likely: ['INSUFFICIENT_SCOPE', 'INVALID_CAPABILITY', 'INVALID_REQUEST', 'CAPABILITIES_UNAVAILABLE', 'SERVICE_UNAVAILABLE', 'WORKSPACE_NOT_FOUND', 'AUTH_REQUIRED', 'RATE_LIMITED'],
    },
  },
  ranks: {
    IntrospectionResponseApiKey: CREDENTIAL, WorkspaceCapabilitiesResponse: CAPABILITIES,
  },
  parameterOrder: {
    'GET /api/v1/workspaces/{workspaceId}/capabilities': ['capability', 'area', 'directUserId', 'requireVerifiedWallet'],
  },
  pageExamples: {
    'GET /api/v1/me': { answer: STORY_KEY, answerName: 'The story\'s trading key' },
    'POST /api/v1/oauth/token': { answer: TOKEN, answerName: 'A token for 900 seconds' },
    'POST /api/v1/batch': { requests: { 'An order and its trade': BATCH_BODY }, answer: BATCH_ANSWER, answerName: 'Both read' },
    'GET /api/v1/workspaces/{workspaceId}/fee-schedule': { answer: FEES, answerName: 'Defaults only, nothing scheduled' },
    'GET /api/v1/workspaces/{workspaceId}/capabilities': { answer: READY, answerName: 'Ready to trade' },
  },
  exampleChecks: {
    STORY_KEY: { value: STORY_KEY, schema: { $ref: '#/components/schemas/IntrospectionResponse' } },
    TOKEN: { value: TOKEN, schema: { $ref: '#/components/schemas/OAuthTokenResponse' } },
    BATCH_BODY: { value: BATCH_BODY, schema: { $ref: '#/components/schemas/BatchRequest' } },
    // An item's body is any JSON (its own call's answer), so each body is checked against that call's schema instead.
    BATCH_ANSWER: { value: { items: BATCH_ANSWER.items.map(({ body, ...item }) => item) }, schema: { $ref: '#/components/schemas/BatchResponse' } },
    BATCH_TRADES: { value: BATCH_ANSWER.items[1].body, schema: { $ref: '#/components/schemas/TradeList' } },
    FEES: { value: FEES, schema: { $ref: '#/components/schemas/WorkspaceFeeSchedule' } },
    READY: { value: READY, schema: { $ref: '#/components/schemas/WorkspaceCapabilitiesResponse' } },
  },
};
