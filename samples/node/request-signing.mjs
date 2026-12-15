// Request signing: sign a TetraFi API request with a venue-trading key's signing secret.
// Checks the signer against the published test vectors (a signed write and a signed read), then
// that a changed body changes the signature.
//
// Needs Node 18 or later. Calls no API. The last line printed is one JSON summary.
//   node samples/node/request-signing.mjs
// #region sign-request
import { createHash, createHmac, randomBytes } from 'node:crypto';

const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE'];

// Returns the headers to add to one request.
// `path` includes the query string exactly as sent; `body` is the exact
// bytes you send ('' for none). A write gets a fresh X-Nonce; a read
// signs without one.
function signRequest(signingSecret, method, path, body = '',
  timestamp = Math.floor(Date.now() / 1000),
  nonce = randomBytes(18).toString('base64url'), onBehalfOf) {
  const write = WRITES.includes(method);
  const digest = createHash('sha256').update(body).digest('hex');
  const lines = write
    ? [timestamp, nonce, method, path, digest]
    : [timestamp, method, path, digest];
  if (onBehalfOf !== undefined) lines.push(`on-behalf-of:${onBehalfOf}`);
  // The secret is 64 hexadecimal characters: the key is its 32 bytes.
  const key = Buffer.from(signingSecret, 'hex');
  const signature = createHmac('sha256', key)
    .update(lines.join('\n'))
    .digest('hex');
  const headers = {
    'X-Timestamp': String(timestamp),
    'X-Signature': signature,
  };
  if (write) headers['X-Nonce'] = nonce;
  if (onBehalfOf !== undefined) headers['On-Behalf-Of'] = onBehalfOf;
  return headers;
}
// #endregion

// Test values from Sign requests. The secret is an example, never a real one.
const secret = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
const body = '{"kind":"market","marketQuoteId":"mq_example","minReceive":{"asset":"USDT","amount":"9.95"}}';
const write = signRequest(secret, 'POST', '/api/v1/orders', body, 1795000000, 'Ex4mpleNonce_0123456789');
const customer = signRequest(secret, 'POST', '/api/v1/orders', body, 1795000000, 'Ex4mpleNonce_0123456789', 'customer_example');
const read = signRequest(secret, 'GET', '/api/v1/orders?limit=5', '', 1795000000);
const changed = signRequest(secret, 'POST', '/api/v1/orders', body.replace('9.95', '9.96'), 1795000000, 'Ex4mpleNonce_0123456789');

const fail = (error) => { console.error(JSON.stringify({ error })); process.exit(1); };
if ('On-Behalf-Of' in write || write['X-Signature'] !== 'e4312b6ec4b1f791423d2d528ae37364e252d8afd9873401cfddeaace7ed72c0') fail('WRITE_VECTOR_MISMATCH');
if (customer['X-Signature'] !== '6e93c50c23e69e1158b1fa011e7229c5d5a9b398e4db854bd8840934f4e3eb73') fail('CUSTOMER_VECTOR_MISMATCH');
if (customer['On-Behalf-Of'] !== 'customer_example') fail('CUSTOMER_HEADER_MISMATCH');
if (read['X-Signature'] !== '29c51b5c2e63a4c97526add948df624234cc531952995ebb761bd1c50be47e54' || 'X-Nonce' in read) fail('READ_VECTOR_MISMATCH');
if (changed['X-Signature'] === write['X-Signature']) fail('CHANGED_BODY_SAME_SIGNATURE');
console.log(JSON.stringify({ write: write['X-Signature'], customer: customer['X-Signature'], read: 'matches', changedBody: 'differs' }));
