// Run with node scripts/sync-venues.test.mjs (not node --test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { main, networkNamesFrom, orderTypeCount, renderHeadline, renderVenues, renderWalletProviders } from './sync-venues.mjs';

const root = path.resolve(import.meta.dirname, '..');
const committed = JSON.parse(readFileSync(path.join(root, 'scripts/data/venues.json'), 'utf8'));
const coverage = readFileSync(path.join(root, 'snippets/generated/networks.mdx'), 'utf8');
const networks = networkNamesFrom(coverage);
const fixtureCoverage = '| Network | CAIP-2 | Family | Native asset |\n| --- | --- | --- | --- |\n| Ethereum | `eip155:1` | `evm` | `ETH` |\n';
const fixtureNetworks = networkNamesFrom(fixtureCoverage);
const live = (over = {}) => ({ name: 'Alpha', kind: 'exchange', stage: 'live', does: ['book'], networks: [], ...over });
const data = (venues, over = {}) => ({ schemaVersion: 1, asOf: 'December 2026', source: 'fixture', venues, alsoComing: [], ...over });
const fixtureOpenapi = { components: { schemas: { OrderRequestBody: { discriminator: { propertyName: 'kind', mapping: { market: '#/m' } } } } } };
const rowsOf = (text) => text.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| ---')).slice(1);

test('the committed data file renders 15 live (3, 4, 8) and 17 coming soon, with the exact summary', () => {
  const out = renderVenues(committed, networks);
  assert.equal(out['venues-summary.mdx'],
    'As of December 2026, TetraFi trades at 15 venues: 3 exchanges, 4 OTC desks and 8 on-chain venues. 17 more are coming soon.\n');
  assert.equal(rowsOf(out['venues-exchanges.mdx']).length, 3);
  assert.equal(rowsOf(out['venues-otc.mdx']).length, 4);
  assert.equal(rowsOf(out['venues-onchain.mdx']).length, 8);
  const soonNames = rowsOf(out['venues-coming-soon.mdx']).flatMap((row) => row.split(' | ')[1].replace(/ \|$/, '').split(', '));
  assert.equal(soonNames.length, 17);
  assert.match(out['venues-coming-soon.mdx'], /Also coming: Binance RFQ, Bybit RFQ and Kraken OTC, on venues already live\.\n$/);
  assert.match(out['venues-onchain.mdx'], /\| Circle CCTP \| .* \| Ethereum, Arc, Solana Mainnet \(receive only\) \|/);
  assert.match(out['venues-onchain.mdx'], /\| \*\*DEXs:\*\* Curve \|/);
});

test('no coming-soon venue appears in a live table, and no live venue in the Coming soon table', () => {
  const out = renderVenues(committed, networks);
  const liveTables = ['venues-exchanges.mdx', 'venues-otc.mdx', 'venues-onchain.mdx', 'venues-fiat.mdx'].map((f) => out[f]).join('\n');
  const cellNames = (text) => rowsOf(text).map((row) => row.split(' | ')[0].replace(/^\| (\*\*[^*]+\*\* )?/, ''));
  const liveNames = new Set(cellNames(liveTables));
  for (const venue of committed.venues.filter((v) => v.stage === 'comingSoon')) assert.ok(!liveNames.has(venue.name), venue.name);
  const soon = out['venues-coming-soon.mdx'];
  for (const venue of committed.venues.filter((v) => v.stage === 'live')) {
    assert.ok(!rowsOf(soon).some((row) => row.split(' | ')[1].split(/, | \|/).includes(venue.name)), venue.name);
  }
});

test('an unknown kind, stage or capability, and a coming-soon venue with does, are refused', () => {
  assert.throws(() => renderVenues(data([live({ kind: 'cex' })]), fixtureNetworks), /VENUES_SCHEMA Alpha: unknown kind/);
  assert.throws(() => renderVenues(data([live({ stage: 'pilot' })]), fixtureNetworks), /VENUES_SCHEMA Alpha: unknown stage/);
  assert.throws(() => renderVenues(data([live({ does: ['teleport'] })]), fixtureNetworks), /VENUES_SCHEMA Alpha: unknown capability/);
  assert.throws(() => renderVenues(data([live(), { name: 'Beta', kind: 'exchange', stage: 'comingSoon', does: ['book'] }]), fixtureNetworks),
    /VENUES_SCHEMA Beta: field does/);
  assert.throws(() => renderVenues(data([live(), live()]), fixtureNetworks), /VENUES_SCHEMA Alpha: duplicate name/);
  assert.throws(() => renderVenues(data([live({ networks: ['eip155:1'], receiveOnly: ['eip155:5042'] })]), fixtureNetworks),
    /VENUES_SCHEMA Alpha: receiveOnly/);
  assert.throws(() => renderVenues(data([{ name: 'Beta', kind: 'exchange', stage: 'comingSoon' }]), fixtureNetworks), /VENUES_NONE_LIVE/);
});

test('a network the Coverage table does not list is refused', () => {
  assert.throws(() => renderVenues(data([live({ kind: 'dex', does: ['swap'], networks: ['eip155:8453'] })]), fixtureNetworks),
    /VENUES_UNKNOWN_NETWORK eip155:8453/);
});

test('a kind with no live venue writes its sentence, not a table', () => {
  const out = renderVenues(data([live()]), fixtureNetworks);
  assert.equal(out['venues-fiat.mdx'], 'Every fiat provider and issuer is coming soon: see the list below.\n');
  assert.equal(out['venues-otc.mdx'], 'Coming soon: see the list below.\n');
  assert.equal(out['venues-summary.mdx'], 'As of December 2026, TetraFi trades at 1 venue: 1 exchange.\n');
  const withFiat = renderVenues(data([live(), live({ name: 'Ramp', kind: 'fiat', does: ['firmQuote'] }), live({ name: 'Pool', kind: 'dex', does: ['swap'], networks: ['eip155:1'] })]), fixtureNetworks);
  assert.equal(withFiat['venues-summary.mdx'], 'As of December 2026, TetraFi trades at 3 venues: 1 exchange, 1 fiat provider and 1 on-chain venue.\n');
});

const fixtureSite = (venues) => {
  const siteRoot = mkdtempSync(path.join(tmpdir(), 'sync-venues-'));
  mkdirSync(path.join(siteRoot, 'scripts/data'), { recursive: true });
  mkdirSync(path.join(siteRoot, 'snippets/generated'), { recursive: true });
  writeFileSync(path.join(siteRoot, 'snippets/generated/networks.mdx'), fixtureCoverage);
  writeFileSync(path.join(siteRoot, 'scripts/data/venues.json'), JSON.stringify(venues));
  mkdirSync(path.join(siteRoot, 'api-reference'), { recursive: true });
  writeFileSync(path.join(siteRoot, 'api-reference/openapi.json'), JSON.stringify(fixtureOpenapi));
  return siteRoot;
};

test('check returns 0 on a fresh render and 1 with VENUES_DRIFT after an output is edited', () => {
  const siteRoot = fixtureSite(data([live()]));
  const quiet = () => {};
  assert.equal(main({ siteRoot, check: true, log: quiet }), 1);
  assert.equal(main({ siteRoot, check: false, log: quiet }), 0);
  assert.equal(main({ siteRoot, check: true, log: quiet }), 0);
  const output = path.join(siteRoot, 'snippets/generated/venues-exchanges.mdx');
  writeFileSync(output, `${readFileSync(output, 'utf8')} `);
  const messages = [];
  assert.equal(main({ siteRoot, check: true, log: (line) => messages.push(line) }), 1);
  assert.ok(messages.includes('VENUES_DRIFT snippets/generated/venues-exchanges.mdx'));
  assert.ok(messages.includes('sync-venues --check: 7 files, 1 drifted'));
  // A refusal writes nothing.
  writeFileSync(path.join(siteRoot, 'scripts/data/venues.json'), JSON.stringify(data([live({ kind: 'cex' })])));
  assert.throws(() => main({ siteRoot, check: false, log: quiet }), /VENUES_SCHEMA/);
  assert.match(readFileSync(output, 'utf8'), / $/);
});

test('the committed data file names no TetraFi Solver and no Base, Arbitrum, Optimism or Polygon network', () => {
  const text = readFileSync(path.join(root, 'scripts/data/venues.json'), 'utf8');
  assert.doesNotMatch(text, /TetraFi Solver/);
  for (const id of ['eip155:8453', 'eip155:42161', 'eip155:10', 'eip155:137']) assert.ok(!text.includes(`"${id}"`), id);
});

// Wallet providers: an optional second dataset, rendered only when its file exists.
const wallets = {
  schemaVersion: 1,
  asOf: '2026-12',
  kinds: [{ id: 'hosted', label: 'Hosted wallets' }, { id: 'platform', label: 'Enterprise wallet platforms' }, { id: 'custodian', label: 'Custodians' }],
  providers: [
    { id: 'privy', name: 'Privy', kind: 'hosted', stage: 'live', note: 'provided by TetraFi' },
    { id: 'fireblocks', name: 'Fireblocks', kind: 'platform', stage: 'live', offerings: [{ name: 'Fireblocks Trust Company', kind: 'custodian', stage: 'comingSoon' }] },
    { id: 'dfns', name: 'DFNS', kind: 'hosted', stage: 'comingSoon' },
    { id: 'copper', name: 'Copper', kind: 'custodian', stage: 'comingSoon' },
  ],
};

test('wallet providers: counts exclude offerings, an offering sits under its own kind and stage, empty cells read None yet', () => {
  const out = renderWalletProviders(wallets);
  assert.equal(out['wallet-providers-summary.mdx'], '2 wallet providers are live and 2 more are coming soon, as of December 2026.\n');
  const table = out['wallet-providers.mdx'];
  assert.match(table, /^\| Kind \| Live \| Coming soon \|/);
  assert.match(table, /\| Hosted wallets \| Privy \(provided by TetraFi\) \| DFNS \|/);
  assert.match(table, /\| Enterprise wallet platforms \| Fireblocks \| None yet \|/);
  assert.match(table, /\| Custodians \| None yet \| Copper · Fireblocks Trust Company \|/);
  assert.throws(() => renderWalletProviders({ ...wallets, providers: [{ ...wallets.providers[0], kind: 'mpc' }] }), /WALLETS_SCHEMA Privy: unknown kind/);
  assert.throws(() => renderWalletProviders({ ...wallets, providers: [{ ...wallets.providers[0], stage: 'beta' }] }), /WALLETS_SCHEMA Privy: unknown stage/);
});

test('wallet providers render only when their data file exists', () => {
  const siteRoot = fixtureSite(data([live()]));
  const messages = [];
  assert.equal(main({ siteRoot, check: false, log: (line) => messages.push(line) }), 0);
  assert.ok(messages.includes('sync-venues: 7 files, 7 written'));
  writeFileSync(path.join(siteRoot, 'scripts/data/wallet-providers.json'), JSON.stringify(wallets));
  assert.equal(main({ siteRoot, check: true, log: () => {} }), 1);
  assert.equal(main({ siteRoot, check: false, log: () => {} }), 0);
  assert.equal(main({ siteRoot, check: true, log: () => {} }), 0);
  assert.match(readFileSync(path.join(siteRoot, 'snippets/generated/wallet-providers-summary.mdx'), 'utf8'),
    /^\{\/\* Generated by scripts\/sync-venues\.mjs from scripts\/data\/wallet-providers\.json\./);
});

test('headline counts: the committed data renders the exact line, and a missing order mapping is refused, never 0', () => {
  const openapi = JSON.parse(readFileSync(path.join(root, 'api-reference/openapi.json'), 'utf8'));
  const walletsData = JSON.parse(readFileSync(path.join(root, 'scripts/data/wallet-providers.json'), 'utf8'));
  const line = renderHeadline({
    asOf: committed.asOf,
    venuesLive: committed.venues.filter((v) => v.stage === 'live').length,
    orderTypes: orderTypeCount(openapi),
    walletProvidersLive: walletsData.providers.filter((p) => p.stage === 'live').length,
  });
  assert.equal(line, '**As of December 2026:** 15 venues live · 10 order types · 11 wallet providers live.\n');
  assert.equal(readFileSync(path.join(root, 'snippets/generated/headline-counts.mdx'), 'utf8').split('\n\n')[1], line);
  assert.throws(() => orderTypeCount({ components: { schemas: {} } }), /HEADLINE_ORDER_TYPES/);
  assert.throws(() => orderTypeCount({ components: { schemas: { OrderRequestBody: { discriminator: { mapping: {} } } } } }), /HEADLINE_ORDER_TYPES/);
  // Without the wallet dataset the clause is left out.
  const siteRoot = fixtureSite(data([live()]));
  assert.equal(main({ siteRoot, check: false, log: () => {} }), 0);
  assert.match(readFileSync(path.join(siteRoot, 'snippets/generated/headline-counts.mdx'), 'utf8'),
    /\n\n\*\*As of December 2026:\*\* 1 venue live · 1 order type\.\n$/);
});
