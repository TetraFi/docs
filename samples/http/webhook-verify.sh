#!/usr/bin/env bash
# Webhooks: verify a delivery's Standard Webhooks signature before you trust its body.
# Checks the verifier against the published Standard Webhooks example delivery, then three
# deliveries it must refuse: a changed body, a stale timestamp and one that is no number.
#
# Needs bash and openssl. Calls no API. The last line printed is one JSON summary.
set -euo pipefail

# region webhook-verify
# verify SECRET ID TIMESTAMP BODY SIGNATURES [NOW]
# SECRET is the whsec_… signing secret. ID, TIMESTAMP and SIGNATURES are the
# webhook-id, webhook-timestamp and webhook-signature headers; BODY is the raw
# request body, before any parsing. Succeeds when one signature matches and
# the timestamp is within 5 minutes of NOW.
verify() {
  local secret=$1 id=$2 timestamp=$3 body=$4 signatures=$5
  local now=${6:-$(date +%s)}
  # Digits only, checked first: bash arithmetic would run a command written in the header.
  [[ $timestamp =~ ^[0-9]{1,12}$ ]] || return 1
  (( 10#$timestamp > now - 300 && 10#$timestamp < now + 300 )) || return 1
  local key expected candidate once wanted given
  key=$(printf '%s' "${secret#whsec_}" | openssl base64 -d -A \
    | od -An -v -tx1 | tr -d ' \n')
  # On a machine you share, use the TypeScript or Python sample: openssl takes
  # the key as an argument, which other users can list.
  expected=$(printf '%s.%s.%s' "$id" "$timestamp" "$body" \
    | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$key" -binary \
    | openssl base64 -A)
  # Compare under a new random key, so the time taken says nothing of the value.
  once=$(openssl rand -hex 32) || return 1
  wanted=$(printf 'v1,%s' "$expected" \
    | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$once" -binary \
    | openssl base64 -A)
  # 32 bytes in base64: a step that failed left less, and matches nothing.
  (( ${#expected} == 44 && ${#wanted} == 44 )) || return 1
  # During a secret rotation the header holds two space-separated signatures:
  # either may match.
  for candidate in $signatures; do
    given=$(printf '%s' "$candidate" \
      | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$once" -binary \
      | openssl base64 -A)
    [[ $given == "$wanted" ]] && return 0
  done
  return 1
}
# endregion

# Optional live-delivery harness. Values stay in the environment, never argv or output.
# The sentinel preserves trailing newlines in the raw body through command substitution.
if [[ -n ${TETRAFI_WEBHOOK_SECRET+x}${TETRAFI_WEBHOOK_ID+x}${TETRAFI_WEBHOOK_TIMESTAMP+x}${TETRAFI_WEBHOOK_BODY_BASE64+x}${TETRAFI_WEBHOOK_SIGNATURE+x}${TETRAFI_WEBHOOK_NOW+x} ]]; then
  if [[ -z ${TETRAFI_WEBHOOK_SECRET:-} || -z ${TETRAFI_WEBHOOK_ID:-} || -z ${TETRAFI_WEBHOOK_BODY_BASE64:-} || -z ${TETRAFI_WEBHOOK_SIGNATURE:-} \
    || ! ${TETRAFI_WEBHOOK_TIMESTAMP:-} =~ ^[0-9]+$ || ! ${TETRAFI_WEBHOOK_NOW:-$(date +%s)} =~ ^[0-9]+$ ]]; then
    echo '{"error":"DELIVERY_INPUT_INVALID"}' >&2; exit 2
  fi
  body=$(printf '%s' "$TETRAFI_WEBHOOK_BODY_BASE64" | openssl base64 -d -A; printf '.')
  body=${body%.}
  if verify "$TETRAFI_WEBHOOK_SECRET" "$TETRAFI_WEBHOOK_ID" "$TETRAFI_WEBHOOK_TIMESTAMP" "$body" "$TETRAFI_WEBHOOK_SIGNATURE" "${TETRAFI_WEBHOOK_NOW:-$(date +%s)}"; then
    echo '{"verdict":"accepted"}'; exit 0
  fi
  echo '{"verdict":"refused"}'; exit 1
fi

secret='whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw'
id='msg_p5jXN8AQM9LWM0D4loKWxJek'
timestamp=1614265330
body='{"test": 2432232314}'
signature='v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE='

verify "$secret" "$id" "$timestamp" "$body" "v1,bm90LXRoaXMtb25l $signature" "$timestamp" \
  || { echo '{"error":"VALID_DELIVERY_REFUSED"}' >&2; exit 1; }
if verify "$secret" "$id" "$timestamp" '{"test": 1}' "$signature" "$timestamp"; then
  echo '{"error":"CHANGED_BODY_ACCEPTED"}' >&2; exit 1
fi
if verify "$secret" "$id" "$timestamp" "$body" "$signature" "$((timestamp + 301))"; then
  echo '{"error":"STALE_TIMESTAMP_ACCEPTED"}' >&2; exit 1
fi
# A timestamp that is not a number is refused before bash reads it: nothing in it runs.
ran=$(mktemp -u)
if verify "$secret" "$id" "a[\$(: >$ran)0]" "$body" "$signature" "$timestamp" || [[ -e $ran ]]; then
  echo '{"error":"TIMESTAMP_TEXT_READ_AS_CODE"}' >&2; exit 1
fi
# Without a working openssl nothing is accepted, whatever the header says.
for claimed in 'v1,' "$signature"; do
  if ( openssl() { return 1; }; verify "$secret" "$id" "$timestamp" "$body" "$claimed" "$timestamp" ); then
    echo '{"error":"ACCEPTED_WITHOUT_OPENSSL"}' >&2; exit 1
  fi
done
echo '{"valid":"accepted","changedBody":"refused","staleTimestamp":"refused","textTimestamp":"refused"}'
