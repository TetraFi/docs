#!/usr/bin/env bash
# The Manage orders guides' calls: read, list and trace an order; adjust it; cancel one or several;
# settle a held route; retry a placement safely and recover an order by its quote. Each region is one
# step a guide shows; `tetrafi` is the request helper (request-helper.sh), shown once per page in
# "Set up the request helper".
#
# Needs bash, curl, jq and openssl. Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET,
# TETRAFI_WORKSPACE_ID, TETRAFI_ORDER_ID (an order of yours) and TETRAFI_QUOTE_ID (a quote of
# yours); TETRAFI_BASE_URL is optional. Calls that adjust, cancel or place run only with
# TETRAFI_PLACE_ORDER=1, on a working limit order. TETRAFI_CLIENT_ORDER_ID is the reference you
# placed an order with; without it the run makes one, which no order holds, so nothing is cancelled
# by reference.
set -euo pipefail
source "$(dirname "$0")/request-helper.sh"

# region order-status
tetrafi GET "/api/v1/orders/$TETRAFI_ORDER_ID"
# endregion

# region order-parts
tetrafi GET "/api/v1/orders/$TETRAFI_ORDER_ID?fields=orderId,status,parts"
# endregion

# region orders-list
# Newest first, a page at a time, until nextCursor reads null.
path='/api/v1/orders?limit=20'
while [[ -n $path ]]; do
  page=$(tetrafi GET "$path")
  echo "$page"
  cursor=$(jq -r '.nextCursor // empty' <<<"$page")
  path=${cursor:+/api/v1/orders?limit=20&cursor=$cursor}
done
# endregion

# region order-history
tetrafi GET "/api/v1/workspaces/$TETRAFI_WORKSPACE_ID/events?subjectType=order\
&subjectId=$TETRAFI_ORDER_ID"
# endregion

# region order-recover-by-quote
tetrafi GET "/api/v1/orders/by-quote/$TETRAFI_QUOTE_ID"
# endregion

if [[ ${TETRAFI_PLACE_ORDER:-} != 1 ]]; then
  echo 'Stopped before changing orders: set TETRAFI_PLACE_ORDER=1.' >&2
  exit 0
fi

# A reference names one order for good, so each run makes its own.
: "${TETRAFI_CLIENT_ORDER_ID:=bot-$(openssl rand -hex 4)}"

# wait_until JQ_TEST: read the order until the venue confirmed the last change.
wait_until() {
  for _ in {1..30}; do
    sleep 2
    order=$(tetrafi GET "/api/v1/orders/$TETRAFI_ORDER_ID")
    if jq -e "$1" <<<"$order" >/dev/null; then return; fi
  done
  echo "Order $TETRAFI_ORDER_ID did not settle in a minute" >&2
  exit 1
}

# region order-adjust
# A new price on a working limit order: the new total quantity and
# price, on the venue's lot step and tick.
tetrafi POST "/api/v1/orders/$TETRAFI_ORDER_ID/adjust" \
  '{"limitPrice":"1450.1","quantity":"0.003"}' \
  -H "Idempotency-Key: $(openssl rand -hex 16)"
# endregion

wait_until '.orderId and .pendingAction == null' # the venue confirms the new terms

# region order-cancel
cancel_key=$(openssl rand -hex 16) # a cancel takes its own key
tetrafi POST "/api/v1/orders/$TETRAFI_ORDER_ID/cancel" '' \
  -H "Idempotency-Key: $cancel_key"
# endregion

# region order-cancel-replay
# Sent again under the same key: the order as it stands now, nothing
# cancelled twice.
tetrafi POST "/api/v1/orders/$TETRAFI_ORDER_ID/cancel" '' \
  -H "Idempotency-Key: $cancel_key"
# endregion

# region orders-cancel-many
# The working order you placed with this reference, even if its placement
# timed out. {} cancels every working order of the workspace.
tetrafi POST '/api/v1/orders:cancel' \
  '{"clientOrderId":"'$TETRAFI_CLIENT_ORDER_ID'"}' \
  -H "Idempotency-Key: $(openssl rand -hex 16)"
# endregion

wait_until '.terminal' # until then, a new cancel answers 202 again

# region order-cancel-refused
# A new cancel of an order that already ended is refused.
tetrafi POST "/api/v1/orders/$TETRAFI_ORDER_ID/cancel" '' \
  -H "Idempotency-Key: $(openssl rand -hex 16)"
# endregion

# region order-held-route
# Only a held two-leg route can be completed (retry) or sold back.
tetrafi POST "/api/v1/orders/$TETRAFI_ORDER_ID/retry" '' \
  -H "Idempotency-Key: $(openssl rand -hex 16)"
# endregion

# region order-idempotent-replay
# A timeout, a 5xx, 409 IDEMPOTENCY_* or an unreadable answer does not
# prove the order failed: send the same key and body again.
key=$(openssl rand -hex 16)
body='{"kind":"quote","quoteId":"'$TETRAFI_QUOTE_ID'"}'
tetrafi POST /api/v1/orders "$body" -H "Idempotency-Key: $key"
# The same body and key again: the same order, and nothing else placed.
tetrafi POST /api/v1/orders "$body" -H "Idempotency-Key: $key" -i
# endregion

# region order-idempotency-conflict
# The same key with a different body places nothing.
other='{"kind":"quote","quoteId":"'$TETRAFI_QUOTE_ID'",
  "clientOrderId":"bot-'$(openssl rand -hex 4)'"}'
tetrafi POST /api/v1/orders "$other" -H "Idempotency-Key: $key"
# endregion
