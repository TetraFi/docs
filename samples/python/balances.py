"""The Balances and Fees guides' calls: workspace balances, exchange accounts, one account's
balances, deposit history and venue connection, and the fee schedule. Each region is one step a
guide shows; `call` is the request helper (request_helper.py), shown once per page in "Set up the
request helper". Every call is a read.

Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET, TETRAFI_WORKSPACE_ID, TETRAFI_ACCOUNT_ID (an
exchange account, acct_…), TETRAFI_VENUE_ACCOUNT_ID (its ref.resourceId) and
TETRAFI_CONNECTION_ID (one of its connections[].connectionId); TETRAFI_BASE_URL is optional.
"""
import json, os
from request_helper import call

# region balances-list
# One row per account, asset and chain, a page at a time.
ws = f"/api/v1/workspaces/{os.environ['TETRAFI_WORKSPACE_ID']}"
path = f"{ws}/balances?limit=50"
while path:
    page = call("GET", path)
    print(json.dumps(page, indent=2))
    cursor = page["nextCursor"]
    path = cursor and f"{ws}/balances?limit=50&cursor={cursor}"
# endregion

# region balances-filter
# Only wallets: accountKind is wallet, venueAccount or bankAccount.
ws = f"/api/v1/workspaces/{os.environ['TETRAFI_WORKSPACE_ID']}"
wallets = call("GET", f"{ws}/balances?accountKind=wallet&limit=50")
print(json.dumps(wallets, indent=2))
# endregion

# region balances-unavailable
# The accounts that could not be read: show each as unavailable, not 0.
ws = f"/api/v1/workspaces/{os.environ['TETRAFI_WORKSPACE_ID']}"
page = call("GET", f"{ws}/balances?limit=50")
print(json.dumps(page["unreachable"], indent=2))
# endregion

# region venue-accounts-list
ws = f"/api/v1/workspaces/{os.environ['TETRAFI_WORKSPACE_ID']}"
accounts = call("GET", f"{ws}/accounts?kind=venueAccount&limit=20")
print(json.dumps(accounts, indent=2))
# endregion

# region venue-balances
# What the venue last reported for one account. A key that adds read=live
# is refused 403 VENUE_PAYMENT_ACTION_MEMBER_SESSION_REQUIRED.
ws = f"/api/v1/workspaces/{os.environ['TETRAFI_WORKSPACE_ID']}"
account = os.environ["TETRAFI_ACCOUNT_ID"]
rows = call("GET", f"{ws}/balances?accountId={account}&limit=20")
print(json.dumps(rows, indent=2))
# endregion

# region venue-deposit-history
# Every credited deposit, and per asset and network how far it was read.
ws = f"/api/v1/workspaces/{os.environ['TETRAFI_WORKSPACE_ID']}"
venue = os.environ["TETRAFI_VENUE_ACCOUNT_ID"]
path = f"{ws}/venue-accounts/{venue}/deposit-history?include=observation"
print(json.dumps(call("GET", path), indent=2))
# endregion

# region venue-connection
ws = f"/api/v1/workspaces/{os.environ['TETRAFI_WORKSPACE_ID']}"
connection = os.environ["TETRAFI_CONNECTION_ID"]
print(json.dumps(call("GET", f"{ws}/venue-connections/{connection}"), indent=2))
# endregion

# region fee-schedule-read
ws = f"/api/v1/workspaces/{os.environ['TETRAFI_WORKSPACE_ID']}"
print(json.dumps(call("GET", f"{ws}/fee-schedule"), indent=2))
# endregion
