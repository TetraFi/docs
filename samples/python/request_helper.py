"""The request helper every guide's Python samples call: `call(method, path, body=None,
headers=None)` signs one request, sends it and returns the decoded JSON answer. It is the same
`call` the Quickstart's first step defines. Guide pages show it once, in the toggle "Set up the
request helper", and each step's sample is then the call itself. Standard library only, Python 3.8
or later.

Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is optional
(https://api.tetrafi.io when unset). The topic scripts import it: `from request_helper import call`.
`python3 request_helper.py --self-test` checks the signing against the published test values offline.
"""
import sys

# region request-helper
import hashlib, hmac, json, os, secrets, time, urllib.error, urllib.request

BASE = os.environ.get("TETRAFI_BASE_URL", "https://api.tetrafi.io")
WRITES = ("POST", "PUT", "PATCH", "DELETE")


def signed_request(method, path, body, headers):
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
    return urllib.request.Request(BASE + path, data or None, h, method=method)


def call(method, path, body=None, headers=None):
    req = signed_request(method, path, body, headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            call.headers = resp.headers  # the last answer's headers
            return json.load(resp)
    except urllib.error.HTTPError as error:
        raise SystemExit(f"{error.code} {error.read().decode()}")
# endregion

# region stream-helper
# stream(): signs like call(), asks for text/event-stream, and yields each
# event as (name, data) while the connection stays open.
def stream(method, path, body=None, headers=None):
    h = {**(headers or {}), "Accept": "text/event-stream"}
    req = signed_request(method, path, body, h)
    event = None
    with urllib.request.urlopen(req, timeout=300) as resp:
        for raw in resp:
            line = raw.decode().rstrip("\r\n")
            if line.startswith("event: "):
                event = line[7:]
            elif line.startswith("data: "):
                yield event, json.loads(line[6:])
# endregion

if __name__ == "__main__" and "--self-test" in sys.argv:
    # Offline: a fixed clock and nonce, the example secret, and no network.
    SENT = []

    class Answer:
        headers = {}

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def read(self):
            return b"{}"

    def fake_urlopen(req, timeout):
        SENT.append(req)
        return Answer()

    os.environ["TETRAFI_API_KEY"] = "example"
    os.environ["TETRAFI_SIGNING_SECRET"] = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
    time.time = lambda: 1795000000
    secrets.token_urlsafe = lambda n: "Ex4mpleNonce_0123456789"
    urllib.request.urlopen = fake_urlopen
    # The published test values (sign-requests.mdx, Test values): a signed read and a signed write.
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
    # The stream helper signs the same read the same way, and reads its events.
    class Events(Answer):
        def __iter__(self):
            return iter([b"event: snapshot\r\n", b'data: {"seq":1}\r\n', b"\r\n", b": keep-alive\n",
                         b"event: delta\n", b'data: {"seq":2}\n', b"\n"])

    urllib.request.urlopen = lambda req, timeout: SENT.append(req) or Events()
    events = list(stream("GET", "/api/v1/orders?limit=5"))
    streamed = dict(SENT[-1].header_items())
    assert streamed["X-signature"] == read["X-signature"], streamed
    assert streamed["Accept"] == "text/event-stream"
    assert events == [("snapshot", {"seq": 1}), ("delta", {"seq": 2})], events
    list(stream("POST", "/api/v1/orders", example, {"on-behalf-of": "customer_example"}))
    assert SENT[-1].get_header("X-signature") == customer["X-signature"]
    print("Python request helper: signing vectors pass")
