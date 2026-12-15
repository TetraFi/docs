// The Errors and Rate limits pages' calls: three refusals, each read from the one error body
// every refusal uses: a quote for an asset TetraFi does not list (400 ASSET_UNKNOWN), two quote
// requests at once so one is rate limited (429 RATE_LIMITED) and then retried, and a request
// naming another workspace (403 WORKSPACE_SCOPE_MISMATCH). Each region is one example a page
// shows; `call` is the request helper (request-helper.mjs), shown once per page in "Set up the
// request helper".
//
// Reads TETRAFI_API_KEY and TETRAFI_SIGNING_SECRET; TETRAFI_BASE_URL is optional. Nothing is
// ordered.
import { call } from './request-helper.mjs';

const paceMs = Number(process.env.TETRAFI_PACE_SECONDS ?? 3) * 1000;

// #region errors-parse
// Every refusal is one JSON body: error, message, requestId, timestamp,
// docUrl, and next or details when there are any. Match on error, never on
// message; keep requestId for support.
try {
  await call('POST', '/api/v1/quotes', {
    kind: 'pair', sell: { asset: 'NOT_AN_ASSET' }, buy: { asset: 'USDT' },
    sellAmount: '10',
  });
} catch (refused) { // "400 {…}": the status, then the body
  const refusal = JSON.parse(refused.message.slice(4));
  console.log(JSON.stringify(refusal, null, 2));
  if (['ASSET_UNKNOWN', 'NETWORK_UNKNOWN', 'VENUE_UNKNOWN']
    .includes(refusal.error)) {
    console.log('Use a value from GET /api/v1/assets.');
  }
}
// #endregion

await new Promise((done) => setTimeout(done, paceMs));

// #region errors-rate-limit
// One live quote request every 3 seconds. Of two sent at once, one answers
// 429 RATE_LIMITED with details.retryAfter (ISO 8601, such as PT3S) and the
// same wait in the Retry-After header: wait that long, then retry once.
// Each signature is accepted once, so the two bodies differ in amount.
async function ask(sellAmount) {
  try {
    return await call('POST', '/api/v1/quotes', {
      kind: 'pair', sell: { asset: 'USDC' }, buy: { asset: 'USDT' },
      sellAmount,
    });
  } catch (refused) { // "429 {…}": the status, then the body
    return JSON.parse(refused.message.slice(4));
  }
}

const answers = await Promise.all([ask('10'), ask('11')]);
for (const [i, answer] of answers.entries()) {
  if (answer.error !== 'RATE_LIMITED') continue;
  console.log(JSON.stringify(answer, null, 2));
  const seconds = Number(answer.details.retryAfter.slice(2, -1)); // PT3S
  await new Promise((done) => setTimeout(done, Math.ceil(seconds) * 1000));
  console.log(JSON.stringify(await ask(['10', '11'][i]), null, 2));
}
// #endregion

// #region errors-wrong-workspace
// A key implies its workspace, so it never needs X-Workspace-Id. A header it
// does send must name the key's own: any other answers 403
// WORKSPACE_SCOPE_MISMATCH.
const other = '11111111-1111-4111-8111-111111111111';
try {
  await call('GET', '/api/v1/assets', undefined, { 'X-Workspace-Id': other });
} catch (refused) {
  console.log(refused.message);
}
// #endregion
