#!/usr/bin/env bash
# Save request-helper.sh in the same folder as this script.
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
#   TETRAFI_SELL, TETRAFI_BUY, TETRAFI_AMOUNT  the pair and the amount you sell (default 10 USDC for
#                           USDT; Binance refuses an order worth less than 5)
#   TETRAFI_SLIPPAGE_BPS    on a market quote, how far below its estimate you accept, in basis points (default 50)
#   TETRAFI_NETWORK_CLASS   restrict every leg to testnet or mainnet (default: either)
#   TETRAFI_PLACE_ORDER=1   places the order (yes also works); without it the script stops before ordering
#
# Progress goes to stderr; the last line printed is one JSON summary. No orderable quote or
# no confirmed fill exits non-zero. An unknown outcome may have filled: reconcile it, don't resubmit.
set -euo pipefail

helper="$(dirname "$0")/request-helper.sh"
if [[ ! -f $helper || ! -r $helper ]]; then
  echo 'Save request-helper.sh beside this script: https://github.com/TetraFi/docs/blob/main/samples/http/request-helper.sh' >&2
  exit 1
fi
source "$helper"

: "${TETRAFI_BASE_URL:?Set TETRAFI_BASE_URL}"
: "${TETRAFI_API_KEY:?Set TETRAFI_API_KEY}"

# tetrafi METHOD PATH [BODY] [HEADER]
# Sends one request and prints the response body. On an error status it also prints
# the body to stderr and returns 1. With TETRAFI_SIGNING_SECRET set, it signs the request.
tetrafi() { tetrafi_checked "$@"; }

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
amount=${TETRAFI_AMOUNT:-10}

# region recipe-exchange-venue
# Without TETRAFI_VENUE, find your exchange accounts' venues from one off-chain search: only your
# connected venue accounts answer it.
venue=${TETRAFI_VENUE:-}
network=${TETRAFI_NETWORK_CLASS:-}
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" --arg n "$network" '{
  kind: "pair", sell: {asset: $sell}, buy: {asset: $buy}, sellAmount: $amount,
  filters: {locations: ["offChain"]}}
  | if $n != "" then .filters.networkClass = $n else . end')
if [[ -z $venue ]]; then
  found=$(quote "$request")
  jq -c '.sources[] | select(.status != "filteredOut") | {venue: .venue.id, status, reason}' <<<"$found" >&2
  venue=$(jq -r 'first((.quotes + .marketQuotes)[] | select(.legs[0].venue.integrationMode == "basic")
    | .legs[0].venue.id) // empty' <<<"$found")
fi
if [[ -z $venue ]]; then
  echo '{"orderable":false,"reason":"NO_VENUE_ACCOUNT_QUOTE"}'
  exit 1
fi
# endregion

# region recipe-exchange-quote
# Ask that venue only. Its quotes trade on your account there: tradingSource names it (kind venueAccount).
# A desk answers a firm quote (quotes, quoteId) when you name it; an exchange's order book answers
# a market quote (marketQuotes, marketQuoteId) with the least it fills at, minReceive.
request=$(jq -c --arg venue "$venue" '.filters.venues = {include: [$venue]}' <<<"$request")
quotes=$(quote "$request")
jq -c '.sources[] | select(.status != "filteredOut") | {venue: .venue.id, offer, status, reason}' <<<"$quotes" >&2
quote=$(jq -c --arg v "$venue" --arg n "$network" 'first((.quotes + .marketQuotes)[]
  | select(.tradingSource.kind == "venueAccount" and (.legs | length > 0)
    and all(.legs[]; .venue.id == $v and ($n == "" or .venue.networkClass == $n)))) // empty' <<<"$quotes")
if [[ -z $quote ]]; then
  jq -c --arg v "$venue" '{venue: $v, orderable: false, sources: [.sources[] | {venue: .venue.id, offer, status, reason}]}' <<<"$quotes"
  exit 1
fi
jq -c '{quoteId, marketQuoteId, venue: .legs[0].venue.id, mode: .legs[0].venue.integrationMode,
  sell: .sell.amount, buy: .buy.amount, minReceive, next: .next.kind,
  until: (.expiresAt // .orderableUntil)}' <<<"$quote" >&2
quote_id=$(jq -er '(.quoteId // .marketQuoteId) | select(type == "string" and length > 0)' <<<"$quote")
# endregion

# region recipe-exchange-funds
# Each quote says whether the account holds enough to trade it: readiness "funded", or
# "shortfall" with the amount missing and next "fund". GET
# …/balances?accountId={venueAccountId} reads what the account holds.
jq -c '{readiness}' <<<"$quote" >&2
if [[ $(jq -r '.next.kind' <<<"$quote") != order ]]; then
  jq -c '{quoteId, marketQuoteId, orderable: false, next: .next.kind, readiness}' <<<"$quote"
  exit 1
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
  jq -c '{kind, mode, orderId, quoteId, marketQuoteId, status, parts: [.parts[]? | {venue: .venue.id, status}]}' <<<"$placed" >&2
  placed_id=$(jq -er '.orderId' <<<"$placed")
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
  jq -c --arg q "$quote_id" '{quoteId: $q, status}' <<<"$recovered"
  exit 1
fi
# endregion

# region recipe-exchange-status
# Read the trade at its statusUrl until terminal is true, polling every 10 seconds, or after
# next.retryAfter when it says to wait. outcomeUnknown is not a failure: the trade may have filled.
status_url=$(jq -er '.statusUrl | select(type == "string" and length > 0)' <<<"$recovered")
for _ in $(seq 1 30); do
  trade=$(tetrafi GET "$status_url")
  jq -c '{status, terminal, filledQuantity, averagePrice, next}' <<<"$trade" >&2
  if jq -e '.terminal == true' <<<"$trade" >/dev/null; then break; fi
  wait=$(jq -r '.next | select(.kind == "wait") | .retryAfter | capture("^PT(?<s>[0-9]+)S$").s' <<<"$trade" 2>/dev/null || true)
  sleep "${wait:-10}"
done
# What the venue did is under parts: one row for each account, with each order the venue was sent.
jq -c '{filledQuoteAmount, parts: [.parts[]? | {status, fees: [.fees[]? | {amount, asset, takenFrom}],
  venueOrderIds: [.detail.venueOrders[]?.venueOrderId]}]}' <<<"$trade" >&2
# endregion

jq -c --arg q "$quote_id" --arg v "$venue" --arg k "$idempotency_key" --argjson t "$trade" \
  '{venue: $v, quoteId: $q, kind: $t.kind, mode: $t.mode, orderId, status: $t.status, terminal: $t.terminal, idempotencyKey: $k}' <<<"$recovered"
jq -e --argjson recovered "$recovered" '(.orderId | type == "string" and length > 0)
  and .orderId == $recovered.orderId and .terminal == true and .status == "filled"' <<<"$trade" >/dev/null
if [[ -n ${placed_id:-} ]]; then
  jq -e --arg id "$placed_id" '.orderId == $id' <<<"$recovered" >/dev/null
fi
