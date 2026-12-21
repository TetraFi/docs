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
# endregion

# region stream-helper
# stream(): signs like call(), asks for text/event-stream, and yields each
# event as (name, data) while the connection stays open.
def stream(method, path, body=None, headers=None):
    h = {**(headers or {}), "Accept": "text/event-stream"}
    req = signed_request(method, path, body, h)
    event = None
    with OPENER.open(req, timeout=300) as resp:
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

    def fake_open(opener, req, data=None, timeout=None):
        USED.append(opener)
        SENT.append(req)
        return Answer()

    os.environ["TETRAFI_API_KEY"] = "example"
    os.environ["TETRAFI_SIGNING_SECRET"] = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
    time.time = lambda: 1795000000
    secrets.token_urlsafe = lambda n: "Ex4mpleNonce_0123456789"
    # Every opener, the helper's private one included, records and sends nothing.
    USED = []
    urllib.request.OpenerDirector.open = fake_open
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
    # A target off the API origin is refused before anything is signed or sent.
    def refused(run, words):
        try:
            run()
        except ValueError as error:
            assert words in str(error), error
        else:
            raise AssertionError("unsafe target accepted")
        assert len(SENT) == before

    for path in ("@other.example/api/v1/me", ".other.example/api/v1/me", "https://other.example/api/v1/me",
                 "//other.example/api/v1/me", "api/v1/me", "", "/api/v1/../../me", "/api/v1/./me", "/api/v1/..",
                 "/api/v1/me#x", "/api/v1/me other", "/api/v1/me\nHost: other.example", "/api/v1\\me", None,
                 ["/api/v1/me"]):
        refused(lambda: call("GET", path), "API origin")
        refused(lambda: next(stream("GET", path)), "API origin")
    for method in ("get", "TRACE", "GET /x", None):
        refused(lambda: call(method, "/api/v1/me"), "Unsupported method")
    assert ORIGIN.fullmatch("https://api.example.test:8443") and ORIGIN.fullmatch("http://127.0.0.1:4000")
    for base in ("http://api.tetrafi.io", "https://api.tetrafi.io@other.example", "https://user:pw@api.tetrafi.io",
                 "https://api.tetrafi.io/prefix", "https://api.tetrafi.io?x=", "ftp://api.tetrafi.io", "api.tetrafi.io",
                 "https://", "http://localhost.other.example", "https://api.tetrafi.io ", "https://api.tetrafi.io\n"):
        assert not ORIGIN.fullmatch(base), base
    assert SENT[0].full_url == "https://api.tetrafi.io/api/v1/orders?limit=5"
    assert NoRedirect().redirect_request(None, None, 302, "Found", {}, "https://other.example/") is None
    # The helper sends through its own opener, which follows no redirect, and importing it
    # leaves the application's shared opener as it was (none installed).
    assert any(isinstance(h, NoRedirect) for h in OPENER.handlers)
    assert USED and all(opener is OPENER for opener in USED), USED
    assert urllib.request._opener is None, "the helper changed urllib's shared opener"
    print(write["X-signature"], customer["X-signature"])
    assert SENT[1].data == b'{"kind":"market","marketQuoteId":"mq_example","minReceive":{"asset":"USDT","amount":"9.95"}}'
    # The stream helper signs the same read the same way, and reads its events.
    class Events(Answer):
        def __iter__(self):
            return iter([b"event: snapshot\r\n", b'data: {"seq":1}\r\n', b"\r\n", b": keep-alive\n",
                         b"event: delta\n", b'data: {"seq":2}\n', b"\n"])

    urllib.request.OpenerDirector.open = lambda opener, req, data=None, timeout=None: (
        USED.append(opener), SENT.append(req), Events())[2]
    events = list(stream("GET", "/api/v1/orders?limit=5"))
    streamed = dict(SENT[-1].header_items())
    assert streamed["X-signature"] == read["X-signature"], streamed
    assert streamed["Accept"] == "text/event-stream"
    assert events == [("snapshot", {"seq": 1}), ("delta", {"seq": 2})], events
    list(stream("POST", "/api/v1/orders", example, {"on-behalf-of": "customer_example"}))
    assert SENT[-1].get_header("X-signature") == customer["X-signature"]
    assert all(opener is OPENER for opener in USED) and urllib.request._opener is None
    print("Python request helper: signing vectors pass")
