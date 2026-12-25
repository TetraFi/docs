#!/usr/bin/env bash
# The Place orders guides' calls: market, request for quote, limit, end at a set time, stop and
# trailing stop, order lists, TWAP, a sweep across venues, the best quote a subscription names, and
# two slippage examples. Each region is one step a guide shows;
# `tetrafi` is the request helper (request-helper.sh), shown once per page in "Set up the request
# helper".
#
# Needs bash, curl, jq and openssl. Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET;
# TETRAFI_BASE_URL is optional. Every call that places an order runs only with
# TETRAFI_PLACE_ORDER=1; without it the script reads the pair and asks for quotes, then stops.
# TETRAFI_ACCOUNT_ID names your exchange account (acct_…).
set -euo pipefail
source "$(dirname "$0")/request-helper.sh"
source "$(dirname "$0")/order-helper.sh"
: "${TETRAFI_ACCOUNT_ID:=acct_0123456789abcdef0123456789abcdef}"

# region market-order-quote
body='{"kind":"pair","sell":{"asset":"USDC"},"buy":{"asset":"USDT"},
  "sellAmount":"10","types":["market"],"slippageBps":50}'
quotes=$(tetrafi POST /api/v1/quotes "$body")
echo "$quotes"
# endregion

# region rfq-quotes
body='{"kind":"pair","sell":{"asset":"AAVE"},"buy":{"asset":"USD"},
  "sellAmount":"0.0221","types":["firm"]}'
firm=$(tetrafi POST /api/v1/quotes "$body")
echo "$firm"
# endregion

# region pair-order-types
tetrafi GET '/api/v1/pairs?sellAsset=ETH&buyAsset=USDT'
# endregion

if [[ ${TETRAFI_PLACE_ORDER:-} != 1 ]]; then
  echo 'Stopped before ordering: set TETRAFI_PLACE_ORDER=1 to place orders.' >&2
  exit 0
fi

# region market-order-place
# The first market quote you can order now. No answer? place_order market-1
# sends the same order again, never a second one.
mq=$(jq -r 'first(.marketQuotes[] | select(.next.kind == "order"))
  | .marketQuoteId' <<<"$quotes")
body='{"kind":"market","marketQuoteId":"'$mq'","slippageBps":50}'
order=$(place_order market-1 "$body")
echo "$order"
# endregion

# region rfq-order
q=$(jq -r 'first(.quotes[] | select(.next.kind == "order")) | .quoteId' \
  <<<"$firm")
place_order quote-1 \
  '{"kind":"quote","quoteId":"'$q'"}'
# endregion

# region limit-order-place
body='{"kind":"limit","base":"ETH","quote":"USDT","side":"buy",
  "quantity":"0.01","limitPrice":"1200","timeInForce":"gtc",
  "venues":["'$TETRAFI_ACCOUNT_ID'"]}'
place_order limit-1 "$body"
# endregion

# region limit-order-expire-at
end=$(jq -nr 'now + 3600 | todate') # one hour from now
body='{"kind":"limit","base":"ETH","quote":"USDT","side":"buy",
  "quantity":"0.01","limitPrice":"1200","timeInForce":"gtc",
  "expireAt":"'$end'","venues":["'$TETRAFI_ACCOUNT_ID'"]}'
place_order limit-2 "$body"
# endregion

# region stop-order-place
body='{"kind":"stop","sell":{"asset":"ETH"},"buy":{"asset":"USDT"},
  "sellAmount":"0.01","venues":["'$TETRAFI_ACCOUNT_ID'"],
  "trigger":{"price":"1200","reference":"bid"},"then":{"kind":"market"}}'
stop=$(place_order stop-1 "$body")
echo "$stop"
# endregion

# region stop-order-read
tetrafi GET "$(jq -r .statusUrl <<<"$stop")"
# endregion

# region trailing-stop-place
body='{"kind":"trailingStop","sell":{"asset":"ETH"},"buy":{"asset":"USDT"},
  "sellAmount":"0.01","venues":["'$TETRAFI_ACCOUNT_ID'"],
  "trigger":{"trailing":{"offsetBps":100},"reference":"bid"},
  "then":{"kind":"market"}}'
place_order trailing-1 "$body"
# endregion

# region order-list-place
# A bracket: buy at a limit, then sell above (takeProfit) or below
# (stopLoss), whichever triggers first.
exit_leg='"sell":{"asset":"ETH"},"buy":{"asset":"USDC"},"sellAmount":"0.0099",
  "venues":["'$TETRAFI_ACCOUNT_ID'"],"then":{"kind":"market","slippageBps":20}'
body='{"kind":"bracket",
  "entry":{"kind":"limit","base":"ETH","quote":"USDC","side":"buy",
    "quantity":"0.01","limitPrice":"1200","timeInForce":"gtc",
    "venues":["'$TETRAFI_ACCOUNT_ID'"],"clientOrderId":"entry-1"},
  "takeProfit":{'$exit_leg',"trigger":{"price":"2000","reference":"bid"}},
  "stopLoss":{"kind":"stop",'$exit_leg',
    "trigger":{"price":"1000","reference":"bid"}}}'
place_order bracket-1 "$body"
# endregion

# region twap-place
body='{"kind":"twap","sell":{"asset":"USDT"},"buy":{"asset":"ETH"},
  "buyAmount":"0.02","venues":["'$TETRAFI_ACCOUNT_ID'"],
  "schedule":{"durationSeconds":120,"intervalSeconds":60}}'
place_order twap-1 "$body"
# endregion

# region sweep-place
body='{"kind":"market","sell":{"asset":"USDC"},"buy":{"asset":"USDT"},
  "sellAmount":"6","slippageBps":50,"routing":"smart","timeInForce":"ioc"}'
sweep=$(place_order smart-1 "$body")
echo "$sweep"
# endregion

# region sweep-read
tetrafi GET "$(jq -r .statusUrl <<<"$sweep")"
# endregion

# region sweep-limit-place
# Sell 6 USDC at 0.99 USDT or better, fees included, wherever it fills now.
body='{"kind":"limit","base":"USDC","quote":"USDT","side":"sell",
  "quantity":"6","limitPrice":"0.99","routing":"smart","timeInForce":"ioc"}'
place_order smart-limit-1 "$body"
# endregion

# region quote-subscribe-best
# Subscribe for 20 seconds; order the first quote a summary names as
# executableNow.
body='{"kind":"pair","sell":{"asset":"USDC"},"buy":{"asset":"USDT"},
  "sellAmount":"10","subscribe":"PT20S","throttle":"PT0.25S"}'
best=
while IFS= read -r line; do
  [[ $line == 'data: '* ]] || continue
  best=$(jq -r '.best[0].executableNow // empty' <<<"${line#data: }")
  if [[ -n $best ]]; then break; fi
done < <(tetrafi POST /api/v1/quotes "$body" -N -H 'Accept: text/event-stream')
place_order best-1 \
  '{"kind":"market","marketQuoteId":"'$best'","slippageBps":30}'
# endregion
: "${TETRAFI_MARKET_QUOTE_ID:=$best}"

# region slippage-order-latest
# The latest marketQuoteId your subscription pushed, at 30 basis points.
body='{"kind":"market","marketQuoteId":"'$TETRAFI_MARKET_QUOTE_ID'",
  "slippageBps":30}'
place_order latest-1 "$body"
# endregion

# region slippage-pay-exact
# Quote 1,000 USDC to receive, keep a quote that delivers exactly that, and
# order it at 30 basis points: the slippage moves what you pay.
body='{"kind":"pair","sell":{"asset":"USDT"},"buy":{"asset":"USDC"},
  "buyAmount":"1000"}'
exact=$(tetrafi POST /api/v1/quotes "$body" | jq -r 'first(.marketQuotes[]
  | select(.exactness.kind == "exact")) | .marketQuoteId')
body='{"kind":"market","marketQuoteId":"'$exact'","slippageBps":30}'
place_order exact-1 "$body"
# endregion
