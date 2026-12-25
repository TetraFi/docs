// The Webhooks guide's calls: create an endpoint for order events and keep its signing secret in
// a file only you can read, send it a test delivery, then read its deliveries. Each region is one
// step the guide shows; `call` is the request helper (request-helper.mjs), shown once per page in
// "Set up the request helper". Verifying a delivery is webhook-verify.mjs.
//
// Reads TETRAFI_API_KEY, TETRAFI_SIGNING_SECRET, TETRAFI_WORKSPACE_ID and TETRAFI_WEBHOOK_URL
// (your receiver's https URL); TETRAFI_BASE_URL is optional. Writes the secret to
// ./tetrafi-webhook-secret and refuses to overwrite it.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { call } from './request-helper.mjs';

// #region webhook-create
// The whsec_ secret is in this answer only: write it to a new file only you
// can read, never to the screen. A replay of the same key and body within
// 24 hours answers the same endpoint with secret null.
const ws = `/api/v1/workspaces/${process.env.TETRAFI_WORKSPACE_ID}`;
const created = await call('POST', `${ws}/webhooks`, {
  url: process.env.TETRAFI_WEBHOOK_URL,
  events: ['order.updated', 'order.part.updated'],
}, { 'Idempotency-Key': randomBytes(16).toString('hex') });
if (created.secret === null) {
  throw new Error('A replay: rotate the secret to get a new one.');
}
// wx: never over an existing file.
writeFileSync('tetrafi-webhook-secret', created.secret,
  { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify(created.webhook, null, 2));
const webhook = created.webhook.id;
// #endregion

// #region webhook-test
// A new Idempotency-Key. It worked when the delivery reads success: true.
const delivery = await call('POST', `${ws}/webhooks/${webhook}/deliveries`,
  { kind: 'test' }, { 'Idempotency-Key': randomBytes(16).toString('hex') });
console.log(JSON.stringify(delivery, null, 2));
// #endregion

// #region webhook-deliveries
const deliveries = await call('GET', `${ws}/webhooks/${webhook}/deliveries`);
console.log(JSON.stringify(deliveries, null, 2));
// #endregion
