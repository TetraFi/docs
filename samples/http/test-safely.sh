#!/usr/bin/env bash
# Test safely: before an order, see which venues take a small amount and what each needs.
# Asks every venue for quotes at a few small amounts and prints, per venue, the smallest amount
# it answered at, or why it did not answer.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL        https://api.tetrafi.io in production
#   TETRAFI_API_KEY         your API key, with Read quotes
#   TETRAFI_SIGNING_SECRET  the key's signing secret, when request signing is on
# Optional:
#   TETRAFI_SELL, TETRAFI_BUY      the pair (default USDC for USDT)
#   TETRAFI_AMOUNTS                the amounts you try, smallest first (default "1 5 10 25")
#
# Nothing is ordered. The last line printed is one JSON summary.
set -euo pipefail

: "${TETRAFI_BASE_URL:?Set TETRAFI_BASE_URL}"
: "${TETRAFI_API_KEY:?Set TETRAFI_API_KEY}"

# tetrafi METHOD PATH [BODY] [HEADER] [HEADERS_FILE]
# Sends one request and prints the response body. On an error status it also prints the body to
# stderr and returns 1. With TETRAFI_SIGNING_SECRET set, it signs the request. With HEADERS_FILE,
# the response headers are written there.
tetrafi() {
  local method=$1 path=$2 body=${3:-} extra=${4:-} dump=${5:-}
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
    ${body:+--data "$body"} ${dump:+-D "$dump"} -w $'\n%{http_code}')
  status=${response##*$'\n'}
  response=${response%$'\n'*}
  printf '%s\n' "$response"
  if (( status >= 400 )); then
    printf '%s\n' "$response" >&2
    return 1
  fi
}

# quote_request BODY
# POST /api/v1/quotes through tetrafi. You may send one live quote request every 3 seconds, so
# the first ask can still fall inside the window of your previous call: a faster one answers 429
# RATE_LIMITED with the wait in details.retryAfter (for example PT1S). This waits that long and
# tries once more.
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

sell=${TETRAFI_SELL:-USDC}
buy=${TETRAFI_BUY:-USDT}
amounts=${TETRAFI_AMOUNTS:-1 5 10 25}

# region test-safely-minimums
# Find the smallest size each venue takes before you order: ask at a few small amounts, one
# quote request every 3 seconds (the per-key limit), and keep the first amount each venue answers.
# A venue that needs more reads unsupported or unavailable with a reason such as sizeNotEligible
# or amountBelowMinimum. Venues change their limits, so read them again before you test.
results='{}'
for amount in $amounts; do
  answer=$(quote_request "$(jq -cn --arg sell "$sell" --arg buy "$buy" --arg amount "$amount" \
    '{kind: "pair", sell: {asset: $sell}, buy: {asset: $buy}, sellAmount: $amount}')")
  results=$(jq -cn --arg amount "$amount" --argjson answer "$answer" --argjson seen "$results" 'reduce ($answer.sources[]
    | select(.status != "filteredOut")) as $s ($seen;
      if .[$s.venue.id].smallest then . else
        .[$s.venue.id] = (if $s.status == "answered" then {smallest: $amount} else {smallest: null, triedUpTo: $amount, status: $s.status, reason: $s.reason} end)
      end)')
  sleep 3
done
jq -c 'to_entries[] | {venue: .key} + .value' <<<"$results" >&2
# endregion

jq -c --arg amounts "$amounts" '{amounts: $amounts, venues: length,
  answered: (to_entries | map(select(.value.smallest != null) | {key, value: .value.smallest}) | from_entries)}' <<<"$results"
