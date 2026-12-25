#!/usr/bin/env bash
# The Prices and quotes guides' calls: pairs and assets, prices and their stream, quote requests
# with each filter, the quote stream and subscription, and requotes. Each region is one step a
# guide shows; `tetrafi` is the request helper (request-helper.sh), shown once per page in "Set up
# the request helper".
#
# Needs bash, curl and openssl. Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET and
# TETRAFI_QUOTE_ID (a quote your key requested, q_… or mq_…); TETRAFI_BASE_URL is optional.
# A key sends one live quote request every 3 seconds, so the script waits between them
# (TETRAFI_PACE_SECONDS). Nothing here places an order: the one order request is for a quote
# that already expired.
set -euo pipefail
source "$(dirname "$0")/request-helper.sh"
pace() { sleep "${TETRAFI_PACE_SECONDS:-3}"; }

# region pairs-list
tetrafi GET '/api/v1/pairs?sellAsset=USDC&buyAsset=USDT'
# endregion

# region assets-list
tetrafi GET /api/v1/assets
# endregion

# region search-prices
tetrafi GET '/api/v1/prices?base=USDC&quote=USDT'
# endregion

# region prices-by-kind
path='/api/v1/prices?base=USDC&quote=USDT&priceKind=firm,executable'
tetrafi GET "$path"
# endregion

# region price-stream
# Two markets on one stream. Watch for 10 seconds; curl then ends it.
path='/api/v1/prices/stream?pairs=BTC~USDT,ETH~USDC&depth=1&throttleMs=1000'
tetrafi GET "$path" '' -N -H 'Accept: text/event-stream' --max-time 10 ||
  true
# endregion

# region search-sell-exact
body='{"kind":"pair","sell":{"asset":"USDC"},"buy":{"asset":"USDT"},
  "sellAmount":"10"}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region search-buy-exact
body='{"kind":"pair","sell":{"asset":"USDT"},"buy":{"asset":"BTC"},
  "buyAmount":"0.0002"}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region search-stream
# Each quote arrives as its own event; `complete` carries the whole set.
body='{"kind":"pair","sell":{"asset":"USDC"},"buy":{"asset":"USDT"},
  "sellAmount":"10"}'
tetrafi POST /api/v1/quotes "$body" -N -H 'Accept: text/event-stream'
# endregion
pace

# region search-firm-only
body='{"kind":"pair","sell":{"asset":"USDC"},"buy":{"asset":"USDT"},
  "sellAmount":"10","types":["firm"]}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region search-single-chain
body='{"kind":"pair","sell":{"asset":"USDC","network":"eip155:1"},
  "buy":{"asset":"USDT","network":"eip155:1"},"sellAmount":"10",
  "filters":{"locations":["singleChain"]}}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region search-cross-chain
body='{"kind":"pair","sell":{"asset":"USDC","network":"eip155:1"},
  "buy":{"asset":"USDC","network":"eip155:8453"},"sellAmount":"40",
  "filters":{"locations":["crossChain"]}}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region search-off-chain
body='{"kind":"pair","sell":{"asset":"USD"},"buy":{"asset":"BTC"},
  "sellAmount":"60000","filters":{"locations":["offChain"]}}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region venues-list
tetrafi GET '/api/v1/venues?limit=100'
# endregion

# region search-modalities
body='{"kind":"pair","sell":{"asset":"USDC","network":"eip155:1"},
  "buy":{"asset":"USDT","network":"eip155:1"},"sellAmount":"15",
  "filters":{"locations":["singleChain"],"modalities":["amm"]}}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region search-venue-include
body='{"kind":"pair","sell":{"asset":"USDC"},"buy":{"asset":"USDT"},
  "sellAmount":"10","filters":{"venues":{"include":["kraken-orderbook"]}}}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region search-venue-exclude
body='{"kind":"pair","sell":{"asset":"USDC"},"buy":{"asset":"USDT"},
  "sellAmount":"20","filters":{"venues":{"exclude":["selini-rfq"]}}}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region search-native-only
# Each quote's sell.variant and buy.variant name the form it trades;
# ETH on the buy side stays ETH, never WETH.
body='{"kind":"pair","sell":{"asset":"USDC"},"buy":{"asset":"ETH"},
  "sellAmount":"10","filters":{"variants":{"buy":"nativeOnly"}}}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region search-sort-fastest
body='{"kind":"pair","sell":{"asset":"USDC"},"buy":{"asset":"ETH"},
  "sellAmount":"10","sort":"fastest"}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region search-price-protection
# Buy exactly 20 USDT: maxPay is each market quote's estimate plus 0.5%.
# On a sellAmount request, the same field sets minReceive.
body='{"kind":"pair","sell":{"asset":"ETH"},"buy":{"asset":"USDT"},
  "buyAmount":"20","slippageBps":50}'
tetrafi POST /api/v1/quotes "$body"
# endregion
pace

# region quote-subscribe
# A window ends after 60 seconds with subscriptionEnded: subscribe again.
body='{"kind":"pair","sell":{"asset":"USDC"},"buy":{"asset":"USDT"},
  "sellAmount":"10","subscribe":"PT60S"}'
for window in 1 2 3; do
  tetrafi POST /api/v1/quotes "$body" -N -H 'Accept: text/event-stream'
done
# endregion
pace

# region requote-again
# The same venue, pair and amount: a new quote whose requoteOf names yours.
tetrafi POST /api/v1/quotes '{"kind":"requote","requote":"'$TETRAFI_QUOTE_ID'"}'
# endregion
pace

# region requote-protection
# A market quote requoted at 50 basis points: minReceive 0.5% below the
# estimate, rounded up.
body='{"kind":"requote","requote":"'$TETRAFI_QUOTE_ID'","slippageBps":50}'
tetrafi POST /api/v1/quotes "$body"
# endregion

# region requote-expired
# Ordering a market quote after its orderableUntil is refused; nothing is
# sent. Requote the same id instead (above).
body='{"kind":"market","marketQuoteId":"'$TETRAFI_QUOTE_ID'","slippageBps":50}'
key=$(openssl rand -hex 16)
tetrafi POST /api/v1/orders "$body" -H "Idempotency-Key: $key"
# endregion
