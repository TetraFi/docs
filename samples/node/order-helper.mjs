// The order helper the Place orders guides' Node.js samples call: `placeOrder(ref, body)` saves an
// order's idempotency key and body on disk before it sends the order, so a retry never places a
// second one. Guide pages show it once, in the toggle "Set up the order helper", after the request
// helper. `node order-helper.mjs --self-test` checks it offline.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { call } from './request-helper.mjs';

// #region order-helper
// placeOrder(ref, body) saves the order in orders/<ref>.json, then sends it.
// No answer? placeOrder(ref) sends the same key and body again: never a
// second order. A reference is used once; it is the order's clientOrderId.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const LISTS = ['oco', 'oto', 'bracket']; // their orders carry their own

async function placeOrder(ref, body) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(ref)) {
    throw new Error('A reference is 1–64 letters, digits, _ or -');
  }
  const path = `orders/${ref}.json`;
  if (body !== undefined) {
    const named = LISTS.includes(body.kind) ? body
      : { ...body, clientOrderId: ref };
    const order = { key: randomBytes(16).toString('hex'), body: named };
    mkdirSync('orders', { recursive: true, mode: 0o700 });
    // wx refuses a reference already used; flush puts it on the disk.
    writeFileSync(path, JSON.stringify(order), { flag: 'wx', flush: true });
  }
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  return call('POST', '/api/v1/orders', saved.body,
    { 'Idempotency-Key': saved.key });
}
// #endregion

export { placeOrder };

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--self-test')) {
  // Offline, in a new empty directory: every request is recorded and none is answered.
  process.chdir(mkdtempSync(`${os.tmpdir()}/order-helper-`));
  process.env.TETRAFI_API_KEY = 'example';
  process.env.TETRAFI_SIGNING_SECRET = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push([url, init.body, init.headers['Idempotency-Key']]);
    throw new Error('no answer');
  };
  const market = { kind: 'market', marketQuoteId: 'mq_example' };
  await assert.rejects(placeOrder('order-1', market), /no answer/);
  await assert.rejects(placeOrder('order-1'), /no answer/);
  await assert.rejects(placeOrder('list-1', { kind: 'oco' }), /no answer/);
  assert.deepEqual(sent[0], sent[1]);
  assert.deepEqual(JSON.parse(sent[0][1]), { ...market, clientOrderId: 'order-1' });
  assert.deepEqual(JSON.parse(sent[2][1]), { kind: 'oco' });
  assert.notEqual(sent[2][2], sent[0][2]);
  await assert.rejects(placeOrder('order-1', market), { code: 'EEXIST' });
  await assert.rejects(placeOrder('order-2'), { code: 'ENOENT' });
  for (const ref of ['', '../order', 'a b', 'é', 'x'.repeat(65), 'order\n']) {
    await assert.rejects(placeOrder(ref, market), /A reference/);
  }
  assert.equal(sent.length, 3);
  console.log('Node.js order helper: a retry sends the saved order');
}
