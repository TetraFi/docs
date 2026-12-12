#!/usr/bin/env bash
# Order history: every change one order went through, one event each, oldest first. Reads only.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL        https://api.tetrafi.io in production
#   TETRAFI_API_KEY         your API key, with Read orders
#   TETRAFI_SIGNING_SECRET  the key's signing secret, when request signing is on
#   TETRAFI_WORKSPACE_ID    your workspace id: the path names it
# Optional:
#   TETRAFI_ORDER_ID        the order (default your newest order)
#
# The last line printed is one JSON summary. The script exits 1 when an answer breaks the contract
# it checks.
set -euo pipefail

: "${TETRAFI_BASE_URL:?Set TETRAFI_BASE_URL}"
: "${TETRAFI_API_KEY:?Set TETRAFI_API_KEY}"
: "${TETRAFI_WORKSPACE_ID:?Set TETRAFI_WORKSPACE_ID}"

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

fail() { echo "{\"error\":\"$1\"}" >&2; exit 1; }

order_id=${TETRAFI_ORDER_ID:-$(tetrafi GET "/api/v1/orders?limit=1" | jq -r '.items[0].orderId // empty')}
[[ -n $order_id ]] || { jq -cn '{events: 0, skipped: "no order yet"}'; exit 0; }

# region order-history
# GET /api/v1/workspaces/{workspaceId}/events with subjectType=order and
# subjectId reads one order's history (Read orders). Each event's data is
# the OrderEvent; data.seq numbers the order's events 1, 2, 3 with no gaps.
# sort=occurredAt reads them oldest first, in seq order. Follow nextCursor
# until it is null. An event type you do not know is another change.
workspace=$TETRAFI_WORKSPACE_ID events=() cursor=""
while :; do
  query="subjectType=order&subjectId=$order_id&sort=occurredAt&limit=100"
  page=$(tetrafi GET \
    "/api/v1/workspaces/$workspace/events?$query${cursor:+&cursor=$cursor}")
  while IFS= read -r line; do events+=("$line"); done \
    < <(jq -c '.items[] | {seq: .data.seq, type, by: .actor.kind}' <<<"$page")
  cursor=$(jq -r '.nextCursor // empty' <<<"$page")
  [[ -z $cursor ]] && break
done
printf '%s\n' "${events[@]:0:5}" >&2
# endregion

# The history is numbered from 1 with no gaps, in seq order.
(( ${#events[@]} == 0 )) || printf '%s\n' "${events[@]}" | jq -se 'map(.seq) == [range(1; length + 1)]' >/dev/null || fail SEQ_GAP
jq -cn --arg o "$order_id" --argjson n "${#events[@]}" '{orderId: $o, events: $n}'
