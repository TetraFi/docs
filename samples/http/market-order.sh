#!/usr/bin/env bash
# Market order: ask for market quotes only, take the best one you can order now, and order it
# with {kind: "market", marketQuoteId, slippageBps}. A market quote is an estimate: the order
# fills at the venue's price when it runs, never below the bound your slippage sets.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL        https://api.tetrafi.io in production
#   TETRAFI_API_KEY         your API key, with Read quotes and Place orders
#   TETRAFI_SIGNING_SECRET  the key's signing secret, when request signing is on (venue trading needs it)
# Optional:
#   TETRAFI_SELL, TETRAFI_BUY  the pair (default USD for AAVE)
#   TETRAFI_SIZE               the amount you sell (default 5)
#   TETRAFI_VENUES             comma-separated venue ids to ask, instead of every venue
#   TETRAFI_SLIPPAGE_BPS       how far below the estimate the order may fill, in basis points (default 100)
#   TETRAFI_PLACE_ORDER=1      actually place the order (otherwise the script stops before ordering)
#
# The last line printed is one JSON summary. An API error prints its error body and exits 1.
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

sell=${TETRAFI_SELL:-USD}
buy=${TETRAFI_BUY:-AAVE}
size=${TETRAFI_SIZE:-5}
slippage_bps=${TETRAFI_SLIPPAGE_BPS:-100}
if [[ ! $slippage_bps =~ ^[0-9]{1,4}$ ]]; then
  echo "TETRAFI_SLIPPAGE_BPS is a whole number of basis points from 0 to 9999." >&2
  exit 1
fi

# region market-order-quote
# Market quotes only, their bound taken at your slippage: minReceive is the
# least the order may deliver. risk says what can move the fill away from
# the estimate.
request=$(jq -nc --arg sell "$sell" --arg buy "$buy" --arg amount "$size" \
  --argjson bps "$slippage_bps" --arg venues "${TETRAFI_VENUES:-}" '{
    kind: "pair", sell: {asset: $sell}, buy: {asset: $buy}, sellAmount: $amount,
    types: ["market"], slippageBps: $bps
  } + (if $venues == "" then {}
    else {filters: {venues: {include: ($venues | split(","))}}} end)')
quotes=$(tetrafi POST /api/v1/quotes "$request")
market=$(jq -c 'first(.marketQuotes[] | select(.next.kind == "order"))
  // empty' <<<"$quotes")
if [[ -z $market ]]; then
  # sources says why each venue gave none.
  jq -c '{error: "NO_ORDERABLE_MARKET_QUOTE",
    sources: [.sources[] | {venue: .venue.id, offer, status, reason}]}' \
    <<<"$quotes" >&2
  exit 1
fi
jq -c '{marketQuoteId, venue: .legs[0].venue.id, sell: .sell.amount,
  estimate: .buy.amount, minReceive, risk, orderableUntil}' <<<"$market" >&2
# endregion

if [[ ${TETRAFI_PLACE_ORDER:-} != 1 ]]; then
  jq -nc --argjson q "$market" \
    '{ok: true, marketQuoteId: $q.marketQuoteId, venue: $q.legs[0].venue.id, sell: $q.sell.amount,
      estimate: $q.buy.amount, minReceive: $q.minReceive, ordered: false}'
  exit 0
fi

# region market-order-place
# Exactly one protection: slippageBps against the estimate, or minReceive.
# Fill or kill (the default): it fills whole within the bound or not at all.
# Order before orderableUntil; a market quote orders only once.
market_id=$(jq -r '.marketQuoteId' <<<"$market")
order_body=$(jq -nc --arg id "$market_id" --argjson bps "$slippage_bps" \
  '{kind: "market", marketQuoteId: $id, slippageBps: $bps,
    timeInForce: "fok"}')
# Save the key with the exact body first: a retry after a timeout
# resends both unchanged and gets the first answer, never a 2nd order.
key=$(openssl rand -hex 16)
record=${TETRAFI_ORDER_RECORD:-market-order-$key.json}
jq -nc --arg k "$key" --argjson b "$order_body" \
  '{idempotencyKey: $k, body: $b}' >"$record"
placed=$(tetrafi POST /api/v1/orders "$order_body" "Idempotency-Key: $key")
# Now an ordinary order: read statusUrl until terminal is true.
status_url=$(jq -r '.statusUrl' <<<"$placed")
order=$(tetrafi GET "$status_url")
for _ in $(seq 1 60); do
  [[ $(jq -r '.terminal' <<<"$order") == true ]] && break
  sleep 2
  order=$(tetrafi GET "$status_url")
done
jq -c '{orderId, kind, mode, status, terminal, filledQuantity,
  averagePrice}' <<<"$order" >&2
# endregion

jq -nc --argjson q "$market" --argjson o "$order" --arg k "$key" \
  '{ok: true, marketQuoteId: $q.marketQuoteId, venue: $q.legs[0].venue.id, sell: $q.sell.amount,
    estimate: $q.buy.amount, ordered: true,
    orderId: $o.orderId, status: $o.status, terminal: $o.terminal, idempotencyKey: $k}'
