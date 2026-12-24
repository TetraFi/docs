#!/usr/bin/env bash
# The order helper the Place orders guides' cURL samples call: `place_order REF BODY` saves an order's
# idempotency key and body on disk before it sends the order, so a retry never places a second one.
# Guide pages show it once, in the toggle "Set up the order helper", after the request helper, and the
# topic scripts source it. `bash order-helper.sh --self-test` checks it offline.

# region order-helper
# place_order REF BODY saves the order in orders/REF.json, then sends it.
# No answer? place_order REF sends the same key and body again: never a
# second order. A reference is used once; it is the order's clientOrderId.
place_order() (
  LC_ALL=C; umask 077
  file=orders/$1.json
  if [[ ! $1 =~ ^[A-Za-z0-9_-]{1,64}$ ]]; then
    echo 'A reference is 1–64 letters, digits, _ or -' >&2; return 1
  fi
  if (( $# > 1 )); then
    key=$(openssl rand -hex 16) || return 1
    # An order list names no reference: its orders carry their own.
    order=$(jq -c --arg key "$key" --arg ref "$1" '{key: $key, body: (
      if .kind | IN("oco", "oto", "bracket") then .
      else . + {clientOrderId: $ref} end)}' <<<"$2") || return 1
    mkdir -p orders || return 1
    set -o noclobber # refuses a reference already used
    printf '%s\n' "$order" >"$file" || return 1
  fi
  key=$(jq -er .key "$file") && body=$(jq -ec .body "$file") || return 1
  tetrafi POST /api/v1/orders "$body" -H "Idempotency-Key: $key"
)
# endregion

if [[ ${BASH_SOURCE[0]} == "$0" && ${1:-} == --self-test ]]; then
  # Offline, in a new empty directory: `tetrafi` records instead of sending.
  set -euo pipefail
  cd "$(mktemp -d)"
  tetrafi() { printf '%s\n' "$*" >>sent; return 7; }
  fail() { echo "order helper: $1" >&2; exit 1; }
  market='{"kind":"market","marketQuoteId":"mq_example"}'
  place_order order-1 "$market" && fail 'a lost answer read as success'
  place_order order-1 && fail 'a lost answer read as success'
  place_order list-1 '{"kind":"oco"}' || true
  [[ $(sed -n 1p sent) == "$(sed -n 2p sent)" ]] || fail 'the retry sent another order'
  [[ $(sed -n 1p sent) == *'"marketQuoteId":"mq_example","clientOrderId":"order-1"}'* ]] || fail 'no reference sent'
  [[ $(sed -n 3p sent) == *'{"kind":"oco"}'* ]] || fail 'an order list took a reference'
  place_order order-1 "$market" 2>/dev/null && fail 'a used reference was accepted'
  place_order order-2 2>/dev/null && fail 'an unknown reference was sent'
  place_order order-3 'not json' 2>/dev/null && fail 'a broken body was sent'
  for ref in '' ../order 'a b' "$(printf 'x%.0s' {1..65})"; do
    place_order "$ref" "$market" 2>/dev/null && fail "accepted the reference '$ref'"
  done
  [[ $(wc -l <sent) -eq 3 ]] || fail 'a refused order was sent'
  echo 'cURL order helper: a retry sends the saved order'
fi
