"""The order helper the Place orders guides' Python samples call: `place_order(ref, body)` saves an
order's idempotency key and body on disk before it sends the order, so a retry never places a second
one. Guide pages show it once, in the toggle "Set up the order helper", after the request helper.

`python3 order_helper.py --self-test` checks it offline.
"""
import json, os, secrets, sys
from request_helper import call

# region order-helper
# place_order(ref, body) saves the order in orders/<ref>.json, then sends it.
# No answer? place_order(ref) sends the same key and body again: never a
# second order. A reference is used once; it is the order's clientOrderId.
LISTS = ("oco", "oto", "bracket")  # their orders carry their own


def place_order(ref, body=None):
    if not 1 <= len(ref) <= 64 or set(ref) - set(
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-"):
        raise ValueError("A reference is 1-64 letters, digits, _ or -")
    path = os.path.join("orders", ref + ".json")
    if body is not None:
        if body["kind"] not in LISTS:
            body = {**body, "clientOrderId": ref}
        os.makedirs("orders", mode=0o700, exist_ok=True)
        with open(path, "x") as f:  # refuses a reference already used
            json.dump({"key": secrets.token_hex(16), "body": body}, f)
            f.flush()
            os.fsync(f.fileno())
    with open(path) as f:
        saved = json.load(f)
    return call("POST", "/api/v1/orders", saved["body"],
                {"Idempotency-Key": saved["key"]})
# endregion

if __name__ == "__main__" and "--self-test" in sys.argv:
    # Offline, in a new empty directory: `call` records instead of sending.
    import tempfile
    os.chdir(tempfile.mkdtemp())
    SENT = []

    def call(method, path, body=None, headers=None):
        SENT.append((method, path, body, headers["Idempotency-Key"]))
        raise SystemExit("no answer")

    def refused(run, kind):
        before = len(SENT)
        try:
            run()
        except kind:
            assert len(SENT) == before
        else:
            raise AssertionError("not refused")

    market = {"kind": "market", "marketQuoteId": "mq_example"}
    for run in (lambda: place_order("order-1", market), lambda: place_order("order-1"),
                lambda: place_order("list-1", {"kind": "oco"})):
        try:
            run()
        except SystemExit:
            pass
    assert SENT[0] == SENT[1] and SENT[0][2] == {**market, "clientOrderId": "order-1"}, SENT
    assert "clientOrderId" not in SENT[2][2] and SENT[2][3] != SENT[0][3]
    refused(lambda: place_order("order-1", market), FileExistsError)
    refused(lambda: place_order("order-2"), FileNotFoundError)
    for ref in ("", "../order", "a b", "é", "x" * 65, "order\n"):
        refused(lambda: place_order(ref, market), ValueError)
    print("Python order helper: a retry sends the saved order")
