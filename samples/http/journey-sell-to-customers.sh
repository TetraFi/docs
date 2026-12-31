#!/usr/bin/env bash
# live-fixture: sell-journey
# Sell to one customer at your price with a sandbox app key: set your markup, create the
# customer, show it a price, order for it at the market, read the trade in your books and
# record both payments. Then close and erase the customer.
# It places one sandbox order and hedges it at your connected test exchange.
# Needs bash, curl 7.84+, jq, uuidgen and openssl. Use a fresh RUN_ID.
# The app and key need customers, quotes, orders, pricing and delivery at write, livePrices
# and trades at read, and venue trading on the key.
set -euo pipefail

helper="$(dirname "$0")/request-helper.sh"
if [[ ! -f $helper || ! -r $helper ]]; then
  echo 'Save request-helper.sh beside this script: https://github.com/TetraFi/docs/blob/main/samples/http/request-helper.sh' >&2
  exit 1
fi
source "$helper"

: "${TETRAFI_BASE_URL:?Set TETRAFI_BASE_URL}"
: "${TETRAFI_API_KEY:?Set TETRAFI_API_KEY}"
: "${TETRAFI_SIGNING_SECRET:?Set TETRAFI_SIGNING_SECRET}"
: "${RUN_ID:?Set RUN_ID}"
[[ $RUN_ID =~ ^[a-zA-Z0-9._-]{1,110}$ ]]

# The guides' helper, which here also prints a receipt for each call (step, path, status and
# request id, never a body) and stops the script at the first refusal.
exec 3>&1
tetrafi() {
  local method=$1 path=$2 body=${3:-} answer status request_id
  answer=$(signed_curl "$method" "$path" "$body" "${@:4}" \
    -w $'\n%{http_code} %header{x-request-id}') || return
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

customer="qa-run-$RUN_ID"

step=me
# region sell-app
me=$(tetrafi GET /api/v1/me)
jq -e '.dataScope == "sandbox"' <<<"$me"
workspace_id=$(jq -er '.workspaceId' <<<"$me")
app_id=$(jq -er '.integration.id' <<<"$me")
# endregion

step=markup
# region sell-markup
prices="/api/v1/workspaces/$workspace_id/integrations/$app_id/price-policy"
tetrafi GET "$prices" '' -D headers.txt
etag=$(awk 'tolower($1) == "etag:" { print $2 }' headers.txt | tr -d '\r')
tetrafi PATCH "$prices" '{"markupPpm":2500}' -H "If-Match: $etag"
# endregion

step=customer
# region sell-customer
body=$(jq -cn --arg reference "$customer" '{reference: $reference,
  kind: "business", profile: {legalName: "Example Imports AG"}}')
created=$(tetrafi POST /api/v1/workspaces "$body")
customer_id=$(jq -er '.id' <<<"$created")
# endregion

# TetraFi checks the name first, usually within a minute.
step=standing
for _ in {1..30}; do
  standing=$(tetrafi GET "/api/v1/workspaces/$customer_id?view=full")
  if jq -e '.standing.requirements == []' <<<"$standing"; then break; fi
  sleep 5
done
jq -e '.standing.requirements == []' <<<"$standing"

step=live-price
# region customer-live-price
tetrafi GET '/api/v1/prices?base=ETH&quote=USDT' '' \
  -H "On-Behalf-Of: $customer"
# endregion

# A new app's first price can take a few seconds.
step=estimate
for _ in {1..15}; do
  # region sell-estimate
  price=$(tetrafi GET \
    '/api/v1/prices?base=ETH&quote=USDT&side=buy&sellAmount=30' '' \
    -H "On-Behalf-Of: $customer")
  jq '.orderEstimate // .orderProblem' <<<"$price"
  # endregion
  if jq -e '.orderEstimate' <<<"$price"; then break; fi
  sleep 3
done
jq -e '.orderEstimate' <<<"$price"

step=buy-estimate
# region customer-buy-estimate
price=$(tetrafi GET \
  '/api/v1/prices?base=ETH&quote=USDT&side=buy&buyAmount=0.01' '' \
  -H "On-Behalf-Of: $customer")
jq '.orderEstimate // .orderProblem' <<<"$price"
# endregion
jq -e '.orderEstimate' <<<"$price"

step=order
# region sell-order
# Send the same key again only to retry this order.
key=$(uuidgen)
order='{"kind":"market","sell":{"asset":"USDT"},"buy":{"asset":"ETH"},'
order+='"sellAmount":"30","slippageBps":200}'
placed=$(tetrafi POST /api/v1/orders "$order" \
  -H "On-Behalf-Of: $customer" -H "Idempotency-Key: $key")
order_id=$(jq -er '.orderId' <<<"$placed")
# endregion

step=order-read
# region sell-order-read
for _ in {1..45}; do
  order=$(tetrafi GET "/api/v1/orders/$order_id" '' \
    -H "On-Behalf-Of: $customer")
  if jq -e '.terminal and (.confirming | not)' <<<"$order"; then break; fi
  sleep 2
done
# endregion
jq -e '.terminal and (.confirming | not) and .status == "filled"' <<<"$order"

# A fill can take a moment to reach the list.
step=follow
seen=''
for _ in {1..20}; do
  # region sell-follow
  # $seen is the last executionId you stored, empty on the first run.
  events="/api/v1/workspaces/$workspace_id/events?source=executions"
  page=$(tetrafi GET "$events&limit=100${seen:+&cursor=$seen}")
  jq -c '.items[].data | {executionId, kind, orderId,
    customerReference, orderOver, paidInAll, receivedInAll}' <<<"$page"
  # Store the executions first, then the place to read on from.
  seen=$(jq -r --arg seen "$seen" \
    '.items[-1].data.executionId // $seen' <<<"$page")
  jq '.nextCursor' <<<"$page"
  # endregion
  if jq -e --arg id "$order_id" 'any(.items[].data; .orderId == $id)' <<<"$page"; then break; fi
  sleep 1.5
done
jq -e --arg id "$order_id" 'any(.items[].data; .orderId == $id)' <<<"$page"

step=trades
# region sell-trades
trades=$(tetrafi GET \
  "/api/v1/workspaces/$workspace_id/trades?customer=$customer")
trade_id=$(jq -er --arg id "$order_id" \
  '.items[] | select(.tradeId == $id) | .tradeId' <<<"$trades")
# endregion

step=received
# region sell-received
tetrafi PUT \
  "/api/v1/workspaces/$customer_id/trades/$trade_id/marks/received" \
  '{"note":"wire 2026-12-24/0042"}'
# endregion

step=paid
# region sell-paid
tetrafi PATCH "/api/v1/workspaces/$customer_id/trades/$trade_id" \
  '{"delivery":{"reference":"payment 0042"}}'
# endregion

confirm=$(jq -cn --arg ref "$customer" '{confirmReference:$ref}')
step=close
tetrafi POST "/api/v1/workspaces/$customer_id/close" "$confirm"
step=erase
tetrafi POST "/api/v1/workspaces/$customer_id/erasure-requests" "$confirm"
