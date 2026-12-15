# Request signing: sign a TetraFi API request with a venue-trading key's signing secret.
# Checks the signer against the published test vectors (a signed write and a signed read), then
# that a changed body changes the signature.
#
# Needs Python 3.8 or later. Calls no API. The last line printed is one JSON summary.
#   python3 samples/python/request-signing.py
import json
import sys

# region sign-request
import hashlib
import hmac
import secrets
import time

WRITES = ("POST", "PUT", "PATCH", "DELETE")


# Returns the headers to add to one request.
# path includes the query string exactly as sent; body is the exact bytes
# you send (b"" for none). A write gets a fresh X-Nonce; a read signs
# without one.
def sign_request(signing_secret, method, path, body=b"",
                 timestamp=None, nonce=None, on_behalf_of=None):
    timestamp = int(time.time()) if timestamp is None else timestamp
    write = method in WRITES
    digest = hashlib.sha256(body).hexdigest()
    lines = [str(timestamp)]
    if write:
        nonce = nonce or secrets.token_urlsafe(18)
        lines.append(nonce)
    lines += [method, path, digest]
    if on_behalf_of is not None:
        lines.append("on-behalf-of:" + on_behalf_of)
    # The secret is 64 hexadecimal characters: the key is its 32 bytes.
    key = bytes.fromhex(signing_secret)
    message = "\n".join(lines).encode()
    signature = hmac.new(key, message, hashlib.sha256).hexdigest()
    headers = {"X-Timestamp": str(timestamp), "X-Signature": signature}
    if write:
        headers["X-Nonce"] = nonce
    if on_behalf_of is not None:
        headers["On-Behalf-Of"] = on_behalf_of
    return headers
# endregion


# Test values from Sign requests. The secret is an example, never a real one.
secret = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
body = b'{"kind":"market","marketQuoteId":"mq_example","minReceive":{"asset":"USDT","amount":"9.95"}}'
write = sign_request(secret, "POST", "/api/v1/orders", body, 1795000000, "Ex4mpleNonce_0123456789")
customer = sign_request(secret, "POST", "/api/v1/orders", body, 1795000000, "Ex4mpleNonce_0123456789", "customer_example")
read = sign_request(secret, "GET", "/api/v1/orders?limit=5", b"", 1795000000)
changed = sign_request(secret, "POST", "/api/v1/orders", body.replace(b"9.95", b"9.96"), 1795000000, "Ex4mpleNonce_0123456789")


def fail(error):
    print(json.dumps({"error": error}), file=sys.stderr)
    sys.exit(1)


if "On-Behalf-Of" in write or write["X-Signature"] != "e4312b6ec4b1f791423d2d528ae37364e252d8afd9873401cfddeaace7ed72c0":
    fail("WRITE_VECTOR_MISMATCH")
if customer["X-Signature"] != "6e93c50c23e69e1158b1fa011e7229c5d5a9b398e4db854bd8840934f4e3eb73":
    fail("CUSTOMER_VECTOR_MISMATCH")
if customer.get("On-Behalf-Of") != "customer_example":
    fail("CUSTOMER_HEADER_MISMATCH")
if read["X-Signature"] != "29c51b5c2e63a4c97526add948df624234cc531952995ebb761bd1c50be47e54" or "X-Nonce" in read:
    fail("READ_VECTOR_MISMATCH")
if changed["X-Signature"] == write["X-Signature"]:
    fail("CHANGED_BODY_SAME_SIGNATURE")
print(json.dumps({"write": write["X-Signature"], "customer": customer["X-Signature"],
                  "read": "matches", "changedBody": "differs"}))
