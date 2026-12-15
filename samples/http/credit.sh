#!/usr/bin/env bash
# The Credit accounts guide's calls: quote on a credit account, read a credit refusal, order inside
# the quote's settlement window, read an order refusal, then read the trade's obligations and the
# account's credit. Each region is one step the guide shows; `tetrafi` is the request helper
# (request-helper.sh), shown once per page in "Set up the request helper".
#
# Needs bash, curl, jq and openssl. Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET and
# TETRAFI_WORKSPACE_ID; TETRAFI_BASE_URL is optional. The quotes are reads of a price; the order
# runs only with TETRAFI_PLACE_ORDER=1.
set -euo pipefail
source "$(dirname "$0")/request-helper.sh"

# region credit-quote-funding
# Each market quote says how it is funded (fundingModel, creditPortion,
# creditCheck) and, when it settles later, its settlement.window.
body='{"kind":"pair","sell":{"asset":"USDT"},"buy":{"asset":"BTC"},
  "sellAmount":"10","filters":{"venues":{"include":["selini-rfq"]}}}'
quotes=$(tetrafi POST /api/v1/quotes "$body")
echo "$quotes"
# endregion

sleep "${TETRAFI_PACE_SECONDS:-2}" # stay inside the quote rate limit

# region credit-quote-refusal
# A quote that cannot be ordered says why in sourceRefusal. On a credit
# account, creditRefusal.fix is the way forward.
body='{"kind":"pair","sell":{"asset":"USDT"},"buy":{"asset":"BTC"},
  "sellAmount":"1000","filters":{"venues":{"include":["selini-rfq"]}}}'
tetrafi POST /api/v1/quotes "$body" |
  jq '.marketQuotes[] | .sourceRefusal // empty'
# endregion

if [[ ${TETRAFI_PLACE_ORDER:-} != 1 ]]; then
  echo 'Stopped before ordering: set TETRAFI_PLACE_ORDER=1 to place orders.' >&2
  exit 0
fi

# region credit-order-window
# Consent to the quote's window (empty: the quote's own). If it changed
# first, the answer is 409 SETTLEMENT_WINDOW_CHANGED and nothing was sent.
mq=$(jq -r 'first(.marketQuotes[] | select(.next.kind == "order"))
  | .marketQuoteId' <<<"$quotes")
window=$(jq -r --arg mq "$mq" '.marketQuotes[] | select(.marketQuoteId
  == $mq) | .settlement.window.windowId // empty' <<<"$quotes")
order() { # $1: the window you consent to
  local body
  body=$(jq -nc --arg mq "$mq" --arg w "$1" '{kind: "market",
    marketQuoteId: $mq, slippageBps: 30}
    + if $w == "" then {} else {settlementWindowId: $w} end')
  tetrafi POST /api/v1/orders "$body" \
    -H "Idempotency-Key: $(openssl rand -hex 16)"
}
placed=$(order "$window")
if [[ $(jq -r '.error // empty' <<<"$placed") \
  == SETTLEMENT_WINDOW_CHANGED ]]; then
  jq '.details.currentWindow' <<<"$placed" # show it to whoever decides
  placed=$(order "$(jq -r '.details.currentWindow.windowId' <<<"$placed")")
fi
echo "$placed"
# endregion

# region credit-order-refusals
# Nothing was sent on any of these; each names what passes.
case $(jq -r '.error // empty' <<<"$placed") in
  CREDIT_LIMIT_BREACH | CREDIT_READ_UNAVAILABLE)
    jq '.details.creditRefusal.fix' <<<"$placed" ;;
  VENUE_PREFUNDED_BALANCE_INSUFFICIENT)
    jq '.details | {maxAmount, maxAmountAsset}' <<<"$placed" ;;
  LP_CREDIT_EXHAUSTED)
    echo 'Lower the amount, or choose another quote.' ;;
  SETTLEMENT_WINDOW_CHANGED)
    jq '.details.currentWindow' <<<"$placed" ;;
esac
# endregion
if jq -e '.error' <<<"$placed" >/dev/null; then exit 1; fi

# region credit-trade-readback
# After the fill: the obligations covering the trade, and the account's
# credit now including it. A venue trade's tradeId is its operation id.
id=$(jq -r '.orderId' <<<"$placed")
until trade=$(tetrafi GET "/api/v1/orders/$id" |
  jq -er '.operation.operationId // empty'); do sleep 2; done
ws="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID"
tetrafi GET "$ws/trades/$trade/settlement/obligations"
account=$(jq -r --arg mq "$mq" '.marketQuotes[] | select(.marketQuoteId
  == $mq) | .creditCheck.venueAccountId' <<<"$quotes")
tetrafi GET "$ws/venue-accounts/$account/credit"
# endregion
