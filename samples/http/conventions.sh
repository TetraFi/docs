#!/usr/bin/env bash
# The Conventions page's calls: page through the asset list, send your own X-Request-Id and read the
# rate-limit headers, and read a price as a decimal string. Each region is one example the page
# shows; `tetrafi` is the request helper (request-helper.sh), shown once per page in "Set up the
# request helper". Every call is a read.
#
# Needs bash, curl, jq and openssl. Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET;
# TETRAFI_BASE_URL is optional.
set -euo pipefail
source "$(dirname "$0")/request-helper.sh"

# region conventions-paging
# Pass nextCursor back as cursor until it is null. After the list changes, a
# cursor answers 409 CURSOR_STALE: start again from the first page.
first='/api/v1/assets?limit=5'
path=$first
while [[ -n $path ]]; do
  page=$(tetrafi GET "$path")
  if [[ $(jq -r '.error // empty' <<<"$page") == CURSOR_STALE ]]; then
    path=$first
    continue
  fi
  echo "$page"
  cursor=$(jq -r '.nextCursor // empty' <<<"$page")
  path=${cursor:+$first&cursor=$cursor}
done
# endregion

# region conventions-request-id
# The answer's x-request-id echoes yours; RateLimit-Policy and RateLimit say
# how much this key has left before a 429. -i prints the headers.
tetrafi GET '/api/v1/assets?limit=1' '' -i -H 'X-Request-Id: my-req-0001'
# endregion

# region conventions-values
# Prices and amounts are decimal strings, never JSON numbers: parse them as
# decimals, never floats. Times are RFC 3339 in UTC.
prices=$(tetrafi GET '/api/v1/prices?base=USDC&quote=USDT')
echo "$prices"
# endregion
