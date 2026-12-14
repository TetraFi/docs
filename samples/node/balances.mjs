// The Balances and Fees guides' calls: workspace balances, exchange accounts, one account's
// balances, deposit history and venue connection, and the fee schedule. Each region is one step a
// guide shows; `call` is the request helper (request-helper.mjs), shown once per page in "Set up
// the request helper". Every call is a read.
//
// Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET, TETRAFI_WORKSPACE_ID, TETRAFI_ACCOUNT_ID (an
// exchange account, acct_…), TETRAFI_VENUE_ACCOUNT_ID (its ref.resourceId) and
// TETRAFI_CONNECTION_ID (one of its connections[].connectionId); TETRAFI_BASE_URL is optional.
import { call } from './request-helper.mjs';

// #region balances-list
// One row per account, asset and chain, a page at a time.
const ws = `/api/v1/workspaces/${process.env.TETRAFI_WORKSPACE_ID}`;
let path = `${ws}/balances?limit=50`;
while (path) {
  const page = await call('GET', path);
  console.log(JSON.stringify(page, null, 2));
  path = page.nextCursor && `${ws}/balances?limit=50&cursor=${page.nextCursor}`;
}
// #endregion

// #region balances-filter
// Only wallets: accountKind is wallet, venueAccount or bankAccount.
const wallets = await call('GET', `${ws}/balances?accountKind=wallet&limit=50`);
console.log(JSON.stringify(wallets, null, 2));
// #endregion

// #region balances-unavailable
// The accounts that could not be read: show each as unavailable, not 0.
const all = await call('GET', `${ws}/balances?limit=50`);
console.log(JSON.stringify(all.unreachable, null, 2));
// #endregion

// #region venue-accounts-list
const accounts = await call('GET', `${ws}/accounts?kind=venueAccount&limit=20`);
console.log(JSON.stringify(accounts, null, 2));
// #endregion

// #region venue-balances
// What the venue last reported for one account. A key that adds read=live
// is refused 403 VENUE_PAYMENT_ACTION_MEMBER_SESSION_REQUIRED.
const account = process.env.TETRAFI_ACCOUNT_ID;
const rows = await call('GET', `${ws}/balances?accountId=${account}&limit=20`);
console.log(JSON.stringify(rows, null, 2));
// #endregion

// #region venue-deposit-history
// Every credited deposit, and per asset and network how far it was read.
const venue = process.env.TETRAFI_VENUE_ACCOUNT_ID;
const deposits = await call('GET',
  `${ws}/venue-accounts/${venue}/deposit-history?include=observation`);
console.log(JSON.stringify(deposits, null, 2));
// #endregion

// #region venue-connection
const connection = process.env.TETRAFI_CONNECTION_ID;
const keyReport = await call('GET', `${ws}/venue-connections/${connection}`);
console.log(JSON.stringify(keyReport, null, 2));
// #endregion

// #region fee-schedule-read
const schedule = await call('GET', `${ws}/fee-schedule`);
console.log(JSON.stringify(schedule, null, 2));
// #endregion
