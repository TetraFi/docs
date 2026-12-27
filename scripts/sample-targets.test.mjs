// The samples send a credential only to the API origin. This runs the real sample scripts offline:
// `curl` and `sleep` are replaced on PATH by inert recorders that answer with synthetic JSON, so
// nothing leaves the machine and no real key is read. It proves, for the scripts that follow a URL
// a response gave them (statusUrl) and for the OAuth sample, that a target off the origin is
// refused before curl runs, and that every curl call ignores ~/.curlrc and follows no redirect.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const site = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BASE = 'https://api.synthetic.test';
const STATUS_PATH = '/api/v1/orders/ord_synthetic';
const KEY = 'synthetic-api-key';
const SECRET = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
const CLIENT_SECRET = 'synthetic-client-secret';
const TOKEN = 'synthetic-bearer-token';
const HOSTILE = [
  'https://other.example/api/v1/orders/x', '//other.example/api/v1/orders/x', '@other.example/api/v1/orders/x',
  '.other.example/api/v1/orders/x', 'http://other.example/x', '/api/v1/../../other', 'null', '',
];

const work = mkdtempSync(path.join(os.tmpdir(), 'sample-targets-'));
after(() => rmSync(work, { recursive: true, force: true }));
const bin = path.join(work, 'bin');
spawnSync('mkdir', ['-p', bin]);

// One answer serves every sample: each reads only the fields it needs. A write is not terminal, so
// a sample that polls goes on to read the statusUrl; any read is terminal, so the poll ends.
const answer = (statusUrl, terminal) => {
  const leg = { venue: { id: 'venue_synthetic', integrationMode: 'basic' } };
  const quote = {
    legs: [leg], next: { kind: 'order' }, sell: { amount: '10', network: 'eip155:1' },
    buy: { amount: '9.9', network: 'eip155:8453' }, minReceive: { asset: 'USDT', amount: '9.9' },
    signing: { mode: 'none' }, tradingSource: { kind: 'venueAccount' }, readiness: {},
  };
  // A bridge's move: a market quote TetraFi executes from an organisation wallet on the chain it sells on.
  const bridge = { signing: { mode: 'tetrafi' }, tradingSource: { kind: 'wallet', network: 'eip155:1', financialAccountId: 'fa_synthetic' } };
  return {
    status: 'ordered', orderId: 'ord_synthetic', statusUrl, terminal,
    items: [{ routes: [{ location: 'crossChain', sellNetwork: 'eip155:1', buyNetwork: 'eip155:8453',
      venue: { id: 'venue_synthetic' } }] }],
    sources: [{ status: 'quoted', venue: { id: 'venue_synthetic' }, offer: '9.9', reason: null }],
    quotes: [{ quoteId: 'q_synthetic', ...quote }], marketQuotes: [{ marketQuoteId: 'mq_synthetic', ...quote, ...bridge }],
    access_token: TOKEN, token_type: 'Bearer', expires_in: 900, scope: 'orders_read',
    authKind: 'serviceAccount', auth: 'oauth', keyId: 'key_synthetic', workspaceId: 'ws_synthetic', scopes: ['orders_read'],
  };
};
writeFileSync(path.join(bin, 'curl'), `#!/usr/bin/env bash
# Inert recorder: logs its arguments as given and, beside them, what it would send (a header or form
# value read from stdin in place of its @-); sends nothing, prints a synthetic answer.
printf '%s\\n' "$@" >>"$STUB_ARGV"
{
  for arg in "$@"; do
    case $arg in
      @-) cat ;;
      *@-) printf '%s=%s\\n' "\${arg%@-}" "$(cat)" ;;
      *) printf '%s\\n' "$arg" ;;
    esac
  done
  printf '%s\\n' '--END--'
} >>"$STUB_LOG"
method=GET format=
while (( $# )); do
  case $1 in
    -X) method=$2; shift ;;
    -w) format=$2; shift ;;
    -H|-D|-o|-m|--max-time|--max-redirs|--proto|--data-raw|--data-urlencode) shift ;;
  esac
  shift
done
if [[ $method == GET ]]; then cat "$STUB_READ"; else cat "$STUB_WRITE"; fi
format=\${format//'%{http_code}'/200}
printf '%s' "\${format//'%header{x-request-id}'/00000000-0000-4000-8000-000000000000}"
`);
writeFileSync(path.join(bin, 'sleep'), '#!/usr/bin/env bash\nexit 0\n');
for (const name of ['curl', 'sleep']) chmodSync(path.join(bin, name), 0o755);

let runs = 0;
function run(script, { statusUrl = STATUS_PATH, env = {} } = {}) {
  const dir = path.join(work, `run-${runs += 1}`);
  spawnSync('mkdir', ['-p', dir]);
  const log = path.join(dir, 'curl.log');
  const argv = path.join(dir, 'argv.log');
  writeFileSync(log, '');
  writeFileSync(argv, '');
  writeFileSync(path.join(dir, 'read.json'), JSON.stringify(answer(statusUrl, true)));
  writeFileSync(path.join(dir, 'write.json'), JSON.stringify(answer(statusUrl, false)));
  const result = spawnSync('bash', [path.join(site, 'samples/http', script)], {
    cwd: dir, encoding: 'utf8', timeout: 60_000,
    env: {
      PATH: `${bin}:${process.env.PATH}`, HOME: dir, LC_ALL: 'C',
      STUB_LOG: log, STUB_ARGV: argv, STUB_READ: path.join(dir, 'read.json'), STUB_WRITE: path.join(dir, 'write.json'),
      TETRAFI_BASE_URL: BASE, TETRAFI_API_KEY: KEY, TETRAFI_SIGNING_SECRET: SECRET, TETRAFI_PLACE_ORDER: '1',
      TETRAFI_CLIENT_ID: 'client_synthetic', TETRAFI_CLIENT_SECRET: CLIENT_SECRET, ...env,
    },
  });
  const calls = readFileSync(log, 'utf8').split('--END--\n').filter(Boolean)
    .map((block) => block.replace(/\n$/, '').split('\n'));
  // Every user of the machine can list a running process's arguments: curl's hold no key, secret or token.
  const given = readFileSync(argv, 'utf8');
  for (const secret of [KEY, SECRET, CLIENT_SECRET, TOKEN]) assert.ok(!given.includes(secret), `${script} gave ${secret} as an argument`);
  return { status: result.status, stderr: result.stderr, calls };
}
const urlOf = (call) => call.find((arg) => /^[a-z][a-z0-9+.-]*:\/\//i.test(arg));

// Every recorded curl call: ~/.curlrc ignored, no redirect followed or enabled, and one URL on the origin.
function assertOnOrigin(calls, origin = BASE) {
  for (const call of calls) {
    assert.equal(call[0], '-q', `curl must ignore ~/.curlrc: ${call.join(' ')}`);
    const redirs = call.indexOf('--max-redirs');
    assert.ok(redirs > 0 && call[redirs + 1] === '0', `curl must follow no redirect: ${call.join(' ')}`);
    assert.ok(!call.some((arg) => /^(-L|--location|--location-trusted|--next|--url|-K|--config|-x|--proxy)$/.test(arg)));
    const urls = call.filter((arg) => /^[a-z][a-z0-9+.-]*:\/\//i.test(arg));
    assert.equal(urls.length, 1, `one target per call: ${call.join(' ')}`);
    assert.ok(urls[0].startsWith(`${origin}/`), `off the API origin: ${urls[0]}`);
    assert.ok(!call.some((arg) => arg.includes('other.example')), `a foreign host reached curl: ${call.join(' ')}`);
  }
}

const FOLLOWERS = ['first-calls.sh', 'place-orders.sh', 'recipe-cross-chain.sh', 'recipe-exchange-order.sh'];

for (const script of FOLLOWERS) {
  test(`${script} reads a statusUrl on the API origin`, () => {
    const { calls } = run(script);
    assert.ok(calls.length > 1, 'the sample made its calls');
    assertOnOrigin(calls);
    const read = calls.find((call) => urlOf(call) === BASE + STATUS_PATH);
    assert.ok(read, `the statusUrl was read: ${calls.map(urlOf).join(', ')}`);
    assert.ok(read.includes(`X-API-Key: ${KEY}`), 'the read carries the key, so the origin check is what protects it');
  });

  test(`${script} refuses a statusUrl off the API origin and sends nothing to it`, () => {
    const baseline = run(script).calls.map(urlOf);
    const firstRead = baseline.indexOf(BASE + STATUS_PATH);
    for (const statusUrl of HOSTILE) {
      const { status, calls } = run(script, { statusUrl });
      assertOnOrigin(calls);
      assert.notEqual(status, 0, `the sample must stop on ${JSON.stringify(statusUrl)}`);
      // Nothing is sent from the refused read on: the calls end where the safe run read the status.
      assert.deepEqual(calls.map(urlOf), baseline.slice(0, firstRead), `calls after the refusal for ${JSON.stringify(statusUrl)}`);
    }
  });
}

test('oauth.sh sends the client secret and the bearer token only to the API origin', () => {
  const { status, stderr, calls } = run('oauth.sh');
  assert.equal(status, 0, stderr);
  assertOnOrigin(calls);
  assert.deepEqual(calls.map(urlOf), [`${BASE}/api/v1/oauth/token`, `${BASE}/api/v1/me`, `${BASE}/api/v1/orders?limit=1`]);
  assert.ok(calls[0].includes(`client_secret=${CLIENT_SECRET}`));
  for (const call of calls.slice(1)) assert.ok(call.includes(`Authorization: Bearer ${TOKEN}`));
  assert.ok(!calls.some((call) => call.some((arg) => arg.includes(KEY))), 'OAuth needs and sends no API key');
});

test('oauth.sh runs without an API key or signing secret', () => {
  const { status, stderr, calls } = run('oauth.sh', { env: { TETRAFI_API_KEY: '', TETRAFI_SIGNING_SECRET: '' } });
  assert.equal(status, 0, stderr);
  assert.equal(calls.length, 3);
});

test('oauth.sh sends nothing when the base URL is not an https origin', () => {
  for (const base of ['http://api.synthetic.test', 'https://api.synthetic.test@other.example', 'https://user:pw@api.synthetic.test',
    'https://api.synthetic.test/prefix', 'https://api.synthetic.test?x=', 'ftp://api.synthetic.test', 'api.synthetic.test',
    'https://', 'http://localhost.other.example', 'https://other.example/#', 'https://api.synthetic.test ']) {
    const { status, calls } = run('oauth.sh', { env: { TETRAFI_BASE_URL: base } });
    assert.notEqual(status, 0, base);
    assert.deepEqual(calls, [], `the secret was sent for ${base}`);
  }
});

test('oauth.sh accepts a trailing slash and this machine over http', () => {
  for (const [base, origin] of [[`${BASE}/`, BASE], ['http://127.0.0.1:4000', 'http://127.0.0.1:4000']]) {
    const { status, stderr, calls } = run('oauth.sh', { env: { TETRAFI_BASE_URL: base } });
    assert.equal(status, 0, stderr);
    assertOnOrigin(calls, origin);
    assert.equal(urlOf(calls[1]), `${origin}/api/v1/me`);
  }
});

test('the journey samples send an unsigned key only to the API origin', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const env = { TETRAFI_SIGNING_SECRET: '', TETRAFI_WORKSPACE_ID: id, MEMBER_WITH_LOGIN: id, OTHER_CUSTOMER_ID: id, RUN_ID: 'synthetic' };
  for (const script of ['journey-broker.sh', 'journey-member-integration.sh', 'journey-wallet-integrator.sh']) {
    for (const base of ['https://api.synthetic.test@other.example', 'https://api.synthetic.test/prefix', 'http://other.example']) {
      const { status, calls } = run(script, { env: { ...env, TETRAFI_BASE_URL: base } });
      assert.notEqual(status, 0, `${script} ${base}`);
      assert.deepEqual(calls, [], `${script} sent the key for ${base}`);
    }
    const { calls } = run(script, { env });
    assert.ok(calls.length > 0, `${script} made its first call`);
    assertOnOrigin(calls);
    assert.ok(calls[0].includes(`X-API-Key: ${KEY}`) && !calls[0].some((arg) => arg.startsWith('X-Signature')));
  }
});

test('importing the Python helper leaves the shared urllib opener alone', () => {
  if (spawnSync('python3', ['--version']).status !== 0) return;
  for (const module of ['request_helper', 'first_calls']) {
    const file = path.join(site, 'samples/python', `${module}.py`);
    assert.ok(existsSync(file));
    const source = readFileSync(file, 'utf8');
    assert.ok(!/install_opener/.test(source), `${module} must not install a shared opener`);
    assert.ok(!/urllib\.request\.urlopen\(/.test(source.split('# endregion')[0]), `${module} must send through its own opener`);
  }
  const probe = [
    'import sys, urllib.request',
    `sys.path.insert(0, ${JSON.stringify(path.join(site, 'samples/python'))})`,
    'before = urllib.request._opener',
    'import request_helper',
    'assert urllib.request._opener is before is None, "the shared opener changed"',
    'assert any(isinstance(h, request_helper.NoRedirect) for h in request_helper.OPENER.handlers)',
    'assert request_helper.NoRedirect().redirect_request(None, None, 302, "Found", {}, "https://other.example/") is None',
  ].join('\n');
  const result = spawnSync('python3', ['-I', '-c', probe], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.equal(result.status, 0, result.stderr);
});
