#!/usr/bin/env bash
# Search basics: one quote request for each way you can shape a search, plus the free price read.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL        https://api.tetrafi.io in production
#   TETRAFI_API_KEY         your API key
#   TETRAFI_SIGNING_SECRET  the key's signing secret, when request signing is on (venue trading needs it)
# Optional:
#   TETRAFI_SELL, TETRAFI_BUY      the pair (default USDC for ETH); both must be listed by GET /assets
#   TETRAFI_AMOUNT                 the amount you sell (default 10)
#   TETRAFI_BUY_AMOUNT             the amount you buy, for the buy-exact search (default 0.001)
#   TETRAFI_CROSS_AMOUNT           the amount you move between chains (default 1)
#   TETRAFI_FROM_CHAIN, TETRAFI_TO_CHAIN  CAIP-2 chains for the cross-chain search (default: the
#                                  first two chains GET /assets lists for the sell asset)
#
# Every search asks for quotes only: nothing is ordered. The last line printed is one JSON
# summary of every request. An API error prints its error body and exits 1.
set -euo pipefail

: "${TETRAFI_BASE_URL:?Set TETRAFI_BASE_URL}"
: "${TETRAFI_API_KEY:?Set TETRAFI_API_KEY}"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# tetrafi METHOD PATH [BODY] [HEADER]
# Sends one request and prints the response body. On an error status it also prints
# the body to stderr and returns 1. With TETRAFI_SIGNING_SECRET set, it signs the request.
tetrafi() {
  local method=$1 path=$2 body=${3:-} extra=${4:-}
  local headers=(
    -H "X-API-Key: $TETRAFI_API_KEY"
    -H "Accept: application/json"
  )
  if [[ -n $body ]]; then headers+=(-H "Content-Type: application/json"); fi
  if [[ -n $extra ]]; then headers+=(-H "$extra"); fi
  if [[ -n ${TETRAFI_SIGNING_SECRET:-} ]]; then
    local timestamp digest signature canonical
    timestamp=$(date +%s)
    digest=$(printf '%s' "$body" | openssl dgst -sha256 -r | cut -d' ' -f1)
    canonical=$timestamp
    case $method in POST | PUT | PATCH | DELETE)
      # A write carries a fresh X-Nonce (base64url, accepted once) as the second signed line.
      local nonce
      nonce=$(openssl rand -base64 18 | tr '+/' '-_' | tr -d '=')
      canonical+=$'\n'$nonce
      headers+=(-H "X-Nonce: $nonce") ;;
    esac
    signature=$(printf '%s\n%s\n%s\n%s' "$canonical" "$method" "$path" "$digest" \
      | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$TETRAFI_SIGNING_SECRET" -r | cut -d' ' -f1)
    headers+=(-H "X-Timestamp: $timestamp" -H "X-Signature: $signature")
  fi
  local response status
  response=$(curl -sS -X "$method" "$TETRAFI_BASE_URL$path" "${headers[@]}" \
    ${body:+--data "$body"} -w $'\n%{http_code}')
  status=${response##*$'\n'}
  response=${response%$'\n'*}
  printf '%s\n' "$response"
  if (( status >= 400 )); then
    printf '%s\n' "$response" >&2
    return 1
  fi
}

# quote_request BODY
# POST /api/v1/quotes through tetrafi. You may send one live quote request every 3 seconds;
# a faster one answers 429 RATE_LIMITED with a Retry-After header, and the same wait in
# details.retryAfter (for example PT1S). This waits that long and tries once more.
quote_request() {
  local response wait
  if response=$(tetrafi POST /api/v1/quotes "$1" 2>/dev/null); then
    printf '%s\n' "$response"
    return 0
  fi
  wait=$(jq -r 'select(.error == "RATE_LIMITED") | .details.retryAfter
    | capture("^PT(?<s>[0-9]+)S$").s' <<<"$response" 2>/dev/null || true)
  if [[ -z $wait ]]; then
    printf '%s\n' "$response" >&2
    return 1
  fi
  sleep "$wait"
  tetrafi POST /api/v1/quotes "$1"
}

# stream_request BODY
# POST /api/v1/quotes with Accept: text/event-stream, printing the events as they arrive.
# The response headers land in $tmp/stream-headers so the caller can check the status.
stream_request() {
  local body=$1 headers=(
    -H "X-API-Key: $TETRAFI_API_KEY"
    -H "Accept: text/event-stream"
    -H "Content-Type: application/json"
  )
  if [[ -n ${TETRAFI_SIGNING_SECRET:-} ]]; then
    local timestamp digest signature nonce
    timestamp=$(date +%s)
    nonce=$(openssl rand -base64 18 | tr '+/' '-_' | tr -d '=')
    digest=$(printf '%s' "$body" | openssl dgst -sha256 -r | cut -d' ' -f1)
    signature=$(printf '%s\n%s\n%s\n%s\n%s' "$timestamp" "$nonce" POST /api/v1/quotes "$digest" \
      | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$TETRAFI_SIGNING_SECRET" -r | cut -d' ' -f1)
    headers+=(-H "X-Timestamp: $timestamp" -H "X-Nonce: $nonce" -H "X-Signature: $signature")
  fi
  curl -sS -N -X POST "$TETRAFI_BASE_URL/api/v1/quotes" "${headers[@]}" \
    -D "$tmp/stream-headers" --data "$body"
}

# outcome NAME RESPONSE: one summary entry for a quote set. Quotes, and every venue's
# outcome counted by status. Treat a status you do not know as "other".
results='[]'
outcome() {
  local entry
  entry=$(jq -c --arg name "$1" '{
    request: $name,
    quotes: (.quotes | length),
    marketQuotes: (.marketQuotes | length),
    locations: ([(.quotes + .marketQuotes)[].location.kind] | unique),
    sources: (.sources | length),
    outcomes: (reduce .sources[] as $s ({}; .[$s.status] += 1))
  }' <<<"$2")
  results=$(jq -c --argjson e "$entry" '. + [$e]' <<<"$results")
}

sell=${TETRAFI_SELL:-USDC}
buy=${TETRAFI_BUY:-ETH}
amount=${TETRAFI_AMOUNT:-10}
buy_amount=${TETRAFI_BUY_AMOUNT:-0.001}
cross_amount=${TETRAFI_CROSS_AMOUNT:-1}

# Discover the pair from GET /assets: every Asset your workspace can reach, each variant with
# the chains it is deployed on (CAIP-2) and the off-chain venues that hold it.
assets=$(tetrafi GET /api/v1/assets)
for asset in "$sell" "$buy"; do
  if ! jq -e --arg a "$asset" 'any(.items[]; .asset == $a)' <<<"$assets" >/dev/null; then
    jq -nc --arg a "$asset" '{error: "ASSET_NOT_LISTED", asset: $a}' >&2
    exit 1
  fi
done
chains_of() { jq -c --arg a "$1" '[.items[] | select(.asset == $a) | .variants[].deployments[].network] | unique' <<<"$assets"; }
sell_chains=$(chains_of "$sell")
shared_chains=$(jq -c --argjson r "$(chains_of "$buy")" 'map(select(. as $c | $r | index($c)))' <<<"$sell_chains")

# region search-sell-exact
# Sell exactly `amount` of the sell asset. Each quote states what you would
# buy: a firm quote holds it until expiresAt; a market quote estimates it,
# never delivering less than minReceive.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  sellAmount: $amount
}')
sell_exact=$(quote_request "$request")
jq -c '.quotes[] | {quoteId, venue: .legs[0].venue.id, location: .location.kind,
  sell: .sell.amount, buy: .buy.amount, expiresAt}' <<<"$sell_exact" >&2
jq -c '.marketQuotes[] | {marketQuoteId, venue: .legs[0].venue.id,
  location: .location.kind, sell: .sell.amount, estimate: .buy.amount,
  minReceive, orderableUntil}' <<<"$sell_exact" >&2
# endregion
outcome sellExact "$sell_exact"

# region search-buy-exact
# Buy exactly `buy_amount` of the buy asset. Each quote states what you would sell.
# A venue that only prices the amount you sell is listed in sources as unsupported.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$buy_amount" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  buyAmount: $amount
}')
buy_exact=$(quote_request "$request")
jq -c '(.quotes + .marketQuotes)[] | {venue: .legs[0].venue.id, sell: .sell.amount, buy: .buy.amount, maxPay}' <<<"$buy_exact" >&2
jq -c '[.sources[] | select(.status == "unsupported") | {venue: .venue.id, reason}]' <<<"$buy_exact" >&2
# endregion
outcome buyExact "$buy_exact"

# region search-single-chain
# Pin both sides to one chain and keep only quotes that execute on it.
# The chain comes from discovery: one both assets are deployed on, preferring one a venue just quoted.
chain=$(jq -r '[(.quotes + .marketQuotes)[] | select(.location.kind == "singleChain") | .sell.network][0] // empty' <<<"$sell_exact")
if [[ -z $chain ]]; then chain=$(jq -r '.[0] // empty' <<<"$shared_chains"); fi
if [[ -z $chain ]]; then
  jq -nc --arg p "$sell" --arg r "$buy" '{error: "NO_SHARED_CHAIN", sell: $p, buy: $r}' >&2
  exit 1
fi
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" --arg chain "$chain" '{
  kind: "pair",
  sell: {asset: $sell, network: $chain},
  buy: {asset: $buy, network: $chain},
  sellAmount: $amount,
  filters: {locations: ["singleChain"]}
}')
single_chain=$(quote_request "$request")
jq -c '{chain: $c, quotes: [(.quotes + .marketQuotes)[] | {venue: .legs[0].venue.id, buy: .buy.amount}]}' \
  --arg c "$chain" <<<"$single_chain" >&2
# endregion
outcome singleChain "$single_chain"

# region search-cross-chain
# Move the sell asset from one chain to another. The same asset on both sides needs a chain pin,
# or the request is refused with SAME_ASSET_NEEDS_NETWORK.
from_chain=${TETRAFI_FROM_CHAIN:-$(jq -r '.[0] // empty' <<<"$sell_chains")}
to_chain=${TETRAFI_TO_CHAIN:-$(jq -r '.[1] // empty' <<<"$sell_chains")}
if [[ -z $to_chain ]]; then
  jq -nc --arg a "$sell" '{error: "ONE_CHAIN_ONLY", asset: $a}' >&2
  exit 1
fi
request=$(jq -nc --arg asset "$sell" --arg amount "$cross_amount" --arg from "$from_chain" --arg to "$to_chain" '{
  kind: "pair",
  sell: {asset: $asset, network: $from},
  buy: {asset: $asset, network: $to},
  sellAmount: $amount,
  filters: {locations: ["crossChain"]}
}')
cross_chain=$(quote_request "$request")
jq -c '{from: $f, to: $t, quotes: [(.quotes + .marketQuotes)[] | {venue: .legs[0].venue.id, buy: .buy.amount, settles}]}' \
  --arg f "$from_chain" --arg t "$to_chain" <<<"$cross_chain" >&2
# endregion
outcome crossChain "$cross_chain"

# region search-off-chain
# Keep only quotes that execute on a venue account (an exchange or desk). No chain pins:
# a pinned chain with only offChain allowed is refused with NETWORK_PIN_NEEDS_ONCHAIN_ASSET.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  sellAmount: $amount,
  filters: {locations: ["offChain"]}
}')
off_chain=$(quote_request "$request")
jq -c '[.quotes[] | {venue: .legs[0].venue.id, quoteId, buy: .buy.amount}]
  + [.marketQuotes[] | {venue: .legs[0].venue.id, marketQuoteId, buy: .buy.amount}]' <<<"$off_chain" >&2
jq -c '[.sources[] | select(.status == "filteredOut") | .venue.id]' <<<"$off_chain" >&2
# endregion
outcome offChain "$off_chain"

# region search-stream
# The same request as a stream: each quote and each venue's outcome arrives as its own event,
# then `complete` carries the whole set. One live quote request every 3 seconds, so wait first.
sleep 3
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  sellAmount: $amount
}')
event="" complete="" quote_events=0 source_events=0 other=""
while IFS= read -r line; do
  line=${line%$'\r'}
  case $line in
    "event: "*) event=${line#event: } ;;
    "data: "*)
      data=${line#data: }
      case $event in
        quote|marketQuote) quote_events=$((quote_events + 1)) ;; # one firm or market quote, as it lands
        source) source_events=$((source_events + 1)) ;; # one venue's outcome
        complete) complete=$data ;;                     # the full quote set, as the JSON reply
        error) printf '%s\n' "$data" >&2; exit 1 ;;
      esac ;;
    ""|":"*|"id: "*) ;;                                 # event separators, keepalives, event ids
    *) other+=$line ;;                                  # not an event: an error body
  esac
done < <(stream_request "$request")
if [[ -z $complete ]]; then
  if [[ -z $other ]]; then other='{"error":"STREAM_ENDED_WITHOUT_COMPLETE"}'; fi
  printf '%s\n' "$other" >&2
  exit 1
fi
echo "stream: $quote_events quote events, $source_events source events, then complete" >&2
# endregion
outcome stream "$complete"
results=$(jq -c --argjson q "$quote_events" --argjson s "$source_events" \
  '.[-1] += {quoteEvents: $q, sourceEvents: $s}' <<<"$results")

# region search-prices
# The market's books from memory: no venue is asked, so it costs no quote request.
# One source per venue account or public book, each with its bids and asks. A price is not an order: to trade, ask POST /quotes.
path="/api/v1/prices?base=$sell&quote=$buy"
prices=$(tetrafi GET "$path")
jq -c '{referenceMid: .referenceMid.price, sources: [.sources[] | {source: .sourceId, kind, firmness, sizeMeaning,
  status, bestBid: .bids[0].price, bestAsk: .asks[0].price}]}' <<<"$prices" >&2
# endregion
prices_summary=$(jq -c '{request: "prices", sources: (.sources | length),
  referenceMid: (.referenceMid != null), statuses: (reduce .sources[] as $s ({}; .[$s.status] += 1))}' <<<"$prices")

jq -nc --arg sell "$sell" --arg buy "$buy" --argjson assets "$(jq '.items | length' <<<"$assets")" \
  --argjson results "$results" --argjson prices "$prices_summary" \
  '{pair: {sell: $sell, buy: $buy}, assetsListed: $assets, requests: ($results + [$prices])}'
