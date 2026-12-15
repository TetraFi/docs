// The request helper every guide's Node.js samples call: `call(method, path, body, extra)` signs
// one request, sends it and returns the parsed JSON answer. It is the same `call` the Quickstart's
// first step defines. Guide pages show it once, in the toggle "Set up the request helper", and each
// step's sample is then the call itself. Node.js 18 or later, no packages.
//
// Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is optional
// (https://api.tetrafi.io when unset). The topic scripts import it:
// `import { call } from './request-helper.mjs'`. `node request-helper.mjs --self-test` checks the
// signing against the published test values offline.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

// #region request-helper
import { createHash, createHmac, randomBytes } from 'node:crypto';

const BASE = process.env.TETRAFI_BASE_URL ?? 'https://api.tetrafi.io';
const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE'];

function freshNonce() {
  return randomBytes(18).toString('base64url');
}

function signedRequest(method, path, body, extra) {
  const data = body === undefined ? '' : JSON.stringify(body);
  const ts = String(Math.floor(Date.now() / 1000));
  const headers = {
    'X-API-Key': process.env.TETRAFI_API_KEY, 'X-Timestamp': ts, ...extra,
  };
  const lines = [ts];
  if (WRITES.includes(method)) {
    headers['X-Nonce'] = freshNonce();
    lines.push(headers['X-Nonce']);
  }
  lines.push(method, path, createHash('sha256').update(data).digest('hex'));
  const names = Object.keys(headers).filter(
    name => name.toLowerCase() === 'on-behalf-of');
  if (names.length > 1) throw new Error('Send On-Behalf-Of only once');
  if (names.length) {
    const raw = headers[names[0]];
    const value = typeof raw === 'string' ? raw.replace(/^[ \t]+|[ \t]+$/g, '')
      : '';
    if (!/^[!-~]{1,128}$/.test(value)) {
      throw new Error('On-Behalf-Of needs 1–128 visible ASCII characters');
    }
    headers[names[0]] = value;
    lines.push(`on-behalf-of:${value}`);
  }
  const secret = Buffer.from(process.env.TETRAFI_SIGNING_SECRET, 'hex');
  headers['X-Signature'] = createHmac('sha256', secret)
    .update(lines.join('\n')).digest('hex');
  if (data) headers['Content-Type'] = 'application/json';
  return { method, headers, body: data || undefined };
}

async function call(method, path, body, extra = {}) {
  const init = signedRequest(method, path, body, extra);
  const res = await fetch(BASE + path, init);
  call.headers = res.headers; // the last answer's headers
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text}`);
  return JSON.parse(text);
}
// #endregion

// #region stream-helper
// stream(): signs like call(), asks for text/event-stream, and yields each
// event as { event, data } while the connection stays open.
async function* stream(method, path, body, extra = {}) {
  const h = { ...extra, Accept: 'text/event-stream' };
  const res = await fetch(BASE + path, signedRequest(method, path, body, h));
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  let event;
  let rest = '';
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    const got = (rest + chunk).split('\n');
    rest = got.pop();
    for (const line of got.map((l) => l.replace(/\r$/, ''))) {
      if (line.startsWith('event: ')) event = line.slice(7);
      if (!line.startsWith('data: ')) continue;
      yield { event, data: JSON.parse(line.slice(6)) };
    }
  }
}
// #endregion

export { call, stream };

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--self-test')) {
  // Offline: a fixed clock, the example secret, and no network.
  const sent = [];
  process.env.TETRAFI_API_KEY = 'example';
  process.env.TETRAFI_SIGNING_SECRET = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
  Date.now = () => 1795000000 * 1000;
  globalThis.fetch = async (url, init) => {
    sent.push({ url, ...init });
    return new Response('{}', { status: 200 });
  };
  assert.match(freshNonce(), /^[A-Za-z0-9_-]{16,128}$/);
  freshNonce = () => 'Ex4mpleNonce_0123456789';
  await call('GET', '/api/v1/orders?limit=5');
  const example = { kind: 'market', marketQuoteId: 'mq_example', minReceive: { asset: 'USDT', amount: '9.95' } };
  await call('POST', '/api/v1/orders', example);
  await call('POST', '/api/v1/orders', example, { 'On-Behalf-Of': 'customer_example' });
  const [read, write, customer] = sent;
  assert.equal(read.headers['X-Signature'], '29c51b5c2e63a4c97526add948df624234cc531952995ebb761bd1c50be47e54');
  assert.equal(read.headers['X-Nonce'], undefined);
  assert.equal(write.body, '{"kind":"market","marketQuoteId":"mq_example","minReceive":{"asset":"USDT","amount":"9.95"}}');
  const digest = createHash('sha256').update(write.body).digest('hex');
  assert.equal(digest, '4eb7fe23d1b0f5d2e382379927b2416eff0fd9b073ce6a8ab1a77ad0f93beb9d');
  assert.equal(write.headers['X-Nonce'], 'Ex4mpleNonce_0123456789');
  assert.equal(write.headers['On-Behalf-Of'], undefined);
  assert.equal(write.headers['X-Signature'], 'e4312b6ec4b1f791423d2d528ae37364e252d8afd9873401cfddeaace7ed72c0');
  assert.equal(customer.headers['X-Signature'], '6e93c50c23e69e1158b1fa011e7229c5d5a9b398e4db854bd8840934f4e3eb73');
  assert.equal(customer.headers['On-Behalf-Of'], 'customer_example');
  for (const value of ['   customer_example', '\tcustomer_example', 'customer_example ']) {
    await call('POST', '/api/v1/orders', example, { 'On-Behalf-Of': value });
    assert.equal(sent.at(-1).headers['On-Behalf-Of'], 'customer_example');
    assert.equal(sent.at(-1).headers['X-Signature'], customer.headers['X-Signature']);
  }
  const before = sent.length;
  for (const headers of [
    { 'On-Behalf-Of': 'one', 'on-behalf-of': 'two' },
    ...['x'.repeat(129), '', ' \t', 'x y', 'x\ny', 'é', ['one', 'two']]
      .map(value => ({ 'On-Behalf-Of': value })),
  ]) {
    await assert.rejects(call('POST', '/api/v1/orders', example, headers), /On-Behalf-Of/);
    assert.equal(sent.length, before);
  }
  console.log(write.headers['X-Signature'], customer.headers['X-Signature']);
  // The stream helper signs the same read the same way, and reads its events.
  globalThis.fetch = async (url, init) => {
    sent.push({ url, ...init });
    return new Response('event: snapshot\r\ndata: {"seq":1}\r\n\r\n: keep-alive\n\nevent: delta\ndata: {"seq":2}\n\n');
  };
  const events = [];
  for await (const e of stream('GET', '/api/v1/orders?limit=5')) events.push(e);
  assert.equal(sent.at(-1).headers['X-Signature'], read.headers['X-Signature']);
  assert.equal(sent.at(-1).headers.Accept, 'text/event-stream');
  await stream('POST', '/api/v1/orders', example, { 'on-behalf-of': 'customer_example' }).next();
  assert.equal(sent.at(-1).headers['X-Signature'], customer.headers['X-Signature']);
  assert.deepEqual(events, [{ event: 'snapshot', data: { seq: 1 } }, { event: 'delta', data: { seq: 2 } }]);
  console.log('Node.js request helper: signing vectors pass');
}
