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
# endregion

# region stream-helper
# cURL needs no second helper. Pass -N and the Accept header through
# tetrafi, and curl prints each event as it arrives:
#   tetrafi GET "$path" '' -N -H 'Accept: text/event-stream'
# endregion

# Older recipes accept one extra header and a response-header file. Keep their
# unsigned reads and HTTP error reporting, but sign through the guide helper.
tetrafi_checked() {
  local method=$1 path=$2 body=${3:-} extra=${4:-} dump=${5:-} response status
  local args=(-H 'Accept: application/json' -w $'\n%{http_code}')
  if [[ -n $extra ]]; then args+=(-H "$extra"); fi
  if [[ -n $dump ]]; then args+=(-D "$dump"); fi
  if [[ -n ${TETRAFI_SIGNING_SECRET:-} ]]; then
    response=$(signed_curl "$method" "$path" "$body" "${args[@]}") || return
  else
    if [[ -n $body ]]; then args+=(-H 'Content-Type: application/json' --data-raw "$body"); fi
    response=$(curl -sS -X "$method" "$TETRAFI_BASE_URL$path" \
      -H "X-API-Key: $TETRAFI_API_KEY" "${args[@]}") || return
  fi
  status=${response##*$'\n'}
  response=${response%$'\n'*}
  printf '%s\n' "$response"
  if (( status >= 400 )); then
    printf '%s\n' "$response" >&2
    return 1
  fi
}

test_signing() (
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
  customer_sent=$(tetrafi POST /api/v1/orders "$body" -H 'On-Behalf-Of: customer_example')
  grep -qx 'X-Signature: 29c51b5c2e63a4c97526add948df624234cc531952995ebb761bd1c50be47e54' <<<"$read_sent"
  if grep -q 'X-Nonce' <<<"$read_sent"; then exit 1; fi
  grep -qx 'X-Signature: e4312b6ec4b1f791423d2d528ae37364e252d8afd9873401cfddeaace7ed72c0' <<<"$write_sent"
  if grep -qi '^on-behalf-of:' <<<"$write_sent"; then exit 1; fi
  grep -qx 'X-Signature: 6e93c50c23e69e1158b1fa011e7229c5d5a9b398e4db854bd8840934f4e3eb73' <<<"$customer_sent"
  grep -qx 'On-Behalf-Of: customer_example' <<<"$customer_sent"
  for value in '   customer_example' $'\tcustomer_example' 'customer_example '; do
    sent=$(tetrafi POST /api/v1/orders "$body" -H "On-Behalf-Of:$value")
    [[ $sent == "$customer_sent" ]] || { echo 'Whitespace mismatch' >&2; exit 1; }
  done
  # curl prints its arguments, so any call leaves output even on a failure.
  refused() {
    local output
    if output=$("$@" 2>/dev/null); then echo 'Expected refusal' >&2; exit 1; fi
    [[ -z $output ]] || { echo 'curl called after refusal' >&2; exit 1; }
  }
  refused tetrafi POST /api/v1/orders "$body" -H 'On-Behalf-Of: one' --header 'on-behalf-of: two'
  for value in "$(printf '%0129d' 0)" '' $' \t' 'x y' $'x\ny' 'é'; do
    refused tetrafi POST /api/v1/orders "$body" -H "On-Behalf-Of:$value"
  done
  (
    set +o pipefail
    openssl() {
      if [[ $1 == rand ]]; then stage=nonce
      elif [[ $* == *HMAC* ]]; then stage=hmac
      else stage=digest; fi
      if [[ $stage == "$fail_at" ]]; then printf 'unexpected output'; return 1; fi
      command openssl "$@"
    }
    for fail_at in nonce digest hmac; do
      refused tetrafi POST /api/v1/orders "$body"
      refused tetrafi_checked POST /api/v1/orders "$body"
    done
    date() { return 1; }
    refused tetrafi GET /api/v1/me
  )
  # Exercise the older recipes' header argument and HTTP status handling too.
  curl() { printf '%s\n' "$@" 200; }
  checked=$(tetrafi_checked POST /api/v1/orders "$body" 'on-behalf-of:customer_example')
  grep -qxF "$(grep '^X-Signature:' <<<"$customer_sent")" <<<"$checked"
  curl() { printf 'refused\n403'; }
  if tetrafi_checked GET /api/v1/me >/dev/null 2>&1; then exit 1; fi
  grep '^X-Signature:' <<<"$write_sent"
  grep '^X-Signature:' <<<"$customer_sent"
  grep -qx 'X-Nonce: Ex4mpleNonce_0123456789' <<<"$write_sent"
  grep -qxF "$body" <<<"$write_sent"
  echo 'cURL request helper: signing vectors pass'
)

if [[ ${BASH_SOURCE[0]} == "$0" && ${1:-} == --self-test ]]; then
  test_signing
fi
