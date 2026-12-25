"""The Webhooks guide's calls: create an endpoint for order events and keep its signing secret in a
file only you can read, send it a test delivery, then read its deliveries. Each region is one step
the guide shows; `call` is the request helper (request_helper.py), shown once per page in "Set up the
request helper". Verifying a delivery is webhook_verify.py.

Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET, TETRAFI_WORKSPACE_ID and TETRAFI_WEBHOOK_URL (your
receiver's https URL); TETRAFI_BASE_URL is optional. Writes the secret to ./tetrafi-webhook-secret
and refuses to overwrite it.
"""
import json, os, secrets
from request_helper import call

# region webhook-create
# The whsec_ secret is in this answer only: write it to a new file only you
# can read, never to the screen. A replay of the same key and body within
# 24 hours answers the same endpoint with secret None.
ws = f"/api/v1/workspaces/{os.environ['TETRAFI_WORKSPACE_ID']}"
created = call("POST", f"{ws}/webhooks", {
    "url": os.environ["TETRAFI_WEBHOOK_URL"],
    "events": ["order.updated", "order.part.updated"],
}, {"Idempotency-Key": secrets.token_hex(16)})
if created["secret"] is None:
    raise SystemExit("A replay: rotate the secret to get a new one.")
flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL  # never over an existing file
with os.fdopen(os.open("tetrafi-webhook-secret", flags, 0o600), "w") as f:
    f.write(created["secret"])
print(json.dumps(created["webhook"], indent=2))
webhook = created["webhook"]["id"]
# endregion

# region webhook-test
# A new Idempotency-Key. It worked when the delivery reads success: true.
delivery = call("POST", f"{ws}/webhooks/{webhook}/deliveries",
                {"kind": "test"}, {"Idempotency-Key": secrets.token_hex(16)})
print(json.dumps(delivery, indent=2))
# endregion

# region webhook-deliveries
deliveries = call("GET", f"{ws}/webhooks/{webhook}/deliveries")
print(json.dumps(deliveries, indent=2))
# endregion
