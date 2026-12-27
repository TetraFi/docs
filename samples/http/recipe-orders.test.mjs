import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

for (const journey of ['broker', 'wallet-integrator']) {
  test(`${journey}: only this order's terminal fill completes the order read`, () => {
    const source = readFileSync(`${import.meta.dirname}/journey-${journey}.sh`, 'utf8');
    const region = source.split(`# region journey-${journey}-order-read\n`)[1].split('# endregion')[0];
    for (const [orderId, terminal, expected] of [['one', true, 0], ['other', true, 1], ['one', false, 1]]) {
      const { status } = spawnSync('bash', ['-ec', `order_id=one; reference=customer; RUN_ID=run
        request() { reply=$END; }; check() { jq -e "$@" <<<"$reply" >/dev/null; }; sleep() { :; }
        ${region}`], { env: { PATH: process.env.PATH, END: JSON.stringify({ orderId, terminal, status: 'filled' }) } });
      assert.equal(status, expected);
    }
  });
}

// The real helper reaches only this shell function. Count order sends independently of the summary.
const offline = `
sleep() { :; }
seq() { echo 1; }
curl() {
  case "$*" in
    *'/pairs?'*) echo "$PAIRS" ;;
    *'/quotes '*) echo "$CARDS" ;;
    *'/orders/by-quote/'*) echo "$RECOVERED" ;;
    *'/orders/'*) echo "$END" ;;
    *'POST '*'/orders '*) echo SENT >&2; echo "$PLACED" ;;
    *) exit 90 ;;
  esac
  echo 200
}
source "$0"`;
function run(recipe, { network = 'testnet', legs, mode = 'tetrafi', recovery = 'ordered', status = 'filled',
  terminal = true, readId = 'ord_example', empty = false, place = '1', to = 'chain:b' } = {}) {
  const exchange = recipe === 'exchange-order';
  const venue = { id: 'example', networkClass: network, integrationMode: 'basic' };
  const route = { venue, location: 'crossChain', sellNetwork: 'chain:a', buyNetwork: 'chain:b' };
  const card = { marketQuoteId: 'mq_example', next: { kind: 'order' }, legs: legs ?? [{ venue }],
    tradingSource: exchange ? { kind: 'venueAccount' } : { kind: 'wallet', network: 'chain:a', financialAccountId: 'acct_example' },
    signing: { mode }, sell: { network: 'chain:a' }, buy: { network: to } };
  const placed = { orderId: 'ord_example', statusUrl: '/api/v1/orders/ord_example' };
  const { status: exit, stderr, stdout } = spawnSync('bash', ['-c', offline, `${import.meta.dirname}/recipe-${recipe}.sh`],
    { encoding: 'utf8', env: { PATH: process.env.PATH, TETRAFI_BASE_URL: 'https://offline.invalid', TETRAFI_API_KEY: 'unused',
      TETRAFI_NETWORK_CLASS: 'testnet', TETRAFI_PLACE_ORDER: place, PAIRS: JSON.stringify({ items: [{ routes: [route] }] }),
      CARDS: JSON.stringify({ sources: [], quotes: [], marketQuotes: empty ? [] : [card] }), PLACED: JSON.stringify(placed),
      RECOVERED: JSON.stringify({ ...placed, status: recovery }), END: JSON.stringify({ orderId: readId, status, terminal }) } });
  return { exit, sent: stderr.split('\n').filter((line) => line === 'SENT').length, stdout };
}
for (const recipe of ['exchange-order', 'cross-chain']) {
  test(`${recipe}: market card, preview, then one confirmed order`, () => {
    const preview = run(recipe, { place: '' });
    assert.equal(preview.exit, 0);
    assert.equal(preview.sent, 0);
    const filled = run(recipe);
    assert.equal(filled.exit, 0);
    assert.equal(filled.sent, 1);
    assert.equal(JSON.parse(filled.stdout).orderId, 'ord_example');
  });
  test(`${recipe}: absent, unknown and mixed legs send nothing`, () => {
    for (const options of [{ empty: true }, { legs: [] }, { legs: [{ venue: { id: 'example' } }] }, { network: 'mainnet' },
      { legs: ['testnet', 'mainnet'].map((networkClass) => ({ venue: { id: 'example', networkClass } })) },
      ...(!recipe.startsWith('cross') ? [] : [{ mode: 'owners' }, { mode: null }, { to: 'chain:c' }])]) {
      const result = run(recipe, options);
      assert.equal(result.sent, 0);
      assert.notEqual(result.exit, 0);
    }
  });
  test(`${recipe}: an uncertain or mismatched read can't prove the order`, () => {
    for (const options of [{ terminal: false }, { status: 'outcomeUnknown' }, { readId: 'other' }, ...(recipe === 'exchange-order' ? [{ recovery: 'unknown' }] : [])]) {
      const result = run(recipe, options);
      assert.equal(result.sent, 1);
      assert.notEqual(result.exit, 0);
    }
  });
}
