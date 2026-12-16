// Run with node scripts/sync-venues.test.mjs (not node --test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { main, networkNamesFrom, renderVenues, renderWalletProviders } from './sync-venues.mjs';

const root = path.resolve(import.meta.dirname, '..');
const committed = JSON.parse(readFileSync(path.join(root, 'scripts/data/venues.json'), 'utf8'));
const coverage = readFileSync(path.join(root, 'snippets/generated/networks.mdx'), 'utf8');
const networks = networkNamesFrom(coverage);
const fixtureCoverage = '| Network | CAIP-2 | Family | Native asset |\n| --- | --- | --- | --- |\n| Ethereum | `eip155:1` | `evm` | `ETH` |\n';
const fixtureNetworks = networkNamesFrom(fixtureCoverage);
const live = (over = {}) => ({ name: 'Alpha', kind: 'exchange', stage: 'live', does: ['book'], networks: [], ...over });
const data = (venues, over = {}) => ({ schemaVersion: 1, asOf: 'December 2026', source: 'fixture', venues, ...over });
const rowsOf = (text) => text.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| ---')).slice(1);

test('every connection appears once in its own category with its access, and no rollout wording', () => {
  const out = renderVenues(committed, networks);
  assert.ok(!('venues-coming-soon.mdx' in out));
  const files = { exchange: 'exchanges', otc: 'otc', fiat: 'fiat' };
  const rows = Object.values(out).flatMap(rowsOf);
  for (const venue of committed.venues) {
    const matches = rows.filter((line) => line.startsWith(`| ${venue.name} |`));
    assert.equal(matches.length, 1, venue.name);
    assert.ok(out[`venues-${files[venue.kind] ?? 'onchain'}.mdx`].includes(matches[0]), venue.name);
    assert.doesNotMatch(matches[0], /\| +\|/, `${venue.name} has an access cell`);
  }
  assert.doesNotMatch(Object.values(out).join('\n'), /planned|coming soon/i);
  assert.doesNotMatch(out['venues-exchanges.mdx'] + out['venues-otc.mdx'], /Networks|Your venue account/);
  assert.match(out['venues-exchanges.mdx'], /\| Binance \| .*RFQ/);
});

test('on-chain categories are headings, not prefixes on the first name, and network limits survive', () => {
  const text = renderVenues(committed, networks)['venues-onchain.mdx'];
  assert.match(text, /^### Decentralized exchanges$/m);
  assert.match(text, /^### On-chain market makers$/m);
  assert.match(text, /^### Bridges$/m);
  assert.match(text, /^### Intents networks$/m);
  assert.match(text, /^\| Curve \|/m);
  assert.match(text, /\| Circle CCTP \| .* \| Ethereum, Arc, Solana Mainnet \(receive only\) \|/);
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

test('a category of venues that name no method has a table with its kind\'s access and counts in the directory, an empty category does not', () => {
  const out = renderVenues(data([live(), { name: 'Ramp', kind: 'fiat', stage: 'comingSoon' }]), fixtureNetworks);
  assert.match(out['venues-fiat.mdx'], /\| Ramp \| Fiat conversion and settlement \|/);
  assert.doesNotMatch(out['venues-otc.mdx'], /\|/);
  assert.match(out['venues-summary.mdx'], /^\*\*1 exchange and 1 fiat provider\*\* \(December 2026\)\.$/m);
  assert.throws(() => renderVenues(data([live({ plannedMethod: 'unknown' })]), fixtureNetworks), /unknown planned method/);
});

const fixtureSite = (venues) => {
  const siteRoot = mkdtempSync(path.join(tmpdir(), 'sync-venues-'));
  mkdirSync(path.join(siteRoot, 'scripts/data'), { recursive: true });
  mkdirSync(path.join(siteRoot, 'snippets/generated'), { recursive: true });
  writeFileSync(path.join(siteRoot, 'snippets/generated/networks.mdx'), fixtureCoverage);
  writeFileSync(path.join(siteRoot, 'scripts/data/venues.json'), JSON.stringify(venues));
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
  assert.ok(messages.includes('sync-venues --check: 6 files, 1 drifted'));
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
  assert.ok(messages.includes('sync-venues: 6 files, 6 written'));
  writeFileSync(path.join(siteRoot, 'scripts/data/wallet-providers.json'), JSON.stringify(wallets));
  assert.equal(main({ siteRoot, check: true, log: () => {} }), 1);
  assert.equal(main({ siteRoot, check: false, log: () => {} }), 0);
  assert.equal(main({ siteRoot, check: true, log: () => {} }), 0);
  assert.match(readFileSync(path.join(siteRoot, 'snippets/generated/wallet-providers-summary.mdx'), 'utf8'),
    /^\{\/\* Generated by scripts\/sync-venues\.mjs from scripts\/data\/wallet-providers\.json\./);
});

test('catalogue breadth counts every connection once, not additional methods', () => {
  const beta = { name: 'Beta', kind: 'exchange', stage: 'comingSoon' };
  const fiat = { name: 'Gamma', kind: 'fiat', stage: 'comingSoon' };
  for (const second of [beta, live({ name: 'Beta' })]) {
    const siteRoot = fixtureSite(data([live({ plannedMethod: 'RFQ' }), second, fiat]));
    assert.equal(main({ siteRoot, check: false, log: () => {} }), 0);
    const rendered = (name) => readFileSync(path.join(siteRoot, `snippets/generated/${name}.mdx`), 'utf8');
    assert.match(rendered('headline-counts'), /\*\*3 venues and liquidity services\*\*\]\(\/execution\/venues\) in the catalogue \(/);
    assert.equal(rowsOf(rendered('venues-exchanges')).length, 2);
    assert.match(rendered('venues-exchanges'), /Alpha \| Order book · RFQ \|/);
    assert.equal(rowsOf(rendered('venues-exchanges')).filter((row) => row.includes('Alpha')).length, 1);
  }
});

test('the catalogue headline matches its snippet, and every desk and exchange reads by its access', () => {
  const file = 'headline-counts.mdx';
  const headline = renderVenues(committed, networks)[file];
  assert.equal(headline, 'Explore [**34 venues and liquidity services**](/execution/venues) in the catalogue (December 2026).\n');
  const out = renderVenues(committed, networks);
  assert.match(out['venues-summary.mdx'], /13 exchanges, 6 OTC desks, 11 on-chain venues and 4 fiat providers/);
  assert.match(out['venues-otc.mdx'], /\| SCRYPT \| Firm quotes \|/);
  assert.match(out['venues-otc.mdx'], /\| Wintermute \| Firm quotes \|/);
  assert.match(out['venues-exchanges.mdx'], /\| Bybit EU \| Spot \|/);
  assert.equal(readFileSync(path.join(root, 'snippets/generated', file), 'utf8').split('\n\n')[1], headline);
  const single = renderVenues(data([live()]), fixtureNetworks)[file];
  assert.match(single, /1 venue or liquidity service\*/);
  assert.doesNotMatch(single, /planned/);
});
