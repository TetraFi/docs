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
# endregion

# region stream-helper
# cURL needs no second helper. Pass -N and the Accept header through
# tetrafi, and curl prints each event as it arrives:
#   tetrafi GET "$path" '' -N -H 'Accept: text/event-stream'
# endregion

# tetrafi_plain METHOD PATH [CURL-ARGS…]: one request without a key or signature, under the same
# target check and transport limits as the signed call. The caller passes its own credential
# header (an API key, or OAuth's bearer token); a refused target sends nothing. Every header reaches
# curl on stdin, never as an argument.
# Only -H HEADER, --data-raw BODY and the flags tetrafi_option allows are taken, as in the signed
# call: a URL, a redirect or proxy override or a config file is refused before curl runs.
tetrafi_plain() {
  local method=$1 url kind headers= args=()
  url=$(tetrafi_url "$1" "${2:-}") || return
  shift "$(( $# < 2 ? $# : 2 ))"
  while (( $# )); do
    case $1 in
      -H|--data-raw)
        if (( $# < 2 )); then echo "Missing value for $1" >&2; return 1; fi
        if [[ $1 == -H && ( $2 == @* || $2 == *[$'\r\n']* ) ]]; then
          echo 'A header must be one line of text' >&2; return 1
        fi
        if [[ $1 == -H ]]; then headers+=$2$'\n'; else args+=("$1" "$2"); fi
        shift 2; continue ;;
    esac
    kind=0; tetrafi_option "$1" || kind=$?
    if (( kind > 1 || $# <= kind )); then return 1; fi
    args+=("${@:1:kind+1}"); shift "$(( kind + 1 ))"
  done
  curl -q -sS --proto "=${url%%:*}" --max-redirs 0 -X "$method" "$url" ${args[@]+"${args[@]}"} \
    -H @- <<<"$headers"
}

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
    # The same target and header checks as the signed call, before the key is attached.
    if [[ -n $body ]]; then args+=(-H 'Content-Type: application/json' --data-raw "$body"); fi
    response=$(tetrafi_plain "$method" "$path" \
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
  curl() { printf '%s\n' "$@"; [[ " $* " != *' @- '* ]] || sed 's/^/stdin: /'; }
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
      elif [[ $* == *-binary* ]]; then stage=hmac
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
  # A target off the API origin, or an option that could follow one, is refused before curl
  # runs: on the signed call, and on the older recipes with and without a signing secret.
  unsigned() ( unset TETRAFI_SIGNING_SECRET; tetrafi_checked "$@" )
  for target in '@other.example/api/v1/me' '.other.example/api/v1/me' ':443@other.example/' \
    'https://other.example/api/v1/me' '//other.example/api/v1/me' 'api/v1/me' '' \
    '/api/v1/../../me' '/api/v1/./me' '/api/v1/..' '/api/v1/me#x' '/api/v1/me other' \
    $'/api/v1/me\nHost: other.example' '/api/v1\\me' '/api/v1/me?next=a b'; do
    refused tetrafi GET "$target"
    refused tetrafi_checked GET "$target"
    refused unsigned GET "$target"
  done
  for base in 'http://api.tetrafi.io' 'https://api.tetrafi.io@other.example' 'https://user:pw@api.tetrafi.io' \
    'https://api.tetrafi.io/prefix' 'https://api.tetrafi.io?x=' 'ftp://api.tetrafi.io' 'api.tetrafi.io' \
    'https://' 'http://localhost.other.example' 'https://api.tetrafi.io '; do
    ( TETRAFI_BASE_URL=$base
      refused tetrafi GET /api/v1/me
      refused tetrafi_checked GET /api/v1/me
      refused unsigned GET /api/v1/me )
  done
  for option in -L --location --location-trusted https://other.example/x --url --next -K -x \
    --proxy --connect-to --resolve -sL -e; do
    refused tetrafi GET /api/v1/me '' "$option" https://other.example/x
  done
  # The unsigned transport takes the same options and no others, whatever its caller passes.
  for option in -L --location --location-trusted https://other.example/x --url --next -K --config -x \
    --proxy --connect-to --resolve -sL -e --max-redirs --proto --proto-redir -q -X --request -d --data \
    --data-urlencode -u --oauth2-bearer -b --unix-socket --interface; do
    refused tetrafi_plain GET /api/v1/me -H 'X-API-Key: example' "$option" https://other.example/x
    refused tetrafi_plain GET /api/v1/me "$option" https://other.example/x -H 'X-API-Key: example'
    refused tetrafi GET /api/v1/me '' "$option" https://other.example/x
  done
  refused tetrafi_plain GET /api/v1/me -H
  refused tetrafi_plain GET /api/v1/me -w
  refused tetrafi GET /api/v1/me '' -w
  refused tetrafi_plain GET /api/v1/me -H '@headers.txt'
  refused tetrafi GET /api/v1/me '' -H '@headers.txt'
  refused tetrafi_plain GET /api/v1/me -H $'X-Extra: a\nHost: other.example'
  refused tetrafi_plain GET
  refused tetrafi_plain
  sent=$(tetrafi_plain POST /api/v1/orders -H 'X-API-Key: example' --data-raw '{"a":1}' -w '%{http_code}' -i)
  expected=$(printf '%s\n' -q -sS --proto =https --max-redirs 0 -X POST https://api.tetrafi.io/api/v1/orders \
    --data-raw '{"a":1}' -w '%{http_code}' -i -H @- 'stdin: X-API-Key: example' 'stdin: ')
  [[ $sent == "$expected" ]] || { echo 'Unsigned transport arguments changed' >&2; exit 1; }
  refused tetrafi GET /api/v1/me '' -H $'X-Extra: a\r\nX-API-Key: other'
  refused tetrafi_checked GET /api/v1/me '' $'X-Extra: a\nHost: other.example'
  refused unsigned GET /api/v1/me '' $'X-Extra: a\nHost: other.example'
  for method in 'GET /x' get TRACE ''; do
    refused tetrafi "$method" /api/v1/me
    refused unsigned "$method" /api/v1/me
  done
  # What is sent: the default origin, a set one, this machine over http, and never a redirect.
  grep -qx 'https://api.tetrafi.io/api/v1/orders?limit=5' <<<"$read_sent"
  grep -qx -- '--max-redirs' <<<"$read_sent"
  # The key goes on stdin, and a signing secret that is not hex, or too long, signs nothing.
  for sent in "$read_sent" "$write_sent"; do
    grep -qx 'stdin: X-API-Key: example' <<<"$sent"
    if grep -q '^X-API-Key' <<<"$sent"; then exit 1; fi
  done
  for value in '' abc not-hex "$(printf '%0130d' 0)"; do
    TETRAFI_SIGNING_SECRET=$value refused tetrafi GET /api/v1/me
  done
  [[ $(head -n 1 <<<"$read_sent") == -q ]] || { echo 'curl must ignore ~/.curlrc' >&2; exit 1; }
  sent=$(TETRAFI_BASE_URL=https://api.example.test:8443/ tetrafi GET '/api/v1/orders:aggregate?groupBy=status')
  grep -qx 'https://api.example.test:8443/api/v1/orders:aggregate?groupBy=status' <<<"$sent"
  grep -qx '=https' <<<"$sent"
  sent=$(curl() { printf '%s\n' "$@" 200; }; TETRAFI_BASE_URL=http://127.0.0.1:4000 unsigned GET /api/v1/me)
  grep -qx 'http://127.0.0.1:4000/api/v1/me' <<<"$sent"
  grep -qx '=http' <<<"$sent"
  sent=$(tetrafi GET /api/v1/prices/stream '' -N -H 'Accept: text/event-stream' --max-time 5 -w '%{http_code}')
  grep -qx -- '-N' <<<"$sent"
  grep -qx '5' <<<"$sent"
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
