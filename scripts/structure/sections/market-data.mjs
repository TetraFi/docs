// API reference presentation data: Market data (assets, pairs, prices, venues). Keys and their meaning: ../index.mjs.
//
// Examples continue the shared story (../examples.mjs): the workspace trades BTC/USDT at its Binance venue account.
// Every answer is real: an API key's reads on a TetraFi test stack, 2026-12-14 (Binance testnet), with the story's
// ids put in (the account, its price source's connection, the workspace inside a cursor). One answer is cut and
// says so beside it.
import { IDS } from '../examples.mjs';

const ranked = (table) => Object.fromEntries(Object.entries(table).flatMap(([group, tiers]) =>
  Object.entries(tiers).flatMap(([tier, fields]) => fields.map((field) => [field, { tier, group }]))));

// ---- Ranks: the first screen of each answer holds what a first integration reads ---------------------------------

const PRICES = ranked({
  what: { essential: ['base', 'quote', 'networkClasses'] },
  price: { essential: ['referenceMid', 'aggregated', 'sweep', 'pricing'], common: ['sizeBand', 'sweepReason', 'referenceMidUnavailable'], rare: ['guardThresholdBps'] },
  how: { essential: ['sources'], common: ['excludedVenues', 'guard'], rare: ['routes', 'routesEmpty', 'routesUnavailable', 'balances'] },
  when: { essential: ['computedAt'] },
  paging: { rare: ['seq'] },
});
// One price source (a venue book) of GET /prices.
const PRICE_SOURCE = ranked({
  identity: { essential: ['sourceId', 'accountId'] },
  what: { essential: ['venue', 'kind', 'bids', 'asks'], common: ['site', 'sizeMeaning', 'variant'], rare: ['poolPrice', 'pools', 'withheldPools', 'location'] },
  price: { common: ['basis'], rare: ['tickerMid', 'referenceBandBps', 'referenceBasis', 'referenceDistanceBps', 'coveredLevels'] },
  status: { essential: ['status', 'executable', 'tradeMode'], common: ['statusReason', 'bidsReason', 'asksReason', 'quoteOnlyReason', 'excluded'], rare: ['estimateMiss', 'tier'] },
  fees: { essential: ['fee'] },
  when: { essential: ['observedAt'], common: ['staleAfter'], rare: ['nextReadBy'] },
  how: { common: ['execution', 'access'], rare: ['funding', 'own', 'walletNetworks', 'estimatedFrom'] },
});
const PAIR = ranked({
  identity: { essential: ['id'] },
  what: { essential: ['sell', 'buy'] },
  how: { essential: ['routes'], rare: ['connectableVenues'] },
});
const PAIR_ROUTE = ranked({
  identity: { essential: ['accountId'] },
  how: { essential: ['venue', 'location', 'orderTypes', 'constraints'], common: ['sellNetwork', 'buyNetwork'], rare: ['legs', 'middle'] },
});
const ASSET = ranked({
  identity: { essential: ['asset', 'assetSymbol'], rare: ['externalIds'] },
  what: { essential: ['kind', 'variants'], common: ['name'], rare: ['issuer'] },
});
const VENUE_ROW_RANKS = ranked({
  identity: { essential: ['id', 'displayName', 'networkClass'], common: ['enablementName', 'lpEntityId', 'lpDisplayName'], rare: ['executionTypeId', 'aliases'] },
  what: { common: ['venueKind'] },
});

// ---- Examples ----------------------------------------------------------------------------------------------------

// The price source of the story's Binance venue account: opaque, and stable for the same venue, site and connection.
const SOURCE = 'binance-orderbook:testnet:conn-4b7e2d19-8c3a-4f61-9e05-7a2c1d8b3f40';
const VENUE = { id: 'binance-orderbook-testnet', executionTypeId: 'binance-orderbook', name: 'Binance Exchange (testnet)', venueId: 'binance',
  venueName: 'Binance Exchange (testnet)', modality: 'orderBook', protocolVersion: null, logoUrl: null, networkClass: 'testnet' };

const PRICES_EXAMPLE = {
  base: { asset: 'BTC' },
  quote: { asset: 'USDT' },
  pricing: 'raw',
  networkClasses: ['mainnet', 'testnet'],
  computedAt: '2026-12-14T22:21:21.695188698Z',
  referenceMid: { price: '46394.75', method: 'bookMedianMid', observedAt: '2026-12-14T22:21:21.143Z' },
  sources: [
    {
      sourceId: SOURCE,
      venue: VENUE,
      site: 'testnet',
      accountId: IDS.account,
      execution: 'bookIocFok',
      tradeMode: 'executable',
      access: 'connected',
      kind: 'exchange',
      executable: 'marketable',
      sizeMeaning: 'depth',
      basis: 'live',
      status: 'live',
      statusReason: null,
      observedAt: '2026-12-14T22:21:21.029Z',
      staleAfter: '2026-12-14T22:21:31.029Z',
      fee: {
        basis: 'account',
        taker: '0',
        maker: '0',
        chargedIn: { buy: 'received', sell: 'received' },
        observedAt: '2026-12-14T21:59:36.276041Z',
      },
      tier: 'live',
      tickerMid: { price: '46396.315', observedAt: '2026-12-14T22:21:19.231Z' },
      coveredLevels: 50,
      bids: [{ price: '46396.31', size: '13.4022' }, { price: '46396.3', size: '0.00048' }],
      asks: [{ price: '46396.32', size: '0.83508' }, { price: '46396.33', size: '0.00478' }],
    },
  ],
  guard: 'applied',
  guardThresholdBps: 100,
  aggregated: {
    bids: [
      {
        price: '46396.31',
        size: '13.4022',
        by: [
          {
            sourceId: SOURCE,
            venue: VENUE,
            size: '13.4022',
            sizeMeaning: 'depth',
            execution: 'bookIocFok',
            accountId: IDS.account,
            tradeMode: 'executable',
            executable: 'marketable',
          },
        ],
      },
      {
        price: '46396.3',
        size: '0.00048',
        by: [
          {
            sourceId: SOURCE,
            venue: VENUE,
            size: '0.00048',
            sizeMeaning: 'depth',
            execution: 'bookIocFok',
            accountId: IDS.account,
            tradeMode: 'executable',
            executable: 'marketable',
          },
        ],
      },
    ],
    asks: [
      {
        price: '46396.32',
        size: '0.83508',
        by: [
          {
            sourceId: SOURCE,
            venue: VENUE,
            size: '0.83508',
            sizeMeaning: 'depth',
            execution: 'bookIocFok',
            accountId: IDS.account,
            tradeMode: 'executable',
            executable: 'marketable',
          },
        ],
      },
      {
        price: '46396.33',
        size: '0.00478',
        by: [
          {
            sourceId: SOURCE,
            venue: VENUE,
            size: '0.00478',
            sizeMeaning: 'depth',
            execution: 'bookIocFok',
            accountId: IDS.account,
            tradeMode: 'executable',
            executable: 'marketable',
          },
        ],
      },
    ],
    window: {
      step: '50',
      auto: true,
      rows: {
        bids: [
          {
            price: '46350',
            size: '19.14789',
            by: [
              {
                sourceId: SOURCE,
                venue: VENUE,
                size: '19.14789',
                sizeMeaning: 'depth',
                execution: 'bookIocFok',
                accountId: IDS.account,
                tradeMode: 'executable',
                executable: 'marketable',
              },
            ],
          },
          {
            price: '46300',
            size: '0.001',
            by: [
              {
                sourceId: SOURCE,
                venue: VENUE,
                size: '0.001',
                sizeMeaning: 'depth',
                execution: 'bookIocFok',
                accountId: IDS.account,
                tradeMode: 'executable',
                executable: 'marketable',
              },
            ],
          },
        ],
        asks: [
          {
            price: '46400',
            size: '9.55697',
            by: [
              {
                sourceId: SOURCE,
                venue: VENUE,
                size: '9.55697',
                sizeMeaning: 'depth',
                execution: 'bookIocFok',
                accountId: IDS.account,
                tradeMode: 'executable',
                executable: 'marketable',
              },
            ],
          },
          {
            price: '46450',
            size: '0.00118',
            by: [
              {
                sourceId: SOURCE,
                venue: VENUE,
                size: '0.00118',
                sizeMeaning: 'depth',
                execution: 'bookIocFok',
                accountId: IDS.account,
                tradeMode: 'executable',
                executable: 'marketable',
              },
            ],
          },
        ],
      },
      figures: [
        {
          networkClass: 'testnet',
          bidBps: '50',
          askBps: '50',
          bidSize: '19.4588',
          askSize: '9.77737',
          bidUsd: '901895.9212',
          askUsd: '453171.32213',
          bidEnd: 'band',
          askEnd: 'band',
        },
      ],
    },
  },
  sweep: [
    {
      networkClass: 'mainnet',
      size: '0.00045',
      sizeUsd: '20.85705',
      bid: { status: 'none', limitPrice: null, averagePrice: null, filled: null, sources: [], by: [] },
      ask: { status: 'none', limitPrice: null, averagePrice: null, filled: null, sources: [], by: [] },
      spreadBps: null,
    },
    {
      networkClass: 'testnet',
      size: '0.00045',
      sizeUsd: '20.85705',
      bid: {
        status: 'full',
        limitPrice: '46396.31',
        averagePrice: '46396.31',
        filled: '0.00045',
        sources: [SOURCE],
        by: [
          {
            sourceId: SOURCE,
            venue: VENUE,
            size: '0.00045',
            averagePrice: '46396.31',
            sizeMeaning: 'depth',
            execution: 'bookIocFok',
            accountId: IDS.account,
            tradeMode: 'executable',
            executable: 'marketable',
            boundBy: 'size',
          },
        ],
      },
      ask: {
        status: 'full',
        limitPrice: '46396.32',
        averagePrice: '46396.32',
        filled: '0.00045',
        sources: [SOURCE],
        by: [
          {
            sourceId: SOURCE,
            venue: VENUE,
            size: '0.00045',
            averagePrice: '46396.32',
            sizeMeaning: 'depth',
            execution: 'bookIocFok',
            accountId: IDS.account,
            tradeMode: 'executable',
            executable: 'marketable',
            boundBy: 'size',
          },
        ],
      },
      spreadBps: '0',
    },
  ],
  sweepReason: null,
  sizeBand: { preset: 'custom', source: 'request', droppedUsd: [] },
  routes: [],
  routesEmpty: [
    { networkClass: 'mainnet', side: 'bid', reason: 'noRankedCorridor' },
    { networkClass: 'mainnet', side: 'ask', reason: 'noRankedCorridor' },
    { networkClass: 'testnet', side: 'bid', reason: 'noRankedCorridor' },
    { networkClass: 'testnet', side: 'ask', reason: 'noRankedCorridor' },
  ],
  balances: { base: [], quote: [] },
};

const PAIRS_EXAMPLE = {
  items: [
    {
      id: 'USDT~BTC',
      sell: 'USDT',
      buy: 'BTC',
      routes: [
        {
          venue: VENUE,
          location: 'offChain',
          accountId: IDS.account,
          constraints: {
            base: 'BTC',
            quote: 'USDT',
            minBaseSize: '0.00001',
            maxBaseSize: '9000',
            baseIncrement: '0.00001',
            priceTick: '0.01',
            minNotional: { asset: 'USDT', amount: '5' },
            priceBand: { up: '0.2', down: '0.2' },
            maxMarketBaseSize: '148.72527686',
          },
          orderTypes: {
            market: {
              kind: 'bookIocFok',
              timeInForce: ['fok', 'ioc'],
              native: { timeInForce: ['ioc'], quoteAmount: 'buyAndSell', protection: 'none' },
              unprotected: true,
              slippageFromMid: false,
            },
            limit: {
              timeInForce: ['gtc', 'ioc', 'fok'],
              postOnly: true,
              expiry: true,
              priceBasis: ['venue'],
              handledBy: 'venue',
            },
            offers: [
              {
                kind: 'stop',
                handledBy: 'venue',
                triggerReferences: ['last'],
                thenKinds: ['market', 'limit'],
                marketProtection: 'held',
                funds: 'lockedAtPlacement',
                limitBand: 'atPlacement',
              },
              {
                kind: 'stop',
                handledBy: 'tetrafi',
                triggerReferences: ['bid', 'ask', 'mid'],
                thenKinds: ['market', 'limit'],
                marketProtection: 'held',
                funds: 'notUntilTrigger',
                limitBand: 'atTrigger',
              },
              {
                kind: 'takeProfit',
                handledBy: 'venue',
                triggerReferences: ['last'],
                thenKinds: ['market', 'limit'],
                marketProtection: 'held',
                funds: 'lockedAtPlacement',
                limitBand: 'atPlacement',
              },
              {
                kind: 'takeProfit',
                handledBy: 'tetrafi',
                triggerReferences: ['bid', 'ask', 'mid'],
                thenKinds: ['market', 'limit'],
                marketProtection: 'held',
                funds: 'notUntilTrigger',
                limitBand: 'atTrigger',
              },
              {
                kind: 'trailingStop',
                handledBy: 'venue',
                triggerReferences: ['last'],
                thenKinds: ['market', 'limit'],
                marketProtection: 'notHeld',
                funds: 'lockedAtPlacement',
                limitBand: 'atPlacement',
              },
              {
                kind: 'trailingStop',
                handledBy: 'tetrafi',
                triggerReferences: ['bid', 'ask', 'mid'],
                thenKinds: ['market', 'limit'],
                marketProtection: 'held',
                funds: 'notUntilTrigger',
                limitBand: 'atTrigger',
              },
              {
                kind: 'oco',
                handledBy: 'venue',
                triggerReferences: [],
                thenKinds: [],
                funds: 'lockedAtPlacement',
                limitBand: 'atPlacement',
              },
              {
                kind: 'oto',
                handledBy: 'venue',
                triggerReferences: [],
                thenKinds: [],
                funds: 'lockedAtPlacement',
                limitBand: 'atPlacement',
              },
              {
                kind: 'bracket',
                handledBy: 'venue',
                triggerReferences: [],
                thenKinds: [],
                funds: 'lockedAtPlacement',
                limitBand: 'atPlacement',
              },
              {
                kind: 'twap',
                handledBy: 'tetrafi',
                triggerReferences: [],
                thenKinds: ['market'],
                marketProtection: 'held',
                funds: 'lockedAtPlacement',
                limitBand: 'atPlacement',
              },
            ],
          },
        },
      ],
    },
  ],
  unreachable: [],
  nextCursor: null,
};

const ASSETS_EXAMPLE = {
  items: [
    {
      asset: 'BTC',
      assetSymbol: 'BTC',
      name: 'Bitcoin',
      kind: 'crypto',
      externalIds: { coingecko: 'bitcoin' },
      variants: [
        {
          kind: 'native',
          name: 'BTC',
          deployments: [],
          offChainVenues: [
            'binance-orderbook',
            'bybit-orderbook',
            'keyrock-rfq',
            'kraken-orderbook',
            'kraken-rfq',
            'selini-rfq',
            'valr-orderbook',
          ],
        },
        {
          kind: 'wrapped',
          name: 'cbBTC',
          deployments: [
            { network: 'eip155:1', decimals: 8 },
            { network: 'eip155:42161', decimals: 8 },
            { network: 'eip155:8453', decimals: 8 },
          ],
          offChainVenues: [],
        },
        {
          kind: 'wrapped',
          name: 'cirBTC',
          deployments: [{ network: 'eip155:5042', decimals: 8 }],
          offChainVenues: [],
        },
        {
          kind: 'wrapped',
          name: 'WBTC',
          deployments: [
            { network: 'eip155:1', decimals: 8 },
            { network: 'eip155:10', decimals: 8 },
            { network: 'eip155:137', decimals: 8 },
            { network: 'eip155:42161', decimals: 8 },
          ],
          offChainVenues: [],
        },
      ],
    },
    {
      asset: 'USDT',
      assetSymbol: 'USDT',
      name: 'Tether USD',
      kind: 'stablecoin',
      externalIds: { coingecko: 'tether' },
      variants: [
        {
          kind: 'native',
          name: 'USDT',
          deployments: [
            { network: 'eip155:1', decimals: 6 },
            { network: 'eip155:11155111', decimals: 6 },
            { network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', decimals: 6 },
            { network: 'tron:mainnet', decimals: 6 },
            { network: 'tron:shasta', decimals: 6 },
          ],
          offChainVenues: [
            'binance-orderbook',
            'bybit-orderbook',
            'elk-rfq',
            'keyrock-rfq',
            'kraken-orderbook',
            'kraken-rfq',
            'selini-rfq',
            'valr-orderbook',
          ],
        },
        {
          kind: 'bridged',
          name: 'USDT',
          deployments: [{ network: 'eip155:10', decimals: 6 }, { network: 'eip155:8453', decimals: 6 }],
          offChainVenues: [],
        },
        {
          kind: 'bridged',
          name: 'USDT (Across)',
          deployments: [{ network: 'eip155:11155111', decimals: 6 }],
          offChainVenues: [],
        },
        {
          kind: 'omnichain',
          name: 'USDT0',
          deployments: [
            { network: 'eip155:10', decimals: 6 },
            { network: 'eip155:137', decimals: 6 },
            { network: 'eip155:42161', decimals: 6 },
          ],
          offChainVenues: ['valr-orderbook'],
        },
      ],
    },
  ],
  unreachable: [],
  hint: {
    code: 'MORE_COUNTERPARTIES_AVAILABLE',
    message: 'Connecting more counterparties in Venues can add more assets and prices.',
  },
  nextCursor: null,
};

const VENUES_EXAMPLE = {
  items: [
    {
      executionTypeId: 'okx-orderbook',
      displayName: 'OKX',
      networkClass: 'testnet',
      enablementName: 'OKX Exchange (testnet)',
      aliases: ['okx'],
      venueKind: 'accountBased',
      lpEntityId: 'okx',
      lpDisplayName: 'OKX',
      id: 'okx-orderbook-testnet',
    },
    {
      executionTypeId: 'okx-orderbook',
      displayName: 'OKX',
      networkClass: 'mainnet',
      enablementName: 'OKX Exchange',
      aliases: ['okx'],
      venueKind: 'accountBased',
      lpEntityId: 'okx',
      lpDisplayName: 'OKX',
      id: 'okx-orderbook',
    },
  ],
  nextCursor: 'eyJsYXN0Ijoib2t4LW9yZGVyYm9vayJ9',
};

const VENUE_ROW_EXAMPLE = {
  executionTypeId: 'binance-orderbook',
  displayName: 'Binance',
  networkClass: 'testnet',
  enablementName: 'Binance Exchange (testnet)',
  aliases: ['binance'],
  venueKind: 'accountBased',
  lpEntityId: 'binance',
  lpDisplayName: 'Binance',
  id: 'binance-orderbook-testnet',
};

// Cut to two of its six corridors: the one with an estimate, and one whose estimate is too old.
const CORRIDORS_EXAMPLE = {
  sell: 'USDC',
  buy: 'USDC',
  computedAt: '2026-12-14T22:23:26.851508174Z',
  corridorEstimates: [
    {
      kind: 'corridorEstimate',
      key: 'ce_e8efed18b4ff74e7d01fba0d0f6fda17',
      source: { venueId: 'across-testnet', site: null, method: 'basic', product: 'grid' },
      feeBasis: 'grid',
      basis: 'recentQuote',
      quality: 'indicative',
      sell: { asset: 'USDC', variant: 'USDC', network: 'eip155:84532', amount: '5' },
      buy: { asset: 'USDC', variant: 'USDC', network: 'eip155:11155420', amount: '4.99734724' },
      feeTerms: 'statedTariff',
      status: 'estimated',
      observedAt: '2026-12-14T22:10:23.552Z',
      staleAfter: '2026-12-14T22:40:23.552Z',
      sizing: 'interpolated',
      staleReason: 'aged',
    },
    {
      kind: 'corridorEstimate',
      key: 'ce_aba26e1ffc60f19f3357b40d28b13b10',
      source: { venueId: 'across-testnet', site: null, method: 'basic', product: 'grid' },
      feeBasis: 'grid',
      basis: 'recentQuote',
      quality: 'indicative',
      sell: { asset: 'USDC', variant: 'USDC', network: 'eip155:11155111', amount: '5' },
      buy: { asset: 'USDC', variant: 'USDC', network: 'eip155:11155420', amount: null },
      feeTerms: 'statedTariff',
      status: 'missing',
      reason: 'estimateTooOld',
      observedAt: '2026-12-13T10:35:37.783834Z',
      staleReason: 'aged',
    },
  ],
};

const answer = (name) => ({ $ref: `#/components/schemas/${name}` });

export default {
  endpoints: {
    'GET /api/v1/prices': {
      purpose: 'See every venue\'s indicative buy and sell prices for one pair, before you ask for a quote.',
      useItTo: [
        'Show one book for a pair across your venues.',
        'Price a trade size with `sizes`, then read `sweep`.',
        'Check which sources can execute now.',
      ],
      notThis: 'A price you can order? Use [Request quotes](/api-reference/quotes/request-quotes).',
      rate: 'price reads',
      next: [
        ['POST /api/v1/quotes', 'ask for quotes you can order on this pair'],
        ['GET /api/v1/prices/stream', 'follow the book live instead of asking again'],
      ],
      webhooks: [],
      likely: ['ASSET_UNKNOWN', 'INVALID_REQUEST', 'VENUE_UNKNOWN', 'INSUFFICIENT_SCOPE', 'RATE_LIMITED', 'TAKER_ONBOARDING_INCOMPLETE', 'PRICES_ELIGIBILITY_WARMING', 'PRICES_ELIGIBILITY_UNAVAILABLE'],
    },
    'GET /api/v1/prices/stream': {
      purpose: 'Receive live indicative prices for up to 25 pairs as they change.',
      useItTo: [
        'Keep a book on screen current without asking again.',
        'Follow several pairs on one connection.',
      ],
      notThis: 'One read? Use [Get prices](/api-reference/trading/get-prices).',
      rate: 'price streams, 4 open',
      next: [
        ['POST /api/v1/quotes', 'ask for quotes you can order on a pair'],
      ],
      webhooks: [],
      likely: ['INVALID_REQUEST', 'ASSET_UNKNOWN', 'INSUFFICIENT_SCOPE', 'RATE_LIMITED', 'PRICES_STREAM_SLOTS_UNAVAILABLE', 'AUTH_REQUIRED'],
    },
    'GET /api/v1/prices/corridors': {
      purpose: 'Estimate what one venue delivers on each network route of a pair, from its recent quotes.',
      useItTo: [
        'Compare network routes before you pin `sell.network` and `buy.network` on a quote.',
        'See how old each estimate is, and why one is missing.',
      ],
      notThis: 'A price you can order? Use [Request quotes](/api-reference/quotes/request-quotes).',
      rate: 'per key',
      next: [
        ['POST /api/v1/quotes', 'ask the venue for a quote on the route you chose'],
      ],
      webhooks: [],
      likely: ['INVALID_REQUEST', 'PRICES_ESTIMATE_VENUE_NOT_ELIGIBLE', 'INSUFFICIENT_SCOPE', 'RATE_LIMITED', 'PRICES_ELIGIBILITY_UNAVAILABLE'],
    },
    'GET /api/v1/pairs': {
      purpose: 'Find which pairs you can trade now, and which venues serve each one.',
      useItTo: [
        'Check that a pair trades before you ask for prices or quotes.',
        'Read a venue\'s size limits and order types for a pair.',
        'See what connecting a venue would add, with `availability=connectable`.',
      ],
      notThis: 'The assets themselves? Use [List assets](/api-reference/trading/list-assets).',
      rate: 'per key',
      next: [
        ['GET /api/v1/prices', 'see the pair\'s prices'],
        ['POST /api/v1/quotes', 'ask for quotes on it'],
      ],
      webhooks: [],
      likely: ['INVALID_REQUEST', 'ASSET_FILTER_BLANK', 'CURSOR_INVALID', 'AUTH_REQUIRED', 'RATE_LIMITED', 'ASSET_CATALOGUE_UNAVAILABLE'],
    },
    'GET /api/v1/assets': {
      purpose: 'Find the assets your workspace can trade, with the ids and networks other calls take.',
      useItTo: [
        'Take asset ids for prices, quotes and orders.',
        'See the networks and variants of each asset.',
        'Find a token by `network` and `address`.',
      ],
      notThis: 'Which pairs trade? Use [List pairs](/api-reference/trading/list-pairs).',
      rate: 'per key',
      next: [
        ['GET /api/v1/pairs', 'see the pairs an asset trades in'],
      ],
      webhooks: [],
      likely: ['INVALID_REQUEST', 'ASSET_FILTER_INCOMPLETE', 'CURSOR_INVALID', 'CURSOR_STALE', 'AUTH_REQUIRED', 'RATE_LIMITED', 'ASSET_CATALOGUE_UNAVAILABLE'],
    },
    'GET /api/v1/venues': {
      purpose: 'Find the venues offered to your workspace, and the ids that venue filters take.',
      useItTo: [
        'Take a venue `id` for quote, order and price filters.',
        'Tell testnet and mainnet apart: each has its own row.',
      ],
      notThis: 'One venue? Use [Get venue](/api-reference/venues/get-venue).',
      rate: 'per key',
      next: [
        ['GET /api/v1/venues/{venueId}', 'read one venue'],
        ['GET /api/v1/pairs', 'see the pairs a venue serves, with `venueId`'],
      ],
      webhooks: [],
      likely: ['INVALID_REQUEST', 'INSUFFICIENT_SCOPE', 'INSUFFICIENT_PERMISSION', 'AUTH_REQUIRED', 'RATE_LIMITED'],
    },
    'GET /api/v1/venues/{venueId}': {
      purpose: 'Read one venue\'s catalogue entry: its names, network class and LP.',
      useItTo: [
        'Check a venue id before you use it in a filter.',
        'Show a venue\'s name and the LP behind it.',
      ],
      notThis: 'Every venue? Use [List venues](/api-reference/venues/list-venues).',
      rate: 'per key',
      next: [
        ['GET /api/v1/pairs', 'see the pairs this venue serves, with `venueId`'],
      ],
      webhooks: [],
      likely: ['NOT_FOUND', 'INSUFFICIENT_SCOPE', 'INSUFFICIENT_PERMISSION', 'AUTH_REQUIRED', 'RATE_LIMITED'],
    },
  },
  ranks: {
    PricesResponse: PRICES, PriceBookSource: PRICE_SOURCE, PairEntry: PAIR, PairRouteEntry: PAIR_ROUTE, AssetEntry: ASSET,
    VenueCatalogueProfileRow: VENUE_ROW_RANKS,
  },
  // Filters in purpose order: what, then how it is priced or chosen, then display, paging last.
  parameterOrder: {
    'GET /api/v1/prices': ['base', 'quote', 'sizes', 'sizesIn', 'depth', 'pricing', 'executable', 'scope', 'network', 'venues.include', 'venues.exclude',
      'aggregate', 'mode', 'limitPrice', 'group'],
    'GET /api/v1/prices/stream': ['pairs', 'updates', 'throttleMs', 'sizes', 'sizesIn', 'depth', 'pricing', 'executable', 'scope', 'network', 'venues.include',
      'venues.exclude', 'aggregate', 'mode', 'limitPrice', 'group'],
    'GET /api/v1/prices/corridors': ['sell', 'buy', 'sellAmount', 'buyAmount', 'venues.include', 'sell.network', 'buy.network', 'networks.sell', 'networks.buy',
      'variants.sell', 'variants.buy'],
    'GET /api/v1/pairs': ['sellAsset', 'buyAsset', 'asset', 'venueId', 'network', 'availability', 'fields', 'limit', 'cursor'],
    'GET /api/v1/assets': ['ids', 'network', 'address', 'venueId', 'venueCode', 'include', 'limit', 'cursor'],
  },
  pageExamples: {
    'GET /api/v1/prices': { answer: PRICES_EXAMPLE, answerName: 'BTC/USDT at one venue' },
    'GET /api/v1/prices/corridors': { answer: CORRIDORS_EXAMPLE, answerName: 'USDC across networks' },
    'GET /api/v1/pairs': { answer: PAIRS_EXAMPLE, answerName: 'USDT to BTC at Binance' },
    'GET /api/v1/assets': { answer: ASSETS_EXAMPLE, answerName: 'BTC and USDT' },
    'GET /api/v1/venues': { answer: VENUES_EXAMPLE, answerName: 'First page' },
    'GET /api/v1/venues/{venueId}': { answer: VENUE_ROW_EXAMPLE, answerName: 'Binance testnet' },
  },
  exampleChecks: {
    PRICES_EXAMPLE: { value: PRICES_EXAMPLE, schema: answer('PricesResponse') },
    CORRIDORS_EXAMPLE: { value: CORRIDORS_EXAMPLE, schema: answer('PriceCorridorsResponse') },
    PAIRS_EXAMPLE: { value: PAIRS_EXAMPLE, schema: answer('PairsResponse') },
    ASSETS_EXAMPLE: { value: ASSETS_EXAMPLE, schema: answer('AssetsResponse') },
    VENUES_EXAMPLE: { value: VENUES_EXAMPLE, schema: answer('VenueCataloguePage') },
    VENUE_ROW_EXAMPLE: { value: VENUE_ROW_EXAMPLE, schema: answer('VenueCatalogueProfileRow') },
  },
};
