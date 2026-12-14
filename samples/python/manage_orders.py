"""The Manage orders guides' calls: read, list and trace an order; cancel one or several; settle a
held route; adjust; retry a placement safely and recover an order by its quote. Each region is one
step a guide shows; `call` is the request helper (request_helper.py), shown once per page in
"Set up the request helper".

Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET, TETRAFI_WORKSPACE_ID, TETRAFI_ORDER_ID (an order of
yours) and TETRAFI_QUOTE_ID (a quote of yours); TETRAFI_BASE_URL is optional. Calls that cancel,
adjust or place run only with TETRAFI_PLACE_ORDER=1.
"""
import json, os, secrets, sys
from request_helper import call

# region order-status
order = call("GET", f"/api/v1/orders/{os.environ['TETRAFI_ORDER_ID']}")
print(json.dumps(order, indent=2))
# endregion

# region orders-list
# Newest first, a page at a time, until nextCursor reads null.
path = "/api/v1/orders?limit=20"
while path:
    page = call("GET", path)
    print(json.dumps(page, indent=2))
    cursor = page["nextCursor"]
    path = cursor and f"/api/v1/orders?limit=20&cursor={cursor}"
# endregion

# region order-history
workspace = os.environ["TETRAFI_WORKSPACE_ID"]
history = call("GET", f"/api/v1/workspaces/{workspace}/events"
                      f"?subjectType=order&subjectId={order['orderId']}")
print(json.dumps(history, indent=2))
# endregion

# region order-recover-by-quote
quote_id = os.environ["TETRAFI_QUOTE_ID"]
found = call("GET", f"/api/v1/orders/by-quote/{quote_id}")
print(json.dumps(found, indent=2))
# endregion

if os.environ.get("TETRAFI_PLACE_ORDER") != "1":
    print("Stopped before changing orders: set TETRAFI_PLACE_ORDER=1.", file=sys.stderr)
    sys.exit(0)

# region order-cancel
order_id = os.environ["TETRAFI_ORDER_ID"]
cancel_key = secrets.token_hex(16)  # a cancel takes its own key
cancelled = call("POST", f"/api/v1/orders/{order_id}/cancel", None,
                 {"Idempotency-Key": cancel_key})
print(json.dumps(cancelled, indent=2))
# endregion

# region order-cancel-replay
# Sent again under the same key: the first answer again, nothing cancelled
# twice.
again = call("POST", f"/api/v1/orders/{order_id}/cancel", None,
             {"Idempotency-Key": cancel_key})
print(json.dumps(again, indent=2))
# endregion

# region order-cancel-refused
# A new cancel of an order that already ended is refused.
try:
    call("POST", f"/api/v1/orders/{order_id}/cancel", None,
         {"Idempotency-Key": secrets.token_hex(16)})
except SystemExit as refused:
    print(refused)
# endregion

# region orders-cancel-many
# Every working order holding your reference, even one whose placement
# timed out. {} cancels every working order of the workspace.
result = call("POST", "/api/v1/orders:cancel", {"clientOrderId": "bot-0001"},
              {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(result, indent=2))
# endregion

# region order-held-route
# Only a held two-leg route can be completed (retry) or sold back.
try:
    call("POST", f"/api/v1/orders/{order_id}/retry", None,
         {"Idempotency-Key": secrets.token_hex(16)})
except SystemExit as refused:
    print(refused)
# endregion

# region order-adjust
# A new price on a working limit order: the new total quantity and
# price, on the venue's lot step and tick.
order_id = os.environ["TETRAFI_ORDER_ID"]
adjusted = call("POST", f"/api/v1/orders/{order_id}/adjust",
                {"limitPrice": "1450.1", "quantity": "0.003"},
                {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(adjusted, indent=2))
# endregion

# region order-idempotent-replay
# A timeout, a 5xx, 409 IDEMPOTENCY_* or an unreadable answer does not
# prove the order failed: send the same key and body again.
key = secrets.token_hex(16)
body = {"kind": "quote", "quoteId": os.environ["TETRAFI_QUOTE_ID"]}
first = call("POST", "/api/v1/orders", body, {"Idempotency-Key": key})
# The same body and key again: the same order, and nothing else placed.
again = call("POST", "/api/v1/orders", body, {"Idempotency-Key": key})
print(again["orderId"] == first["orderId"], json.dumps(again, indent=2))
# endregion

# region order-idempotency-conflict
# The same key with a different body places nothing.
try:
    call("POST", "/api/v1/orders", {**body, "clientOrderId": "bot-0002"},
         {"Idempotency-Key": key})
except SystemExit as refused:
    print(refused)
# endregion
