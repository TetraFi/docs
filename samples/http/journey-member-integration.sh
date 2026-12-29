#!/usr/bin/env bash
# live-fixture: member-journey
# Run a member app for your own team with its sandbox key: create a managed trader,
# list it, change its role, check who the app may act for, then remove it.
# Needs bash, curl 7.84+, jq and (for a signing key) openssl.
# The app and key need members, quotes and orders at write. The app must be able
# to give Trader but not Viewer. Use a fresh RUN_ID and the member id of a
# colleague in the app's audience who has never approved it.
set -euo pipefail

helper="$(dirname "$0")/request-helper.sh"
if [[ ! -f $helper || ! -r $helper ]]; then
  echo 'Save request-helper.sh beside this script: https://github.com/TetraFi/docs/blob/main/samples/http/request-helper.sh' >&2
  exit 1
fi
source "$helper"

: "${TETRAFI_BASE_URL:?Set TETRAFI_BASE_URL}"
: "${TETRAFI_API_KEY:?Set TETRAFI_API_KEY}"
: "${TETRAFI_WORKSPACE_ID:?Set TETRAFI_WORKSPACE_ID}"
: "${RUN_ID:?Set RUN_ID}"
: "${MEMBER_WITH_LOGIN:?Set MEMBER_WITH_LOGIN}"
uuid='^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
[[ $TETRAFI_WORKSPACE_ID =~ $uuid && $MEMBER_WITH_LOGIN =~ $uuid ]]
[[ $RUN_ID =~ ^[a-zA-Z0-9._-]{1,100}$ ]]
members="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID/members"

# Make one request. Keep the body in memory and print only the receipt.
# Extra headers (Idempotency-Key, On-Behalf-Of) go in the headers array.
headers=()
request() {
  local step=$1 expected=$2 method=$3 path=$4 body=${5:-} wanted=${6:-}
  local response request_id code header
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
  jq -cn --arg step "$step" --argjson status "$status" --arg code "$code" \
    --arg requestId "$request_id" \
    '{step:$step,status:$status,code:($code|select(length>0) // null),
      requestId:$requestId}'
  [[ $status == "$expected" && $code == "$wanted" ]]
}

# region journey-member-integration-me
request a 200 GET /api/v1/me
jq -er '.keyId | select(type == "string" and length > 0)' <<<"$reply" >/dev/null
# endregion

# region journey-member-integration-create
reference="desk-run-$RUN_ID"
body=$(jq -cn --arg ref "$reference" \
  '{managed:{reference:$ref,profile:{displayName:"Desk run"}},
    role:{kind:"builtIn",value:"Trader"}}')
headers=("Idempotency-Key: create-$RUN_ID")
request b 201 POST "$members" "$body"
id=$(jq -er '.userId' <<<"$reply")
name_check=$(jq -r '.nameCheck // empty' <<<"$reply")
[[ $id =~ $uuid ]]
jq -e '.status == "managed"' <<<"$reply" >/dev/null
# endregion

# region journey-member-integration-replay
headers=("Idempotency-Key: create-$RUN_ID")
request c 201 POST "$members" "$body"
[[ $(jq -er '.userId' <<<"$reply") == "$id" ]]
# endregion

# region journey-member-integration-taken
headers=("Idempotency-Key: again-$RUN_ID")
request d 409 POST "$members" "$body" MEMBER_IDENTIFIER_TAKEN
jq -e --arg id "$id" '.details.resourceId == $id' <<<"$reply" >/dev/null
# endregion

# region journey-member-integration-role-refused
admin=$(jq -cn --arg ref "admin-$RUN_ID" \
  '{managed:{reference:$ref},role:{kind:"builtIn",value:"Admin"}}')
headers=("Idempotency-Key: admin-$RUN_ID")
request e 422 POST "$members" "$admin" MEMBER_ROLE_NOT_ALLOWED
# endregion

# region journey-member-integration-list
request f 200 GET "$members?limit=100"
jq -e --arg id "$id" '[.items[] | select(.userId == $id)] | length == 1' \
  <<<"$reply" >/dev/null
# endregion

# region journey-member-integration-re-role
viewer='{"role":{"kind":"builtIn","value":"Viewer"}}'
request g 422 PATCH "$members/$id" "$viewer" MEMBER_ROLE_NOT_ALLOWED
trader='{"role":{"kind":"builtIn","value":"Trader"}}'
request h 200 PATCH "$members/$id" "$trader"
# endregion

# region journey-member-integration-acting-for
quote='{"kind":"pair","sell":{"asset":"USDC"},'
quote+='"buy":{"asset":"USDT"},"sellAmount":"10"}'
# TetraFi checks a new member's name first, usually within seconds.
for attempt in {1..20}; do
  headers=("On-Behalf-Of: $reference")
  if request i 200 POST /api/v1/quotes "$quote"; then break; fi
  if [[ $status != 403 || $attempt == 20 ]] ||
    ! jq -e --arg check "$name_check" '
      (.error == "WORKSPACE_CANNOT_TRADE_NOT_SENT" and $check == "inProgress")
      or (.error == "CAPABILITY_BLOCKED" and (.details.capabilityBlockers |
        length > 0 and all(.code == "SCREENING_PENDING" and
                           .currentlyDue == ["screening"])))
    ' <<<"$reply" >/dev/null; then
    jq -r '.message // .error' <<<"$reply" >&2
    exit 1
  fi
  sleep 2
done
jq -e 'has("quoteRequestId")' <<<"$reply" >/dev/null
# endregion

# region journey-member-integration-acting-refused
request j 400 POST /api/v1/quotes "$quote" ON_BEHALF_OF_REQUIRED
headers=("On-Behalf-Of: nobody-$RUN_ID")
request k 403 POST /api/v1/quotes "$quote" MEMBER_NOT_ACTIVE
jq -e '.details.reason == "notAMember"' <<<"$reply" >/dev/null
headers=("On-Behalf-Of: $MEMBER_WITH_LOGIN")
request l 403 POST /api/v1/quotes "$quote" MEMBER_NOT_DELEGATED
jq -e '.details.reason == "notApproved"' <<<"$reply" >/dev/null
# endregion

# region journey-member-integration-remove
request m 200 DELETE "$members/$id"
request n 404 DELETE "$members/$id" '' MEMBER_NOT_FOUND
# endregion

# region journey-member-integration-reference-kept
headers=("Idempotency-Key: reuse-$RUN_ID")
request o 409 POST "$members" "$body" MEMBER_IDENTIFIER_TAKEN
# endregion
