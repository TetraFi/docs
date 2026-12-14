#!/usr/bin/env bash
# The Errors and Rate limits pages' calls: three refusals, each read from the one error body every
# refusal uses: a quote for an asset TetraFi does not list (400 ASSET_UNKNOWN), two quote requests
# at once so one is rate limited (429 RATE_LIMITED) and then retried, and a request naming another
# workspace (403 WORKSPACE_SCOPE_MISMATCH). Each region is one example a page shows; `tetrafi` is
# the request helper (request-helper.sh), shown once per page in "Set up the request helper".
#
# Needs bash, curl, jq and openssl. Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET;
# TETRAFI_BASE_URL is optional. Nothing is ordered.
set -euo pipefail
source "$(dirname "$0")/request-helper.sh"

# region errors-parse
# Every refusal is one JSON body: error, message, requestId, timestamp,
# docUrl, and next or details when there are any. Match on error, never on
# message; keep requestId for support.
body='{"kind":"pair","sell":{"asset":"NOT_AN_ASSET"},
  "buy":{"asset":"USDT"},"sellAmount":"10"}'
refusal=$(tetrafi POST /api/v1/quotes "$body")
echo "$refusal"
case $(jq -r '.error' <<<"$refusal") in
  ASSET_UNKNOWN | NETWORK_UNKNOWN | VENUE_UNKNOWN)
    echo 'Use a value from GET /api/v1/assets.' ;;
esac
# endregion

sleep "${TETRAFI_PACE_SECONDS:-3}" # stay inside the quote rate limit

# region errors-rate-limit
# One live quote request every 3 seconds. Of two sent at once, one answers
# 429 RATE_LIMITED with details.retryAfter (ISO 8601, such as PT3S) and the
# same wait in the Retry-After header: wait that long, then retry once.
# Each signature is accepted once, so the two bodies differ in amount.
ask() {
  tetrafi POST /api/v1/quotes '{"kind":"pair","sell":{"asset":"USDC"},
  "buy":{"asset":"USDT"},"sellAmount":"'$1'"}'
}
ask 10 >10.json & ask 11 >11.json & wait
for amount in 10 11; do
  answer=$(<"$amount.json")
  [[ $(jq -r '.error // empty' <<<"$answer") == RATE_LIMITED ]] || continue
  echo "$answer"
  sleep "$(jq -r '.details.retryAfter | ltrimstr("PT") | rtrimstr("S")
    | tonumber | ceil' <<<"$answer")"
  ask "$amount"
done
# endregion

# region errors-wrong-workspace
# A key implies its workspace, so it never needs X-Workspace-Id. A header it
# does send must name the key's own: any other answers 403
# WORKSPACE_SCOPE_MISMATCH.
other=11111111-1111-4111-8111-111111111111
tetrafi GET /api/v1/assets '' -H "X-Workspace-Id: $other"
# endregion
