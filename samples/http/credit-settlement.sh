#!/usr/bin/env bash
# Credit and settlement: monitor each venue account's credit, read its ledger, then follow what it owes
# through the settlement plan, its windows, its obligations, the movements that pay them and one trade's
# settlement. Reads only: agreeing, disputing, marking a payment sent and paying are done by signed-in
# members in the app, and an API key calling them gets 403 JWT_REQUIRED.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL          https://api.tetrafi.io in production
#   TETRAFI_API_KEY           your API key, with Treasury read and Read settlements
#   TETRAFI_WORKSPACE_ID      your workspace id: the paths name it
#   TETRAFI_SIGNING_SECRET    the key's signing secret, when request signing is on
#   TETRAFI_VENUE_ACCOUNT_ID  optional: the venue account to follow; the first one listed otherwise
#   TETRAFI_TRADE_ID          optional: a venue trade whose settlement to read
#
# The last line printed is one JSON summary. The script exits 1 when an answer is refused or breaks the
# contract it checks; a refused read prints its body, with the code and the scope or fix it names.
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

workspace=$TETRAFI_WORKSPACE_ID

# region credit-monitor
# List the venue accounts (Treasury read): each item's ref.resourceId is its
# venueAccountId. GET …/venue-accounts/{venueAccountId}/credit reads the line:
# observation.status reported carries limit, used, available and overrun;
# notReported and unavailable carry no figures, never zeros. positions are the
# signed positions from the last recorded ledger read.
ws="/api/v1/workspaces/$workspace"
accounts=$(tetrafi GET "$ws/accounts?kind=venueAccount&limit=50")
ids=$(jq -r '.items[] | .ref.resourceId // empty' <<<"$accounts" | head -n 5)
for id in $ids; do
  credit=$(tetrafi GET "$ws/venue-accounts/$id/credit")
  jq -c '{venueAccountId,
    line: (.observation | if .status == "reported"
      then {limit, used, available, overrun, asset, observedAt}
      else {status, code: .error} end),
    facility: .facility.state,
    positions: (.positions | if .state == "observed"
      then [.value[] | {asset, netPosition}] else {state} end),
    readAt}' <<<"$credit" >&2
done
# endregion

first_account=$(jq -r '[.items[] | .ref.resourceId // empty][0] // empty' \
  <<<"$accounts")
account=${TETRAFI_VENUE_ACCOUNT_ID:-$first_account}
[[ -n $account ]] || fail NO_VENUE_ACCOUNT
base="/api/v1/workspaces/$workspace/venue-accounts/$account"

# region credit-ledger
# The ledger: signed positions and the credit line from the last recorded
# observation. A key never starts a venue read: freshness says when the
# copy was read (asOf) and when it passes its target (staleAt).
# 409 VENUE_ACCOUNT_READ_NOT_OBSERVED: nothing is recorded yet;
# a member opening the account in the app queues a read.
if ledger=$(tetrafi GET "$base/ledger" 2>/dev/null); then
  jq -c '{observedAt,
    freshness: (.freshness | {asOf, staleAt, refreshing}),
    positions: [.positions[] | {asset, amount}]}' <<<"$ledger" >&2
else
  jq -c '{refused: .error, message}' <<<"$ledger" >&2
fi
# endregion

# region settlement-plan
# What is due across every venue account (Read settlements). complete false
# lists in failedReads what could not be read: the plan is partial then, not
# "nothing due". It is one snapshot, never paged: a plan of more than 512
# windows is refused whole with 422 SETTLEMENT_PLAN_TOO_LARGE, so read a
# shorter horizonDays.
plan=$(tetrafi GET \
  "/api/v1/workspaces/$workspace/settlement/plan?horizonDays=30")
jq -c '{status, complete, accounts: (.accountSummaries | length),
  windows: (.windows | length),
  failedReads: [.failedReads[].error] | unique}' <<<"$plan" >&2
# endregion

# region settlement-windows
# The account's windows, newest first; filter with status and follow
# nextCursor until it is null. A ready window's statement says its provenance,
# whether each price was available, and whether the minimum settlement makes
# it due.
windows=$(tetrafi GET "$base/settlement/windows?limit=20")
jq -c '.items[:3][]
  | {windowId, status, snapshotAt, paymentDeadlineAt, dueStatus}' \
  <<<"$windows" >&2
window_id=$(jq -r '.items[0].windowId // empty' <<<"$windows")
if [[ -n $window_id ]]; then
  window=$(tetrafi GET "$base/settlement/windows/$window_id")
  jq -c '{windowId, status, provenance: .statement.provenance,
    prices: [.statement.prices[]?.status],
    minimum: .statement.minimumSettlement.outcome}' <<<"$window" >&2
fi
# endregion

# region settlement-obligations
# What each side owes and by when. Filter with windowId or tradeId; the
# detail adds its events and the movements matched to it.
obligations=$(tetrafi GET \
  "$base/settlement/obligations${window_id:+?windowId=$window_id}")
jq -c '.items[] | {obligationId, payer, asset, remainingAmount, dueAt,
  status, dueStatus}' <<<"$obligations" >&2
obligation_id=$(jq -r '.items[0].obligationId // empty' <<<"$obligations")
if [[ -n $obligation_id ]]; then
  tetrafi GET "$base/settlement/obligations/$obligation_id" \
    | jq -c '{obligationId, events: [.events[].kind]}' >&2
fi
# endregion

# region settlement-movements
# The account's deposits and withdrawals as TetraFi recorded them: GET
# …/movements with kind=settlementTransfer and its accountId, newest first.
# include=observation says how current they are, keyed by the account id. The
# list reads each source as the caller, which a signed request cannot lend: a
# key that signs its requests is refused, so read it with a key that does not.
movements=''
if [[ -z ${TETRAFI_SIGNING_SECRET:-} ]]; then
  query="kind=settlementTransfer&accountId=$account&limit=20"
  query+="&include=observation"
  movements=$(tetrafi GET "/api/v1/workspaces/$workspace/movements?$query")
  jq -c --arg a "$account" '{observation: .included.observation[$a].value,
    count: (.items | length)}' <<<"$movements" >&2
else
  echo '{"movements":"skipped: read them with a key that does not sign"}' >&2
fi
# endregion

# region trade-settlement
# One venue trade's settlement: the obligations that cover it, each with its
# venue account, window and state. A venue trade settled only through its
# window has no separate settlement record: GET …/trades/{tradeId}/settlement
# answers a named 404 for it.
if [[ -n ${TETRAFI_TRADE_ID:-} ]]; then
  trade=$TETRAFI_TRADE_ID
  trade_path="/api/v1/workspaces/$workspace/trades/$trade"
  tetrafi GET "$trade_path/settlement/obligations" \
    | jq -c --arg trade "$trade" '{tradeId: $trade,
      obligations: [.items[] | {windowId, obligationId, status}]}' >&2
fi
# endregion

jq -e 'has("items") and has("nextCursor")' <<<"$windows" >/dev/null || fail WINDOWS_PAGE_SHAPE
jq -e 'has("complete") and has("failedReads")' <<<"$plan" >/dev/null || fail PLAN_SHAPE
[[ -z $movements ]] || jq -e 'has("items") and has("nextCursor")' <<<"$movements" >/dev/null \
  || fail MOVEMENTS_SHAPE
jq -c --arg account "$account" '{venueAccount: $account, windows: (.items | length), more: (.nextCursor != null)}' <<<"$windows"
