// API reference presentation data: Balances, venue accounts, venue connections, wallets and treasury. Keys and their meaning: ../index.mjs.
//
// Examples continue the shared story (../examples.mjs): the Binance testnet venue account that bought 0.00045 BTC for
// 21.567042 USDT. Answers are cut from real answers to an API key on a TetraFi test stack (2026-12-14), with the
// story's ids, and with fields the spec does not document left out (every key is checked against the spec).
import { IDS } from '../examples.mjs';

const W = '/api/v1/workspaces/{workspaceId}';
const VA = `${W}/venue-accounts/{venueAccountId}`;

// Purpose group → tier → fields, compiled into { field: { tier, group } } (the same form as ../fields.mjs).
const ranked = (table) => Object.fromEntries(Object.entries(table).flatMap(([group, tiers]) =>
  Object.entries(tiers).flatMap(([tier, fields]) => fields.map((field) => [field, { tier, group }]))));

// Ids this section adds to the story.
const ID = {
  workspace: IDS.workspace,
  connection: 'c41d7e2a-9b85-4f06-a3e1-7d2c5b9f0e64',
  venueEnablement: '5b9e0d13-2c7f-4a68-9e41-0f3d8c6a2b97',
  // A second venue account, at a venue that reports a ledger with a credit line (Binance testnet reports none).
  creditVenueAccount: 'e2a94c17-6d3b-4f58-b0c9-8a1d5e7f3c26',
  walletAccount: 'acct_e616d851d85fa9a5ea12532e075cac9b',
  wallet: '7d4e2b19-3c8a-4f51-9e06-b2a5c7d1f384',
  otherWallet: '4b8c1e70-2d6f-4a93-8e15-c0f7a3d9b6e2',
  person: '3c9f1a52-8e4d-4b07-a6c3-1f5e9d2b7a80',
  signingRequest: '9a1e6c34-5f2b-4d8e-b7a0-3e6c1d9f5b27',
};
// A balance row's id: an opaque series id (this is how the API encodes one for a venue account's asset).
const balanceId = (asset) => Buffer.from(JSON.stringify(['venueAccount', IDS.venueAccount,
  { assetClass: 'crypto', symbol: asset, network: null, nativeAssetId: asset }])).toString('base64url');
const approvalUrl = (wallet) => `https://app.tetrafi.io/w/${ID.workspace}/treasury/invitations/${wallet}`;

// ---- Answers ------------------------------------------------------------------------------------------------------

// List balances: the venue account after the order. BTC is current; USDT is stale for a moment because the fill moved
// it, so its spendable amount is withheld until the next reading, never shown as zero.
const BALANCES = {
  items: [
    { id: balanceId('USDT'), accountKind: 'venueAccount', accountId: IDS.account, venueAccountId: IDS.venueAccount, asset: 'USDT', assetKind: 'stablecoin',
      assetListing: 'listed', partKey: 'spot', network: null, nativeAssetId: 'USDT', amount: '978.432958', valueUsd: '977.51323102',
      valuedAt: '2026-12-13T15:43:01Z', usdPrice: { status: 'current', pricedAt: '2026-12-13T15:43:01+00:00', unitPriceUsd: '0.99906', source: 'market-data' },
      available: null, availableUnstated: { cause: 'withheldUntilRead', expectedAt: '2026-12-13T15:43:09.770234Z' }, locked: '0',
      observedAt: '2026-12-13T15:42:27.512Z', expiresAt: '2026-12-13T15:43:12.508671Z', source: 'providerStream', freshness: 'stale', staleCause: 'fill' },
    { id: balanceId('BTC'), accountKind: 'venueAccount', accountId: IDS.account, venueAccountId: IDS.venueAccount, asset: 'BTC', assetKind: 'crypto',
      assetListing: 'listed', partKey: 'spot', network: null, nativeAssetId: 'BTC', amount: '0.00045', valueUsd: '21.567042',
      valuedAt: '2026-12-13T15:43:01Z', usdPrice: { status: 'current', pricedAt: '2026-12-13T15:43:01+00:00', unitPriceUsd: '47926.76', source: 'market-data' },
      available: '0.00045', locked: '0', observedAt: '2026-12-13T15:43:04.106Z', expiresAt: '2026-12-13T15:48:04.106Z', source: 'providerApi', freshness: 'fresh' },
  ],
  nextCursor: null,
  unreachable: [],
};

const ACCOUNT = {
  accountId: IDS.account, ref: { resourceId: IDS.venueAccount }, kind: 'venueAccount', displayName: 'Binance Exchange (testnet) account', provider: 'binance',
  networks: [], readingState: { status: 'reported', freshness: 'partial', observedAt: '2026-12-13T15:43:04.106Z' }, environment: 'sandbox',
  connections: [{ connectionId: ID.connection, executionTypeId: 'binance-orderbook' }],
};
const ACCOUNT_PAGE = { items: [ACCOUNT], nextCursor: null, unreachable: [] };

// A movement into an organisation wallet (Base Sepolia), as the list and its own read return it.
const MOVEMENT = {
  id: 'treasuryTransfer:5216b22d-a95f-4b96-9577-937ea05d041a', kind: 'treasuryTransfer',
  data: { id: '5216b22d-a95f-4b96-9577-937ea05d041a', walletId: '25b260fa-46c3-49ad-ad43-86d626da9fe8',
    network: 'eip155:84532',
    createdAt: '2026-12-13T14:07:54.421Z', submittedAt: '2026-12-13T14:07:54.421Z', completedAt: '2026-12-13T14:07:54.421Z' },
  direction: 'in', status: 'completed', amount: { amount: '0.05', asset: 'USDC' }, asset: 'USDC', network: 'eip155:84532', accountId: ID.walletAccount,
  occurredAt: '2026-12-13T14:07:54.421Z', updatedAt: '2026-12-13T14:07:54.421Z',
};
const MOVEMENT_PAGE = { items: [MOVEMENT], nextCursor: null };

const FRESHNESS = (asOf, staleAt, targetSeconds, readId) => ({ asOf, staleAt, targetSeconds, refreshing: false, readId,
  lastAttempt: { at: asOf, outcome: 'ok', code: null, readId }, nextRefreshAllowedAt: null });

// Binance testnet keeps no deposit route a test account may use: the answer says so instead of an address.
const DEPOSIT_INSTRUCTIONS = {
  status: 'unverified',
  reason: 'This is a test account: no mainnet network is offered, and any other deposit instruction is unverified. Never send real funds to it.',
  reasonCode: 'TEST_SITE_DEPOSIT_NETWORKS_PARTIALLY_WITHHELD', options: [], unconfirmedNetworkAssets: ['BTC', 'USDT'], instructions: null,
  bankInstructions: null, depositDeclaration: 'unsupported', bankRoutes: [],
  freshness: FRESHNESS('2026-12-13T15:03:42.358952Z', '2026-12-13T16:03:42.358952Z', 3600, 'bc31754e-cc9a-4f2a-8e1f-35679acb6de2'),
};

// Binance testnet has no deposit history: each pair is named in `unreachable`, never shown as "no deposits".
const DEPOSIT_HISTORY = {
  items: [], nextCursor: null, coverage: [],
  unreachable: [
    { source: 'depositHistory', reason: 'TESTNET_DEPOSIT_HISTORY_UNSUPPORTED', id: 'BTC', readAt: '2026-12-13T15:04:11.997736Z' },
    { source: 'depositHistory', reason: 'TESTNET_DEPOSIT_HISTORY_UNSUPPORTED', id: 'USDT', readAt: '2026-12-13T15:04:11.997736Z' },
  ],
  freshness: FRESHNESS('2026-12-13T15:04:11.997736Z', '2026-12-13T15:09:11.997736Z', 300, '8063b0ae-48d0-4520-a684-1f031f194e88'),
};

// The story's account trades its own balance: no credit terms, no ledger at the venue.
const ACCOUNT_CREDIT = {
  venueAccountId: IDS.venueAccount,
  observation: { status: 'notReported', observedAt: '2026-12-13T15:43:05.830Z', source: 'venueHasNoLedger' },
  facility: { state: 'observed', value: { termsStatus: 'absent', version: 0, effectiveLimit: { amount: '0', asset: null, source: 'none' }, exposureRule: 'grossShort',
    keepPositives: 'paidOutEachWindow' }, observedAt: '2026-12-13T15:43:05.830Z', source: 'creditTerms' },
  commitments: { state: 'observed', value: { items: [], asOf: '2026-12-13T15:43:05.830Z', sourceRevision: '262532479:262532877:262532479' },
    observedAt: '2026-12-13T15:43:05.830Z', source: 'creditCommitments' },
  positions: { state: 'notStarted', code: 'notObservedYet' },
  usage: { status: 'notOffered', termsVersion: 0, reason: 'noCreditTerms' },
  warning: { levelPercent: null, revision: 1, status: 'notApplicable', observedAt: '2026-12-13T15:43:05.830Z' },
  readAt: '2026-12-13T15:43:05.830Z',
};
const CREDIT_PAGE = { items: [ACCOUNT_CREDIT], nextCursor: null, unreachable: [] };

// A venue that reports a ledger: the account owes 12,000 USD of a 50,000 USD line.
const LEDGER = {
  venueAccountId: ID.creditVenueAccount, observationId: '0193c4b3-1a20-7c41-9e58-3b7d2f6a0c19', observedAt: '2026-12-13T15:43:00Z',
  venueTime: { status: 'notReported' }, debitPurpose: { scope: 'sharedAccount' }, settledBeforeVenueTime: { fills: false, withdrawals: false },
  positions: [{ asset: 'USD', amount: '-12000', venueTime: { status: 'notReported' } }],
  credit: { status: 'reported', asset: 'USD', limit: '50000', used: '12000', available: '38000',
    freshness: { asOf: '2026-12-13T15:43:00Z', staleAt: '2026-12-13T15:44:00Z', targetSeconds: 60, refreshing: false, readId: null, lastAttempt: null, nextRefreshAllowedAt: null } },
  componentFreshness: [
    { component: 'positions', observedAt: '2026-12-13T15:43:00Z', venueTime: { status: 'notReported' } },
    { component: 'credit', observedAt: '2026-12-13T15:43:00Z', venueTime: { status: 'notReported' } },
  ],
  reconciliation: { status: 'unavailable', error: 'LEDGER_READ_UNAVAILABLE', component: 'journal' },
  freshness: { asOf: '2026-12-13T15:43:00Z', staleAt: '2026-12-13T15:44:00Z', targetSeconds: 60, refreshing: false, readId: null, lastAttempt: null, nextRefreshAllowedAt: null },
};

const WORKSPACE_CREDIT = {
  workspaceId: ID.workspace, intradayLimitUsd: '100000', settlementCapUsd: '50000', lpFeeTier: 'standard', settlementChains: ['11155111', '84532'],
  bridgeProvider: 'across', utilizedTodayUsd: '0', availableUsd: '100000', resetsAt: '2026-12-14T00:00:00Z', updatedAt: '2026-10-22T01:33:27.311480Z', revision: 1,
};

// The story's connection as an API key reads it: no key revision or fingerprint (those are for members).
const CAPABILITY = (capability, status, freshness, reason, reasonCode, observedAt, expiresAt) => ({ capability, status, freshness, reason, reasonCode, observedAt, expiresAt,
  credentialRevision: null, controlRevision: 230 });
const CONNECTION = {
  connectionId: ID.connection, workspaceId: ID.workspace, executionTypeId: 'binance-orderbook', providerSite: 'testnet', executionOffering: 'basic',
  label: 'Binance Exchange account', venueEnablementId: ID.venueEnablement, accountId: IDS.venueAccount, financialAccountId: IDS.account,
  accountBindingStatus: 'verified', keyFingerprint: null, fixSession: false, credentialRevision: null, controlRevision: 230, lifecycle: 'configured',
  tradingStatus: 'active', withdrawalStatus: 'active', createdAt: '2026-12-08T20:14:50.931882Z', updatedAt: '2026-12-13T15:04:10.705125Z',
  capabilities: [
    CAPABILITY('account_identity', 'supported', 'expired', 'The authenticated provider read identifies this physical account.', 'ACCOUNT_IDENTITY_REPORTED',
      '2026-12-08T20:14:49.655793Z', '2026-12-08T20:19:49.655793Z'),
    CAPABILITY('read', 'unverified', 'current', 'The provider\'s key read does not report this permission. TetraFi controls still apply; the venue enforces each requested action.',
      'PERMISSION_NOT_REPORTED', '2026-12-13T14:15:50.146132Z', null),
  ],
  checks: {
    trade: { support: 'unverified', reason: { kind: 'evidence', capability: 'read', reasonCode: 'PERMISSION_NOT_REPORTED' } },
    deposit: { support: 'unverified', reason: { kind: 'evidence', capability: 'read', reasonCode: 'PERMISSION_NOT_REPORTED' } },
    withdraw: { support: 'unverified', reason: { kind: 'evidence', capability: 'read', reasonCode: 'PERMISSION_NOT_REPORTED' } },
    activation: { status: 'absent' }, revisionChanged: false, identity: 'expired',
  },
  control: {
    lastGoodObservedAt: '2026-12-13T14:15:50.146132Z',
    lastGoodObservations: [
      { capability: 'account_identity', status: 'supported', observedAt: '2026-12-08T20:14:49.655793Z', credentialRevision: null },
      { capability: 'trade_permission', status: 'supported', observedAt: '2026-12-13T14:15:50.146132Z', credentialRevision: null },
    ],
    keySafety: { withdrawals: 'notReported', addressBookLock: 'notReported', ipLock: 'notReported', asOf: '2026-12-13T14:15:50.146132Z' },
    venueAccountReference: { status: 'notRetained' },
  },
};

// Wallets: a member's API key starts an organisation wallet; its one owner approves it on the approval page.
const CREATE_WALLET = {
  scope: 'organisation', connectionId: 'platform-turnkey', family: 'evm', networks: ['eip155:84532'], displayName: 'Treasury',
  ownerGroup: { members: [{ person: ID.person, factors: [], needed: 1 }], threshold: 1 },
};
const PENDING_WALLET = {
  id: ID.wallet, workspaceId: ID.workspace, scope: 'organisation', createdBy: ID.person, connectionId: 'platform-turnkey', homeProvider: 'turnkey', family: 'evm',
  networks: ['eip155:84532'], networkNames: { 'eip155:84532': 'Base Sepolia' }, displayName: 'Treasury', status: 'pending', threshold: 1,
  members: [{ person: ID.person, name: 'Sam Rivera', proven: false, choosing: true, needed: 1, factors: [] }], missing: [ID.person], countedPerMember: [],
  approvalUrl: approvalUrl(ID.wallet), signingRequestId: ID.signingRequest, startedWithApiKey: { label: 'trading-bot' },
  expiresAt: '2026-12-14T16:00:00Z', createdAt: '2026-12-13T16:00:00Z',
};
const CREATED = { walletId: ID.wallet, status: 'pending', signingRequest: { id: ID.signingRequest, approvalUrl: approvalUrl(ID.wallet) }, wallet: PENDING_WALLET };
const WALLET_PAGE = { items: [PENDING_WALLET], nextCursor: null };
const ACTIVE_WALLET = {
  ...PENDING_WALLET, status: 'active',
  members: [{ person: ID.person, name: 'Sam Rivera', proven: true, choosing: false, needed: 1, factors: [{ kind: 'passkey', class: 'heldByYou' }] }], missing: [],
  startedWithApiKey: { label: 'trading-bot', creatorSteppedUpAt: '2026-12-13T16:04:12Z' },
  address: '0x3Ac13b81bc0e6b62C2b91FeF4819Ebab4E22CF39', home: { providerOrganizationId: 'jedsjmwnirfzxyxcxc9pp872', providerWalletId: 'hj8evkqfvwmaaf2wd0ezoyrm' },
  registeredAt: '2026-12-13T16:05:47.753907Z',
};
delete ACTIVE_WALLET.signingRequestId;
// A second creation, withdrawn while still pending: nothing was sent to the provider.
const CANCELLED_WALLET = {
  ...PENDING_WALLET, id: ID.otherWallet, displayName: 'Payouts', status: 'cancelled', failureCode: 'WALLET_CREATION_CANCELLED', endedBy: ID.person,
  approvalUrl: approvalUrl(ID.otherWallet),
};
delete CANCELLED_WALLET.signingRequestId;

// ---- Field ranks ----------------------------------------------------------------------------------------------------

const ranks = {
  WorkspaceBalancesResponse: ranked({
    what: { essential: ['items'] }, status: { essential: ['unreachable'] }, links: { rare: ['included'] }, paging: { common: ['nextCursor'] },
  }),
  // How current a figure is sits beside the figure: a balance is read with its age, and a missing reading is never 0.
  WorkspaceBalance: ranked({
    identity: { essential: ['accountId'], common: ['venueAccountId', 'id'], rare: ['nativeAssetId', 'partKey'] },
    what: { essential: ['asset', 'accountKind'], common: ['network', 'assetKind'], rare: ['assetListing'] },
    howMuch: { essential: ['amount', 'available', 'valueUsd'], common: ['locked', 'availableUnstated'] },
    price: { common: ['usdPrice'], rare: ['valuedAt'] },
    status: { essential: ['freshness'], common: ['staleCause'] },
    when: { essential: ['observedAt'], common: ['expiresAt'] },
    diagnostics: { rare: ['source'] },
  }),
  InventoryAccountsResponse: ranked({ what: { essential: ['items'] }, status: { common: ['unreachable'] }, paging: { essential: ['nextCursor'] } }),
  InventoryAccountDto: ranked({
    identity: { essential: ['accountId', 'ref', 'displayName'] },
    what: { essential: ['kind', 'provider'], common: ['networks', 'environment'] },
    status: { essential: ['readingState'], rare: ['retiredAt'] },
    links: { common: ['connections'] },
  }),
  MovementsPage: ranked({ what: { essential: ['items'] }, links: { rare: ['included'] }, paging: { common: ['nextCursor'] } }),
  MovementCommon: ranked({
    identity: { essential: ['id', 'accountId'], common: ['venueAccountId', 'tradeId'] },
    what: { essential: ['direction', 'asset'], common: ['network'], rare: ['networkUnreadable'] },
    howMuch: { essential: ['amount'], rare: ['amountUnreadable'] },
    status: { essential: ['status'] },
    when: { essential: ['occurredAt'], common: ['updatedAt'] },
    links: { common: ['txHash'] },
  }),
  VenueConnectionDeposits: ranked({
    what: { essential: ['instructions', 'bankInstructions', 'options'], common: ['routeTerms', 'bankRoutes', 'bankDeposit', 'depositDeclaration', 'unconfirmedNetworkAssets'] },
    status: { essential: ['status', 'reason', 'freshness'], common: ['reasonCode'] },
    links: { rare: ['connection'] },
  }),
  VenueAccountDepositHistoryPage: ranked({
    what: { essential: ['items'] }, status: { essential: ['unreachable', 'freshness'], common: ['coverage'] }, links: { rare: ['included'] }, paging: { common: ['nextCursor'] },
  }),
  VenueAccountCredit: ranked({
    identity: { essential: ['venueAccountId'] },
    howMuch: { essential: ['observation', 'usage', 'facility'], common: ['positions', 'commitments'] },
    status: { essential: ['freshness'], common: ['warning'] },
    when: { essential: ['readAt'] },
    links: { rare: ['included'] },
  }),
  VenueAccountCreditPage: ranked({ what: { essential: ['items'] }, status: { essential: ['unreachable'] }, links: { rare: ['included'] }, paging: { common: ['nextCursor'] } }),
  VenueAccountLedgerResponse: ranked({
    identity: { essential: ['venueAccountId'], rare: ['observationId'] },
    howMuch: { essential: ['positions', 'credit'], common: ['creditAttempt'] },
    status: { essential: ['freshness'], common: ['componentFreshness', 'reconciliation'] },
    when: { essential: ['observedAt'], common: ['venueTime'] },
    settlement: { rare: ['debitPurpose', 'settledBeforeVenueTime'] },
  }),
  CreditTermsSnapshot: ranked({
    identity: { rare: ['workspaceId'] },
    howMuch: { essential: ['availableUsd', 'intradayLimitUsd', 'utilizedTodayUsd'], common: ['settlementCapUsd'] },
    settlement: { common: ['settlementChains', 'bridgeProvider'] },
    fees: { common: ['lpFeeTier'] },
    when: { essential: ['resetsAt'], common: ['updatedAt'] },
    diagnostics: { common: ['revision'] },
  }),
  VenueConnectionDetail: ranked({
    identity: { essential: ['connectionId', 'label', 'accountId', 'financialAccountId'], rare: ['workspaceId', 'venueEnablementId'] },
    what: { common: ['executionTypeId', 'providerSite', 'executionOffering'] },
    status: { essential: ['lifecycle', 'tradingStatus', 'withdrawalStatus', 'attention', 'checks'], common: ['accountBindingStatus', 'lastVerifiedAt'] },
    how: { essential: ['capabilities'], common: ['fixSession', 'fundingLinks', 'tradingSource'], rare: ['advancedSource', 'webhookSubscribed', 'control'] },
    when: { common: ['updatedAt', 'createdAt'] },
    diagnostics: { common: ['keyFingerprint', 'unreachable'], rare: ['credentialRevision', 'controlRevision'] },
  }),
  CreateWalletRequest: ranked({
    what: { required: ['scope', 'family', 'networks', 'displayName'] },
    how: { required: ['connectionId', 'ownerGroup'], common: ['returnUrl', 'visibility'] },
  }),
  WalletCreationAccepted: ranked({
    identity: { essential: ['walletId'] }, status: { essential: ['status'] }, what: { essential: ['wallet'] }, links: { essential: ['signingRequest'] },
  }),
  WalletCreationPage: ranked({ what: { essential: ['items'] }, links: { rare: ['included'] }, paging: { common: ['nextCursor'] } }),
  WalletCreationView: ranked({
    identity: { essential: ['id', 'displayName'], common: ['createdBy', 'workspaceId'], rare: ['startedWithApiKey', 'signingRequestId'] },
    what: { essential: ['scope', 'family', 'networks'], common: ['connectionId', 'homeProvider'], rare: ['networkNames'] },
    status: { essential: ['status', 'missing'], common: ['failureCode', 'endedBy'], rare: ['registrationFailure'] },
    how: { essential: ['threshold', 'members'], common: ['address'], rare: ['countedPerMember', 'home'] },
    when: { common: ['expiresAt', 'createdAt', 'registeredAt'] },
    links: { essential: ['approvalUrl'], rare: ['returnTo'] },
  }),
};

// The wallet being created: four calls return it (create, list, get, cancel), and it has 27 fields. Its status has no
// published list of moves, so the page draws none; each status's meaning is on the field.
const objects = {
  WalletCreationView: {
    page: '/api-reference/wallets/wallet-creation-object',
    title: 'The Wallet creation object',
    lead: 'A wallet being created: what was asked for, who still has to approve, and where it stands.',
    essential: Object.entries(ranks.WalletCreationView).filter(([, rank]) => rank.tier === 'essential').map(([field]) => field),
  },
};

// ---- What each page says above its fields -----------------------------------------------------------------------

const page = (tag, slug) => `/api-reference/${tag}/${slug}`;
const endpoints = {
  // Balances and accounts
  [`GET ${W}/balances`]: {
    purpose: 'See what each account holds, per asset and network, with how current each figure is.',
    useItTo: [
      'Read one account\'s balances with `accountId`.',
      'Check how current each figure is, in `freshness` and `observedAt`.',
    ],
    notThis: 'Identity without amounts? Use [Get account](' + page('treasury', 'get-account') + ').',
    rate: 'per key',
    next: [
      [`GET ${W}/accounts/{accountId}`, 'read the account a row belongs to'],
      [`GET ${W}/movements`, 'see what moved in or out'],
    ],
    webhooks: [],
    likely: ['INSUFFICIENT_SCOPE', 'ACCOUNT_NOT_FOUND', 'BALANCE_LIST_QUERY_INVALID', 'LIMIT_INVALID', 'CURSOR_INVALID', 'VENUE_PAYMENT_ACTION_MEMBER_SESSION_REQUIRED', 'INVENTORY_UNAVAILABLE', 'RATE_LIMITED'],
  },
  [`GET ${W}/accounts`]: {
    purpose: 'Find your wallets, vaults and venue accounts, and the ids other calls take.',
    useItTo: [
      'List your venue accounts with `kind=venueAccount`.',
      'Get the `accountId` that orders and balances take.',
      'Get `ref.resourceId`, the `venueAccountId` that venue-account calls take.',
    ],
    notThis: 'One account? Use [Get account](' + page('treasury', 'get-account') + ').',
    rate: 'per key',
    next: [
      [`GET ${W}/balances`, 'read what each account holds'],
      [`GET ${W}/venue-connections/{connectionId}`, 'read a venue account\'s connection'],
    ],
    webhooks: [],
    likely: ['INSUFFICIENT_SCOPE', 'INSUFFICIENT_PERMISSION', 'INVALID_ACCOUNT_LIST_QUERY', 'SCOPE_NOT_SUPPORTED', 'CURSOR_INVALID', 'WALLET_CONNECTION_NOT_FOUND', 'INVENTORY_UNAVAILABLE', 'RATE_LIMITED'],
  },
  [`GET ${W}/accounts/{accountId}`]: {
    purpose: 'Read one account\'s identity, networks and reading state.',
    useItTo: [
      'Check whether the account has a current reading, in `readingState`.',
      'Find a venue account\'s `venueAccountId` in `ref.resourceId`.',
      'Read a retired organisation wallet, which the list leaves out.',
    ],
    notThis: 'What it holds? Use [List balances](' + page('treasury', 'list-balances') + ') with its `accountId`.',
    rate: 'per key',
    next: [
      [`GET ${W}/balances`, 'read what it holds, with `accountId`'],
      [`GET ${VA}/deposit-instructions`, 'find where to deposit into a venue account'],
    ],
    webhooks: [],
    likely: ['ACCOUNT_NOT_FOUND', 'INSUFFICIENT_SCOPE', 'INCLUDE_UNKNOWN', 'INVALID_ACCOUNT_LIST_QUERY', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${W}/movements`]: {
    purpose: 'List every movement of money in the workspace, newest first.',
    useItTo: [
      'Follow deposits, withdrawals and transfers on one account with `accountId`.',
      'Find the movements that settle a trade with `tradeId`.',
      'Read a time window with `from` and `to`.',
    ],
    notThis: 'One movement? Use [Get movement](' + page('treasury', 'get-movement') + ').',
    rate: 'per key',
    next: [[`GET ${W}/movements/{movementId}`, 'read one movement again by its `id`']],
    webhooks: [],
    likely: ['INSUFFICIENT_SCOPE', 'INVALID_REQUEST', 'ACCOUNT_NOT_FOUND', 'CURSOR_INVALID', 'LIMIT_INVALID', 'MOVEMENTS_SOURCE_UNAVAILABLE', 'INVENTORY_UNAVAILABLE', 'RATE_LIMITED'],
  },
  [`GET ${W}/movements/{movementId}`]: {
    purpose: 'Read one movement of money: which way it went, how much, and its status.',
    useItTo: [
      'Follow a deposit or a transfer until its `status` is final.',
      'Read its on-chain transaction, in `txHash`.',
      'Read the source\'s own record in `data`.',
    ],
    notThis: 'Several movements? Use [List movements](' + page('treasury', 'list-movements') + ').',
    rate: 'per key',
    next: [[`GET ${W}/movements`, 'see the movements around it']],
    webhooks: [],
    likely: ['MOVEMENT_NOT_FOUND', 'INVALID_REQUEST', 'INSUFFICIENT_SCOPE', 'MOVEMENTS_SOURCE_UNAVAILABLE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },

  // Venue accounts
  [`GET ${VA}/deposit-instructions`]: {
    purpose: 'Find where to send funds to top up a venue account.',
    useItTo: [
      'See the assets and networks it takes, in `options`.',
      'Check how current the stored routes are, in `freshness`.',
      'Read why no address is offered, in `reason`.',
    ],
    notThis: 'Deposits already credited? Use [List account deposits](' + page('venue-accounts', 'list-account-deposits') + ').',
    rate: 'per key',
    next: [
      [`GET ${VA}/deposit-history`, 'see the deposit once the venue credits it'],
      [`GET ${W}/balances`, 'see the new balance'],
    ],
    webhooks: [],
    likely: ['VENUE_ACCOUNT_NOT_FOUND', 'VENUE_PAYMENT_ACTION_MEMBER_SESSION_REQUIRED', 'VENUE_ACCOUNT_READ_NOT_OBSERVED', 'VENUE_ACCOUNT_FUNDS_IN_WALLETS', 'VENUE_ACCOUNT_REVERIFY_REQUIRED', 'VENUE_SITE_FUNDING_NOT_OFFERED', 'INSUFFICIENT_SCOPE', 'RATE_LIMITED'],
  },
  [`GET ${VA}/deposit-history`]: {
    purpose: 'See the deposits a venue credited to an account over the last 30 days.',
    useItTo: [
      'Confirm the venue credited a deposit you sent.',
      'Read one asset or network only.',
    ],
    notThis: 'Where to send funds? Use [Get deposit instructions](' + page('venue-accounts', 'get-deposit-instructions') + ').',
    rate: 'per key',
    next: [
      [`GET ${W}/balances`, 'see the credited balance'],
      [`GET ${W}/movements`, 'see every movement on the account'],
    ],
    webhooks: [],
    likely: ['VENUE_ACCOUNT_NOT_FOUND', 'INVALID_REQUEST', 'VENUE_ACCOUNT_FUNDS_IN_WALLETS', 'VENUE_ACCOUNT_REVERIFY_REQUIRED', 'VENUE_ACCOUNT_REVOKED', 'VENUE_SITE_FUNDING_NOT_OFFERED', 'INSUFFICIENT_SCOPE', 'RATE_LIMITED'],
  },
  [`GET ${VA}/ledger`]: {
    purpose: 'See a venue account\'s positions and credit line as last recorded.',
    useItTo: [
      'Read what the account owes or is owed, per asset.',
      'Read the venue\'s credit line: used and available.',
      'Check how current the copy is, in `freshness`.',
    ],
    notThis: 'Credit use across accounts? Use [List account credit](' + page('venue-accounts', 'list-account-credit') + ').',
    rate: 'per key',
    next: [[`GET ${VA}/credit`, 'read the credit standing TetraFi checks orders against']],
    webhooks: [],
    likely: ['VENUE_ACCOUNT_NOT_FOUND', 'LEDGER_UNSUPPORTED', 'VENUE_ACCOUNT_READ_NOT_OBSERVED', 'LEDGER_SETUP_MISSING', 'INVALID_PATH_PARAMETER', 'LEDGER_ACCOUNT_FORBIDDEN', 'LEDGER_READ_UNAVAILABLE', 'RATE_LIMITED'],
  },

  // Credit
  [`GET ${W}/credit`]: {
    purpose: 'See your workspace\'s credit terms and how much headroom is left today.',
    useItTo: [
      'Size orders against today\'s headroom in `availableUsd`.',
      'See when the daily figure resets, in `resetsAt`.',
    ],
    notThis: 'One venue account\'s credit? Use [Get account credit](' + page('venue-accounts', 'get-account-credit') + ').',
    rate: 'per key',
    next: [[`GET ${W}/venue-account-credit`, 'see credit use per venue account']],
    webhooks: [],
    likely: ['INSUFFICIENT_PERMISSION', 'INSUFFICIENT_SCOPE', 'WORKSPACE_NOT_FOUND', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${VA}/credit`]: {
    purpose: 'See one venue account\'s credit line and your use of it.',
    useItTo: [
      'Read the venue\'s line in `observation` and your use in `usage`.',
      'Check the line\'s `warning` level.',
    ],
    notThis: 'Every account? Use [List account credit](' + page('venue-accounts', 'list-account-credit') + ').',
    rate: 'per key',
    next: [[`GET ${VA}/ledger`, 'read the positions behind the line']],
    webhooks: [],
    likely: ['VENUE_ACCOUNT_NOT_FOUND', 'INVALID_PATH_PARAMETER', 'INSUFFICIENT_SCOPE', 'INSUFFICIENT_PERMISSION', 'VENUE_ACCOUNT_ELIGIBILITY_UNAVAILABLE', 'RATE_LIMITED'],
  },
  [`GET ${W}/venue-account-credit`]: {
    purpose: 'See credit use across your venue accounts in one call.',
    useItTo: [
      'Read every venue account\'s credit, or only those you name.',
      'Find accounts TetraFi could not read in `unreachable`.',
    ],
    notThis: 'One account? Use [Get account credit](' + page('venue-accounts', 'get-account-credit') + ').',
    rate: 'per key',
    next: [[`GET ${VA}/credit`, 'read one account\'s credit again']],
    webhooks: [],
    likely: ['INSUFFICIENT_PERMISSION', 'INSUFFICIENT_SCOPE', 'INVALID_REQUEST', 'CURSOR_INVALID', 'LIMIT_INVALID', 'WORKSPACE_NOT_FOUND', 'RATE_LIMITED'],
  },

  // Venue connections
  [`GET ${W}/venue-connections/{connectionId}`]: {
    purpose: 'Read one venue connection: its status, its checks and what the venue lets its key do.',
    useItTo: [
      'Check that trading and withdrawals are active.',
      'See what the venue lets the key do, in `capabilities`.',
      'Fix what needs attention, in `attention`.',
    ],
    rate: 'per key',
    next: [
      [`GET ${W}/balances`, 'read what the account holds, with `financialAccountId`'],
      [`GET ${VA}/deposit-instructions`, 'find where to deposit, with `accountId`'],
    ],
    webhooks: [],
    likely: ['VENUE_CONNECTION_NOT_FOUND', 'INSUFFICIENT_SCOPE', 'INSUFFICIENT_PERMISSION', 'VENUE_CONNECTION_WORKSPACE_TYPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },

  // Wallets
  [`POST ${W}/wallet-creations`]: {
    purpose: 'Start a wallet and get the approval link for its owners.',
    useItTo: [],
    rate: 'per key',
    next: [
      [`GET ${W}/wallet-creations/{walletId}`, 'follow it until it is `active` or has ended'],
      [`POST ${W}/wallet-creations/{walletId}/cancel`, 'withdraw it while it is still pending'],
    ],
    webhooks: [],
    likely: ['INSUFFICIENT_SCOPE', 'INSUFFICIENT_PERMISSION', 'API_KEY_WALLET_FACTORS_REFUSED', 'API_KEY_WALLET_CREATOR_NOT_A_PERSON', 'WALLET_CREATION_PERSONAL_OWNER', 'WALLET_CONNECTION_NOT_FOUND', 'RETURN_URL_NOT_REGISTERED', 'IDEMPOTENCY_CONFLICT'],
  },
  [`GET ${W}/wallet-creations`]: {
    purpose: 'Follow the wallets being created and who has not approved them yet.',
    useItTo: [
      'Find creations still waiting, with `status=pending`.',
      'See who has not approved, in `missing`.',
    ],
    notThis: 'One wallet? Use [Get wallet creation](' + page('wallets', 'get-wallet-creation') + ').',
    rate: 'per key',
    next: [[`GET ${W}/wallet-creations/{walletId}`, 'follow one creation']],
    webhooks: [],
    likely: ['INSUFFICIENT_SCOPE', 'INCLUDE_UNKNOWN', 'CURSOR_INVALID', 'WORKSPACE_NOT_FOUND', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`GET ${W}/wallet-creations/{walletId}`]: {
    purpose: 'Follow one wallet being created until it is ready or withdrawn.',
    useItTo: [
      'Hand each owner the `approvalUrl`.',
      'Read the new wallet\'s `address` once it is `active`.',
    ],
    notThis: 'Every creation? Use [List wallet creations](' + page('wallets', 'list-wallet-creations') + ').',
    rate: 'per key',
    next: [
      [`POST ${W}/wallet-creations/{walletId}/cancel`, 'withdraw it while it is still pending'],
      [`GET ${W}/balances`, 'read what the new wallet holds'],
    ],
    webhooks: [],
    likely: ['INSUFFICIENT_SCOPE', 'WORKSPACE_NOT_FOUND', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
  [`POST ${W}/wallet-creations/{walletId}/cancel`]: {
    purpose: 'Withdraw a wallet that is still being created.',
    useItTo: [
      'Stop a creation nobody will approve.',
      'Close an `uncertain` creation once its provider is shown to hold nothing.',
    ],
    notThis: 'Only checking on it? Use [Get wallet creation](' + page('wallets', 'get-wallet-creation') + ').',
    rate: 'per key',
    next: [[`GET ${W}/wallet-creations/{walletId}`, 'read its `failureCode`']],
    webhooks: [],
    likely: ['WALLET_CREATION_NOT_CANCELLABLE', 'WALLET_CREATION_EXISTS_AT_PROVIDER', 'WALLET_CREATION_ACTIVITY_EXISTS', 'WALLET_CREATION_ABSENCE_UNPROVEN', 'IDEMPOTENCY_KEY_REQUIRED', 'INSUFFICIENT_SCOPE', 'WALLET_CREATION_CANCEL_UNAVAILABLE', 'RATE_LIMITED'],
  },
  [`GET ${W}/wallets`]: {
    purpose: 'List the wallets one of your app\'s customers has linked or opened, newest first, without balances.',
    useItTo: [
      'See whether a wallet is proven to be the customer\'s, in `verification`.',
      'See who can send from it, in `controlledBy`.',
    ],
    notThis: 'Following a company wallet being set up? Use [List wallet creations](' + page('wallets', 'list-wallet-creations') + ').',
    rate: 'per key',
    next: [['GET /api/v1/workspaces', 'list your customers, each with the `id` this path takes']],
    webhooks: [],
    likely: ['INSUFFICIENT_SCOPE', 'CURSOR_INVALID', 'WORKSPACE_NOT_FOUND', 'AUTH_REQUIRED', 'RATE_LIMITED'],
  },
};

// Create wallet: the body's `scope` picks whose wallet it is, and with it the key's scope and the people who own it
// (rfq: the wallet creation handler's key scope, key refusals and owner rules).
const shapes = {
  CreateWalletRequest: {
    rules: [
      'A personal wallet needs a key with `orders_write`. An organisation wallet needs `treasury_write` and Manage wallets.',
      'Every network in `networks` belongs to `family`, and all of them are mainnet or all testnet.',
      'From an API key, send each owner with an empty `factors` list and no `walletId`. Each person picks how they approve on the approval page.',
      'A personal wallet\'s only owner is you, its creator.',
      '`visibility` is for an organisation wallet only. Without it, members who can view wallets see it.',
      '`returnUrl` must be on a callback origin your workspace registered.',
    ],
    shapes: [
      { key: 'organisation', title: 'Organisation wallet', send: '`scope: organisation` and its owners',
        required: ['scope', 'connectionId', 'family', 'networks', 'displayName', 'ownerGroup'], fields: ['visibility', 'returnUrl'] },
      { key: 'personal', title: 'Personal wallet', send: '`scope: personal`, you as owner',
        required: ['scope', 'connectionId', 'family', 'networks', 'displayName', 'ownerGroup'], fields: ['returnUrl'] },
    ],
  },
};

const parameterOrder = {
  [`GET ${W}/balances`]: ['accountId', 'accountKind', 'asset', 'network', 'read', 'include', 'sort', 'limit', 'cursor'],
  [`GET ${W}/accounts`]: ['kind', 'venue', 'provider', 'environment', 'network', 'asset', 'readingState', 'atRisk', 'ids', 'resourceId', 'connectionId',
    'owner', 'holderId', 'right', 'moveFrom', 'moveTo', 'q', 'scope', 'view', 'include', 'fields', 'sort', 'limit', 'cursor'],
  [`GET ${W}/movements`]: ['kind', 'direction', 'status', 'asset', 'network', 'from', 'to', 'accountId', 'tradeId', 'windowId', 'subjectId', 'agentId', 'deskId',
    'ownerUserId', 'directUserId', 'include', 'fields', 'sort', 'limit', 'cursor'],
  [`GET ${VA}/deposit-instructions`]: ['asset', 'network', 'providerBankId', 'payInLegId'],
  [`GET ${VA}/deposit-history`]: ['asset', 'network', 'from', 'include', 'limit', 'cursor'],
  [`GET ${W}/venue-account-credit`]: ['venueAccountId', 'include', 'limit', 'cursor'],
  [`GET ${W}/wallet-creations`]: ['status', 'assignee', 'include', 'limit', 'cursor'],
};

const pageExamples = {
  [`GET ${W}/balances`]: { answer: BALANCES, answerName: 'A venue account just after a fill' },
  [`GET ${W}/accounts`]: { answer: ACCOUNT_PAGE, answerName: 'Venue accounts, one page' },
  [`GET ${W}/accounts/{accountId}`]: { answer: ACCOUNT, answerName: 'A venue account' },
  [`GET ${W}/movements`]: { answer: MOVEMENT_PAGE, answerName: 'One page, the last' },
  [`GET ${W}/movements/{movementId}`]: { answer: MOVEMENT, answerName: 'A completed transfer into a wallet' },
  [`GET ${VA}/deposit-instructions`]: { answer: DEPOSIT_INSTRUCTIONS, answerName: 'A test account with no deposit address' },
  [`GET ${VA}/deposit-history`]: { answer: DEPOSIT_HISTORY, answerName: 'A test account with no deposit history' },
  [`GET ${VA}/ledger`]: { answer: LEDGER, answerName: 'An account using its credit line' },
  [`GET ${W}/credit`]: { answer: WORKSPACE_CREDIT, answerName: 'Nothing used today' },
  [`GET ${VA}/credit`]: { answer: ACCOUNT_CREDIT, answerName: 'An account without credit' },
  [`GET ${W}/venue-account-credit`]: { answer: CREDIT_PAGE, answerName: 'One page, the last' },
  [`GET ${W}/venue-connections/{connectionId}`]: { answer: CONNECTION, answerName: 'A Binance testnet connection' },
  [`POST ${W}/wallet-creations`]: { requests: { 'Organisation wallet': CREATE_WALLET }, answer: CREATED, answerName: 'Waiting for its owner', answerStatus: 202 },
  [`GET ${W}/wallet-creations`]: { answer: WALLET_PAGE, answerName: 'One creation waiting' },
  [`GET ${W}/wallet-creations/{walletId}`]: { answer: ACTIVE_WALLET, answerName: 'Approved and active' },
  [`POST ${W}/wallet-creations/{walletId}/cancel`]: { answer: CANCELLED_WALLET, answerName: 'Withdrawn while pending' },
};

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const exampleChecks = {
  BALANCES: { value: BALANCES, schema: ref('WorkspaceBalancesResponse') },
  ACCOUNT_PAGE: { value: ACCOUNT_PAGE, schema: ref('InventoryAccountsResponse') },
  ACCOUNT: { value: ACCOUNT, schema: ref('InventoryAccountDto') },
  // A movement's `kind` and `data` come from its kind's record, which MovementTreasuryTransfer joins with the shared fields.
  MOVEMENT: { value: MOVEMENT, schema: ref('MovementTreasuryTransfer') },
  MOVEMENT_PAGE_ROWS: { value: MOVEMENT_PAGE.items, schema: { type: 'array', items: ref('MovementTreasuryTransfer') } },
  DEPOSIT_INSTRUCTIONS: { value: DEPOSIT_INSTRUCTIONS, schema: ref('VenueConnectionDeposits') },
  DEPOSIT_HISTORY: { value: DEPOSIT_HISTORY, schema: ref('VenueAccountDepositHistoryPage') },
  LEDGER: { value: LEDGER, schema: ref('VenueAccountLedgerResponse') },
  WORKSPACE_CREDIT: { value: WORKSPACE_CREDIT, schema: ref('CreditTermsSnapshot') },
  ACCOUNT_CREDIT: { value: ACCOUNT_CREDIT, schema: ref('VenueAccountCredit') },
  CREDIT_PAGE: { value: CREDIT_PAGE, schema: ref('VenueAccountCreditPage') },
  CONNECTION: { value: CONNECTION, schema: ref('VenueConnectionDetail') },
  CREATE_WALLET: { value: CREATE_WALLET, schema: ref('CreateWalletRequest') },
  CREATED: { value: CREATED, schema: ref('WalletCreationAccepted') },
  WALLET_PAGE: { value: WALLET_PAGE, schema: ref('WalletCreationPage') },
  ACTIVE_WALLET: { value: ACTIVE_WALLET, schema: ref('WalletCreationView') },
  CANCELLED_WALLET: { value: CANCELLED_WALLET, schema: ref('WalletCreationView') },
};

export default { endpoints, ranks, objects, shapes, parameterOrder, pageExamples, exampleChecks };
