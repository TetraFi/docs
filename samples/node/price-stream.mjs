// Node 18+, no dependencies: node samples/node/price-stream.mjs
// Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is
// optional. Optional: TETRAFI_PAIRS (default BTC:USDT), TETRAFI_UPDATES
// (deltas, the default, or snapshots), TETRAFI_SECONDS (default 30).
// Follows GET /api/v1/prices/stream through the stream helper
// (request-helper.mjs): applies each delta to its market's frame, and
// reconnects when a frame lags its computedAt or a seq skips.
// Prints one JSON line; exits 1 on a refusal.
import { stream } from './request-helper.mjs';

const seconds = Number(process.env.TETRAFI_SECONDS ?? 30);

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

// One connection, through the stream helper. Returns why it ended: 'lag',
// 'gap', 'end' (the server closed it on purpose, as in a deploy), 'closed'
// or 'stopped' (stop() said so).
async function follow(query, onFrame, stop) {
  const frames = new Map(); // market -> its current frame
  const path = `/api/v1/prices/stream?${query}`;
  for await (const { event, data } of stream('GET', path)) {
    if (event === 'end') return 'end';
    if (event === 'error') throw new Error(`${data.error}: ${data.message}`);
    // Ignore an event this reader does not know.
    if (event !== 'snapshot' && event !== 'delta') continue;
    const market = `${data.base.asset}:${data.quote.asset}`;
    const held = frames.get(market);
    // A delta follows its market's last frame by exactly one seq.
    if (event === 'delta' && data.seq !== held?.seq + 1) return 'gap';
    const frame = event === 'snapshot' ? data : applyPatch(held, data.patch);
    frame.seq = data.seq;
    frames.set(market, frame);
    const lagMs = Date.now() - Date.parse(frame.computedAt);
    onFrame(event, frame, lagMs);
    // The next stream starts with a whole snapshot per market, and
    // closing this one drops every frame still queued on the way.
    if (lagMs > MAX_LAG_MS) return 'lag';
    if (stop()) return 'stopped';
  }
  return 'closed';
}
// #endregion

const pairs = process.env.TETRAFI_PAIRS ?? 'BTC:USDT';
const updates = process.env.TETRAFI_UPDATES;
const query = new URLSearchParams({ pairs, ...(updates && { updates }) });
const until = Date.now() + seconds * 1_000;
const stop = () => Date.now() >= until;
const seen = { snapshot: 0, delta: 0, lagMs: [] };
const reconnects = { lag: 0, gap: 0, end: 0, closed: 0, stopped: 0 };
const count = (event, frame, lagMs) => {
  seen[event] += 1;
  seen.lagMs.push(lagMs);
};
try {
  while (!stop()) reconnects[await follow(query, count, stop)] += 1;
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const lags = seen.lagMs.sort((a, b) => a - b);
const at = (share) => lags[Math.floor(share * (lags.length - 1))] ?? null;
console.log(JSON.stringify({
  pairs, updates: updates ?? 'deltas',
  snapshots: seen.snapshot, deltas: seen.delta, reconnects,
  lagMs: { p50: at(0.5), p95: at(0.95), max: lags.at(-1) ?? null },
}));
