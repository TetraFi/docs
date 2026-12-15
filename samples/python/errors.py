"""The Errors and Rate limits pages' calls: three refusals, each read from the one error body every
refusal uses: a quote for an asset TetraFi does not list (400 ASSET_UNKNOWN), two quote requests
at once so one is rate limited (429 RATE_LIMITED) and then retried, and a request naming another
workspace (403 WORKSPACE_SCOPE_MISMATCH). Each region is one example a page shows; `call` is the
request helper (request_helper.py), shown once per page in "Set up the request helper".

Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is optional. Nothing is ordered.
"""
import json, math, os, time
from concurrent.futures import ThreadPoolExecutor
from request_helper import call

# region errors-parse
# Every refusal is one JSON body: error, message, requestId, timestamp,
# docUrl, and next or details when there are any. Match on error, never on
# message; keep requestId for support.
try:
    call("POST", "/api/v1/quotes", {
        "kind": "pair", "sell": {"asset": "NOT_AN_ASSET"},
        "buy": {"asset": "USDT"}, "sellAmount": "10",
    })
except SystemExit as refused:  # "400 {…}": the status, then the body
    refusal = json.loads(str(refused).partition(" ")[2])
    print(json.dumps(refusal, indent=2))
    unknown = ("ASSET_UNKNOWN", "NETWORK_UNKNOWN", "VENUE_UNKNOWN")
    if refusal["error"] in unknown:
        print("Use a value from GET /api/v1/assets.")
# endregion

time.sleep(float(os.environ.get("TETRAFI_PACE_SECONDS", "3")))

# region errors-rate-limit
# One live quote request every 3 seconds. Of two sent at once, one answers
# 429 RATE_LIMITED with details.retryAfter (ISO 8601, such as PT3S) and the
# same wait in the Retry-After header: wait that long, then retry once.
# Each signature is accepted once, so the two bodies differ in amount.
def ask(amount):
    try:
        return call("POST", "/api/v1/quotes", {
            "kind": "pair", "sell": {"asset": "USDC"},
            "buy": {"asset": "USDT"}, "sellAmount": amount,
        })
    except SystemExit as refused:  # "429 {…}": the status, then the body
        return json.loads(str(refused).partition(" ")[2])


with ThreadPoolExecutor() as pool:
    answers = dict(zip(("10", "11"), pool.map(ask, ("10", "11"))))
for amount, answer in answers.items():
    if answer.get("error") == "RATE_LIMITED":
        print(json.dumps(answer, indent=2))
        wait = answer["details"]["retryAfter"]  # such as "PT3S"
        time.sleep(math.ceil(float(wait[2:-1])))
        print(json.dumps(ask(amount), indent=2))
# endregion

# region errors-wrong-workspace
# A key implies its workspace, so it never needs X-Workspace-Id. A header it
# does send must name the key's own: any other answers 403
# WORKSPACE_SCOPE_MISMATCH.
other = "11111111-1111-4111-8111-111111111111"
try:
    call("GET", "/api/v1/assets", None, {"X-Workspace-Id": other})
except SystemExit as refused:
    print(refused)
# endregion
