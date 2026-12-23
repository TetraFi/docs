// Node.js 22+, no dependencies: node samples/node/order-stream.mjs
// Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is
// optional. Optional: TETRAFI_SECONDS (default 60) and TETRAFI_DROP_AFTER
// (seconds: drops the connection once, to show the resume).
// Follows orders:* on the WebSocket: keeps the newest version of each order,
// resumes after a drop, and lists the orders again when it cannot resume.
// Places nothing. The request helper (request-helper.mjs) signs the upgrade.
import { call, signedRequest, target } from './request-helper.mjs';

const seconds = Number(process.env.TETRAFI_SECONDS ?? 60);
const dropAfter = Number(process.env.TETRAFI_DROP_AFTER ?? 0);
setTimeout(() => process.exit(0), seconds * 1_000);
if (dropAfter) setTimeout(() => socket?.close(), dropAfter * 1_000);

// #region order-stream-follow
// Node.js 22 or later: its own WebSocket client takes headers.
const orders = new Map(); // orderId -> its newest version
let position; // the last { stream, seq } applied, one per topic
let socket;

function apply(order, from) {
  if (order.version <= (orders.get(order.orderId)?.version ?? 0)) return;
  orders.set(order.orderId, order);
  console.log(from, order.orderId, order.status, `version ${order.version}`);
}

// Read what changed last. In your own code, page until you pass the newest
// updatedAt you hold.
async function catchUp() {
  const page = await call('GET', '/api/v1/orders?sort=-updatedAt&limit=5');
  for (const order of page.items) apply(order, 'list');
}

// One connection. Resolves with its close code.
function connect() {
  return new Promise((closed) => {
    // Sign the upgrade as a read: GET, this path, an empty body, no nonce.
    const path = '/api/v1/ws';
    const { headers } = signedRequest('GET', path);
    const url = target('GET', path).replace(/^http/, 'ws');
    socket = new WebSocket(url, { headers });
    let quiet;
    const heard = () => { // a heartbeat comes every 30 seconds
      clearTimeout(quiet);
      quiet = setTimeout(() => socket.close(), 60_000);
    };
    socket.onopen = () => {
      heard();
      const ask = { type: 'subscribe', topic: 'orders:*' };
      if (position) ask.resumeFrom = position;
      socket.send(JSON.stringify(ask));
    };
    socket.onmessage = ({ data }) => {
      heard();
      const frame = JSON.parse(data);
      if (frame.type === 'subscribed' && frame.resumed) {
        console.log('resumed'); // what you missed follows as events
      } else if (frame.type === 'subscribed' || frame.type === 'resync') {
        console.log(frame.type, frame.reason ?? '');
        // A new stream: earlier changes do not come, so list them.
        position = frame.stream && { stream: frame.stream, seq: frame.seq };
        catchUp().catch(() => socket.close());
      } else if (frame.type === 'event') {
        apply(frame.data, 'event');
        position = { stream: frame.stream, seq: frame.seq };
      } else if (frame.type === 'error') {
        console.error(frame.code, frame.message);
      }
    };
    socket.onclose = ({ code }) => { clearTimeout(quiet); closed(code); };
  });
}

// 1008: this key may no longer read orders. 4009: a newer connection took
// the stream over. Anything else: connect again and resume.
for (;;) {
  const code = await connect();
  console.log('closed', code);
  if (code === 1008 || code === 4009) break;
  await new Promise((wait) => setTimeout(wait, 2_000));
}
// #endregion
process.exit(1);
