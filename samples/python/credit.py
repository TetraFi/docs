"""The Credit accounts guide's calls: quote on a credit account, read a credit refusal, order inside
the quote's settlement window, read an order refusal, then read the trade's obligations and the
account's credit. Each region is one step the guide shows; `call` is the request helper
(request_helper.py), shown once per page in "Set up the request helper".

Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET and TETRAFI_WORKSPACE_ID; TETRAFI_BASE_URL is
optional. The quotes are reads of a price; the order runs only with TETRAFI_PLACE_ORDER=1.
"""
import json, os, secrets, sys, time
from request_helper import call

# region credit-quote-funding
# Each market quote says how it is funded (fundingModel, creditPortion,
# creditCheck) and, when it settles later, its settlement.window.
quotes = call("POST", "/api/v1/quotes", {
    "kind": "pair", "sell": {"asset": "USDT"}, "buy": {"asset": "BTC"},
    "sellAmount": "10", "filters": {"venues": {"include": ["selini-rfq"]}},
})
print(json.dumps(quotes, indent=2))
# endregion

time.sleep(float(os.environ.get("TETRAFI_PACE_SECONDS", "2")))

# region credit-quote-refusal
# A quote that cannot be ordered says why in sourceRefusal. On a credit
# account, creditRefusal.fix is the way forward.
large = call("POST", "/api/v1/quotes", {
    "kind": "pair", "sell": {"asset": "USDT"}, "buy": {"asset": "BTC"},
    "sellAmount": "1000", "filters": {"venues": {"include": ["selini-rfq"]}},
})
for quote in large["marketQuotes"]:
    if quote.get("sourceRefusal"):
        print(json.dumps(quote["sourceRefusal"], indent=2))
# endregion

if os.environ.get("TETRAFI_PLACE_ORDER") != "1":
    print("Stopped before ordering: set TETRAFI_PLACE_ORDER=1 to place orders.", file=sys.stderr)
    sys.exit(0)

# region credit-order-window
# Consent to the quote's window (None: the quote's own). If it changed
# first, the answer is 409 SETTLEMENT_WINDOW_CHANGED and nothing was sent.
quote = next(q for q in quotes["marketQuotes"] if q["next"]["kind"] == "order")
window = (quote["settlement"].get("window") or {}).get("windowId")


def order(window_id):
    body = {"kind": "market", "marketQuoteId": quote["marketQuoteId"],
            "slippageBps": 30}
    if window_id:
        body["settlementWindowId"] = window_id
    try:
        return call("POST", "/api/v1/orders", body,
                    {"Idempotency-Key": secrets.token_hex(16)})
    except SystemExit as refused:  # "409 {…}": the status, then the body
        return json.loads(str(refused).partition(" ")[2])


placed = order(window)
if placed.get("error") == "SETTLEMENT_WINDOW_CHANGED":
    current = placed["details"]["currentWindow"]
    print(json.dumps(current, indent=2))  # show it to whoever decides
    placed = order(current["windowId"])
print(json.dumps(placed, indent=2))
# endregion

# region credit-order-refusals
# Nothing was sent on any of these; each names what passes.
code, details = placed.get("error"), placed.get("details") or {}
if code in ("CREDIT_LIMIT_BREACH", "CREDIT_READ_UNAVAILABLE"):
    print(json.dumps(details["creditRefusal"]["fix"], indent=2))
elif code == "VENUE_PREFUNDED_BALANCE_INSUFFICIENT":
    print(details["maxAmount"], details["maxAmountAsset"])
elif code == "LP_CREDIT_EXHAUSTED":
    print("Lower the amount, or choose another quote.")
elif code == "SETTLEMENT_WINDOW_CHANGED":
    print(json.dumps(details["currentWindow"], indent=2))
# endregion
if placed.get("error"):
    sys.exit(1)

# region credit-trade-readback
# After the fill: the obligations covering the trade, and the account's
# credit now including it. A venue trade's tradeId is its operation id.
read = call("GET", f"/api/v1/orders/{placed['orderId']}")
while not (read.get("operation") or {}).get("operationId"):
    time.sleep(2)
    read = call("GET", f"/api/v1/orders/{placed['orderId']}")
trade = read["operation"]["operationId"]
ws = f"/api/v1/workspaces/{os.environ['TETRAFI_WORKSPACE_ID']}"
due = call("GET", f"{ws}/trades/{trade}/settlement/obligations")
print(json.dumps(due, indent=2))
account = quote["creditCheck"]["venueAccountId"]
credit = call("GET", f"{ws}/venue-accounts/{account}/credit")
print(json.dumps(credit, indent=2))
# endregion
