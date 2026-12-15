#!/usr/bin/env bash
# The Quickstart's four calls, signed by the helper in step one: check the API key, request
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

if [[ ${1:-} == --self-test ]]; then
  # Check the inline helper is identical before running its offline vectors.
  helper="$(dirname "$0")/request-helper.sh"
  diff <(sed -n '/^tetrafi() {/,/^# endregion/{ /^# endregion/!p; }' "$helper") \
       <(sed -n '/^tetrafi() {/,/^tetrafi GET /{ /^tetrafi GET /!p; }' "$0")
  exec bash "$helper" --self-test
fi

# region first-call-me
# tetrafi METHOD PATH [BODY] [CURL-ARGS…]: signs one request and sends it.
# For a customer, pass -H 'On-Behalf-Of: customer_example' after the body.
tetrafi() {
  signed_curl "$@" || return
  echo
}
signed_curl() (
  set -o pipefail
  local LC_ALL=C
  local method=$1 path=$2 body=${3:-} ts nonce body_sha sig signed
  local header value= blank=$' \t'
  local args=(-H "X-API-Key: $TETRAFI_API_KEY")
  ts=$(date +%s) || return 1
  [[ -n $ts ]] || return 1
  signed=$ts
  if [[ $method != GET ]]; then # a write signs a fresh nonce too
    nonce=$(openssl rand -base64 18 | tr '+/' '-_' | tr -d '=') || return 1
    [[ -n $nonce ]] || return 1
    signed+=$'\n'$nonce
    args+=(-H "X-Nonce: $nonce")
  fi
  body_sha=$(printf '%s' "$body" | openssl dgst -sha256 -r |
    cut -d' ' -f1) || return 1
  [[ -n $body_sha ]] || return 1
  signed+=$'\n'$method$'\n'$path$'\n'$body_sha
  shift "$(( $# < 3 ? $# : 3 ))"
  while (( $# )); do
    case $1 in
      -H|--header) shift; header=${1:?Missing header} ;;
      -H?*) header=${1#-H} ;;
      --header=*) header=${1#--header=} ;;
      *) args+=("$1"); shift; continue ;;
    esac
    shift
    case $header in
      [Oo][Nn]-[Bb][Ee][Hh][Aa][Ll][Ff]-[Oo][Ff][:\;]*)
        if [[ -n $value ]]; then
          echo 'Send On-Behalf-Of only once' >&2; return 1
        fi
        value=${header#*:}
        value=${value#"${value%%[!$blank]*}"}
        value=${value%"${value##*[!$blank]}"}
        if [[ $header != *:* || ! $value =~ ^[[:graph:]]{1,128}$ ]]; then
          echo 'On-Behalf-Of needs 1–128 visible ASCII characters' >&2
          return 1
        fi
        signed+=$'\n'"on-behalf-of:$value"
        header="On-Behalf-Of: $value" ;;
    esac
    args+=(-H "$header")
  done
  sig=$(printf '%s' "$signed" |
    openssl dgst -sha256 -mac HMAC -r \
      -macopt "hexkey:$TETRAFI_SIGNING_SECRET" | cut -d' ' -f1) || return 1
  [[ -n $sig ]] || return 1
  if [[ -n $body ]]; then
    args+=(-H 'Content-Type: application/json' --data-raw "$body")
  fi
  curl -sS -X "$method" "${TETRAFI_BASE_URL:-https://api.tetrafi.io}$path" \
    -H "X-Timestamp: $ts" -H "X-Signature: $sig" "${args[@]}"
)
tetrafi GET /api/v1/me
# endregion

# region first-call-quotes
path=/api/v1/quotes
body=$(jq -nc '{kind: "pair", sell: {asset: "USDC"},
  buy: {asset: "USDT"}, sellAmount: "10"}')
quotes=$(tetrafi POST "$path" "$body")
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
order=$(tetrafi POST "$path" "$body" -H "Idempotency-Key: $key")
echo "$order"
# endregion
jq -e .orderId <<<"$order" >/dev/null # no order id: stop, nothing to follow

# region first-call-status
path=$(jq -r .statusUrl <<<"$order")
until jq -e .terminal <<<"$order" >/dev/null; do
  sleep 2
  order=$(tetrafi GET "$path")
done
echo "$order"
# endregion
