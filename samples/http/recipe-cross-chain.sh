#!/usr/bin/env bash
# Recipe: move USDC from one chain to another with an API key. Find USDC's chains, quote a
# cross-chain move, order a quote TetraFi executes from your organisation wallet, and follow
# it until it ends.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL        https://api.tetrafi.io in production
#   TETRAFI_API_KEY         your API key
#   TETRAFI_SIGNING_SECRET  the key's signing secret, when request signing is on (venue trading needs it)
# Optional:
#   TETRAFI_ASSET           the asset to move (default USDC)
#   TETRAFI_FROM_CHAIN      CAIP-2 chain you sell on (default: the first cross-chain route GET /pairs lists)
#   TETRAFI_TO_CHAIN        CAIP-2 chain you buy on (default: that route's buy network)
#   TETRAFI_AMOUNT          the amount you sell (default 10: bridges have a minimum, a few USDC on test networks)
#   TETRAFI_SLIPPAGE_BPS    how far below a market quote's estimate you accept, in basis points (default 50)
#   TETRAFI_PLACE_ORDER=1   places the order (yes also works); without it the script stops before ordering
#
# Progress goes to stderr; the last line printed is one JSON summary. A search with no quote you
# can order is an answer, not an error: the summary says why. Any other API error prints its
# error body and exits 1.
set -euo pipefail

: "${TETRAFI_BASE_URL:?Set TETRAFI_BASE_URL}"
: "${TETRAFI_API_KEY:?Set TETRAFI_API_KEY}"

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

# quote BODY: POST /api/v1/quotes. You may send one live quote request every 3 seconds;
# on 429 RATE_LIMITED it waits details.retryAfter (an ISO 8601 duration) and sends once more.
quote() {
  local answer wait
  if answer=$(tetrafi POST /api/v1/quotes "$1" 2>/dev/null); then printf '%s\n' "$answer"; return 0; fi
  if [[ $(jq -r '.error // empty' <<<"$answer" 2>/dev/null) != RATE_LIMITED ]]; then
    printf '%s\n' "$answer" >&2
    return 1
  fi
  wait=$(jq -r '.details.retryAfter // "PT3S" | ltrimstr("PT") | rtrimstr("S") | tonumber | ceil' <<<"$answer")
  sleep "$wait"
  tetrafi POST /api/v1/quotes "$1"
}

asset=${TETRAFI_ASSET:-USDC}
amount=${TETRAFI_AMOUNT:-10}

# region recipe-cross-chain-chains
# The chains come from GET /pairs: each cross-chain route of the asset to
# itself names the network it sells on (sellNetwork) and buys on (buyNetwork).
pairs=$(tetrafi GET "/api/v1/pairs?sellAsset=$asset&buyAsset=$asset")
routes=$(jq -c '[.items[].routes[]? | select(.location == "crossChain")
  | select(.sellNetwork and .buyNetwork)
  | {venue: .venue.id, from: .sellNetwork, to: .buyNetwork}]
  | unique' <<<"$pairs")
echo "{\"asset\":\"$asset\",\"routes\":$routes}" >&2
want_from=${TETRAFI_FROM_CHAIN:-} want_to=${TETRAFI_TO_CHAIN:-}
route=$(jq -c --arg f "$want_from" --arg t "$want_to" 'first(.[]
  | select(($f == "" or .from == $f) and ($t == "" or .to == $t)))
  // empty' <<<"$routes")
if [[ -z $route ]]; then
  # No route between these chains: hint says what to connect; a source
  # still being read (unreachable, notReadYet) may list one shortly.
  jq -c --arg a "$asset" --arg f "$want_from" --arg t "$want_to" \
    '{error: "NO_CROSS_CHAIN_ROUTE", asset: $a, from: $f, to: $t,
      unreachable: (.unreachable // []), hint}' <<<"$pairs" >&2
  exit 1
fi
from_chain=$(jq -r '.from' <<<"$route")
to_chain=$(jq -r '.to' <<<"$route")
# endregion

# region recipe-cross-chain-quote
# The same asset on both sides, each side pinned to its chain, and only cross-chain quotes kept.
request=$(jq -nc --arg asset "$asset" --arg amount "$amount" --arg from "$from_chain" --arg to "$to_chain" '{
  kind: "pair",
  sell: {asset: $asset, network: $from},
  buy: {asset: $asset, network: $to},
  sellAmount: $amount,
  filters: {locations: ["crossChain"]}
}')
quotes=$(quote "$request")

# Every venue asked, with its outcome. apiKeyOrganisationWalletScopeRequired or onchainWalletNotUsable
# means the key has no organisation wallet granted to it that the venue can use.
jq -c '.sources[] | select(.status != "filteredOut") | {venue: .venue.id, offer, status, reason}' <<<"$quotes" >&2

# A bridge's move is a market quote (marketQuotes, marketQuoteId): an estimate with risk "bridge"
# and minReceive, the least it delivers. next "order" with signing.mode "tetrafi": TetraFi executes
# the move from an organisation wallet, so the key can order it. signing.mode "you" is a wallet you
# sign for (recipe-own-wallet.sh). next "preflight": Advanced, not open yet.
jq -c '(.quotes + .marketQuotes)[] | {quoteId, marketQuoteId, venue: .legs[0].venue.id, next: .next.kind,
  sell: "\(.sell.amount) on \(.sell.network)", buy: "\(.buy.amount) on \(.buy.network)", minReceive,
  settles, tradingSource: (.tradingSource | {kind, financialAccountId, network}), fundingModel}' <<<"$quotes" >&2
quote=$(jq -c 'first((.quotes + .marketQuotes)[] | select(.next.kind == "order" and .signing.mode != "you")) // empty' <<<"$quotes")
# endregion

if [[ -z $quote ]]; then
  jq -c --arg f "$from_chain" --arg t "$to_chain" '{from: $f, to: $t, orderable: false,
    ownWallet: [(.quotes + .marketQuotes)[] | select(.next.kind != "order") | {venue: .legs[0].venue.id, next: .next.kind}],
    reasons: [.sources[] | select(.status == "unavailable") | {venue: .venue.id, reason}]}' <<<"$quotes"
  exit 0
fi
quote_id=$(jq -r '.quoteId // .marketQuoteId' <<<"$quote")

if [[ ${TETRAFI_PLACE_ORDER:-} != 1 && ${TETRAFI_PLACE_ORDER:-} != yes ]]; then
  jq -c --arg f "$from_chain" --arg t "$to_chain" --arg q "$quote_id" \
    '{from: $f, to: $t, orderable: true, quoteId: $q, venue: .legs[0].venue.id, ordered: false}' <<<"$quote"
  exit 0
fi

# region recipe-cross-chain-order
# A market quote needs exactly one protection: here slippageBps, TETRAFI_SLIPPAGE_BPS (default 50)
# below its estimate; the server rounds the bound to the asset's decimals, never looser. A firm
# quote is ordered as it stands.
order_body=$(jq -c --argjson bps "${TETRAFI_SLIPPAGE_BPS:-50}" 'if .quoteId then {kind: "quote", quoteId}
  else {kind: "market", marketQuoteId, slippageBps: $bps} end' <<<"$quote")
# One Idempotency-Key per order, stored before you send it: a retry with the same key and body
# returns the first answer instead of moving the funds twice.
idempotency_key=$(openssl rand -hex 16)
placed=$(tetrafi POST /api/v1/orders "$order_body" "Idempotency-Key: $idempotency_key")
# One order shape for every kind (quote, market) and mode (basic, advanced).
jq -c '{kind, mode, orderId, quoteId, marketQuoteId, status, terminal, statusUrl}' <<<"$placed" >&2
# endregion

# region recipe-cross-chain-status
# Follow the order at the statusUrl the answer gave until terminal is true, polling every 10
# seconds, or after next.retryAfter when it says to wait. Follow these common progress fields
# even for a kind this client does not know; never infer failure or resubmit from kind.
status_url=$(jq -r '.statusUrl' <<<"$placed")
for _ in $(seq 1 60); do
  state=$(tetrafi GET "$status_url")
  jq -c '{kind, mode, status, terminal, filledQuantity, next}' <<<"$state" >&2
  if jq -e '.terminal == true' <<<"$state" >/dev/null; then break; fi
  wait=$(jq -r '.next | select(.kind == "wait") | .retryAfter | capture("^PT(?<s>[0-9]+)S$").s' <<<"$state" 2>/dev/null || true)
  sleep "${wait:-10}"
done
# endregion

# region recipe-cross-chain-arrival
# Read the documented amounts and bounds, not transaction details outside the public contract.
# A missing amount is unknown, never zero. Confirm arrival in the destination wallet's app balance.
# A move TetraFi executes for you (mode basic) keeps its detail under operation.
if [[ $(jq -r '.mode' <<<"$state") == basic ]]; then
  jq -c '.operation | {executionStatus, legsSettlementStatus, bounds: (.bounds | {sell, buy}),
    dispatch: (.dispatch | if . == null then null else {inputSpent, outputReceived, venueOrderId} end)}' <<<"$state" >&2
fi
# endregion

jq -c --arg f "$from_chain" --arg t "$to_chain" --arg q "$quote_id" --arg k "$idempotency_key" \
  --argjson state "$state" --argjson p "$placed" \
  '{from: $f, to: $t, quoteId: $q, kind: $p.kind, mode: $p.mode, id: $p.orderId,
    status: $state.status, terminal: $state.terminal, idempotencyKey: $k}' <<<'{}'
