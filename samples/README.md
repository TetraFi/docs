# Code samples

Every request sample on the site is cut from a runnable script here. `npm run sync` (`scripts/sync-samples.mjs`)
turns each region into `snippets/samples/<name>.mdx`; pages import that snippet and hold no inline request
samples. `node scripts/sync-samples.mjs --check` fails on drift.

## The standard

- Every step shows the raw request in three tabs, in this order: **cURL**, **Python**, **Node.js**.
- Each tab is the call itself: the method, the path and the exact body, sent with the key and signed.
- Below the tabs, the answer the API returned, shortened only with visible `…` lines
  (`samples/answers/<name>.json`). Its first line, `// <where it came from>`, says whether it is a
  read-only capture or the spec's example, and stays out of the page. A `jq` summary is never an answer.
- Ids carry through a page: a step uses the id the previous step's answer gave.
- Placeholders are named environment variables (`$TETRAFI_API_KEY`, `$TETRAFI_ACCOUNT_ID`), never `<string>`.
- No sample exists only for the unpublished TypeScript SDK.
- Code lines stay within 80 columns (`scripts/page-shape.mjs` counts them).

## The request helper

Signing every request by hand would repeat the same lines in every step, so each language has one short
helper, and a page shows its full source once, in the toggle **Set up the request helper (N lines)** at its
first sample (`snippets/samples/request-helper.mdx`):

| Language | Helper | Source |
| --- | --- | --- |
| cURL | `tetrafi METHOD PATH [BODY] [CURL-ARGS…]` | `http/request-helper.sh` |
| Python | `call(method, path, body=None, headers=None)` | `python/request_helper.py` |
| Node.js | `call(method, path, body, extra)` | `node/request-helper.mjs` |

A page that reads a stream (`Accept: text/event-stream`) also shows **Set up the stream helper**
(`snippets/samples/stream-helper.mdx`): `stream(method, path, body)` in Python and Node.js signs the
same way and yields each event; cURL needs none, since `tetrafi` passes `-N` and the header to curl.

**A helper is allowed only if its full source is on the same page, or one click away, and is under about
25 lines.** A sample never calls anything else that the page does not show.

- The Python and Node.js helpers are the `call` the Quickstart's first step defines, byte for byte;
  `sync-samples` fails with `HELPER_DRIFT` when they differ. The Quickstart's cURL steps inline the same
  signing lines at each call.
- Each helper checks itself against the published test values (`sign-requests.mdx`, Test values) with
  `--self-test`; `npm test` runs all three.

## Files

| File | Pages |
| --- | --- |
| `*/request-helper.*`, `python/request_helper.py` | The helper toggle on every guide with samples |
| `*/first-calls.*`, `python/first_calls.py` | Quickstart |
| `*/place-orders.*`, `python/place_orders.py` | Market, request for quote, limit, stop, order lists, TWAP, smart routing; ordering from a quote subscription; the Slippage examples |
| `*/manage-orders.*`, `python/manage_orders.py` | Read, cancel and adjust orders; Orders (idempotency) |
| `*/quotes.*`, `python/quotes.py` | Pairs and assets, Prices, Ask venues for quotes, Filter and sort, Stream live quotes, Requote |
| `*/balances.*` | Balances (workspace and exchange-account reads), Fees |
| `*/credit.*` | Trade on a credit account |
| `*/webhooks.*` | Webhooks: create an endpoint and keep its secret, send a test delivery, read deliveries |
| `*/conventions.*` | Conventions: paging, your own request id and the rate-limit headers, decimal values |
| `*/errors.*` | Errors (read a refusal, the wrong workspace) and Rate limits (wait out a 429) |
| `node/price-stream.mjs` | Prices: follow the stream and apply each delta (Node.js only) |
| `answers/*.json`, `answers/*.http` | The answer under each snippet of the same name |

An answer file may carry a second line `// status: 409` for a refusal; a `.http` answer shows the status
line and the headers that matter (for example `idempotent-replayed: true`) above the body.

A topic script sources or imports the helper, runs its regions in page order, and places an order only with
`TETRAFI_PLACE_ORDER=1`. The remaining `http/*.sh` scripts predate this standard and are converted page by page.
