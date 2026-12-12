#!/usr/bin/env bash
# Trading source and funding: read the trading wallets the key may name (sourceOptions), quote with
# one named per chain (source.tradingWallets), and read where each quote trades from and how it is
# funded. Without a granted wallet, it prints what each on-chain venue says instead.
#
# Needs bash, curl, jq and openssl. Reads:
#   TETRAFI_BASE_URL        https://api.tetrafi.io in production
#   TETRAFI_API_KEY         your API key
#   TETRAFI_SIGNING_SECRET  the key's signing secret, when request signing is on (venue trading needs it)
# Optional:
#   TETRAFI_AMOUNT  the USDC amount you sell (default 10)
#
# Every request asks for quotes only: nothing is ordered. The last line printed is one JSON
# summary. An API error on the first quote request prints its error body and exits 1; a refused
# source or delivery is printed as its error code, because a refusal is an answer you act on.
set -euo pipefail

: "${TETRAFI_BASE_URL:?Set TETRAFI_BASE_URL}"
: "${TETRAFI_API_KEY:?Set TETRAFI_API_KEY}"

# tetrafi METHOD PATH [BODY] [HEADER]
# Sends one request and prints the response body. On an error status it also prints
# the body to stderr and returns 1. With TETRAFI_SIGNING_SECRET set, it signs the request.
tetrafi() {
  local method=$1 path=$2 body=${3:-} extra=${4:-}
  local headers=(
    -H "X-API-Key: $TETRAFI_API_KEY"
    -H "Accept: application/json"
  )
  if [[ -n $body ]]; then headers+=(-H "Content-Type: application/json"); fi
  if [[ -n $extra ]]; then headers+=(-H "$extra"); fi
  if [[ -n ${TETRAFI_SIGNING_SECRET:-} ]]; then
    local timestamp digest signature canonical
    timestamp=$(date +%s)
    digest=$(printf '%s' "$body" | openssl dgst -sha256 -r | cut -d' ' -f1)
    canonical=$timestamp
    case $method in POST | PUT | PATCH | DELETE)
      # A write carries a fresh X-Nonce (base64url, accepted once) as the second signed line.
      local nonce
      nonce=$(openssl rand -base64 18 | tr '+/' '-_' | tr -d '=')
      canonical+=$'\n'$nonce
      headers+=(-H "X-Nonce: $nonce") ;;
    esac
    signature=$(printf '%s\n%s\n%s\n%s' "$canonical" "$method" "$path" "$digest" \
      | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$TETRAFI_SIGNING_SECRET" -r | cut -d' ' -f1)
    headers+=(-H "X-Timestamp: $timestamp" -H "X-Signature: $signature")
  fi
  local response status
  response=$(curl -sS -X "$method" "$TETRAFI_BASE_URL$path" "${headers[@]}" \
    ${body:+--data "$body"} -w $'\n%{http_code}')
  status=${response##*$'\n'}
  response=${response%$'\n'*}
  printf '%s\n' "$response"
  if (( status >= 400 )); then
    printf '%s\n' "$response" >&2
    return 1
  fi
}

# quote_request BODY
# POST /api/v1/quotes through tetrafi, for a new request or a requote. You may send one live
# quote request every 3 seconds; a faster one answers 429 RATE_LIMITED with a Retry-After
# header, and the same wait in details.retryAfter (for example PT1S). This waits that long and
# tries once more. Any other refusal prints its error body and returns 1.
quote_request() {
  local response wait
  if response=$(tetrafi POST /api/v1/quotes "$1" 2>/dev/null); then
    printf '%s\n' "$response"
    return 0
  fi
  wait=$(jq -r 'select(.error == "RATE_LIMITED") | .details.retryAfter
    | capture("^PT(?<s>[0-9]+)S$").s' <<<"$response" 2>/dev/null || true)
  if [[ -z $wait ]]; then
    printf '%s\n' "$response"
    return 1
  fi
  sleep "$wait"
  tetrafi POST /api/v1/quotes "$1" 2>/dev/null
}

amount=${TETRAFI_AMOUNT:-10}

# region me-organisation-wallets
# Introspect this key, not its owner's profile. A workspace key sees its
# venue trading setup and granted organisation wallets. A key without a
# workspace may omit organisationWallets or return null. blockedBy, when
# present, is the code an organisation-wallet order would be refused with
# right now. grantedNetworks: networks the key acts on while the wallet has
# them on.
me=$(tetrafi GET /api/v1/me)
jq -c '.organisationWallets | if . == null then null else
  {venueTradeScope, venueTradeEnabled, requestSigningRequired,
    grants: [.grants[] | {financialAccountId, grantedNetworks}],
    blockedBy} end' <<<"$me" >&2
# endregion
me_summary=$(jq -c '.organisationWallets | if . == null then null else
  {grants: (.grants | length), blocked: (.blockedBy != null)} end' <<<"$me")

# USDC's EVM chains, from the asset list.
usdc_chains=$(tetrafi GET /api/v1/assets | jq -c '[.items[] | select(.asset == "USDC") | .variants[]
  | select(.kind == "native") | .deployments[].network | select(startswith("eip155:"))] | unique')

# region trading-source-options
# Every answer's sourceOptions lists, per network, the trading wallets this
# key may name, each by its financialAccountId; isDefault marks the one used
# when you name none.
body=$(jq -cn --arg amount "$amount" '{kind: "pair", sell: {asset: "USDC"},
  buy: {asset: "ETH"}, sellAmount: $amount}')
first=$(quote_request "$body") || { printf '%s\n' "$first" >&2; exit 1; }
trading_wallets=$(jq -c --argjson chains "$usdc_chains" '[.sourceOptions[]?
  | select(.kind == "wallet")
  | select(.network as $c | $chains | index($c))
  | {key: .network,
     value: (first((.candidates[] | select(.isDefault)), .candidates[])
       | .financialAccountId)}
  | select(.value != null)] | from_entries' <<<"$first")
jq -c '{sourceOptions: [.sourceOptions[]? | {kind, network,
  candidates: [.candidates[]
    | {financialAccountId, kind, displayName, isDefault}]}]}' \
  <<<"$first" >&2
# endregion

if [[ $(jq 'length' <<<"$trading_wallets") == 0 ]]; then
  # Nothing granted yet: each on-chain venue says why it did not quote.
  jq -c '[.sources[] | select(.status != "answered" and .status != "filteredOut")
    | {venue: .venue.id, status, reason, detail}]' <<<"$first" >&2
  jq -cn '{tradingWallets: {}, quoted: false}'
  exit 0
fi

# region trading-source-request
# Name one trading wallet per chain in source.tradingWallets, as
# {wallet: <financialAccountId>} from what sourceOptions gave: two chains move
# USDC between them, one chain swaps USDC for ETH on it.
request=$(jq -cn --argjson w "$trading_wallets" --arg amount "$amount" '
  ($w | keys) as $chains
  | (if ($chains | length) > 1
      then {sell: {asset: "USDC", network: $chains[0]},
            buy: {asset: "USDC", network: $chains[1]}}
      else {sell: {asset: "USDC", network: $chains[0]},
            buy: {asset: "ETH", network: $chains[0]}} end)
  + {kind: "pair", sellAmount: $amount,
     source: {tradingWallets: ($w
       | with_entries(select(.key as $k | $chains[0:2] | index($k))
         | .value |= {wallet: .}))}}')
# endregion

# region trading-source-refusal
# A wallet or account you may not use at all is refused before any venue is
# asked (for example 403 SOURCE_NOT_OWNED): nothing is quoted or reserved. A
# trading wallet a venue account has not linked is not refused: that venue
# reads unavailable with reason tradingSourceNotLinked.
if ! quotes=$(quote_request "$request"); then
  jq -c '{refused: .error, message, next}' <<<"$quotes" >&2
  jq -cn --argjson q "$quotes" '{tradingWallets: true, refused: $q.error}'
  exit 0
fi
jq -c '[.sources[] | select(.reason == "tradingSourceNotLinked")
  | {venue: .venue.id, reason, detail}]' <<<"$quotes" >&2
# endregion

# region trading-source-funding
# Each quote names where it trades from (tradingSource), how the venue is
# funded (fundingModel, fundingAccount) and how it settles. Read them; never
# assume them from the venue's name.
jq -c '(.quotes[] | {id: .quoteId}),
  (.marketQuotes[] | {id: .marketQuoteId})' <<<"$quotes" >&2
jq -c '.quotes[], .marketQuotes[]
  | {venue: ([.legs[].venue.id] | join(" + ")), location: .location.kind,
     tradingSource: (.tradingSource | {kind, financialAccountId, network}),
     fundingModel,
     fundingAccount: (.fundingAccount | {kind, financialAccountId}),
     buy: .buy.amount, next: .next.kind}' <<<"$quotes" >&2
# endregion

# region wallets-deliver-to
# Delivering elsewhere is a requote with deliverTo. With an API key an
# address is refused (REQUOTE_REFUSED, deliverToNotPermitted); a wallet not
# linked to the venue account comes back unorderable: sourceRefusal.code
# TRADING_SOURCE_NOT_LINKED and next.kind requote.
target=$(jq -c 'first(.quotes[], .marketQuotes[]
  | select(.location.kind == "offChain")) // empty' <<<"$quotes")
if [[ -z $target ]]; then
  echo '{"deliverTo":"no off-chain quote to try"}' >&2
  deliver_outcome=none
else
  target_id=$(jq -r '.quoteId // empty' <<<"$target")
  [[ -n $target_id ]] || target_id=$(jq -r '.marketQuoteId' <<<"$target")
  body=$(jq -c --argjson w "$trading_wallets" --arg id "$target_id" '
    {kind: "requote", requote: $id,
     deliverTo: {kind: "financialAccount",
       financialAccountId: ($w | to_entries[0].value)}}' <<<"$target")
  if delivered=$(quote_request "$body"); then
    deliver_outcome=$(jq -r 'first(.quotes[], .marketQuotes[]) | .next.kind' \
      <<<"$delivered")
  else
    deliver_outcome=$(jq -r '[.error, .details.reason // empty] | join(":")' \
      <<<"$delivered")
  fi
fi
# endregion

jq -cn --argjson q "$quotes" --arg deliver "$deliver_outcome" --argjson me "$me_summary" '{tradingWallets: true, me: $me,
  quotes: ($q.quotes + $q.marketQuotes | length), fromNamedWallet: ([$q.quotes[], $q.marketQuotes[] | select(.tradingSource.kind == "wallet")] | length),
  requoteDeliverTo: $deliver}'
