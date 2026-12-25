"""The Prices and quotes guides' calls: pairs and assets, prices and their stream, quote requests
with each filter, the quote stream and subscription, and requotes. Each region is one step a guide
shows; `call` and `stream` are the request and stream helpers (request_helper.py), shown once per
page in "Set up the request helper" and "Set up the stream helper".

Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET and TETRAFI_QUOTE_ID (a quote your key requested,
q_… or mq_…); TETRAFI_BASE_URL is optional. A key sends one live quote request every 3 seconds,
so the script waits between them (TETRAFI_PACE_SECONDS). Nothing here places an order: the one
order request is for a quote that already expired.
"""
import json, os, secrets, time
from request_helper import call, stream


def pace():
    time.sleep(float(os.environ.get("TETRAFI_PACE_SECONDS", "3")))


# region pairs-list
pairs = call("GET", "/api/v1/pairs?sellAsset=USDC&buyAsset=USDT")
print(json.dumps(pairs, indent=2))
# endregion

# region assets-list
assets = call("GET", "/api/v1/assets")
print(json.dumps(assets, indent=2))
# endregion

# region search-prices
prices = call("GET", "/api/v1/prices?base=USDC&quote=USDT")
print(json.dumps(prices, indent=2))
# endregion

# region prices-by-kind
path = "/api/v1/prices?base=USDC&quote=USDT&priceKind=firm,executable"
print(json.dumps(call("GET", path), indent=2))
# endregion

# region price-stream
# Two markets on one stream. Print ten frames, then close it.
path = "/api/v1/prices/stream?pairs=BTC~USDT,ETH~USDC&depth=1&throttleMs=1000"
for n, (event, frame) in enumerate(stream("GET", path)):
    print(event, frame.get("seq"), frame.get("computedAt"))
    if n == 9:
        break
# endregion

# region search-sell-exact
body = {"kind": "pair", "sell": {"asset": "USDC"}, "buy": {"asset": "USDT"},
        "sellAmount": "10"}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region search-buy-exact
body = {"kind": "pair", "sell": {"asset": "USDT"}, "buy": {"asset": "BTC"},
        "buyAmount": "0.0002"}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region search-stream
# Each quote arrives as its own event; `complete` carries the whole set.
body = {"kind": "pair", "sell": {"asset": "USDC"}, "buy": {"asset": "USDT"},
        "sellAmount": "10"}
for event, data in stream("POST", "/api/v1/quotes", body):
    if event in ("quote", "marketQuote"):
        print(event, data.get("quoteId") or data.get("marketQuoteId"))
    elif event == "complete":
        print(json.dumps(data, indent=2))
# endregion
pace()

# region search-firm-only
body = {"kind": "pair", "sell": {"asset": "USDC"}, "buy": {"asset": "USDT"},
        "sellAmount": "10", "types": ["firm"]}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region search-single-chain
body = {"kind": "pair",
        "sell": {"asset": "USDC", "network": "eip155:1"},
        "buy": {"asset": "USDT", "network": "eip155:1"},
        "sellAmount": "10",
        "filters": {"locations": ["singleChain"]}}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region search-cross-chain
body = {"kind": "pair",
        "sell": {"asset": "USDC", "network": "eip155:1"},
        "buy": {"asset": "USDC", "network": "eip155:8453"},
        "sellAmount": "40",
        "filters": {"locations": ["crossChain"]}}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region search-off-chain
body = {"kind": "pair", "sell": {"asset": "USD"}, "buy": {"asset": "BTC"},
        "sellAmount": "60000", "filters": {"locations": ["offChain"]}}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region venues-list
venues = call("GET", "/api/v1/venues?limit=100")
print(json.dumps(venues, indent=2))
# endregion

# region search-modalities
body = {"kind": "pair",
        "sell": {"asset": "USDC", "network": "eip155:1"},
        "buy": {"asset": "USDT", "network": "eip155:1"},
        "sellAmount": "15",
        "filters": {"locations": ["singleChain"], "modalities": ["amm"]}}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region search-venue-include
body = {"kind": "pair", "sell": {"asset": "USDC"}, "buy": {"asset": "USDT"},
        "sellAmount": "10",
        "filters": {"venues": {"include": ["kraken-orderbook"]}}}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region search-venue-exclude
body = {"kind": "pair", "sell": {"asset": "USDC"}, "buy": {"asset": "USDT"},
        "sellAmount": "20",
        "filters": {"venues": {"exclude": ["selini-rfq"]}}}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region search-native-only
# Each quote's sell.variant and buy.variant name the form it trades;
# ETH on the buy side stays ETH, never WETH.
body = {"kind": "pair", "sell": {"asset": "USDC"}, "buy": {"asset": "ETH"},
        "sellAmount": "10", "filters": {"variants": {"buy": "nativeOnly"}}}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region search-sort-fastest
body = {"kind": "pair", "sell": {"asset": "USDC"}, "buy": {"asset": "ETH"},
        "sellAmount": "10", "sort": "fastest"}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region search-price-protection
# Buy exactly 20 USDT: maxPay is each market quote's estimate plus 0.5%.
# On a sellAmount request, the same field sets minReceive.
body = {"kind": "pair", "sell": {"asset": "ETH"}, "buy": {"asset": "USDT"},
        "buyAmount": "20", "slippageBps": 50}
print(json.dumps(call("POST", "/api/v1/quotes", body), indent=2))
# endregion
pace()

# region quote-subscribe
# A window ends after 60 seconds with subscriptionEnded: subscribe again.
body = {"kind": "pair", "sell": {"asset": "USDC"}, "buy": {"asset": "USDT"},
        "sellAmount": "10", "subscribe": "PT60S"}
for window in range(3):
    for event, data in stream("POST", "/api/v1/quotes", body):
        print(event, json.dumps(data)[:100])
# endregion
pace()

# region requote-again
# The same venue, pair and amount: a new quote whose requoteOf names yours.
quote_id = os.environ["TETRAFI_QUOTE_ID"]
fresh = call("POST", "/api/v1/quotes", {"kind": "requote", "requote": quote_id})
print(json.dumps(fresh, indent=2))
# endregion
pace()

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
