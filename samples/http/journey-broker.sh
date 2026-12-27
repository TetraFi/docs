#!/usr/bin/env bash
# live-fixture: broker-journey
# Serve customers you verify yourself with a sandbox app key: create a business and a
# person, record what you verified, ask for prices for them, pause and resume one,
# then close and erase both.
# If you set SELL_ASSET, the script places two sandbox orders for one customer
# and hedges them at your connected venues. Set BUY_ASSET and SELL_AMOUNT to
# choose what to buy and how much to sell each time. It records one payment
# reference on both trades to show how one payment can cover both.
# Needs bash, curl 7.84+, jq, uuidgen and openssl. Use a fresh RUN_ID.
# Even without a pair, the app and key need customers, quotes, orders, pause and
# delivery at write, and trades at read.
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
uuid='^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
[[ $RUN_ID =~ ^[a-zA-Z0-9._-]{1,110}$ ]]

# Make one request. Keep the body in memory and print only the receipt.
# Extra headers (Idempotency-Key, On-Behalf-Of) go in the headers array.
headers=()
call() {
  local step=$1 method=$2 path=$3 body=${4:-} response request_id header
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
    --arg requestId "$request_id" --arg method "$method" --arg path "$path" '
    {step:$step,method:$method,
     path:($path | split("?")[0] | split("/") | map(
       if test("^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$|_")
       then "{id}" else . end) | join("/")),
     status:$status,code:($code|select(length>0) // null),requestId:$requestId}'
}
request() {
  local step=$1 expected=$2 method=$3 path=$4 body=${5:-} wanted=${6:-}
  call "$step" "$method" "$path" "$body"
  [[ $status == "$expected" && $code == "$wanted" ]]
}
# A key sends one live quote request every 3 seconds.
pace() { sleep "${TETRAFI_PACE_SECONDS:-3.5}"; }
check() { jq -e "$@" <<<"$reply" >/dev/null; }

# region journey-broker-me
request me 200 GET /api/v1/me
check '.dataScope == "sandbox" and .integration.type == "customers" and .integration.status == "active"'
# Remember today's date for the statement, even if an order finishes tomorrow.
from=$(date -u +%FT00:00:00Z)
# endregion

# region journey-broker-business
reference="qa-run-$RUN_ID"
business=$(jq -cn --arg ref "$reference" '
  {reference:$ref,kind:"business",name:"Plumbridge Orchard",
   profile:{legalName:"Plumbridge Orchard Supplies Ltd",country:"GB"},
   metadata:{desk:"emea"}}')
request create-business 201 POST /api/v1/workspaces "$business"
id=$(jq -er '.id' <<<"$reply")
[[ $id =~ $uuid ]]
# endregion

# region journey-broker-replay
request create-again 200 POST /api/v1/workspaces "$business"
check --arg id "$id" '.id == $id'
# endregion

# region journey-broker-conflict
request create-changed 409 POST /api/v1/workspaces \
  "$(jq -c '.metadata.desk = "apac"' <<<"$business")" WORKSPACE_FIELDS_DIFFER
check '.details.fields == ["metadata"]'
# endregion

# region journey-broker-attest
# What your own provider verified, and when. Never send a document.
evidence=$(jq -cn --arg id "check-$RUN_ID" --arg on "$(date -u +%F)" '
  {declarationVersion:"integrator-identity-declaration/v1",
   provider:"example-kyb",verificationId:$id,verifiedOn:$on,
   subjectKind:"company",riskRating:"low",
   verifiedFields:["legalName","countryOfIncorporation"]}')
headers=("Idempotency-Key: attest-$RUN_ID")
request attest-business 201 POST "/api/v1/workspaces/$id/evidence" "$evidence"
check '.status == "live"'
evidence_id=$(jq -er '.evidenceId' <<<"$reply")
# endregion

headers=("Idempotency-Key: attest-$RUN_ID")
request attest-again 201 POST "/api/v1/workspaces/$id/evidence" "$evidence"
check --arg id "$evidence_id" '.evidenceId == $id'

# region journey-broker-attest-refused
request attest-future 422 POST "/api/v1/workspaces/$id/evidence" \
  "$(jq -c '.verifiedOn = "2999-01-01"' <<<"$evidence")" \
  IDENTITY_EVIDENCE_INVALID
check '.details.field == "verifiedOn"'
# endregion

# region journey-broker-person
person=$(jq -cn --arg ref "$reference-p" '
  {reference:$ref,kind:"individual",
   profile:{fullName:"Quillmarsh Adabel Ordway",country:"GB"}}')
request create-person 201 POST /api/v1/workspaces "$person"
person_id=$(jq -er '.id' <<<"$reply")
[[ $person_id =~ $uuid ]]
request attest-person 201 POST "/api/v1/workspaces/$person_id/evidence" \
  "$(jq -c '.subjectKind = "person" | .provider = "example-kyc"
    | .verifiedFields = ["fullName","dateOfBirth"]' <<<"$evidence")"
# endregion

# region journey-broker-standing
# TetraFi checks each name, usually within a minute. Live prices don't wait for it; quotes and orders do.
ready() {
  local customer=$1 tier=$2 step=$3 try
  for try in $(seq 1 30); do
    request "$step" 200 GET "/api/v1/workspaces/$customer?view=full"
    check --arg tier "$tier" '.standing.tier == $tier'
    if check '.standing.requirements == []'; then return 0; fi
    # Anything but the name check is yours to act on.
    check 'all(.standing.requirements[]; .code == "SCREENING_PENDING"
      and .awaitingActionFrom == "tetrafi")'
    sleep 10
  done
  echo 'The name check is still open' >&2
  return 1
}
ready "$id" verifiedCompany standing-business
ready "$person_id" verifiedPerson standing-person
# endregion

# region journey-broker-nameless
request create-nameless 201 POST /api/v1/workspaces \
  "$(jq -cn --arg ref "$reference-n" '{reference:$ref}')"
nameless_id=$(jq -er '.id' <<<"$reply")
request standing-nameless 200 GET "/api/v1/workspaces/$nameless_id?view=full"
check '.standing.requirements[0] | .awaitingActionFrom == "integrator"
  and .nextAction.method == "PATCH"'
# endregion

pair=$(jq -cn --arg sell "${SELL_ASSET:-USDC}" --arg buy "${BUY_ASSET:-USDT}" \
  --arg amount "${SELL_AMOUNT:-10}" \
  '{kind:"pair",sell:{asset:$sell},buy:{asset:$buy},sellAmount:$amount}')
firm=$(jq -c '.types = ["firm"]' <<<"$pair")

# region journey-broker-indicative
pace
# Without a customer you get an indicative price, which nobody can order on.
request price-indicative 200 POST /api/v1/quotes "$pair"
check '.quotes == []'
# endregion

# region journey-broker-firm-needs-customer
request price-firm-unnamed 400 POST /api/v1/quotes "$firm" \
  ON_BEHALF_OF_REQUIRED
# endregion

# region journey-broker-unknown-customer
pace
headers=("On-Behalf-Of: $reference-nobody")
request price-unknown 404 POST /api/v1/quotes "$firm" WORKSPACE_NOT_FOUND
# endregion

# region journey-broker-order-needs-customer
no_quote=$(jq -cn '{kind:"quote",quoteId:"q_01ARZ3NDEKTSV4RRFFQ69G5FAV"}')
headers=("Idempotency-Key: unnamed-$RUN_ID")
request order-unnamed 400 POST /api/v1/orders "$no_quote" ON_BEHALF_OF_REQUIRED
# endregion

headers=("Idempotency-Key: unknown-$RUN_ID" "On-Behalf-Of: $reference")
request order-unknown-quote 404 POST /api/v1/orders "$no_quote" QUOTE_NOT_FOUND

if [[ -n ${SELL_ASSET:-} ]]; then
  # A firm quote for one customer. It lives a few seconds, so ask when they are ready.
  price() {
    local step=$1 customer=$2 try
    for try in 1 2 3 4 5; do
      pace
      headers=("On-Behalf-Of: $customer")
      request "$step" 200 POST /api/v1/quotes "$firm"
      # One price, from your app: the answer names none of your venues.
      quote_id=$(jq -r '.quotes[0].quoteId // empty' <<<"$reply")
      if [[ -n $quote_id ]]; then return 0; fi
    done
    echo 'No firm price for this pair' >&2
    return 1
  }
  take() { jq -cn --arg id "$quote_id" '{kind:"quote",quoteId:$id}'; }

  price price-nameless "$reference-n"
  headers=("Idempotency-Key: nameless-$RUN_ID" "On-Behalf-Of: $reference-n")
  request order-nameless 403 POST /api/v1/orders "$(take)" CAPABILITY_BLOCKED

  # region journey-broker-paused-order
  price price-before-pause "$reference"
  request pause-before-order 200 POST "/api/v1/workspaces/$id/pause" \
    '{"reason":"customerRequest"}'
  headers=("Idempotency-Key: paused-$RUN_ID" "On-Behalf-Of: $reference")
  request order-paused 409 POST /api/v1/orders "$(take)" TRADING_PAUSED
  request resume-before-order 200 POST "/api/v1/workspaces/$id/resume"
  # endregion

  # region journey-broker-order
  # TetraFi hedges at your venue first, then books your customer's trade.
  price price-business "$reference"
  order=$(take)
  headers=("Idempotency-Key: order-$RUN_ID" "On-Behalf-Of: $reference")
  request order 202 POST /api/v1/orders "$order"
  order_id=$(jq -er '.orderId' <<<"$reply")
  # endregion

  # region journey-broker-order-replay
  # The same key and body: the same order, never a second hedge.
  headers=("Idempotency-Key: order-$RUN_ID" "On-Behalf-Of: $reference")
  call order-again POST /api/v1/orders "$order"
  [[ $status == 200 || $status == 202 ]]
  check --arg id "$order_id" '.orderId == $id'
  # endregion

  # region journey-broker-order-read
  for _ in $(seq 1 30); do
    headers=("On-Behalf-Of: $reference")
    request order-read 200 GET "/api/v1/orders/$order_id"
    if check '.terminal == true'; then break; fi
    sleep 2
  done
  check --arg id "$order_id" '.orderId == $id and .terminal == true and .status == "filled"'
  # endregion

  # A second order, so that one payment to your customer can cover both.
  price price-second "$reference"
  headers=("Idempotency-Key: second-$RUN_ID" "On-Behalf-Of: $reference")
  request order-second 202 POST /api/v1/orders "$(take)"
  second_id=$(jq -er '.orderId' <<<"$reply")
  [[ $second_id != "$order_id" ]]
  for _ in $(seq 1 30); do
    headers=("On-Behalf-Of: $reference")
    request order-second-read 200 GET "/api/v1/orders/$second_id"
    if check '.terminal == true'; then break; fi
    sleep 2
  done
  check --arg id "$second_id" '.orderId == $id and .terminal == true and .status == "filled"'

  # region journey-broker-confirmation
  # The confirmation your customer gets: when it was booked, and who traded with them.
  request trades 200 GET "/api/v1/workspaces/$id/trades?limit=10"
  check '(.items | length == 2) and ([.items[].tradeId | select(type == "string" and length > 0)] | unique | length == 2)'
  trades=$(jq -er '.items[].tradeId' <<<"$reply")
  while IFS= read -r trade; do
    request trade-confirmation 200 GET "/api/v1/workspaces/$id/trades/$trade"
    check '.confirmation.bookedAt != null'
  done <<<"$trades"
  # endregion

  # region journey-broker-delivery
  # You pay your customer yourself. One bank payment can cover several trades: record
  # its reference on each. It is a note, and changes nothing else about the trade.
  delivery=$(jq -cn --arg ref "payment-$RUN_ID" '{delivery:{reference:$ref}}')
  while IFS= read -r trade; do
    request delivery 200 PATCH "/api/v1/workspaces/$id/trades/$trade" "$delivery"
    check --arg ref "payment-$RUN_ID" '.delivery.reference == $ref'
  done <<<"$trades"
  # endregion

  headers=("On-Behalf-Of: $reference")
  request orders-one 200 GET '/api/v1/orders?limit=10'
  check --arg first "$order_id" --arg second "$second_id" \
    '[.items[].orderId] | sort == ([$first, $second] | sort)'
  # Another customer of yours never sees it.
  headers=("On-Behalf-Of: $reference-p")
  request orders-other-customer 200 GET '/api/v1/orders?limit=10'
  check '.items == []'
else
  # Say which steps did not run, so nobody reads this run as having proven them.
  for step in price-nameless order-nameless order-paused order order-again \
    order-read order-second trade-confirmation delivery orders-one; do
    jq -cn --arg step "$step" '{step:$step,skipped:"noHedgeVenue"}'
  done
  # region journey-broker-no-orders
  headers=("On-Behalf-Of: $reference")
  request orders-none 200 GET '/api/v1/orders?limit=10'
  check '.items == []'
  # endregion
fi

# region journey-broker-statement
# Use midnight UTC on the day you started, even when the second trade came the next day.
statement="/api/v1/workspaces/$id/trades?format=csv&from=$from"
if [[ -n ${TETRAFI_SIGNING_SECRET:-} ]]; then
  csv=$(tetrafi GET "$statement" '' -w $'\n%{http_code}')
else
  csv=$(tetrafi_plain GET "$statement" \
    -H "X-API-Key: $TETRAFI_API_KEY" -w $'\n%{http_code}')
fi
[[ ${csv##*$'\n'} == 200 ]]
# One line for each trade, below the line that names the columns.
for trade in ${trades:-}; do [[ $csv == *"$trade"* ]]; done
jq -cn '{step:"statement",method:"GET",path:"/api/v1/workspaces/{id}/trades",
  status:200,code:null,requestId:null}'
# endregion

request delivery-no-trade 404 PATCH \
  "/api/v1/workspaces/$id/trades/$(uuidgen | tr '[:upper:]' '[:lower:]')" \
  '{"delivery":{"reference":"no-such-trade"}}' TRADE_NOT_FOUND

# region journey-broker-pause
request pause 200 POST "/api/v1/workspaces/$id/pause" \
  '{"reason":"customerRequest"}'
check '.platformStatus == "suspended"'
pace
headers=("On-Behalf-Of: $reference")
request price-paused 409 POST /api/v1/quotes "$firm" TRADING_PAUSED
check '.details.pausedBy == "integrator" and .details.scope == "workspace"'
request resume 200 POST "/api/v1/workspaces/$id/resume"
check '.platformStatus == "active"'
# endregion

# Prices are open to them again.
pace
headers=("On-Behalf-Of: $reference")
request price-resumed 200 POST /api/v1/quotes "$firm"

request revoke-evidence 200 POST \
  "/api/v1/workspaces/$id/evidence/$evidence_id/revoke"
check '.status == "revoked"'

request close-unconfirmed 409 POST "/api/v1/workspaces/$id/close" \
  '{"confirmReference":"another-customer"}' WORKSPACE_CLOSE_CONFIRMATION_MISMATCH

# region journey-broker-close
confirm=$(jq -cn --arg ref "$reference" '{confirmReference:$ref}')
request close-business 200 POST "/api/v1/workspaces/$id/close" "$confirm"
check '.platformStatus == "deactivated"'
# endregion

pace
headers=("On-Behalf-Of: $reference")
request price-closed 409 POST /api/v1/quotes "$firm" WORKSPACE_CLOSED

# region journey-broker-erase
request erase-business 202 POST "/api/v1/workspaces/$id/erasure-requests" \
  "$confirm"
erasure_id=$(jq -er '.requestId' <<<"$reply")
for _ in $(seq 1 30); do
  request erasure-read 200 GET \
    "/api/v1/workspaces/$id/erasure-requests/$erasure_id"
  if check '.status == "completed"'; then break; fi
  check '.status == "pending" or .status == "inProgress"'
  sleep 10
done
check '.status == "completed"'
# endregion

# region journey-broker-reference-kept
request create-erased 409 POST /api/v1/workspaces "$business" \
  WORKSPACE_REFERENCE_TAKEN
check '.details.reason == "erased"'
# endregion

for suffix in p n; do
  customer=$person_id
  if [[ $suffix == n ]]; then customer=$nameless_id; fi
  confirm=$(jq -cn --arg ref "$reference-$suffix" '{confirmReference:$ref}')
  request "close-$suffix" 200 POST "/api/v1/workspaces/$customer/close" "$confirm"
  request "erase-$suffix" 202 POST \
    "/api/v1/workspaces/$customer/erasure-requests" "$confirm"
done
