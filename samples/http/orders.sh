#!/usr/bin/env bash
# Orders: requote a quote, place an order safely with an Idempotency-Key, replay it, recover it
# by quote, read its status, and refresh a quote that expired.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL        https://api.tetrafi.io in production
#   TETRAFI_API_KEY         your API key
#   TETRAFI_SIGNING_SECRET  the key's signing secret, when request signing is on (venue trading needs it)
# Optional:
#   TETRAFI_SELL, TETRAFI_BUY, TETRAFI_AMOUNT  the pair and the amount you sell (default 5 USDC for USDT)
#   TETRAFI_VENUES          comma-separated venue ids to ask, instead of every venue
#   TETRAFI_PLACE_ORDER=1   places one order, replays it and recovers it by quote (yes also works)
#   TETRAFI_EXPIRED=yes     waits for the first quote to expire, tries to order it, then requotes it
#
# Progress goes to stderr; the last line printed is one JSON summary. An unexpected API error
# prints its error body and exits 1.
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

# error_of RESPONSE: the error code of a refusal body, or nothing.
error_of() { jq -r '.error // empty' <<<"$1" 2>/dev/null; }

sell=${TETRAFI_SELL:-USDC}
buy=${TETRAFI_BUY:-USDT}
amount=${TETRAFI_AMOUNT:-5}
summary='{}'

request=$(jq -n --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" \
  --arg venues "${TETRAFI_VENUES:-}" '{
    kind: "pair", sell: {asset: $sell}, buy: {asset: $buy}, sellAmount: $amount
  } + (if $venues == "" then {} else {filters: {venues: {include: ($venues | split(","))}}} end)')
quotes=$(quote "$request")
# A firm quote (quoteId q_) fills at its exact price; a market quote (marketQuoteId mq_) is an
# estimate with a bound. Take the first one you can order now, firm first.
firm=$(jq -c 'first(.quotes[] | select(.next.kind == "order")) // empty' <<<"$quotes")
market=$(jq -c 'first(.marketQuotes[] | select(.next.kind == "order")) // empty' <<<"$quotes")
if [[ -n $firm ]]; then
  quote_id=$(jq -r '.quoteId' <<<"$firm") first_until=$(jq -r '.expiresAt' <<<"$firm")
  jq -c '{quoteId, venue: .legs[0].venue.id, buy: .buy.amount, expiresAt}' <<<"$firm" >&2
elif [[ -n $market ]]; then
  quote_id=$(jq -r '.marketQuoteId' <<<"$market") first_until=$(jq -r '.orderableUntil' <<<"$market")
  jq -c '{marketQuoteId, venue: .legs[0].venue.id, buy: .buy.amount, minReceive, orderableUntil}' <<<"$market" >&2
else
  jq -c '{error: "NO_ORDERABLE_QUOTE", sources: [.sources[] | {venue: .venue.id, offer, status, reason}]}' <<<"$quotes" >&2
  exit 1
fi

# region requote-again
# Ask the same venue again for the same pair and amount. The answer is a new quote of the same
# kind whose requoteOf names the original. The original stays orderable until its own expiry.
# To ask the venue for a firm quote instead, send types: ["firm"].
requoted=$(quote "{\"kind\":\"requote\",\"requote\":\"$quote_id\"}")
fresh=$(jq -c '(.quotes + .marketQuotes)[0]' <<<"$requoted")
jq -c '{quoteId, marketQuoteId, requoteOf, buy: .buy.amount, minReceive, expiresAt, orderableUntil}' <<<"$fresh" >&2
# endregion
summary=$(jq -c --argjson q "$fresh" '. + {requote: {id: ($q.quoteId // $q.marketQuoteId), requoteOf: $q.requoteOf}}' <<<"$summary")

# Quotes expire within seconds, so the order below uses the newest quote.
order_quote=$(jq -r '.quoteId // .marketQuoteId' <<<"$fresh")
if [[ $order_quote == mq_* ]]; then
  # region requote-protection
  # Requote a market quote at another slippage. A wider slippage lowers minReceive, the least
  # the order may deliver. A firm quote has no bound: it fills at its price or not at all.
  protected=$(quote "{\"kind\":\"requote\",\"requote\":\"$quote_id\",\"slippageBps\":50}")
  jq -c '.marketQuotes[0] | {marketQuoteId, requoteOf, estimate: .buy.amount, minReceive, slippageBps}' <<<"$protected" >&2
  # endregion
  order_quote=$(jq -r '.marketQuotes[0].marketQuoteId // empty' <<<"$protected")
  [[ -n $order_quote ]] || { jq -c '{error: "NO_MARKET_REQUOTE", sources}' <<<"$protected" >&2; exit 1; }
fi

if [[ ${TETRAFI_PLACE_ORDER:-} == 1 || ${TETRAFI_PLACE_ORDER:-} == yes ]]; then
  # region order-place
  # Generate one Idempotency-Key per order and store it with the order
  # before you send it. A firm quote is ordered as it is. A market order
  # takes one protection: slippageBps (against the estimate), minReceive or
  # maxPay. Fill or kill is the default.
  idempotency_key=$(openssl rand -hex 16)
  if [[ $order_quote == mq_* ]]; then
    order_body=$(jq -nc --arg id "$order_quote" '{kind: "market",
      marketQuoteId: $id, slippageBps: 50, timeInForce: "fok"}')
  else
    order_body=$(jq -nc --arg id "$order_quote" '{kind: "quote", quoteId: $id}')
  fi
  placed=$(tetrafi POST /api/v1/orders "$order_body" \
    "Idempotency-Key: $idempotency_key")
  # One order shape for every kind: kind (quote, market, limit),
  # mode (basic, advanced), status.
  jq -c '{kind, mode, orderId, quoteId, marketQuoteId, status, terminal,
    filledQuantity, statusUrl}' <<<"$placed" >&2
  # endregion

  # region order-idempotent-replay
  # Same key, same body: you get the first answer back and no second order
  # is placed. Use this to retry after a timeout or a dropped connection.
  replayed=$(tetrafi POST /api/v1/orders "$order_body" \
    "Idempotency-Key: $idempotency_key")
  jq -n -c --argjson a "$placed" --argjson b "$replayed" \
    '{replayedSameOrder: ($a.orderId == $b.orderId)}' >&2
  # endregion

  # region order-idempotency-conflict
  # Same key, different body: refused with 409 IDEMPOTENCY_CONFLICT.
  # Nothing is placed.
  changed=$(jq -c '. + {clientOrderId: "a-different-body"}' <<<"$order_body")
  if conflict=$(tetrafi POST /api/v1/orders "$changed" \
    "Idempotency-Key: $idempotency_key" 2>/dev/null); then
    echo '{"error":"EXPECTED_IDEMPOTENCY_CONFLICT"}' >&2
    exit 1
  fi
  echo "{\"reusedKeyWithNewBody\":\"$(error_of "$conflict")\"}" >&2
  # endregion

  # region order-recover-by-quote
  # When you cannot tell whether an order was placed, read it by its quote
  # id before doing anything else. ordered: read the order at statusUrl.
  # notOrdered: nothing was placed. unknown: wait, then read again.
  recovered=$(tetrafi GET "/api/v1/orders/by-quote/$order_quote")
  jq -c '{status, orderId, statusUrl}' <<<"$recovered" >&2
  unordered=$(tetrafi GET "/api/v1/orders/by-quote/$quote_id")
  jq -c '{status, quote}' <<<"$unordered" >&2
  # endregion
  summary=$(jq -c --argjson p "$placed" --argjson r "$recovered" --arg c "$(error_of "$conflict")" '. + {order: {
    kind: $p.kind, mode: $p.mode, quoteId: ($p.quoteId // $p.marketQuoteId), id: $p.orderId,
    conflict: $c, recovered: $r.status}}' <<<"$summary")

  # region order-status
  # Read the order at the statusUrl its answer gave: the same envelope as
  # POST /orders, even for a kind this client does not know. Poll every 10
  # to 15 seconds until terminal is true. While it is not, next can say what
  # to do: wait (retryAfter) or contact support with its reference. A kind
  # or status you do not recognise is "other": keep following terminal.
  status_url=$(jq -r '.statusUrl' <<<"$placed")
  for _ in $(seq 1 12); do
    read_order=$(tetrafi GET "$status_url")
    jq -c '{kind, mode, status, terminal, filledQuantity, averagePrice,
      next}' <<<"$read_order" >&2
    [[ $(jq -r '.terminal' <<<"$read_order") == true ]] && break
    wait=$(jq -r '.next | select(.kind == "wait") | .retryAfter
      | capture("^PT(?<s>[0-9]+)S$").s' <<<"$read_order" 2>/dev/null || true)
    sleep "${wait:-10}"
  done
  # endregion
  summary=$(jq -c --arg s "$(jq -r '.status' <<<"$read_order")" --arg t "$(jq -r '.terminal' <<<"$read_order")" \
    '.order.status = $s | .order.terminal = ($t == "true")' <<<"$summary")
fi

if [[ ${TETRAFI_EXPIRED:-} == yes ]]; then
  refreshed='{}'
  # region requote-expired
  # Ordering a quote after its expiry (expiresAt, or orderableUntil for a market quote) is refused
  # with 410 QUOTE_EXPIRED and next.kind "requote"; nothing is sent and the venue is not asked
  # again. Requote it, up to 10 minutes after it expired, to get a fresh price from that venue.
  expires=$first_until
  until [[ $(date -u +%Y-%m-%dT%H:%M:%S) > ${expires%.*} ]]; do sleep 1; done
  if [[ $quote_id == mq_* ]]; then
    lapsed_body="{\"kind\":\"market\",\"marketQuoteId\":\"$quote_id\",\"slippageBps\":50}"
  else
    lapsed_body="{\"kind\":\"quote\",\"quoteId\":\"$quote_id\"}"
  fi
  if lapsed=$(tetrafi POST /api/v1/orders "$lapsed_body" \
    "Idempotency-Key: $(openssl rand -hex 16)" 2>/dev/null); then
    echo '{"error":"EXPECTED_QUOTE_EXPIRED"}' >&2
    exit 1
  fi
  jq -c '{error, next}' <<<"$lapsed" >&2
  if [[ $(error_of "$lapsed") == QUOTE_EXPIRED ]]; then
    refreshed=$(quote "{\"kind\":\"requote\",\"requote\":\"$quote_id\"}")
    jq -c '(.quotes + .marketQuotes)[0] | {quoteId, marketQuoteId, requoteOf, buy: .buy.amount, expiresAt, orderableUntil}' <<<"$refreshed" >&2
  fi
  # endregion
  summary=$(jq -c --arg e "$(error_of "$lapsed")" --argjson n "$(jq -c '.next' <<<"$lapsed")" \
    --arg r "$(jq -r 'first(.quotes[]?, .marketQuotes[]?) | .requoteOf // empty' <<<"$refreshed")" \
    '. + {expired: {error: $e, next: $n, requoteOf: $r}}' <<<"$summary")
fi

jq -c --arg q "$quote_id" '{quoteId: $q} + .' <<<"$summary"
