"""The Prices and quotes guides' calls. Each region is one step a guide shows; `call` is the
request helper (request_helper.py), shown once per page in "Set up the request helper".

Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET and TETRAFI_QUOTE_ID (a quote your key requested,
q_… or mq_…); TETRAFI_BASE_URL is optional. Nothing here places an order: the one order request is
for a quote that already expired.
"""
import json, os, secrets
from request_helper import call

# region requote-again
# The same venue, pair and amount: a new quote whose requoteOf names yours.
quote_id = os.environ["TETRAFI_QUOTE_ID"]
fresh = call("POST", "/api/v1/quotes", {"kind": "requote", "requote": quote_id})
print(json.dumps(fresh, indent=2))
# endregion

# region requote-protection
# A market quote requoted at 50 basis points: minReceive 0.5% below the
# estimate, rounded up.
quote_id = os.environ["TETRAFI_QUOTE_ID"]
fresh = call("POST", "/api/v1/quotes",
             {"kind": "requote", "requote": quote_id, "slippageBps": 50})
print(json.dumps(fresh, indent=2))
# endregion

# region requote-expired
# Ordering a market quote after its orderableUntil is refused; nothing is
# sent. Requote the same id instead (above).
lapsed = {"kind": "market", "marketQuoteId": os.environ["TETRAFI_QUOTE_ID"],
          "slippageBps": 50}
try:
    call("POST", "/api/v1/orders", lapsed,
         {"Idempotency-Key": secrets.token_hex(16)})
except SystemExit as refused:
    print(refused)
# endregion
