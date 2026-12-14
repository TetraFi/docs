// Node 18+, no dependencies. Run with node samples/node/quickstart.mjs.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE'];
function signRequest(signingSecret, method, path, body = '',
  timestamp = Math.floor(Date.now() / 1000),
  nonce = randomBytes(18).toString('base64url')) {
  const write = WRITES.includes(method);
  const digest = createHash('sha256').update(body).digest('hex');
  const lines = write
    ? [timestamp, nonce, method, path, digest]
    : [timestamp, method, path, digest];
  const key = Buffer.from(signingSecret, 'hex');
  const signature = createHmac('sha256', key)
    .update(lines.join('\n')).digest('hex');
  const headers = { 'X-Timestamp': String(timestamp), 'X-Signature': signature };
  if (write) headers['X-Nonce'] = nonce;
  return headers;
}

const json = JSON.stringify;
class ResponseError extends Error {}
function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

// A firm quote (quoteId, q_) is ordered as it stands: no protection. A market quote
// (marketQuoteId, mq_) gets one here: your slippageBps against its estimate, or its own
// minReceive (maxPay on a buyAmount request). Without one, it has no price limit.
function orderBody(quote, slippageBps = process.env.TETRAFI_SLIPPAGE_BPS) {
  if (quote.quoteId) return json({ kind: 'quote', quoteId: quote.quoteId });
  const body = { kind: 'market', marketQuoteId: quote.marketQuoteId };
  if (slippageBps) {
    if (!/^(0|[1-9][0-9]{0,3})$/.test(slippageBps)) throw new Error('Slippage is 0-9999 bps.');
    body.slippageBps = Number(slippageBps);
  } else if (quote.minReceive) body.minReceive = quote.minReceive;
  else if (quote.maxPay) body.maxPay = quote.maxPay;
  else throw new Error('This market quote states no bound; pass TETRAFI_SLIPPAGE_BPS.');
  return json(body);
}
const quoteIdOf = (item) => item?.quoteId ?? item?.marketQuoteId;

function recordPath(quoteId) {
  if (typeof quoteId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(quoteId)) {
    throw new Error('Invalid quote id.');
  }
  return `./tetrafi-order-${quoteId}.json`;
}

function saveAndLoad(path, quote) {
  const id = quoteIdOf(quote);
  if (!existsSync(path)) {
    const record = { quoteId: id, idempotencyKey: randomBytes(16).toString('hex'),
      exactBody: orderBody(quote) };
    // Exclusive creation: a competing run cannot overwrite the first key.
    writeFileSync(path, `${json(record)}\n`, { flag: 'wx', mode: 0o600 });
  }
  if (!lstatSync(path).isFile()) throw new Error('Order record is not a regular file.');
  const record = JSON.parse(readFileSync(path, 'utf8'));
  if (record.quoteId !== id || typeof record.idempotencyKey !== 'string'
      || !/^[a-f0-9]{32}$/.test(record.idempotencyKey)
      || typeof record.exactBody !== 'string'
      || quoteIdOf(JSON.parse(record.exactBody)) !== id) {
    throw new Error('Order record is unreadable or mismatched. Do not replace it with a new key.');
  }
  return record;
}

function checkOrderAnswer(order, quoteId) {
  const nonempty = (value) => typeof value === 'string' && value.length > 0;
  if (!nonempty(order?.kind) || !nonempty(order.orderId)
      || typeof order.statusUrl !== 'string' || !order.statusUrl.startsWith('/api/v1/orders/')
      || !nonempty(order.status) || typeof order.terminal !== 'boolean'
      || (quoteIdOf(order) != null && quoteIdOf(order) !== quoteId)) {
    throw new Error('Order answer is unreadable; it is not proof that nothing was placed.');
  }
}

function recovery(record, quoteId) {
  console.error(`Order outcome may be unknown. Keep ${record}. Do not rerun the whole script,
request a fresh quote, generate a new key, or place a fresh order to retry this trade.
Resend the saved exactBody to POST /api/v1/orders with the SAME saved idempotencyKey
and fresh signing headers. Even if replay fails, read GET /api/v1/orders/by-quote/${quoteId}.
ordered: follow statusUrl. unknown or a failed read: wait and read again, never order again.
notOrdered: retry only the saved body and key, and only while expired is false.`);
}

async function main() {
  // #region quickstart-client
  const baseUrl = required('TETRAFI_BASE_URL');
  const apiKey = required('TETRAFI_API_KEY');
  const signingSecret = process.env.TETRAFI_SIGNING_SECRET;

  async function tetrafi(method, path, body = '', extra = {}) {
    const headers = {
      'X-API-Key': apiKey,
      Accept: 'application/json',
      ...extra,
    };
    if (body) headers['Content-Type'] = 'application/json';
    if (signingSecret) {
      Object.assign(headers, signRequest(signingSecret, method, path, body));
    }
    const response = await fetch(baseUrl + path, {
      method, headers, body: body || undefined,
      redirect: 'manual', signal: AbortSignal.timeout(60_000),
    });
    const text = await response.text();
    if (!response.ok) throw new ResponseError(text);
    return JSON.parse(text);
  }

  const sell = process.env.TETRAFI_SELL || 'USDC';
  const buy = process.env.TETRAFI_BUY || 'USDT';
  const amount = process.env.TETRAFI_AMOUNT || '10';
  // #endregion

  // #region quickstart-pairs
  // Your venues' pairs; with both sides named, at most one row: SELL~BUY.
  const query = new URLSearchParams({ sellAsset: sell, buyAsset: buy });
  const pairs = await tetrafi('GET', `/api/v1/pairs?${query}`);
  const pair = pairs.items.find((item) => item.id === `${sell}~${buy}`);
  if (!pair) {
    // Not listed: hint says what to connect; a source still being read
    // (unreachable, notReadYet) may list it shortly.
    throw new Error(json({ error: 'PAIR_NOT_LISTED', pair: `${sell}~${buy}`,
      unreachable: pairs.unreachable ?? [], hint: pairs.hint }));
  }
  console.error(json({ pair: pair.id,
    // A route of several legs has no venue; its legs name theirs.
    venues: (pair.routes ?? []).map((r) => r.venue?.id ?? 'composite') }));
  // #endregion

  // #region quickstart-price
  // The pair's books, from prices TetraFi already holds: no venue is asked and
  // no quote limit is used. A price has no id: to trade, quote it next.
  const book = await tetrafi('GET', `/api/v1/prices?${new URLSearchParams({
    base: sell, quote: buy, depth: '1' })}`);
  // Best bid and ask of each live source, in BUY per SELL.
  console.error(json({ mid: book.referenceMid?.price ?? null,
    sources: book.sources.filter((s) => s.status === 'live').map((s) => ({
      venue: s.venue.id, bid: s.bids[0]?.price, ask: s.asks[0]?.price })) }));
  // #endregion

  // #region quickstart-quote
  const request = { kind: 'pair', sell: { asset: sell }, buy: { asset: buy },
    sellAmount: amount };
  const venues = process.env.TETRAFI_VENUES;
  if (venues) request.filters = { venues: { include: venues.split(',') } };
  const quotes = await tetrafi('POST', '/api/v1/quotes', json(request));

  // Two lists, each best first: quotes (firm, quoteId q_, exact until
  // expiresAt) and marketQuotes (an estimate, marketQuoteId mq_, never
  // filled below minReceive). Take the first you can order now, firm first.
  const orderable = (item) => item.next?.kind === 'order';
  const quote = quotes.quotes.find(orderable)
    ?? quotes.marketQuotes.find(orderable);
  if (!quote) {
    const sources = quotes.sources.map(({ venue, offer, status, reason }) => ({
      venue: venue.id, offer: offer ?? null, status, reason: reason ?? null,
    }));
    throw new Error(json({ error: 'NO_ACTIONABLE_QUOTE', sources }));
  }
  console.error(json({ id: quoteIdOf(quote), venue: quote.legs[0]?.venue.id,
    mode: quote.legs[0]?.venue.integrationMode, sell: quote.sell.amount,
    buy: quote.buy.amount, minReceive: quote.minReceive ?? null,
    next: quote.next.kind, until: quote.expiresAt ?? quote.orderableUntil }));
  // #endregion

  if (process.env.TETRAFI_PLACE_ORDER !== '1') {
    console.log(json({ quoteId: quoteIdOf(quote), ordered: false }));
    return;
  }

  // #region quickstart-order
  // Save quote id, Idempotency-Key and exact body before sending.
  // orderBody: a firm quote as it stands, a market quote with one bound.
  const record = recordPath(quoteIdOf(quote));
  let idempotencyKey, placed;
  try {
    const saved = saveAndLoad(record, quote);
    idempotencyKey = saved.idempotencyKey;
    placed = await tetrafi('POST', '/api/v1/orders', saved.exactBody,
      { 'Idempotency-Key': idempotencyKey });
    checkOrderAnswer(placed, quoteIdOf(quote));
  } catch (error) {
    console.error(error.message);
    recovery(record, quoteIdOf(quote));
    process.exitCode = 1;
    return;
  }
  console.error(`Order request saved in ${record}; reuse it for every retry.`);
  console.error(json({ kind: placed.kind, mode: placed.mode,
    quoteId: quoteIdOf(placed) ?? null }));
  // #endregion

  // #region quickstart-status
  // terminal says whether status can still change; next says what to do.
  const order = await tetrafi('GET', placed.statusUrl);
  const { kind, mode, status, terminal, filledQuantity, averagePrice = null,
    next = null } = order;
  console.log(json({ kind, mode, status, terminal, filledQuantity,
    averagePrice, next, idempotencyKey }));
  // #endregion

  // #region quickstart-trade
  // The order in your trade history (Read trades): a Basic order is a venue
  // trade, filed under its orderId. executionStatus: how it ended at the
  // venue. settlementStatus: its settlement.
  const { workspaceId } = await tetrafi('GET', '/api/v1/me');
  const trade = await tetrafi('GET',
    `/api/v1/workspaces/${workspaceId}/trades/${placed.orderId}`);
  const shown = ['tradeId', 'kind', 'executionStatus', 'outputReceived',
    'settlementStatus'];
  console.error(json(Object.fromEntries(
    shown.map((key) => [key, trade[key] ?? null]))));
  // #endregion
}

function selfTest() {
  const secret = Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString('hex');
  const body = '{"kind":"market","marketQuoteId":"mq_example","minReceive":{"asset":"USDT","amount":"9.95"}}';
  const path = '/api/v1/orders';
  const nonce = 'Ex4mpleNonce_0123456789';
  const write = signRequest(secret, 'POST', path, body, 1795000000, nonce);
  const read = signRequest(secret, 'GET', `${path}?limit=5`, '', 1795000000);
  assert.equal(write['X-Signature'], 'e4312b6ec4b1f791423d2d528ae37364e252d8afd9873401cfddeaace7ed72c0');
  assert.equal(write['X-Nonce'], nonce);
  assert.equal(read['X-Signature'], '29c51b5c2e63a4c97526add948df624234cc531952995ebb761bd1c50be47e54');
  assert.equal(read['X-Nonce'], undefined);
  assert.notEqual(signRequest(secret, 'POST', path, body.replace('9.95', '9.96'),
    1795000000, nonce)['X-Signature'], write['X-Signature']);
  assert.equal(orderBody({ quoteId: 'q_1', expiresAt: 'x' }, '50'), '{"kind":"quote","quoteId":"q_1"}');
  assert.equal(orderBody({ marketQuoteId: 'mq_1', minReceive: { asset: 'ETH', amount: '0.0031' } }, ''),
    '{"kind":"market","marketQuoteId":"mq_1","minReceive":{"asset":"ETH","amount":"0.0031"}}');
  assert.equal(orderBody({ marketQuoteId: 'mq_1', minReceive: { asset: 'ETH', amount: '0.0031' } }, '30'),
    '{"kind":"market","marketQuoteId":"mq_1","slippageBps":30}');
  assert.throws(() => orderBody({ marketQuoteId: 'mq_1' }, ''), /no bound/);
  console.log('Node.js quickstart: signing vectors and order bodies pass');
}

if (process.argv.includes('--self-test')) selfTest();
else await main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
