#!/usr/bin/env bash
# The Webhooks guide's calls: create an endpoint for order events and keep its signing secret in a
# file only you can read, send it a test delivery, then read its deliveries. Each region is one step
# the guide shows; `tetrafi` is the request helper (request-helper.sh), shown once per page in "Set
# up the request helper". Verifying a delivery is webhook-verify.sh.
#
# Needs bash, curl, jq and openssl. Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET,
# TETRAFI_WORKSPACE_ID and TETRAFI_WEBHOOK_URL (your receiver's https URL); TETRAFI_BASE_URL is
# optional. Writes the secret to ./tetrafi-webhook-secret and refuses to overwrite it.
set -euo pipefail
source "$(dirname "$0")/request-helper.sh"

# region webhook-create
# The whsec_ secret is in this answer only: write it to a new file only you
# can read, never to the screen. A replay of the same key and body within
# 24 hours answers the same endpoint with secret null.
ws="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID"
body=$(jq -nc --arg url "$TETRAFI_WEBHOOK_URL" \
  '{url: $url, events: ["order.updated", "order.part.updated"]}')
created=$(tetrafi POST "$ws/webhooks" "$body" \
  -H "Idempotency-Key: $(openssl rand -hex 16)")
jq -e '.secret' <<<"$created" >/dev/null ||
  { echo 'A replay: rotate the secret to get a new one.' >&2; exit 1; }
(umask 077; set -o noclobber
  jq -er '.secret' <<<"$created" > tetrafi-webhook-secret)
jq '.webhook' <<<"$created"
webhook=$(jq -r '.webhook.id' <<<"$created")
# endregion

# region webhook-test
# A new Idempotency-Key. It worked when the delivery reads success: true.
tetrafi POST "$ws/webhooks/$webhook/deliveries" '{"kind":"test"}' \
  -H "Idempotency-Key: $(openssl rand -hex 16)"
# endregion

# region webhook-deliveries
tetrafi GET "$ws/webhooks/$webhook/deliveries"
# endregion
