#!/usr/bin/env bash
# The Prices and quotes guides' calls. Each region is one step a guide shows; `tetrafi` is the
# request helper (request-helper.sh), shown once per page in "Set up the request helper".
#
# Needs bash, curl and openssl. Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET and
# TETRAFI_QUOTE_ID (a quote your key requested, q_… or mq_…); TETRAFI_BASE_URL is optional.
# Nothing here places an order: the one order request is for a quote that already expired.
set -euo pipefail
source "$(dirname "$0")/request-helper.sh"

# region requote-again
# The same venue, pair and amount: a new quote whose requoteOf names yours.
tetrafi POST /api/v1/quotes '{"kind":"requote","requote":"'$TETRAFI_QUOTE_ID'"}'
# endregion

# region requote-protection
# A market quote requoted at 50 basis points: minReceive 0.5% below the
# estimate, rounded up.
body='{"kind":"requote","requote":"'$TETRAFI_QUOTE_ID'","slippageBps":50}'
tetrafi POST /api/v1/quotes "$body"
# endregion

# region requote-expired
# Ordering a market quote after its orderableUntil is refused; nothing is
# sent. Requote the same id instead (above).
body='{"kind":"market","marketQuoteId":"'$TETRAFI_QUOTE_ID'","slippageBps":50}'
key=$(openssl rand -hex 16)
tetrafi POST /api/v1/orders "$body" -H "Idempotency-Key: $key"
# endregion
