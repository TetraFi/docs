#!/usr/bin/env bash
# Recipe: trade on one connected exchange account with an API key. Scope the search to that
# account's venue, check the account holds enough, place the order, recover it by its quote
# as you would after a lost response, and read its status until it ends.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL        https://api.tetrafi.io in production
#   TETRAFI_API_KEY         your API key, with venue trading switched on
#   TETRAFI_SIGNING_SECRET  the key's signing secret (venue trading needs request signing)
# Optional:
#   TETRAFI_VENUE           the venue id of your exchange account (default: the venue of the best
#                           off-chain quote a plain search returns)
#   TETRAFI_SELL, TETRAFI_BUY, TETRAFI_AMOUNT  the pair and the amount you sell (default 5 USDC for USDT)
#   TETRAFI_SLIPPAGE_BPS    on a market quote, how far below its estimate you accept, in basis points (default 50)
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

sell=${TETRAFI_SELL:-USDC}
buy=${TETRAFI_BUY:-USDT}
amount=${TETRAFI_AMOUNT:-5}

# region recipe-exchange-venue
# Without TETRAFI_VENUE, find your exchange accounts' venues from one off-chain search: only your
# connected venue accounts answer it.
venue=${TETRAFI_VENUE:-}
if [[ -z $venue ]]; then
  found=$(quote "$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" '{
    kind: "pair", sell: {asset: $sell}, buy: {asset: $buy}, sellAmount: $amount,
    filters: {locations: ["offChain"]}}')")
  jq -c '.sources[] | select(.status != "filteredOut") | {venue: .venue.id, status, reason}' <<<"$found" >&2
  venue=$(jq -r 'first(.quotes[] | select(.legs[0].venue.integrationMode == "basic") | .legs[0].venue.id) // empty' <<<"$found")
fi
if [[ -z $venue ]]; then
  echo '{"orderable":false,"reason":"NO_VENUE_ACCOUNT_QUOTE"}'
  exit 0
fi
# endregion

# region recipe-exchange-quote
# Ask that venue only. Its quotes trade on your account there: tradingSource names it (kind venueAccount).
# A desk answers a firm quote (quotes, quoteId) when you name it; an exchange's order book answers
# a market quote (marketQuotes, marketQuoteId) with the least it fills at, minReceive.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" --arg venue "$venue" '{
  kind: "pair", sell: {asset: $sell}, buy: {asset: $buy}, sellAmount: $amount,
  filters: {venues: {include: [$venue]}}
}')
quotes=$(quote "$request")
jq -c '.sources[] | select(.status != "filteredOut") | {venue: .venue.id, offer, status, reason}' <<<"$quotes" >&2
quote=$(jq -c 'first((.quotes + .marketQuotes)[] | select(.tradingSource.kind == "venueAccount")) // empty' <<<"$quotes")
if [[ -z $quote ]]; then
  jq -c --arg v "$venue" '{venue: $v, orderable: false, sources: [.sources[] | {venue: .venue.id, offer, status, reason}]}' <<<"$quotes"
  exit 0
fi
jq -c '{quoteId, marketQuoteId, venue: .legs[0].venue.id, mode: .legs[0].venue.integrationMode,
  sell: .sell.amount, buy: .buy.amount, minReceive, next: .next.kind,
  until: (.expiresAt // .orderableUntil)}' <<<"$quote" >&2
quote_id=$(jq -r '.quoteId // .marketQuoteId' <<<"$quote")
# endregion

# region recipe-exchange-funds
# Each quote says whether the account holds enough to trade it: readiness "funded", or
# "shortfall" with the amount missing and next "fund". GET
# …/balances?accountId={venueAccountId} reads what the account holds.
jq -c '{readiness}' <<<"$quote" >&2
if [[ $(jq -r '.next.kind' <<<"$quote") != order ]]; then
  jq -c '{quoteId, marketQuoteId, orderable: false, next: .next.kind, readiness}' <<<"$quote"
  exit 0
fi
# endregion

if [[ ${TETRAFI_PLACE_ORDER:-} != 1 && ${TETRAFI_PLACE_ORDER:-} != yes ]]; then
  jq -c '{quoteId, marketQuoteId, venue: .legs[0].venue.id, orderable: true, ordered: false}' <<<"$quote"
  exit 0
fi

# region recipe-exchange-order
# A firm quote is ordered as it stands. A market quote needs one protection: here slippageBps,
# TETRAFI_SLIPPAGE_BPS (default 50) below its estimate. It fills whole within it or not at all.
order_body=$(jq -c --argjson bps "${TETRAFI_SLIPPAGE_BPS:-50}" 'if .quoteId then {kind: "quote", quoteId}
  else {kind: "market", marketQuoteId, slippageBps: $bps, timeInForce: "fok"} end' <<<"$quote")
# Store the Idempotency-Key with your record of the order before you send it.
idempotency_key=$(openssl rand -hex 16)
if placed=$(tetrafi POST /api/v1/orders "$order_body" "Idempotency-Key: $idempotency_key"); then
  jq -c '{kind, mode, quoteId, marketQuoteId, status, children: [.children[]? | {venue, venueOrderId, status}]}' <<<"$placed" >&2
elif [[ -n $(jq -r '.error // empty' <<<"$placed" 2>/dev/null) ]]; then
  # A refusal names its code, for example FUNDING_SHORTFALL, and nothing was placed.
  exit 1
fi
# endregion

# region recipe-exchange-recover
# If the order response is lost (a timeout, a dropped connection), never order again with a new
# key. Read the order by its quote: "ordered" gives its statusUrl, "notOrdered" means nothing was
# placed, "unknown" means wait and read again.
recovered=$(tetrafi GET "/api/v1/orders/by-quote/$quote_id")
jq -c '{status, orderId, statusUrl}' <<<"$recovered" >&2
if [[ $(jq -r '.status' <<<"$recovered") != ordered ]]; then
  jq -c --arg q "$quote_id" '{quoteId: $q, ordered: false, status}' <<<"$recovered"
  exit 0
fi
# endregion

# region recipe-exchange-status
# Read the trade at its statusUrl until terminal is true, polling every 10 seconds, or after
# next.retryAfter when it says to wait. outcomeUnknown is not a failure: the trade may have filled.
status_url=$(jq -r '.statusUrl' <<<"$recovered")
for _ in $(seq 1 30); do
  trade=$(tetrafi GET "$status_url")
  jq -c '{status, terminal, filledQuantity, averagePrice, next}' <<<"$trade" >&2
  if jq -e '.terminal == true' <<<"$trade" >/dev/null; then break; fi
  wait=$(jq -r '.next | select(.kind == "wait") | .retryAfter | capture("^PT(?<s>[0-9]+)S$").s' <<<"$trade" 2>/dev/null || true)
  sleep "${wait:-10}"
done
# The venue's own detail is under operation. Amounts can be null when the venue has not reported
# them. Bounds are limits, not a fill.
jq -c '.operation | {executionStatus, legsSettlementStatus, bounds: (.bounds | {sell, buy}),
  dispatch: (.dispatch | if . == null then null else {inputSpent, outputReceived, venueOrderId} end)}' <<<"$trade" >&2
# endregion

jq -c --arg q "$quote_id" --arg v "$venue" --arg k "$idempotency_key" --argjson t "$trade" \
  '{venue: $v, quoteId: $q, kind: $t.kind, mode: $t.mode, id: .orderId, status: $t.status, terminal: $t.terminal, idempotencyKey: $k}' <<<"$recovered"
