"""The Place orders guides' calls: market, request for quote, limit, end at a set time, stop and
trailing stop, order lists, TWAP and a sweep across venues. Each region is one step a guide shows;
`call` is the request helper (request_helper.py), shown once per page in "Set up the request helper".

Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is optional. Every call that
places an order runs only with TETRAFI_PLACE_ORDER=1; without it the script reads the pair and asks
for quotes, then stops. TETRAFI_ACCOUNT_ID names your exchange account (acct_…).
"""
import json, os, secrets, sys
from request_helper import call, stream

os.environ.setdefault("TETRAFI_ACCOUNT_ID", "acct_0123456789abcdef0123456789abcdef")

# region market-order-quote
quotes = call("POST", "/api/v1/quotes", {
    "kind": "pair", "sell": {"asset": "USDC"}, "buy": {"asset": "USDT"},
    "sellAmount": "10", "types": ["market"], "slippageBps": 50,
})
print(json.dumps(quotes, indent=2))
# endregion

# region rfq-quotes
firm = call("POST", "/api/v1/quotes", {
    "kind": "pair", "sell": {"asset": "AAVE"}, "buy": {"asset": "USD"},
    "sellAmount": "0.0221", "types": ["firm"],
})
print(json.dumps(firm, indent=2))
# endregion

# region pair-order-types
pairs = call("GET", "/api/v1/pairs?sellAsset=ETH&buyAsset=USDT")
print(json.dumps(pairs, indent=2))
# endregion

if os.environ.get("TETRAFI_PLACE_ORDER") != "1":
    print("Stopped before ordering: set TETRAFI_PLACE_ORDER=1 to place orders.", file=sys.stderr)
    sys.exit(0)

# region market-order-place
# The first market quote you can order now. Save the key with the body
# before you send: a retry sends exactly these.
quote = next(q for q in quotes["marketQuotes"] if q["next"]["kind"] == "order")
body = {"kind": "market", "marketQuoteId": quote["marketQuoteId"],
        "slippageBps": 50}
key = secrets.token_hex(16)
order = call("POST", "/api/v1/orders", body, {"Idempotency-Key": key})
print(json.dumps(order, indent=2))
# endregion

# region rfq-order
quote = next(q for q in firm["quotes"] if q["next"]["kind"] == "order")
body = {"kind": "quote", "quoteId": quote["quoteId"]}
key = secrets.token_hex(16)
order = call("POST", "/api/v1/orders", body, {"Idempotency-Key": key})
print(json.dumps(order, indent=2))
# endregion

# region limit-order-place
order = call("POST", "/api/v1/orders", {
    "kind": "limit", "base": "ETH", "quote": "USDT", "side": "buy",
    "quantity": "0.002", "limitPrice": "1449.4", "timeInForce": "gtc",
    "venues": [os.environ["TETRAFI_ACCOUNT_ID"]],
}, {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(order, indent=2))
# endregion

# region limit-order-expire-at
order = call("POST", "/api/v1/orders", {
    "kind": "limit", "base": "ETH", "quote": "USDT", "side": "buy",
    "quantity": "0.002", "limitPrice": "1385", "timeInForce": "gtc",
    "expireAt": "2026-12-14T20:34:00Z",
    "venues": [os.environ["TETRAFI_ACCOUNT_ID"]],
}, {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(order, indent=2))
# endregion

# region stop-order-place
stop = call("POST", "/api/v1/orders", {
    "kind": "stop", "sell": {"asset": "ETH"}, "buy": {"asset": "USDT"},
    "sellAmount": "0.002", "venues": [os.environ["TETRAFI_ACCOUNT_ID"]],
    "trigger": {"price": "1436.9", "reference": "bid"},
    "then": {"kind": "market"},
}, {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(stop, indent=2))
# endregion

# region stop-order-read
stop = call("GET", stop["statusUrl"])
print(json.dumps(stop, indent=2))
# endregion

# region trailing-stop-place
order = call("POST", "/api/v1/orders", {
    "kind": "trailingStop", "sell": {"asset": "ETH"},
    "buy": {"asset": "USDT"}, "sellAmount": "0.002",
    "venues": [os.environ["TETRAFI_ACCOUNT_ID"]],
    "trigger": {"trailing": {"offsetBps": 9}, "reference": "bid"},
    "then": {"kind": "market"},
}, {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(order, indent=2))
# endregion

# region order-list-place
# A bracket: buy at a limit, then sell above (takeProfit) or below
# (stopLoss), whichever triggers first.
account = os.environ["TETRAFI_ACCOUNT_ID"]
exit_leg = {"sell": {"asset": "ETH"}, "buy": {"asset": "USDC"},
            "sellAmount": "0.00499", "venues": [account],
            "then": {"kind": "market", "slippageBps": 20}}
bracket = call("POST", "/api/v1/orders", {
    "kind": "bracket",
    "entry": {"kind": "limit", "base": "ETH", "quote": "USDC",
              "side": "buy", "quantity": "0.005", "limitPrice": "1419.09",
              "timeInForce": "gtc", "venues": [account]},
    "takeProfit": {**exit_leg,
                   "trigger": {"price": "1420.59", "reference": "bid"}},
    "stopLoss": {"kind": "stop", **exit_leg,
                 "trigger": {"price": "1417.18", "reference": "bid"}},
}, {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(bracket, indent=2))
# endregion

# region twap-place
order = call("POST", "/api/v1/orders", {
    "kind": "twap", "sell": {"asset": "USDT"}, "buy": {"asset": "ETH"},
    "buyAmount": "0.004", "venues": [os.environ["TETRAFI_ACCOUNT_ID"]],
    "schedule": {"durationSeconds": 120, "intervalSeconds": 60},
}, {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(order, indent=2))
# endregion

# region sweep-place
sweep = call("POST", "/api/v1/orders", {
    "kind": "market", "sell": {"asset": "USDC"}, "buy": {"asset": "USDT"},
    "sellAmount": "6", "slippageBps": 50,
    "routing": "smart", "timeInForce": "ioc",
}, {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(sweep, indent=2))
# endregion

# region sweep-read
sweep = call("GET", sweep["statusUrl"])
print(json.dumps(sweep, indent=2))
# endregion

# region quote-subscribe-best
# Subscribe for 20 seconds; order the first quote a summary names as
# executableNow.
body = {"kind": "pair", "sell": {"asset": "USDC"}, "buy": {"asset": "USDT"},
        "sellAmount": "10", "subscribe": "PT20S", "throttle": "PT0.25S"}
for event, data in stream("POST", "/api/v1/quotes", body):
    best = (data.get("best") or [{}])[0].get("executableNow")
    if event == "summary" and best:
        break
order = call("POST", "/api/v1/orders",
             {"kind": "market", "marketQuoteId": best, "slippageBps": 30},
             {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(order, indent=2))
# endregion
os.environ.setdefault("TETRAFI_MARKET_QUOTE_ID", best)

# region slippage-order-latest
# The latest marketQuoteId your subscription pushed, at 30 basis points.
latest = os.environ["TETRAFI_MARKET_QUOTE_ID"]
order = call("POST", "/api/v1/orders",
             {"kind": "market", "marketQuoteId": latest, "slippageBps": 30},
             {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(order, indent=2))
# endregion

# region slippage-pay-exact
# Quote 1,000 USDC to receive, keep a quote that delivers exactly that, and
# order it at 30 basis points: the slippage moves what you pay.
quotes = call("POST", "/api/v1/quotes", {
    "kind": "pair", "sell": {"asset": "USDT"}, "buy": {"asset": "USDC"},
    "buyAmount": "1000",
})
exact = next(q["marketQuoteId"] for q in quotes["marketQuotes"]
             if q.get("exactness", {}).get("kind") == "exact")
order = call("POST", "/api/v1/orders",
             {"kind": "market", "marketQuoteId": exact, "slippageBps": 30},
             {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(order, indent=2))
# endregion
