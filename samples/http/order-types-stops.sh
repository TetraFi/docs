#!/usr/bin/env bash
# Stop and take-profit orders: a stop sells into a falling price (or buys into a rising one) once the
# reference price reaches its trigger, a take-profit the mirror; then each sends its then order.
# Prices are quote per base of the route, as GET /pairs and the order book show it, whichever side
# you sell: on BTC~USDT and USDT~BTC alike, 50000 means 50,000 USDT per BTC.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL        https://api.tetrafi.io in production
#   TETRAFI_API_KEY         your API key, with Read prices, and Place orders to place it
#   TETRAFI_SIGNING_SECRET  the key's signing secret, when request signing is on (venue trading needs it)
# Optional:
#   TETRAFI_SELL, TETRAFI_BUY  the pair (default BTC for USDT)
#   TETRAFI_AMOUNT             the amount you sell (default 0.001)
#   TETRAFI_ACCOUNT            the venue account (acct_…) the order works at
#   TETRAFI_KIND               stop (default) or takeProfit
#   TETRAFI_TRIGGER            the trigger price, quote per base of the route (default 50000)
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

sell=${TETRAFI_SELL:-BTC}
buy=${TETRAFI_BUY:-USDT}
amount=${TETRAFI_AMOUNT:-0.001}
account=${TETRAFI_ACCOUNT:-acct_example}
kind=${TETRAFI_KIND:-stop}
trigger=${TETRAFI_TRIGGER:-50000}

# region order-types-stops-offers
# Which venues offer the type: each route's orderTypes.offers lists the
# waiting types it takes, who holds the order (handledBy) and the trigger
# references it watches. A type no route lists is not offered yet.
pairs=$(tetrafi GET "/api/v1/pairs?sellAsset=$sell&buyAsset=$buy")
jq -c --arg id "$sell~$buy" --arg kind "$kind" '
  first(.items[] | select(.id == $id))
  | [.routes[] | {venue: (.venue.id // "composite"),
     offer: first(.orderTypes.offers[]?
       | select(.kind == $kind))}]' <<<"$pairs" >&2
# endregion

body=$(jq -nc --arg kind "$kind" --arg sell "$sell" --arg buy "$buy" \
  --arg amount "$amount" --arg account "$account" --arg trigger "$trigger" '{kind: $kind, sell: {asset: $sell}, buy: {asset: $buy}, sellAmount: $amount,
    venues: [$account], trigger: {price: $trigger, reference: "last"},
    then: {kind: "market", slippageBps: 100}}')

if [[ ${TETRAFI_PLACE_ORDER:-} != 1 ]]; then
  jq -nc --arg kind "$kind" --argjson body "$body" '{ok: true, kind: $kind, body: $body, ordered: false}'
  exit 0
fi

# region order-types-stops-place
# One Idempotency-Key per order. Where no venue of the order offers the type,
# it answers 400 ORDER_TYPE_UNSUPPORTED: details.offeredAt lists the venues
# that do (empty while none does), and nothing was placed.
key=$(openssl rand -hex 16)
if placed=$(tetrafi POST /api/v1/orders "$body" \
    "Idempotency-Key: $key" 2>/dev/null); then
  jq -c '{orderId, kind, status, handledBy, statusUrl}' <<<"$placed" >&2
else
  error=$(jq -r '.error // empty' <<<"$placed")
  if [[ $error != ORDER_TYPE_UNSUPPORTED ]]; then
    printf '%s\n' "$placed" >&2
    exit 1
  fi
  jq -c '{error, offeredAt: .details.offeredAt, requestId}' <<<"$placed" >&2
fi
# endregion

# region order-types-stops-read
# The order read (and each row of GET /api/v1/orders?status=waiting) states
# the terms its holder keeps: trigger {price, reference, status} and then,
# what it sends when it triggers (a protected market then at a venue that
# takes no bound on it reads as the limit, ioc, it is held as).
order_id=$(jq -r '.orderId // empty' <<<"$placed")
if [[ -n $order_id ]]; then
  order=$(tetrafi GET "/api/v1/orders/$order_id")
  jq -c '{orderId, kind, status, handledBy,
    trigger: (.trigger | {price, reference, status}), then}' <<<"$order" >&2
fi
# endregion

jq -nc --arg kind "$kind" --argjson answer "$placed" \
  '{ok: true, kind: $kind, ordered: ($answer.orderId != null),
    orderId: $answer.orderId, refusal: $answer.error, offeredAt: $answer.details.offeredAt}'
