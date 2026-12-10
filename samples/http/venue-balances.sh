#!/usr/bin/env bash
# Exchange account balances: list your exchange accounts, then read one account's balances,
# as recorded and from the venue now, its deposit history and one connection's key. Reads only.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL          https://api.tetrafi.io in production
#   TETRAFI_API_KEY           your API key, with Treasury read switched on
#   TETRAFI_WORKSPACE_ID      your workspace id: the path names it
#   TETRAFI_SIGNING_SECRET    the key's signing secret, when the key signs its requests
#   TETRAFI_VENUE_ACCOUNT_ID  optional: the venue account to read; else the first listed
#
# The last line printed is one JSON summary. The script exits 1 when an answer breaks the contract
# it checks.
set -euo pipefail

: "${TETRAFI_BASE_URL:?Set TETRAFI_BASE_URL}"
: "${TETRAFI_API_KEY:?Set TETRAFI_API_KEY}"
: "${TETRAFI_WORKSPACE_ID:?Set TETRAFI_WORKSPACE_ID}"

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

fail() { echo "{\"error\":\"$1\"}" >&2; exit 1; }

# region venue-accounts-list
# GET …/accounts?kind=venueAccount lists the workspace's exchange accounts:
# pass nextCursor back as cursor until it is null. Each item's accountId
# (acct_…) is the accountId of the balances read; its ref.resourceId is the
# {venueAccountId} of the venue-accounts reads (deposit history).
venue=${TETRAFI_VENUE_ACCOUNT_ID:-} account='' cursor=''
accounts="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID/accounts?kind=venueAccount"
for _ in 1 2 3 4 5; do
  page=$(tetrafi GET "$accounts&limit=20${cursor:+&cursor=$cursor}")
  jq -c '.items[:3][] | {accountId, venueAccountId: .ref.resourceId,
    provider, displayName, environment,
    reading: .readingState.status}' <<<"$page" >&2
  if [[ -z $account ]]; then
    row=$(jq -c --arg v "$venue" 'first(.items[]
      | select($v == "" or .ref.resourceId == $v)) // empty' <<<"$page")
    account=$(jq -r '.accountId // empty' <<<"$row")
    venue=$(jq -r '.ref.resourceId // empty' <<<"$row")
  fi
  cursor=$(jq -r '.nextCursor // empty' <<<"$page")
  [[ -n $account || -z $cursor ]] && break
done
# endregion
if [[ -z $account ]]; then
  echo '{"balances":null,"reason":"NO_EXCHANGE_ACCOUNT"}'
  exit 0
fi

# region venue-balances
# GET …/balances?accountId={accountId} reads the account's balances as the
# venue last reported them, one row per asset; follow nextCursor for the rest.
# amount is the total, available what you can trade now (null when unknown),
# locked what the venue holds back. valueUsd is null without a price, never 0.
# An account that could not be read is in unreachable, never a zero row.
path="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID/balances?accountId=$account"
balances=$(tetrafi GET "$path&limit=20")
jq -c '{rows: [.items[:5][] | {asset, amount, available, locked, valueUsd,
  observedAt, source, freshness}], unreachable}' <<<"$balances" >&2
# read=live reads the venue now, for one venue account, and only for a
# signed-in member's withdrawal: an API key is refused by name before any
# venue read. A key reads the recorded rows: each row's freshness (fresh,
# stale, …) and observedAt say how old it is. Cache-Control changes nothing.
if fresh=$(tetrafi GET "$path&limit=20&read=live" 2>/dev/null); then
  fail LIVE_READ_WITH_KEY
fi
refusal=$(jq -r '.error // empty' <<<"$fresh")
[[ $refusal == VENUE_PAYMENT_ACTION_MEMBER_SESSION_REQUIRED ]] \
  || fail LIVE_READ_KEY_REFUSAL
fresh=$balances
# endregion

# region venue-deposit-history
# GET …/deposit-history lists the deposits the venue credited, every asset
# and network in one request: omit asset and network for the whole account,
# or pass comma lists (asset=USDC,USDT&network=eip155:1). Each credit names
# its asset and network (null for an asset the venue declares no network
# for, read by asset only). An empty items is a read that found none only
# for pairs absent from unreachable; a pair that was not read has an
# unreachable entry whose id is the pair and whose reason says why.
# include=observation returns each pair's own window and status, keyed by
# the same pair id. An account linked by a wallet only (no venue API
# connection) has no venue deposit history: 404 VENUE_CONNECTION_NOT_FOUND.
deposits="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID/venue-accounts/$venue"
deposits+="/deposit-history?include=observation"
if ! history=$(tetrafi GET "$deposits" 2>/dev/null); then
  [[ $(jq -r '.error // empty' <<<"$history") == VENUE_CONNECTION_NOT_FOUND ]] \
    || { printf '%s\n' "$history" >&2; exit 1; }
  jq -c '{depositHistory: .error, message}' <<<"$history" >&2
  history='{"items":[],"unreachable":[{"id":"depositHistory",
    "reason":"VENUE_CONNECTION_NOT_FOUND"}]}'
else
jq -c '{deposits: (.items | length),
  pairs: [.included.observation | to_entries[]
    | {pair: .key, status: .value.value.status, since: .value.value.since}],
  unreachable: [.unreachable[] | {id, reason}]}' <<<"$history" >&2
fi
# endregion

# region venue-connection
# GET …/venue-connections/{connectionId} shows what the venue reported about
# a connection's key: each permission, and the grants on the key. Take the
# id from an account's connections[].connectionId.
workspace="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID"
listed=$(tetrafi GET "$workspace/accounts?kind=venueAccount&limit=100")
jq -r '.items[] | .displayName as $account | .connections[]?
  | [.connectionId, .executionTypeId, $account] | @tsv' <<<"$listed" >&2
connection=$(jq -r 'first(.items[].connections[]?.connectionId) // empty' \
  <<<"$listed")
if [[ -n $connection ]]; then
  tetrafi GET "$workspace/venue-connections/$connection" \
    | jq -c '{venue: .executionTypeId, lifecycle, tradingStatus,
        permissions: [.capabilities[]
          | select(.capability | endswith("permission"))
          | {capability, status, reasonCode}],
        grants: [.capabilities[] | (.grants // [])[]
          | (.words // .value)]}' >&2
fi
# endregion

jq -e 'has("items") and has("nextCursor") and has("unreachable")' <<<"$balances" \
  >/dev/null || fail BALANCES_SHAPE
jq -e '.items | all(has("asset") and has("amount") and has("available")
  and has("locked") and has("observedAt"))' <<<"$fresh" >/dev/null \
  || fail BALANCE_LINE_SHAPE
jq -e 'has("items") and has("unreachable")' <<<"$history" >/dev/null || fail DEPOSIT_HISTORY_SHAPE

# A cursor the list did not issue is refused by name, never read as an empty page.
if foreign=$(tetrafi GET "/api/v1/workspaces/$TETRAFI_WORKSPACE_ID/accounts?kind=venueAccount&cursor=not-issued-by-this-list" 2>/dev/null); then
  fail FOREIGN_CURSOR_READ
fi
[[ $(jq -r '.error // empty' <<<"$foreign") == CURSOR_INVALID ]] || fail FOREIGN_CURSOR_REFUSAL

jq -cn --argjson b "$fresh" --argjson h "$history" '{assets: ($b.items | length),
  unreachable: ($b.unreachable | length), foreignCursor: "CURSOR_INVALID",
  depositHistory: (if ($h.unreachable | length) > 0 then "unavailable" else ($h.items | length) end)}'
