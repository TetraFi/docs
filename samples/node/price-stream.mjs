// Node 18+, no dependencies: node samples/node/price-stream.mjs
// Required: TETRAFI_BASE_URL, TETRAFI_API_KEY, TETRAFI_WORKSPACE_ID;
// TETRAFI_SIGNING_SECRET when the key signs. Optional: TETRAFI_PAIRS
// (default BTC:USDT), TETRAFI_UPDATES (deltas, the default, or snapshots),
// TETRAFI_SECONDS (default 30), TETRAFI_READ_BYTES_PER_SEC (read slowly,
// as a slow link would, to see the reconnect rule work).
// Follows GET /api/v1/prices/stream: applies each delta to its market's
// frame, and reconnects when a frame lags its computedAt or a seq skips.
// Prints one JSON line; exits 1 on a refusal.
import { createHash, createHmac } from 'node:crypto';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}
const base = required('TETRAFI_BASE_URL');
const apiKey = required('TETRAFI_API_KEY');
const workspaceId = required('TETRAFI_WORKSPACE_ID');
const signingSecret = process.env.TETRAFI_SIGNING_SECRET;
const seconds = Number(process.env.TETRAFI_SECONDS ?? 30);
const readRate = Number(process.env.TETRAFI_READ_BYTES_PER_SEC ?? 0);

function headers(path) {
  const sent = {
    Accept: 'text/event-stream',
    'X-API-Key': apiKey,
    'X-Workspace-Id': workspaceId,
  };
  if (!signingSecret) return sent;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = createHash('sha256').update('').digest('hex');
  const signature = createHmac('sha256', Buffer.from(signingSecret, 'hex'))
    .update([timestamp, 'GET', path, digest].join('\n'))
    .digest('hex');
  return { ...sent, 'X-Timestamp': timestamp, 'X-Signature': signature };
}

// #region price-stream-follow
// A frame this far behind its computedAt: the link is slower than the
// stream, and frames are waiting in proxies on the way.
const MAX_LAG_MS = 5_000;

// Apply a delta's JSON Patch (add, remove, replace) to the market's frame.
function applyPatch(frame, patch) {
  for (const op of patch) {
    const keys = op.path.split('/').slice(1)
      .map((key) => key.replace(/~1/g, '/').replace(/~0/g, '~'));
    if (keys.length === 0) { frame = op.value; continue; }
    let parent = frame;
    for (const key of keys.slice(0, -1)) {
      parent = parent[Array.isArray(parent) ? Number(key) : key];
    }
    const last = keys.at(-1);
    if (Array.isArray(parent)) {
      const at = last === '-' ? parent.length : Number(last);
      if (op.op === 'add') parent.splice(at, 0, op.value);
      else if (op.op === 'remove') parent.splice(at, 1);
      else parent[at] = op.value;
    } else if (op.op === 'remove') delete parent[last];
    else parent[last] = op.value;
  }
  return frame;
}

// One connection. Returns why it ended: 'lag', 'gap', 'end' (the server
// closed it on purpose, as in a deploy) or 'closed'.
async function follow(query, onFrame, signal) {
  const path = `/api/v1/prices/stream?${query}`;
  const response = await fetch(`${base}${path}`, {
    headers: headers(path), signal,
  });
  if (!response.ok) {
    throw new Error(`${response.status} ${await response.text()}`);
  }
  const frames = new Map(); // market -> its current frame
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return 'closed';
      const arrived = Date.now();
      buffer += decoder.decode(value, { stream: true });
      let cut;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        const event = block.match(/^event: (.*)$/m)?.[1];
        const data = block.match(/^data: (.*)$/m)?.[1];
        if (!event || !data) continue; // a keep-alive comment
        const body = JSON.parse(data);
        if (event === 'end') return 'end';
        if (event === 'error') {
          throw new Error(`${body.error}: ${body.message}`);
        }
        // Ignore an event this reader does not know.
        if (event !== 'snapshot' && event !== 'delta') continue;
        const market = `${body.base.asset}:${body.quote.asset}`;
        const held = frames.get(market);
        // A delta follows its market's last frame by exactly one seq.
        if (event === 'delta' && body.seq !== held?.seq + 1) return 'gap';
        const frame = event === 'snapshot'
          ? body : applyPatch(held, body.patch);
        frame.seq = body.seq;
        frames.set(market, frame);
        const lagMs = arrived - Date.parse(frame.computedAt);
        onFrame(event, frame, lagMs);
        // The next stream starts with a whole snapshot per market, and
        // closing this one drops every frame still queued on the way.
        if (lagMs > MAX_LAG_MS) return 'lag';
      }
      if (readRate > 0) {
        const ms = (value.length / readRate) * 1_000;
        await new Promise((done) => setTimeout(done, ms));
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
// #endregion

const pairs = process.env.TETRAFI_PAIRS ?? 'BTC:USDT';
const updates = process.env.TETRAFI_UPDATES;
const query = new URLSearchParams({ pairs, ...(updates && { updates }) });
const stop = AbortSignal.timeout(seconds * 1_000);
const seen = { snapshot: 0, delta: 0, lagMs: [] };
const reconnects = { lag: 0, gap: 0, end: 0, closed: 0 };
const count = (event, frame, lagMs) => {
  seen[event] += 1;
  seen.lagMs.push(lagMs);
};
try {
  while (!stop.aborted) reconnects[await follow(query, count, stop)] += 1;
} catch (error) {
  if (!stop.aborted) { console.error(error.message); process.exit(1); }
}
const lags = seen.lagMs.sort((a, b) => a - b);
const at = (share) => lags[Math.floor(share * (lags.length - 1))] ?? null;
console.log(JSON.stringify({
  pairs, updates: updates ?? 'deltas',
  snapshots: seen.snapshot, deltas: seen.delta, reconnects,
  lagMs: { p50: at(0.5), p95: at(0.95), max: lags.at(-1) ?? null },
}));
