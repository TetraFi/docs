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
# tetrafi_url METHOD PATH: prints the URL to call, or refuses. The key and
# signature go only to the API origin: PATH is one path on it, never a URL.
tetrafi_url() {
  local LC_ALL=C base=${TETRAFI_BASE_URL:-https://api.tetrafi.io}
  local host='[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?'
  local local_host='(localhost|127\.0\.0\.1)(:[0-9]{1,5})?'
  local safe="^/[A-Za-z0-9._~!\$&'()*+,;=:@%/?-]*\$"
  base=${base%/}
  if [[ ! $1 =~ ^(GET|POST|PUT|PATCH|DELETE)$ ]]; then
    echo "Unsupported method: $1" >&2; return 1
  fi
  if [[ ! $base =~ ^https://$host$ && ! $base =~ ^http://$local_host$ ]]; then
    echo 'TETRAFI_BASE_URL must be an https origin, with no path' >&2
    return 1
  fi
  case ${2%%\?*} in //*|*/./*|*/../*|*/.|*/..) set -- "$1" '' ;; esac
  if [[ ! $2 =~ $safe ]]; then
    echo 'The path must start with / and stay on the API origin' >&2
    return 1
  fi
  printf '%s' "$base$2"
}
# tetrafi_option ARG: 0 for a curl flag that may pass through, 1 for one
# that takes a value. Anything else could send the key elsewhere (a URL,
# -L, a proxy, a config file) and is refused with 2.
tetrafi_option() {
  case $1 in
    -N|-i|-f|--no-buffer|--include|--fail|--compressed) return 0 ;;
    -w|-D|-o|-m|--write-out|--dump-header|--output|--max-time) return 1 ;;
  esac
  echo "Unsupported curl option: $1" >&2
  return 2
}
# hmac KEYHEX: the HMAC-SHA256 of stdin, as bytes. Made from two hashes here,
# because openssl takes the key as an argument that other users can list.
hmac() {
  local key=$1 inner= outer= byte n
  [[ $key =~ ^([0-9A-Fa-f]{2}){1,64}$ ]] || return 1
  while (( ${#key} < 128 )); do key+=00; done
  for (( n = 0; n < 128; n += 2 )); do
    byte=$(( 16#${key:$n:2} ))
    printf -v inner '%s\\x%02x' "$inner" "$(( byte ^ 0x36 ))"
    printf -v outer '%s\\x%02x' "$outer" "$(( byte ^ 0x5c ))"
  done
  { printf "$inner"; cat; } | openssl dgst -sha256 -binary |
    { printf "$outer"; cat; } | openssl dgst -sha256 -binary
}
signed_curl() (
  set -o pipefail
  local LC_ALL=C
  local method=$1 path=$2 body=${3:-} ts nonce body_sha sig signed url
  local header value= blank=$' \t' kind
  local args=()
  url=$(tetrafi_url "$method" "$path") || return 1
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
      *) kind=0; tetrafi_option "$1" || kind=$?
        if (( kind > 1 || $# <= kind )); then return 1; fi
        args+=("${@:1:kind+1}"); shift "$(( kind + 1 ))"; continue ;;
    esac
    shift
    if [[ $header == @* || $header == *[$'\r\n']* ]]; then
      echo 'A header must be one line of text' >&2; return 1
    fi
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
  sig=$(printf '%s' "$signed" | hmac "$TETRAFI_SIGNING_SECRET" |
    od -An -v -tx1 | tr -d ' \n') || return 1
  [[ -n $sig ]] || return 1
  if [[ -n $body ]]; then
    args+=(-H 'Content-Type: application/json' --data-raw "$body")
  fi
  # -q ignores ~/.curlrc; no redirect is followed. The key stays on the origin,
  # and reaches curl on stdin (-H @-), never as an argument.
  curl -q -sS --proto "=${url%%:*}" --max-redirs 0 -X "$method" "$url" \
    -H "X-Timestamp: $ts" -H "X-Signature: $sig" ${args[@]+"${args[@]}"} \
    -H @- <<<"X-API-Key: $TETRAFI_API_KEY"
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
