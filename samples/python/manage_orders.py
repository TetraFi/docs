"""The Manage orders guides' calls: read, list and trace an order; adjust it; cancel one or several;
settle a held route; retry a placement safely and recover an order by its quote. Each region is one
step a guide shows; `call` is the request helper (request_helper.py), shown once per page in
"Set up the request helper".

Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET, TETRAFI_WORKSPACE_ID, TETRAFI_ORDER_ID (an order of
yours) and TETRAFI_QUOTE_ID (a quote of yours); TETRAFI_BASE_URL is optional. Calls that adjust,
cancel or place run only with TETRAFI_PLACE_ORDER=1, on a working limit order. TETRAFI_CLIENT_ORDER_ID
is the reference you placed an order with; without it the run makes one, which no order holds, so
nothing is cancelled by reference.
"""
import json, os, secrets, sys, time
from request_helper import call

# region order-status
order = call("GET", f"/api/v1/orders/{os.environ['TETRAFI_ORDER_ID']}")
print(json.dumps(order, indent=2))
# endregion

# region order-parts
parts = call("GET", f"/api/v1/orders/{os.environ['TETRAFI_ORDER_ID']}"
                    "?fields=orderId,status,parts")
print(json.dumps(parts, indent=2))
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

# A reference names one order for good, so each run makes its own.
os.environ.setdefault("TETRAFI_CLIENT_ORDER_ID", f"bot-{secrets.token_hex(4)}")

def wait_until(done):
    """Read the order until the venue confirmed the last change."""
    for _ in range(30):
        time.sleep(2)
        if done(call("GET", f"/api/v1/orders/{os.environ['TETRAFI_ORDER_ID']}")):
            return
    sys.exit(f"Order {os.environ['TETRAFI_ORDER_ID']} did not settle in a minute")

# region order-adjust
# A new price on a working limit order: the new total quantity and
# price, on the venue's lot step and tick.
order_id = os.environ["TETRAFI_ORDER_ID"]
adjusted = call("POST", f"/api/v1/orders/{order_id}/adjust",
                {"limitPrice": "1450.1", "quantity": "0.003"},
                {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(adjusted, indent=2))
# endregion

wait_until(lambda o: not o["pendingAction"])  # the venue confirms the new terms

# region order-cancel
order_id = os.environ["TETRAFI_ORDER_ID"]
cancel_key = secrets.token_hex(16)  # a cancel takes its own key
cancelled = call("POST", f"/api/v1/orders/{order_id}/cancel", None,
                 {"Idempotency-Key": cancel_key})
print(json.dumps(cancelled, indent=2))
# endregion

# region order-cancel-replay
# Sent again under the same key: the order as it stands now, nothing
# cancelled twice.
again = call("POST", f"/api/v1/orders/{order_id}/cancel", None,
             {"Idempotency-Key": cancel_key})
print(json.dumps(again, indent=2))
# endregion

# region orders-cancel-many
# The working order you placed with this reference, even if its placement
# timed out. {} cancels every working order of the workspace.
result = call("POST", "/api/v1/orders:cancel",
              {"clientOrderId": os.environ["TETRAFI_CLIENT_ORDER_ID"]},
              {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(result, indent=2))
# endregion

wait_until(lambda o: o["terminal"])  # until then, a new cancel answers 202 again

# region order-cancel-refused
# A new cancel of an order that already ended is refused.
try:
    call("POST", f"/api/v1/orders/{order_id}/cancel", None,
         {"Idempotency-Key": secrets.token_hex(16)})
except SystemExit as refused:
    print(refused)
# endregion

# region order-held-route
# Only a held two-leg route can be completed (retry) or sold back.
try:
    call("POST", f"/api/v1/orders/{order_id}/retry", None,
         {"Idempotency-Key": secrets.token_hex(16)})
except SystemExit as refused:
    print(refused)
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
    call("POST", "/api/v1/orders",
         {**body, "clientOrderId": f"bot-{secrets.token_hex(4)}"},
         {"Idempotency-Key": key})
except SystemExit as refused:
    print(refused)
# endregion
