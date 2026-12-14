#!/usr/bin/env bash
# The Quickstart's four calls, each signed in full where it is sent: check the API key, request
# quotes, order the first orderable quote, and read the order until it is final.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_API_KEY         your API key
#   TETRAFI_SIGNING_SECRET  the key's request-signing secret (64 hexadecimal characters)
#   TETRAFI_BASE_URL        optional; https://api.tetrafi.io when unset
#   TETRAFI_PLACE_ORDER=1   places the order (step 3); without it the script stops after quoting
#
# Every request is signed: X-Timestamp, X-Signature and, on a write, X-Nonce
# (https://tetrafi.mintlify.app/sign-requests).
set -euo pipefail

# region first-call-me
path=/api/v1/me
ts=$(date +%s)
body_sha=$(printf '' | openssl dgst -sha256 -r | cut -d' ' -f1)
sig=$(printf '%s\n%s\n%s\n%s' "$ts" GET "$path" "$body_sha" |
  openssl dgst -sha256 -mac HMAC -r \
    -macopt "hexkey:$TETRAFI_SIGNING_SECRET" | cut -d' ' -f1)
curl -sS "${TETRAFI_BASE_URL:-https://api.tetrafi.io}$path" \
  -H "X-API-Key: $TETRAFI_API_KEY" \
  -H "X-Timestamp: $ts" -H "X-Signature: $sig"
# endregion
echo

# region first-call-quotes
path=/api/v1/quotes
body=$(jq -nc '{kind: "pair", sell: {asset: "USDC"},
  buy: {asset: "USDT"}, sellAmount: "10"}')
ts=$(date +%s)
nonce=$(openssl rand -base64 18 | tr '+/' '-_' | tr -d '=')
body_sha=$(printf '%s' "$body" | openssl dgst -sha256 -r | cut -d' ' -f1)
sig=$(printf '%s\n%s\n%s\n%s\n%s' "$ts" "$nonce" POST "$path" "$body_sha" |
  openssl dgst -sha256 -mac HMAC -r \
    -macopt "hexkey:$TETRAFI_SIGNING_SECRET" | cut -d' ' -f1)
quotes=$(curl -sS -X POST \
  "${TETRAFI_BASE_URL:-https://api.tetrafi.io}$path" \
  -H "X-API-Key: $TETRAFI_API_KEY" -H "X-Timestamp: $ts" \
  -H "X-Nonce: $nonce" -H "X-Signature: $sig" \
  -H "Content-Type: application/json" --data-raw "$body")
echo "$quotes"
# endregion

if [[ ${TETRAFI_PLACE_ORDER:-} != 1 ]]; then
  echo 'Stopped before ordering: set TETRAFI_PLACE_ORDER=1 to place the order.' >&2
  exit 0
fi

# region first-call-order
# The first quote you can order now, firm before market. A market order
# sends the quote's own minReceive as its protection.
quote=$(jq -c '[.quotes[], .marketQuotes[]]
  | first(.[] | select(.next.kind == "order"))' <<<"$quotes")
body=$(jq -c 'if .quoteId then {kind: "quote", quoteId}
  else {kind: "market", marketQuoteId, minReceive} end' <<<"$quote")
key=$(openssl rand -hex 16)
# Save the key and body before you send: a retry sends exactly these.
printf '%s\n%s\n' "$key" "$body" >"order-$key.txt"
path=/api/v1/orders
ts=$(date +%s)
nonce=$(openssl rand -base64 18 | tr '+/' '-_' | tr -d '=')
body_sha=$(printf '%s' "$body" | openssl dgst -sha256 -r | cut -d' ' -f1)
sig=$(printf '%s\n%s\n%s\n%s\n%s' "$ts" "$nonce" POST "$path" "$body_sha" |
  openssl dgst -sha256 -mac HMAC -r \
    -macopt "hexkey:$TETRAFI_SIGNING_SECRET" | cut -d' ' -f1)
order=$(curl -sS -X POST \
  "${TETRAFI_BASE_URL:-https://api.tetrafi.io}$path" \
  -H "X-API-Key: $TETRAFI_API_KEY" -H "X-Timestamp: $ts" \
  -H "X-Nonce: $nonce" -H "X-Signature: $sig" \
  -H "Idempotency-Key: $key" \
  -H "Content-Type: application/json" --data-raw "$body")
echo "$order"
# endregion
jq -e .orderId <<<"$order" >/dev/null # no order id: stop, nothing to follow

# region first-call-status
path=$(jq -r .statusUrl <<<"$order")
until jq -e .terminal <<<"$order" >/dev/null; do
  sleep 2
  ts=$(date +%s)
  body_sha=$(printf '' | openssl dgst -sha256 -r | cut -d' ' -f1)
  sig=$(printf '%s\n%s\n%s\n%s' "$ts" GET "$path" "$body_sha" |
    openssl dgst -sha256 -mac HMAC -r \
      -macopt "hexkey:$TETRAFI_SIGNING_SECRET" | cut -d' ' -f1)
  order=$(curl -sS \
    "${TETRAFI_BASE_URL:-https://api.tetrafi.io}$path" \
    -H "X-API-Key: $TETRAFI_API_KEY" \
    -H "X-Timestamp: $ts" -H "X-Signature: $sig")
done
echo "$order"
# endregion
