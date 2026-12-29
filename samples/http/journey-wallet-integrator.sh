#!/usr/bin/env bash
# live-fixture: integrator-journey
# Serve one customer with a sandbox app key: create it, read and list it, edit it,
# pause and resume it, close it, then erase it. Check that no other app can read it.
# Then serve a person you know only by wallet: create it, find it, price for it, see its
# order refused because nobody gave its name, state the name, wait for the check, order.
# Needs bash, curl 7.84+, jq, uuidgen and openssl.
# The app and key need customers, customerWallets, quotes, orders and pause at write.
# Set pause before creating the key: it starts at none.
# Use a fresh RUN_ID and the id of a real customer of another app.
# Optional: CUSTOMER_WALLET and CUSTOMER_NAME, your user's own. TETRAFI_PLACE_ORDER=1 places
# the last order; without it, or when no source has a firm price, the order steps are skipped.
set -euo pipefail

helper="$(dirname "$0")/request-helper.sh"
if [[ ! -f $helper || ! -r $helper ]]; then
  echo 'Save request-helper.sh beside this script: https://github.com/TetraFi/docs/blob/main/samples/http/request-helper.sh' >&2
  exit 1
fi
source "$helper"

: "${TETRAFI_BASE_URL:?Set TETRAFI_BASE_URL}"
: "${TETRAFI_API_KEY:?Set TETRAFI_API_KEY}"
: "${RUN_ID:?Set RUN_ID}"
: "${OTHER_CUSTOMER_ID:?Set OTHER_CUSTOMER_ID}"
uuid='^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
[[ $OTHER_CUSTOMER_ID =~ $uuid && $RUN_ID =~ ^[a-zA-Z0-9._-]{1,119}$ ]]

# Make one request. Keep the body in memory and print only the receipt.
# Extra headers (On-Behalf-Of, Idempotency-Key) go in the headers array.
headers=()
request() {
  local step=$1 expected=$2 method=$3 path=$4 body=${5:-} wanted=${6:-}
  local response status request_id code header
  local args=(-w $'\n%{http_code}\n%header{x-request-id}')
  for header in "${headers[@]+"${headers[@]}"}"; do args+=(-H "$header"); done
  headers=()
  if [[ -n ${TETRAFI_SIGNING_SECRET:-} ]]; then
    response=$(tetrafi "$method" "$path" "$body" "${args[@]}")
  else
    if [[ -n $body ]]; then
      args+=(-H 'Content-Type: application/json' --data-raw "$body")
    fi
    # tetrafi_plain refuses a target off the API origin before the key is attached.
    response=$(tetrafi_plain "$method" "$path" \
      -H "X-API-Key: $TETRAFI_API_KEY" "${args[@]}")
  fi
  request_id=${response##*$'\n'}
  response=${response%$'\n'*}
  status=${response##*$'\n'}
  reply=${response%$'\n'*}
  [[ $request_id =~ $uuid ]]
  code=$(jq -r '.error // empty' <<<"$reply")
  [[ -z $code || $code =~ ^[A-Z][A-Z0-9_]*$ ]]
  jq -c --arg step "$step" --argjson status "$status" --arg code "$code" \
    --arg requestId "$request_id" --arg uuid "$uuid" '
    {step:$step,status:$status,code:($code|select(length>0) // null),
     requestId:$requestId} +
    (if ($step == "b" or $step == "p") and $status == 201 then
       {customerId:(.id | select(type == "string" and test($uuid)))}
     else {} end)
  ' <<<"$reply"
  [[ $status == "$expected" && $code == "$wanted" ]]
}
skip() { jq -cn --arg step "$1" --arg why "$2" '{step:$step,skipped:$why}'; }

# region journey-wallet-integrator-me
request a 200 GET /api/v1/me
jq -er '.keyId | select(type == "string" and length > 0)' <<<"$reply" >/dev/null
# This script orders: it runs with a sandbox app's key only.
jq -e '.dataScope == "sandbox"' <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-create
reference="qa-run-$RUN_ID"
body=$(jq -cn --arg ref "$reference" '{reference:$ref}')
request b 201 POST /api/v1/workspaces "$body"
id=$(jq -er '.id' <<<"$reply")
[[ $id =~ $uuid ]]
# endregion

# region journey-wallet-integrator-replay
request c 200 POST /api/v1/workspaces "$body"
[[ $(jq -er '.id' <<<"$reply") == "$id" ]]
# endregion

# region journey-wallet-integrator-conflict
changed=$(jq -c '.name = "Another name"' <<<"$body")
request d 409 POST /api/v1/workspaces "$changed" WORKSPACE_FIELDS_DIFFER
jq -e '.details.fields == ["name"]' <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-read
request e 200 GET "/api/v1/workspaces/$id"
jq -e --arg id "$id" '.id == $id' <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-foreign
request f 404 GET "/api/v1/workspaces/$OTHER_CUSTOMER_ID" '' \
  WORKSPACE_NOT_FOUND
foreign=$(jq -cS 'del(.requestId, .timestamp)' <<<"$reply")
# endregion

# region journey-wallet-integrator-unknown
unknown=$(uuidgen)
request g 404 GET "/api/v1/workspaces/$unknown" '' WORKSPACE_NOT_FOUND
[[ $(jq -cS 'del(.requestId, .timestamp)' <<<"$reply") == "$foreign" ]]
# endregion

# region journey-wallet-integrator-by-reference
request h 200 GET "/api/v1/workspaces/$reference"
jq -e --arg id "$id" '.id == $id' <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-list
request i 200 GET "/api/v1/workspaces?reference=$reference&limit=10"
jq -e --arg id "$id" '[.items[].id] == [$id] and has("nextCursor")' \
  <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-edit
request j 200 PATCH "/api/v1/workspaces/$id" '{"name":"Renamed customer"}'
jq -e '.name == "Renamed customer"' <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-standing
request k 200 GET "/api/v1/workspaces/$id?view=full"
jq -e '.standing.tier | type == "string"' <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-pause
request l 200 POST "/api/v1/workspaces/$id/pause" '{"reason":"customerRequest"}'
jq -e '.platformStatus == "suspended"' <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-resume
request m 200 POST "/api/v1/workspaces/$id/resume"
jq -e '.platformStatus == "active"' <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-close
body=$(jq -cn --arg ref "$reference" '{confirmReference:$ref}')
request n 200 POST "/api/v1/workspaces/$id/close" "$body"
jq -e '.platformStatus == "deactivated"' <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-erase
request o 202 POST "/api/v1/workspaces/$id/erasure-requests" "$body"
jq -e '.status == "pending"' <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-wallet-create
# Your user's wallet. A random address stands in for it here.
wallet=${CUSTOMER_WALLET:-0x$(openssl rand -hex 20)}
body=$(jq -cn --arg ref "qa-run-$RUN_ID-w" --arg wallet "$wallet" \
  '{reference:$ref,wallets:[{address:$wallet}]}')
request p 201 POST /api/v1/workspaces "$body"
id=$(jq -er '.id' <<<"$reply")
[[ $id =~ $uuid ]]
# endregion

# region journey-wallet-integrator-wallet-find
request q 200 GET "/api/v1/workspaces?wallet=$wallet&limit=10"
jq -e --arg id "$id" '[.items[].id] == [$id]' <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-wallet-held
other=$(jq -cn --arg ref "qa-run-$RUN_ID-x" --arg wallet "$wallet" \
  '{reference:$ref,wallets:[{address:$wallet}]}')
request r 409 POST /api/v1/workspaces "$other" \
  WALLET_HELD_BY_ANOTHER_WORKSPACE
# endregion

# region journey-wallet-integrator-name-due
request s 200 GET "/api/v1/workspaces/$id?view=full"
jq -e '.standing.requirements[] | select(.code == "CUSTOMER_NAME_MISSING")
  | .currentlyDue == ["name"] and .awaitingActionFrom == "integrator"
    and .neededFor == ["order"] and .nextAction.method == "PATCH"' \
  <<<"$reply" >/dev/null
# endregion

# region journey-wallet-integrator-price
quote='{"kind":"pair","sell":{"asset":"USDT"},"buy":{"asset":"USD"},'
quote+='"sellAmount":"100","types":["firm"]}'
headers=("On-Behalf-Of: qa-run-$RUN_ID-w")
request t 200 POST /api/v1/quotes "$quote"
quote_id=$(jq -r '.quotes[0].quoteId // empty' <<<"$reply")
# endregion

if [[ -n $quote_id ]]; then
# region journey-wallet-integrator-order-refused
order=$(jq -cn --arg id "$quote_id" '{kind:"quote",quoteId:$id}')
headers=("On-Behalf-Of: qa-run-$RUN_ID-w" "Idempotency-Key: $(uuidgen)")
request u 403 POST /api/v1/orders "$order" CAPABILITY_BLOCKED
jq -e '.details.capabilityBlockers[] | select(.code == "CUSTOMER_NAME_MISSING")
  | .currentlyDue == ["name"]' <<<"$reply" >/dev/null
# endregion
else skip u noPrice; fi

# region journey-wallet-integrator-name
body=$(jq -cn --arg name "${CUSTOMER_NAME:-Quillmarsh Adabel Ordway}" \
  '{profile:{fullName:$name}}')
request v 200 PATCH "/api/v1/workspaces/$id" "$body"
# endregion

# region journey-wallet-integrator-name-clear
for _ in {1..36}; do
  request w 200 GET "/api/v1/workspaces/$id?view=full"
  due=$(jq '[.standing.requirements[] | select(.neededFor | index("order"))]
    | length' <<<"$reply")
  if [[ $due == 0 ]]; then break; fi
  sleep 5
done
[[ $due == 0 ]]
# endregion

if [[ -n $quote_id && ${TETRAFI_PLACE_ORDER:-} == 1 ]]; then
# region journey-wallet-integrator-order
# A price lasts seconds, so ask again before you order. A venue may skip a request
# that comes right after the last one: wait a few seconds and ask once more.
for _ in {1..5}; do
  headers=("On-Behalf-Of: qa-run-$RUN_ID-w")
  request x 200 POST /api/v1/quotes "$quote"
  quote_id=$(jq -r '.quotes[0].quoteId // empty' <<<"$reply")
  if [[ -n $quote_id ]]; then break; fi
  sleep 3.5
done
[[ -n $quote_id ]]
order=$(jq -cn --arg id "$quote_id" '{kind:"quote",quoteId:$id}')
headers=("On-Behalf-Of: qa-run-$RUN_ID-w" "Idempotency-Key: $(uuidgen)")
request y 202 POST /api/v1/orders "$order"
order_id=$(jq -er '.orderId' <<<"$reply")
# endregion

# region journey-wallet-integrator-order-read
for _ in {1..30}; do
  headers=("On-Behalf-Of: qa-run-$RUN_ID-w")
  request z 200 GET "/api/v1/orders/$order_id"
  if jq -e '.terminal == true' <<<"$reply" >/dev/null; then break; fi
  sleep 2
done
jq -e --arg id "$order_id" '.orderId == $id and .terminal == true and .status == "filled"' <<<"$reply" >/dev/null
# endregion
else
  why=notAsked; if [[ -z $quote_id ]]; then why=noPrice; fi
  skip x "$why"; skip y "$why"; skip z "$why"
fi

# region journey-wallet-integrator-wallet-close
body=$(jq -cn --arg ref "qa-run-$RUN_ID-w" '{confirmReference:$ref}')
request aa 200 POST "/api/v1/workspaces/$id/close" "$body"
# endregion

# region journey-wallet-integrator-wallet-erase
request ab 202 POST "/api/v1/workspaces/$id/erasure-requests" "$body"
# endregion

# A requested order without a price wasn't placed. Finish the cleanup before reporting it.
if [[ ${TETRAFI_PLACE_ORDER:-} == 1 && -z $quote_id ]]; then exit 1; fi
