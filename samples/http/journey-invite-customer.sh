#!/usr/bin/env bash
# live-fixture: site-journey
# Invite the first person of a customer to your customer site with a sandbox app key, then
# take it back: end the invitation, close and erase the customer.
# TetraFi sends one email to INVITEE_EMAIL. Use an address you can read.
# Needs bash, curl 7.84+, jq, uuidgen and openssl, an app whose site is live, and a key with
# customers at write. Set TETRAFI_SIGNING_SECRET only for a key that signs. Use a fresh RUN_ID.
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
: "${INVITEE_EMAIL:?Set INVITEE_EMAIL}"
[[ $RUN_ID =~ ^[a-zA-Z0-9._-]{1,110}$ ]]

# The guides' helper, which here also prints a receipt for each call (step, path, status and
# request id, never a body) and stops the script at the first refusal.
exec 3>&1
tetrafi() {
  local method=$1 path=$2 body=${3:-} answer status request_id
  local args=("${@:4}" -w $'\n%{http_code} %header{x-request-id}')
  if [[ -n ${TETRAFI_SIGNING_SECRET:-} ]]; then
    answer=$(signed_curl "$method" "$path" "$body" "${args[@]}") || return
  else
    if [[ -n $body ]]; then
      args+=(-H 'Content-Type: application/json' --data-raw "$body")
    fi
    answer=$(tetrafi_plain "$method" "$path" \
      -H "X-API-Key: $TETRAFI_API_KEY" "${args[@]}") || return
  fi
  read -r status request_id <<<"${answer##*$'\n'}"
  answer=${answer%$'\n'*}
  jq -cn --arg step "$step" --arg method "$method" --arg path "$path" --argjson status "$status" \
    --arg requestId "$request_id" --arg code "$(jq -r '.error // empty' <<<"$answer")" '
    {step:$step,method:$method,
     path:($path | split("?")[0] | split("/") | map(
       if test("^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$|_")
       then "{id}" else . end) | join("/")),
     status:$status,code:($code|select(length>0) // null),requestId:$requestId}' >&3
  printf '%s\n' "$answer"
  (( status < 300 ))
}

reference="qa-run-$RUN_ID"
step=create
body=$(jq -cn --arg reference "$reference" '{reference: $reference,
  kind: "business", profile: {legalName: "Example Imports AG"}}')
created=$(tetrafi POST /api/v1/workspaces "$body")
customer_id=$(jq -er '.id' <<<"$created")

step=invite
# region site-invite
# Send the same key again only to retry: it sends no second email.
key=$(uuidgen)
body=$(jq -cn --arg email "$INVITEE_EMAIL" '{inviteeEmail: $email}')
invited=$(tetrafi POST \
  "/api/v1/workspaces/$customer_id/site-access/invitations" \
  "$body" -H "Idempotency-Key: $key")
# endregion
invitation_id=$(jq -er '.id' <<<"$invited")

step=invite-again
again=$(tetrafi POST "/api/v1/workspaces/$customer_id/site-access/invitations" \
  "$body" -H "Idempotency-Key: $key")
jq -e --arg id "$invitation_id" '.id == $id' <<<"$again"

step=withdraw
tetrafi DELETE \
  "/api/v1/workspaces/$customer_id/site-access/invitations/$invitation_id"

confirm=$(jq -cn --arg ref "$reference" '{confirmReference:$ref}')
step=close
tetrafi POST "/api/v1/workspaces/$customer_id/close" "$confirm"
step=erase
tetrafi POST "/api/v1/workspaces/$customer_id/erasure-requests" "$confirm"
