"""The Quickstart's four calls: check the API key, request quotes, order the first orderable quote,
and read the order until it is final. Standard library only, Python 3.8 or later.

Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is optional (https://api.tetrafi.io
when unset). TETRAFI_PLACE_ORDER=1 places the order; without it the script stops after quoting.
`python3 first_calls.py --self-test` checks the signing against the published test values offline.
"""
import sys

SELF_TEST = "--self-test" in sys.argv
SENT = []


def install_test_doubles():
    # Offline: a fixed clock and nonce, the example secret, and no network.
    import os, secrets, time, urllib.request

    class Answer:
        headers = {}

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def read(self):
            return b"{}"

    def fake_open(opener, req, data=None, timeout=None):
        SENT.append(req)
        return Answer()

    os.environ["TETRAFI_API_KEY"] = "example"
    os.environ["TETRAFI_SIGNING_SECRET"] = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
    time.time = lambda: 1795000000
    secrets.token_urlsafe = lambda n: "Ex4mpleNonce_0123456789"
    # Every opener, the helper's private one included, records and sends nothing.
    urllib.request.OpenerDirector.open = fake_open


if SELF_TEST:
    install_test_doubles()

# region first-call-me
import hashlib, hmac, json, os, re, secrets, time
import urllib.error, urllib.request

BASE = os.environ.get("TETRAFI_BASE_URL", "https://api.tetrafi.io")
BASE = BASE[:-1] if BASE.endswith("/") else BASE
WRITES = ("POST", "PUT", "PATCH", "DELETE")
HOST = r"[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?"
ORIGIN = re.compile(
    "https://" + HOST + r"|http://(localhost|127\.0\.0\.1)(:[0-9]{1,5})?")
SAFE_PATH = re.compile(r"/[A-Za-z0-9._~!$&'()*+,;=:@%/?-]*")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None  # a redirect is an error: the key stays on the origin


# A private opener: importing this file leaves urllib's shared one alone.
OPENER = urllib.request.build_opener(NoRedirect)


def target(method, path):
    """The URL to call. The key and signature go only to the API origin:
    path is one path on it, never a URL. Anything else is refused."""
    if not ORIGIN.fullmatch(BASE):
        raise ValueError("TETRAFI_BASE_URL must be an https origin, no path")
    if method not in ("GET",) + WRITES:
        raise ValueError("Unsupported method: " + str(method))
    if not isinstance(path, str) or path.startswith("//") or (
            {".", ".."} & set(path.split("?")[0].split("/"))
            or not SAFE_PATH.fullmatch(path)):
        raise ValueError("The path must stay on the API origin")
    return BASE + path


def signed_request(method, path, body, headers):
    url = target(method, path)  # refuses before anything is signed
    data = b""
    if body is not None:
        data = json.dumps(body, separators=(",", ":")).encode()
    ts = str(int(time.time()))
    h = {"X-API-Key": os.environ["TETRAFI_API_KEY"], "X-Timestamp": ts}
    h.update(headers or {})
    lines = [ts]
    if method in WRITES:
        h["X-Nonce"] = secrets.token_urlsafe(18)
        lines.append(h["X-Nonce"])
    lines += [method, path, hashlib.sha256(data).hexdigest()]
    names = [name for name in h if name.lower() == "on-behalf-of"]
    if len(names) > 1:
        raise ValueError("Send On-Behalf-Of only once")
    if names:
        raw = h[names[0]]
        value = raw.strip(" \t") if isinstance(raw, str) else ""
        visible = all("!" <= c <= "~" for c in value)
        if not visible or not 1 <= len(value) <= 128:
            raise ValueError("On-Behalf-Of: use 1-128 visible ASCII characters")
        h[names[0]] = value
        lines.append("on-behalf-of:" + value)
    secret = bytes.fromhex(os.environ["TETRAFI_SIGNING_SECRET"])
    signed = "\n".join(lines).encode()
    h["X-Signature"] = hmac.new(secret, signed, hashlib.sha256).hexdigest()
    if data:
        h["Content-Type"] = "application/json"
    return urllib.request.Request(url, data or None, h, method=method)


def call(method, path, body=None, headers=None):
    req = signed_request(method, path, body, headers)
    try:
        with OPENER.open(req, timeout=60) as resp:
            call.headers = resp.headers  # the last answer's headers
            return json.load(resp)
    except urllib.error.HTTPError as error:
        raise SystemExit(f"{error.code} {error.read().decode()}")


print(json.dumps(call("GET", "/api/v1/me"), indent=2))
# endregion

if SELF_TEST:
    # The published test values (sign-requests.mdx, Test values): a signed read and a signed write.
    SENT.clear()
    call("GET", "/api/v1/orders?limit=5")
    example = {"kind": "market", "marketQuoteId": "mq_example",
               "minReceive": {"asset": "USDT", "amount": "9.95"}}
    call("POST", "/api/v1/orders", example)
    call("POST", "/api/v1/orders", example, {"On-Behalf-Of": "customer_example"})
    read, write, customer = (dict(req.header_items()) for req in SENT)
    assert read["X-signature"] == "29c51b5c2e63a4c97526add948df624234cc531952995ebb761bd1c50be47e54", read
    assert "X-nonce" not in read
    assert write["X-signature"] == "e4312b6ec4b1f791423d2d528ae37364e252d8afd9873401cfddeaace7ed72c0", write
    assert "On-behalf-of" not in write
    assert customer["X-signature"] == "6e93c50c23e69e1158b1fa011e7229c5d5a9b398e4db854bd8840934f4e3eb73"
    assert customer["On-behalf-of"] == "customer_example"
    for value in ("   customer_example", "\tcustomer_example", "customer_example "):
        call("POST", "/api/v1/orders", example, {"On-Behalf-Of": value})
        assert SENT[-1].get_header("On-behalf-of") == "customer_example"
        assert SENT[-1].get_header("X-signature") == customer["X-signature"]
    before = len(SENT)
    invalid = ["x" * 129, "", " \t", "x y", "x\ny", "é", ["one", "two"]]
    for headers in [{"On-Behalf-Of": "one", "on-behalf-of": "two"},
                    *({"On-Behalf-Of": value} for value in invalid)]:
        try:
            call("POST", "/api/v1/orders", example, headers)
        except ValueError as error:
            assert "On-Behalf-Of" in str(error)
        else:
            raise AssertionError("invalid On-Behalf-Of accepted")
        assert len(SENT) == before
    print(write["X-signature"], customer["X-signature"])
    assert SENT[1].data == b'{"kind":"market","marketQuoteId":"mq_example","minReceive":{"asset":"USDT","amount":"9.95"}}'
    print("Python first calls: signing vectors pass")
    sys.exit(0)

# region first-call-quotes
request = {"kind": "pair", "sell": {"asset": "USDC"},
           "buy": {"asset": "USDT"}, "sellAmount": "10"}
quotes = call("POST", "/api/v1/quotes", request)
print(json.dumps(quotes, indent=2))
# endregion

if os.environ.get("TETRAFI_PLACE_ORDER") != "1":
    print("Stopped before ordering: set TETRAFI_PLACE_ORDER=1 to place the order.", file=sys.stderr)
    sys.exit(0)

# region first-call-order
# The first quote you can order now, firm before market. A market order
# sends the quote's own minReceive as its protection.
quote = next(q for q in quotes["quotes"] + quotes["marketQuotes"]
             if q["next"]["kind"] == "order")
if "quoteId" in quote:
    body = {"kind": "quote", "quoteId": quote["quoteId"]}
else:
    body = {"kind": "market", "marketQuoteId": quote["marketQuoteId"],
            "minReceive": quote["minReceive"]}
key = secrets.token_hex(16)
# Save the key and body before you send: a retry sends exactly these.
with open(f"order-{key}.json", "w") as record:
    json.dump({"idempotencyKey": key, "body": body}, record)
order = call("POST", "/api/v1/orders", body, {"Idempotency-Key": key})
print(json.dumps(order, indent=2))
# endregion

# region first-call-status
while not order["terminal"]:
    time.sleep(2)
    order = call("GET", order["statusUrl"])
print(json.dumps(order, indent=2))
# endregion
