#!/usr/bin/env bash
# The request helper every guide's cURL samples call: `tetrafi METHOD PATH [BODY] [CURL-ARGS…]`
# signs one request and sends it with curl. Guide pages show it once, in the toggle "Set up the
# request helper", and each step's sample is then the call itself.
#
# Needs bash, curl and openssl. Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL
# is optional (https://api.tetrafi.io when unset). The topic scripts source this file.
#
#   bash request-helper.sh --self-test   checks the signing against the published test values
#                                        (sign-requests.mdx, Test values) offline.

# region request-helper
# tetrafi METHOD PATH [BODY] [CURL-ARGS…]: signs one request and sends it.
tetrafi() {
  local method=$1 path=$2 body=${3:-} ts nonce body_sha sig signed
  local args=(-H "X-API-Key: $TETRAFI_API_KEY" "${@:4}")
  ts=$(date +%s)
  signed=$ts
  if [[ $method != GET ]]; then # a write signs a fresh nonce too
    nonce=$(openssl rand -base64 18 | tr '+/' '-_' | tr -d '=')
    signed+=$'\n'$nonce
    args+=(-H "X-Nonce: $nonce")
  fi
  body_sha=$(printf '%s' "$body" | openssl dgst -sha256 -r | cut -d' ' -f1)
  sig=$(printf '%s\n%s\n%s\n%s' "$signed" "$method" "$path" "$body_sha" |
    openssl dgst -sha256 -mac HMAC -r \
      -macopt "hexkey:$TETRAFI_SIGNING_SECRET" | cut -d' ' -f1)
  if [[ -n $body ]]; then
    args+=(-H 'Content-Type: application/json' --data-raw "$body")
  fi
  curl -sS -X "$method" "${TETRAFI_BASE_URL:-https://api.tetrafi.io}$path" \
    -H "X-Timestamp: $ts" -H "X-Signature: $sig" "${args[@]}"
  echo
}
# endregion

# region stream-helper
# cURL needs no second helper. Pass -N and the Accept header through
# tetrafi, and curl prints each event as it arrives:
#   tetrafi GET "$path" '' -N -H 'Accept: text/event-stream'
# endregion

if [[ ${BASH_SOURCE[0]} == "$0" && ${1:-} == --self-test ]]; then
  set -euo pipefail
  # Offline: a fixed clock and nonce, the example secret, and curl replaced by a recorder.
  TETRAFI_API_KEY=example
  TETRAFI_SIGNING_SECRET=000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f
  date() { echo 1795000000; }
  openssl() {
    if [[ $1 == rand ]]; then printf 'Ex4mpleNonce_0123456789'; else command openssl "$@"; fi
  }
  curl() { printf '%s\n' "$@"; }
  read_sent=$(tetrafi GET '/api/v1/orders?limit=5')
  body='{"kind":"market","marketQuoteId":"mq_example","minReceive":{"asset":"USDT","amount":"9.95"}}'
  write_sent=$(tetrafi POST /api/v1/orders "$body")
  grep -qx 'X-Signature: 29c51b5c2e63a4c97526add948df624234cc531952995ebb761bd1c50be47e54' <<<"$read_sent"
  ! grep -q 'X-Nonce' <<<"$read_sent"
  grep -qx 'X-Signature: e4312b6ec4b1f791423d2d528ae37364e252d8afd9873401cfddeaace7ed72c0' <<<"$write_sent"
  grep -qx 'X-Nonce: Ex4mpleNonce_0123456789' <<<"$write_sent"
  grep -qxF "$body" <<<"$write_sent"
  echo 'cURL request helper: signing vectors pass'
fi
