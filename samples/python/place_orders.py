"""The Place orders guides' calls: market, request for quote, limit, end at a set time, stop and
trailing stop, order lists, TWAP and a sweep across venues. Each region is one step a guide shows;
`call` is the request helper (request_helper.py), shown once per page in "Set up the request helper".

Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is optional. Every call that
places an order runs only with TETRAFI_PLACE_ORDER=1; without it the script reads the pair and asks
for quotes, then stops. TETRAFI_ACCOUNT_ID names your exchange account (acct_…).
"""
import json, os, sys
from order_helper import place_order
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
# The first market quote you can order now. No answer?
# place_order("market-1") sends the same order again, never a second one.
quote = next(q for q in quotes["marketQuotes"] if q["next"]["kind"] == "order")
body = {"kind": "market", "marketQuoteId": quote["marketQuoteId"],
        "slippageBps": 50}
order = place_order("market-1", body)
print(json.dumps(order, indent=2))
# endregion

# region rfq-order
quote = next(q for q in firm["quotes"] if q["next"]["kind"] == "order")
body = {"kind": "quote", "quoteId": quote["quoteId"]}
order = place_order("quote-1", body)
print(json.dumps(order, indent=2))
# endregion

# region limit-order-place
order = place_order("limit-1", {
    "kind": "limit", "base": "ETH", "quote": "USDT", "side": "buy",
    "quantity": "0.01", "limitPrice": "1200", "timeInForce": "gtc",
    "venues": [os.environ["TETRAFI_ACCOUNT_ID"]],
})
print(json.dumps(order, indent=2))
# endregion

# region limit-order-expire-at
from datetime import datetime, timedelta, timezone

end = datetime.now(timezone.utc) + timedelta(hours=1)
order = place_order("limit-2", {
    "kind": "limit", "base": "ETH", "quote": "USDT", "side": "buy",
    "quantity": "0.01", "limitPrice": "1200", "timeInForce": "gtc",
    "expireAt": end.strftime("%Y-%m-%dT%H:%M:%SZ"),
    "venues": [os.environ["TETRAFI_ACCOUNT_ID"]],
})
print(json.dumps(order, indent=2))
# endregion

# region stop-order-place
stop = place_order("stop-1", {
    "kind": "stop", "sell": {"asset": "ETH"}, "buy": {"asset": "USDT"},
    "sellAmount": "0.01", "venues": [os.environ["TETRAFI_ACCOUNT_ID"]],
    "trigger": {"price": "1200", "reference": "bid"},
    "then": {"kind": "market"},
})
print(json.dumps(stop, indent=2))
# endregion

# region stop-order-read
stop = call("GET", stop["statusUrl"])
print(json.dumps(stop, indent=2))
# endregion

# region trailing-stop-place
order = place_order("trailing-1", {
    "kind": "trailingStop", "sell": {"asset": "ETH"},
    "buy": {"asset": "USDT"}, "sellAmount": "0.01",
    "venues": [os.environ["TETRAFI_ACCOUNT_ID"]],
    "trigger": {"trailing": {"offsetBps": 100}, "reference": "bid"},
    "then": {"kind": "market"},
})
print(json.dumps(order, indent=2))
# endregion

# region order-list-place
# A bracket: buy at a limit, then sell above (takeProfit) or below
# (stopLoss), whichever triggers first.
account = os.environ["TETRAFI_ACCOUNT_ID"]
exit_leg = {"sell": {"asset": "ETH"}, "buy": {"asset": "USDC"},
            "sellAmount": "0.0099", "venues": [account],
            "then": {"kind": "market", "slippageBps": 20}}
bracket = place_order("bracket-1", {
    "kind": "bracket",
    "entry": {"kind": "limit", "base": "ETH", "quote": "USDC",
              "side": "buy", "quantity": "0.01", "limitPrice": "1200",
              "timeInForce": "gtc", "venues": [account],
              "clientOrderId": "entry-1"},
    "takeProfit": {**exit_leg,
                   "trigger": {"price": "2000", "reference": "bid"}},
    "stopLoss": {"kind": "stop", **exit_leg,
                 "trigger": {"price": "1000", "reference": "bid"}},
})
print(json.dumps(bracket, indent=2))
# endregion

# region twap-place
order = place_order("twap-1", {
    "kind": "twap", "sell": {"asset": "USDT"}, "buy": {"asset": "ETH"},
    "buyAmount": "0.02", "venues": [os.environ["TETRAFI_ACCOUNT_ID"]],
    "schedule": {"durationSeconds": 120, "intervalSeconds": 60},
})
print(json.dumps(order, indent=2))
# endregion

# region sweep-place
sweep = place_order("smart-1", {
    "kind": "market", "sell": {"asset": "USDC"}, "buy": {"asset": "USDT"},
    "sellAmount": "6", "slippageBps": 50,
    "routing": "smart", "timeInForce": "ioc",
})
print(json.dumps(sweep, indent=2))
# endregion

# region sweep-read
sweep = call("GET", sweep["statusUrl"])
print(json.dumps(sweep, indent=2))
# endregion

# region sweep-limit-place
# Sell 6 USDC at 0.99 USDT or better, fees included, wherever it fills now.
order = place_order("smart-limit-1", {
    "kind": "limit", "base": "USDC", "quote": "USDT", "side": "sell",
    "quantity": "6", "limitPrice": "0.99",
    "routing": "smart", "timeInForce": "ioc",
})
print(json.dumps(order, indent=2))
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
order = place_order("best-1",
    {"kind": "market", "marketQuoteId": best, "slippageBps": 30})
print(json.dumps(order, indent=2))
# endregion
os.environ.setdefault("TETRAFI_MARKET_QUOTE_ID", best)

# region slippage-order-latest
# The latest marketQuoteId your subscription pushed, at 30 basis points.
latest = os.environ["TETRAFI_MARKET_QUOTE_ID"]
order = place_order("latest-1",
    {"kind": "market", "marketQuoteId": latest, "slippageBps": 30})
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
order = place_order("exact-1",
    {"kind": "market", "marketQuoteId": exact, "slippageBps": 30})
print(json.dumps(order, indent=2))
# endregion
