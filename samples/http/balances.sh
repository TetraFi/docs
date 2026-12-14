#!/usr/bin/env bash
# The Balances and Fees guides' calls: workspace balances, exchange accounts, one account's
# balances, deposit history and venue connection, and the fee schedule. Each region is one step a
# guide shows; `tetrafi` is the request helper (request-helper.sh), shown once per page in "Set up
# the request helper". Every call is a read.
#
# Needs bash, curl, jq and openssl. Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET,
# TETRAFI_WORKSPACE_ID, TETRAFI_ACCOUNT_ID (an exchange account, acct_…), TETRAFI_VENUE_ACCOUNT_ID
# (its ref.resourceId) and TETRAFI_CONNECTION_ID (one of its connections[].connectionId);
# TETRAFI_BASE_URL is optional.
set -euo pipefail
source "$(dirname "$0")/request-helper.sh"

# region balances-list
# One row per account, asset and chain, a page at a time.
base="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID/balances?limit=50"
path=$base
while [[ -n $path ]]; do
  page=$(tetrafi GET "$path")
  echo "$page"
  cursor=$(jq -r '.nextCursor // empty' <<<"$page")
  path=${cursor:+$base&cursor=$cursor}
done
# endregion

# region balances-filter
# Only wallets: accountKind is wallet, venueAccount or bankAccount.
ws="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID"
tetrafi GET "$ws/balances?accountKind=wallet&limit=50"
# endregion

# region balances-unavailable
# The accounts that could not be read: show each as unavailable, not 0.
ws="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID"
tetrafi GET "$ws/balances?limit=50" | jq '.unreachable'
# endregion

# region venue-accounts-list
ws="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID"
tetrafi GET "$ws/accounts?kind=venueAccount&limit=20"
# endregion

# region venue-balances
# What the venue last reported for one account. A key that adds read=live
# is refused 403 VENUE_PAYMENT_ACTION_MEMBER_SESSION_REQUIRED.
ws="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID"
tetrafi GET "$ws/balances?accountId=$TETRAFI_ACCOUNT_ID&limit=20"
# endregion

# region venue-deposit-history
# Every credited deposit, and per asset and network how far it was read.
ws="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID"
path="$ws/venue-accounts/$TETRAFI_VENUE_ACCOUNT_ID/deposit-history"
tetrafi GET "$path?include=observation"
# endregion

# region venue-connection
ws="/api/v1/workspaces/$TETRAFI_WORKSPACE_ID"
tetrafi GET "$ws/venue-connections/$TETRAFI_CONNECTION_ID"
# endregion

# region fee-schedule-read
tetrafi GET "/api/v1/workspaces/$TETRAFI_WORKSPACE_ID/fee-schedule"
# endregion
