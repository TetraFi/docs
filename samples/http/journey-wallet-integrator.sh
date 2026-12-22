#!/usr/bin/env bash
# live-fixture: integrator-journey
# Serve one customer with a sandbox app key: create it, read and list it, edit it,
# pause and resume it, close it, then erase it. Check that no other app can read it.
# Then serve a customer you know only by wallet: create it, find it, close it.
# Needs bash, curl 7.84+, jq, uuidgen and openssl.
# Use a fresh RUN_ID and the id of a real customer of another app.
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
request() {
  local step=$1 expected=$2 method=$3 path=$4 body=${5:-} wanted=${6:-}
  local response status request_id code
  local args=(-w $'\n%{http_code}\n%header{x-request-id}')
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
    (if $step == "b" and $status == 201 then
       {customerId:(.id | select(type == "string" and test($uuid)))}
     else {} end)
  ' <<<"$reply"
  [[ $status == "$expected" && $code == "$wanted" ]]
}

# region journey-wallet-integrator-me
request a 200 GET /api/v1/me
jq -er '.keyId | select(type == "string" and length > 0)' <<<"$reply" >/dev/null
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
# The wallet your user connected. A random address stands in for it here.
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
request r 409 POST /api/v1/workspaces "$other" WALLET_HELD_BY_ANOTHER_WORKSPACE
# endregion

# region journey-wallet-integrator-wallet-close
body=$(jq -cn --arg ref "qa-run-$RUN_ID-w" '{confirmReference:$ref}')
request s 200 POST "/api/v1/workspaces/$id/close" "$body"
# endregion
