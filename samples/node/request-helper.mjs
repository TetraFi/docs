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

const BASE = (process.env.TETRAFI_BASE_URL ?? 'https://api.tetrafi.io')
  .replace(/\/$/, '');
const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE'];
const HOST = '[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?';
const ORIGIN = new RegExp(
  `^(https://${HOST}|http://(localhost|127\\.0\\.0\\.1)(:[0-9]{1,5})?)$`);
const SAFE_PATH = /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/?-]*$/;

// The key and signature go only to the API origin: path is one path on it,
// never a URL. target() refuses anything else before a request is built.
function target(method, path) {
  if (!ORIGIN.test(BASE)) {
    throw new Error('TETRAFI_BASE_URL must be an https origin, with no path');
  }
  if (!['GET', ...WRITES].includes(method)) {
    throw new Error(`Unsupported method: ${method}`);
  }
  const dots = /(^|\/)\.{1,2}(\/|$)/.test(String(path).split('?')[0]);
  if (typeof path !== 'string' || dots || path.startsWith('//')
    || !SAFE_PATH.test(path)) {
    throw new Error('The path must start with / and stay on the API origin');
  }
  return BASE + path;
}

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
  // A redirect is an error, so the key is never forwarded to another origin.
  return { method, headers, body: data || undefined, redirect: 'error' };
}

async function call(method, path, body, extra = {}) {
  const url = target(method, path);
  const init = signedRequest(method, path, body, extra);
  const res = await fetch(url, init);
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
  const url = target(method, path);
  const res = await fetch(url, signedRequest(method, path, body, h));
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

export { call, signedRequest, stream, target };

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
  // A target off the API origin is refused before anything is signed or sent.
  for (const path of ['@other.example/api/v1/me', '.other.example/api/v1/me', 'https://other.example/api/v1/me',
    '//other.example/api/v1/me', 'api/v1/me', '', '/api/v1/../../me', '/api/v1/./me', '/api/v1/..', '/api/v1/me#x',
    '/api/v1/me other', '/api/v1/me\nHost: other.example', '/api/v1\\me', undefined, ['/api/v1/me']]) {
    await assert.rejects(call('GET', path), /API origin/);
    await assert.rejects(stream('GET', path).next(), /API origin/);
    assert.equal(sent.length, before);
  }
  for (const method of ['get', 'TRACE', 'GET /x', undefined]) {
    await assert.rejects(call(method, '/api/v1/me'), /Unsupported method/);
    assert.equal(sent.length, before);
  }
  assert.equal(ORIGIN.test('https://api.example.test:8443'), true);
  assert.equal(ORIGIN.test('http://127.0.0.1:4000'), true);
  for (const base of ['http://api.tetrafi.io', 'https://api.tetrafi.io@other.example', 'https://user:pw@api.tetrafi.io',
    'https://api.tetrafi.io/prefix', 'https://api.tetrafi.io?x=', 'ftp://api.tetrafi.io', 'api.tetrafi.io', 'https://',
    'http://localhost.other.example', 'https://api.tetrafi.io ']) {
    assert.equal(ORIGIN.test(base), false, base);
  }
  assert.equal(read.url, 'https://api.tetrafi.io/api/v1/orders?limit=5');
  assert.equal(read.redirect, 'error');
  assert.equal(write.redirect, 'error');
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
  assert.equal(sent.at(-1).redirect, 'error');
  await stream('POST', '/api/v1/orders', example, { 'on-behalf-of': 'customer_example' }).next();
  assert.equal(sent.at(-1).headers['X-Signature'], customer.headers['X-Signature']);
  assert.deepEqual(events, [{ event: 'snapshot', data: { seq: 1 } }, { event: 'delta', data: { seq: 2 } }]);
  console.log('Node.js request helper: signing vectors pass');
}
