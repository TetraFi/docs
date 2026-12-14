"""The Conventions page's calls: page through the asset list, send your own X-Request-Id and read
the rate-limit headers, and read a price as a decimal string. Each region is one example the page
shows; `call` is the request helper (request_helper.py), shown once per page in "Set up the
request helper". Every call is a read.

Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is optional.
"""
import json
from request_helper import call

# region conventions-paging
# Pass nextCursor back as cursor until it is None. After the list changes, a
# cursor answers 409 CURSOR_STALE: start again from the first page.
first = "/api/v1/assets?limit=5"
path = first
while path:
    try:
        page = call("GET", path)
    except SystemExit as refused:
        if "CURSOR_STALE" not in str(refused):
            raise
        path = first
        continue
    print(json.dumps(page, indent=2))
    path = page["nextCursor"] and f"{first}&cursor={page['nextCursor']}"
# endregion

# region conventions-request-id
# The answer's x-request-id echoes yours; RateLimit-Policy and RateLimit say
# how much this key has left before a 429. call.headers holds them.
assets = call("GET", "/api/v1/assets?limit=1", None,
              {"X-Request-Id": "my-req-0001"})
for name in ("x-request-id", "RateLimit-Policy", "RateLimit"):
    print(f"{name}: {call.headers.get(name)}")
print(json.dumps(assets, indent=2))
# endregion

# region conventions-values
# Prices and amounts are decimal strings, never JSON numbers: parse them as
# Decimal, never float. Times are RFC 3339 in UTC.
from decimal import Decimal

prices = call("GET", "/api/v1/prices?base=USDC&quote=USDT")
print(json.dumps(prices, indent=2))
mid = Decimal(prices["referenceMid"]["price"])
# endregion
