#!/usr/bin/env bash
# Search filters: one quote request for each way you can narrow or order a search.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL        https://api.tetrafi.io in production
#   TETRAFI_API_KEY         your API key
#   TETRAFI_SIGNING_SECRET  the key's signing secret, when request signing is on (venue trading needs it)
# Optional:
#   TETRAFI_SELL, TETRAFI_BUY      the pair (default USDC for ETH); both must be listed by GET /assets
#   TETRAFI_AMOUNT                 the amount you sell (default 10)
#   TETRAFI_MODALITIES             comma-separated venue types to keep (default orderBook)
#   TETRAFI_VENUE                  the venue id to keep or drop (default: the first venue that
#                                  answers a plain search)
#   TETRAFI_SLIPPAGE_BPS           slippage for market quotes' bound, in basis points (default 100)
#   TETRAFI_PROTECTION_AMOUNT      the amount you sell in the slippage search (default 1000)
#   TETRAFI_BUY_AMOUNT             the amount you buy in its buy-exact search (default 0.001)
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

# outcome NAME RESPONSE: one summary entry for a quote set. Quotes, and every venue's
# outcome counted by status. Treat a status you do not know as "other".
results='[]'
outcome() {
  local entry
  entry=$(jq -c --arg name "$1" '{
    request: $name,
    quotes: (.quotes | length),
    marketQuotes: (.marketQuotes | length),
    locations: ([.quotes[], .marketQuotes[] | .location.kind] | unique),
    sources: (.sources | length),
    outcomes: (reduce .sources[] as $s ({}; .[$s.status] += 1))
  }' <<<"$2")
  results=$(jq -c --argjson e "$entry" '. + [$e]' <<<"$results")
}

sell=${TETRAFI_SELL:-USDC}
buy=${TETRAFI_BUY:-ETH}
amount=${TETRAFI_AMOUNT:-10}
modalities=${TETRAFI_MODALITIES:-orderBook}
protection_bps=${TETRAFI_SLIPPAGE_BPS:-100}
protection_amount=${TETRAFI_PROTECTION_AMOUNT:-1000}
buy_amount=${TETRAFI_BUY_AMOUNT:-0.001}

# Discover the pair from GET /assets: every Asset your workspace can reach, each variant with
# the chains it is deployed on (CAIP-2) and the off-chain venues that hold it.
assets=$(tetrafi GET /api/v1/assets)
for asset in "$sell" "$buy"; do
  if ! jq -e --arg a "$asset" 'any(.items[]; .asset == $a)' <<<"$assets" >/dev/null; then
    jq -nc --arg a "$asset" '{error: "ASSET_NOT_LISTED", asset: $a}' >&2
    exit 1
  fi
done

# A plain search first. The venues that answer it give the venue id the venue filters use:
# venue ids come from sources[].venue.id (or GET /api/v1/prices rows), never from a fixed list.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  sellAmount: $amount
}')
plain=$(quote_request "$request")
outcome plain "$plain"
venue=${TETRAFI_VENUE:-$(jq -r '[.sources[] | select(.status == "answered") | .venue.id][0] // empty' <<<"$plain")}
if [[ -z $venue ]]; then
  jq -nc '{error: "NO_VENUE_ANSWERED"}' >&2
  exit 1
fi

# region search-modalities
# Keep only venues of the types you list: amm, solver, bridge, rfq, orderBook or fiat.
# Every venue of another type is listed in sources as filteredOut and is not asked.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" --arg types "$modalities" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  sellAmount: $amount,
  filters: {modalities: ($types | split(","))}
}')
by_type=$(quote_request "$request")
jq -c '[(.quotes + .marketQuotes)[] | {venue: .legs[0].venue.id, modality: .legs[0].venue.modality, buy: .buy.amount}]' <<<"$by_type" >&2
jq -c '[.sources[] | select(.status == "filteredOut") | {venue: .venue.id, modality: .venue.modality}]' <<<"$by_type" >&2
# endregion
outcome modalities "$by_type"

# region search-venue-include
# Ask only the venues you name. Every other venue is listed in sources as filteredOut.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" --arg venue "$venue" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  sellAmount: $amount,
  filters: {venues: {include: [$venue]}}
}')
only=$(quote_request "$request")
jq -c '[.quotes[] | {venue: .legs[0].venue.id, quoteId, buy: .buy.amount}]
  + [.marketQuotes[] | {venue: .legs[0].venue.id, marketQuoteId, buy: .buy.amount}]' <<<"$only" >&2
jq -c '[.sources[] | select(.status != "filteredOut") | {venue: .venue.id, status}]' <<<"$only" >&2
# endregion
outcome venueInclude "$only"

# region search-venue-exclude
# Ask every venue except the ones you name. The excluded venue is listed as filteredOut.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" --arg venue "$venue" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  sellAmount: $amount,
  filters: {venues: {exclude: [$venue]}}
}')
without=$(quote_request "$request")
jq -c '[(.quotes + .marketQuotes)[] | {venue: .legs[0].venue.id, buy: .buy.amount}]' <<<"$without" >&2
jq -c --arg v "$venue" '.sources[] | select(.venue.id == $v)' <<<"$without" >&2
# endregion
outcome venueExclude "$without"

# region search-native-only
# Keep only the native variant of each side: no bridged, wrapped, omnichain or test
# representation. GET /assets lists each Asset's variants and their kind.
jq -c --arg p "$sell" --arg r "$buy" '[.items[] | select(.asset == $p or .asset == $r)
  | {asset: .asset, variants: [.variants[] | {name, kind}]}]' <<<"$assets" >&2
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  sellAmount: $amount,
  filters: {variants: {sell: "nativeOnly", buy: "nativeOnly"}}
}')
native=$(quote_request "$request")
jq -c '[(.quotes + .marketQuotes)[] | {venue: .legs[0].venue.id, sell: .sell.variant, buy: .buy.variant}]' <<<"$native" >&2
jq -c '[.sources[] | select(.status != "answered") | {venue: .venue.id, status, reason}]' <<<"$native" >&2
# endregion
outcome nativeOnly "$native"

# region search-firm-only
# Ask for firm quotes only: each venue holds its price until expiresAt. Venues that sell only
# market quotes (order books, AMMs, bridges) are not asked and read typeNotRequested in sources.
# A desk that quotes firm only when named reads priceOnRequest: name it to get its firm quote.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  sellAmount: $amount,
  types: ["firm"]
}')
firm_only=$(quote_request "$request")
jq -c '[.quotes[] | {venue: .legs[0].venue.id, quoteId, lastLook, expiresAt}]' <<<"$firm_only" >&2
jq -c '[.sources[] | select(.reason == "typeNotRequested" or .status == "priceOnRequest")
  | {venue: .venue.id, offer, status, reason}]' <<<"$firm_only" >&2
# endregion
outcome firmOnly "$firm_only"
if ! jq -e '.marketQuotes | length == 0' <<<"$firm_only" >/dev/null; then
  echo '{"error":"FIRM_ONLY_RETURNED_A_MARKET_QUOTE"}' >&2
  exit 1
fi

# The filter's earlier name is refused by name, never ignored.
old_name=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" '{
  kind: "pair",
  sell: {asset: $sell}, buy: {asset: $buy}, sellAmount: $amount, filters: {firmOnly: true}}')
for _ in 1 2; do
  if old_refusal=$(tetrafi POST /api/v1/quotes "$old_name" 2>/dev/null); then
    echo '{"error":"OLD_FILTER_NAME_ACCEPTED"}' >&2
    exit 1
  fi
  wait=$(jq -r 'select(.error == "RATE_LIMITED") | .details.retryAfter
    | capture("^PT(?<s>[0-9]+)S$").s' <<<"$old_refusal" 2>/dev/null || true)
  [[ -z $wait ]] && break
  sleep "$wait"
done
if [[ $(jq -r '.error' <<<"$old_refusal") != INVALID_REQUEST ]]; then
  echo '{"error":"OLD_FILTER_NAME_NOT_REFUSED"}' >&2
  exit 1
fi
jq -c '{oldName: "filters.firmOnly", error, details}' <<<"$old_refusal" >&2

# region search-sort-fastest
# Order quotes by how soon the trade settles, fastest first, instead of by net received.
# Each array is ranked on its own. settles.kind says how: read an unknown kind as unstated.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  sellAmount: $amount,
  sort: "fastest"
}')
by_fastest=$(quote_request "$request")
jq -c '[(.quotes + .marketQuotes)[] | {venue: .legs[0].venue.id, settles, netReceived}]' <<<"$by_fastest" >&2
# endregion
outcome sortFastest "$by_fastest"

# region search-price-protection
# Set the slippage each market quote's bound is taken at: minReceive on a sell-exact request,
# maxPay on a buy-exact one. Without slippageBps, the workspace's default slippage applies.
# Firm quotes carry no bound: they fill at their exact price or not at all.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$protection_amount" \
  --argjson bps "$protection_bps" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  sellAmount: $amount,
  types: ["market"],
  slippageBps: $bps
}')
protected=$(quote_request "$request")
jq -c '[.marketQuotes[] | {venue: .legs[0].venue.id, estimate: .buy.amount, minReceive, slippageBps, risk}]' <<<"$protected" >&2
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$buy_amount" \
  --argjson bps "$protection_bps" '{
  kind: "pair",
  sell: {asset: $sell},
  buy: {asset: $buy},
  buyAmount: $amount,
  types: ["market"],
  slippageBps: $bps
}')
protected_exact=$(quote_request "$request")
jq -c '[.marketQuotes[] | {venue: .legs[0].venue.id, estimate: .sell.amount, maxPay, slippageBps}]' <<<"$protected_exact" >&2
# endregion
outcome slippage "$protected"
outcome slippageBuyExact "$protected_exact"

# Extra detail for the summary: which venue the venue filters named, how it read, and what
# each filter left behind.
jq -nc --arg sell "$sell" --arg buy "$buy" --arg venue "$venue" \
  --argjson assets "$(jq '.items | length' <<<"$assets")" --argjson results "$results" \
  --argjson include "$(jq -c '[.quotes[], .marketQuotes[] | .legs[0].venue.id] | unique' <<<"$only")" \
  --argjson excluded "$(jq -c --arg v "$venue" '[.sources[] | select(.venue.id == $v) | .status]' <<<"$without")" \
  --argjson variants "$(jq -c '[(.quotes + .marketQuotes)[] | [.sell.variant.kind, .buy.variant.kind]] | unique' <<<"$native")" \
  --argjson variantReasons "$(jq -c '[.sources[] | select(.status != "answered") | .reason] | unique' <<<"$native")" \
  --argjson settlesOrder "$(jq -c '[.marketQuotes[] | .settles]' <<<"$by_fastest")" \
  --argjson minReceive "$(jq -c '[.marketQuotes[] | {buy: .buy.amount, minReceive}]' <<<"$protected")" \
  --argjson maxPay "$(jq -c '[.marketQuotes[] | {sell: .sell.amount, maxPay}]' <<<"$protected_exact")" \
  --argjson bps "$protection_bps" \
  '{pair: {sell: $sell, buy: $buy}, assetsListed: $assets, venue: $venue,
    detail: {includeQuotedBy: $include, excludedVenueStatus: $excluded, nativeOnlyVariants: $variants,
      nativeOnlyReasons: $variantReasons, settlesOrder: $settlesOrder, slippageBps: $bps,
      minReceive: $minReceive, maxPay: $maxPay},
    requests: $results}'
