#!/usr/bin/env node
// One home per fact, and no copied prose, across the Guides tab.
//   Why (2026-12-14): the guides restated the same rules on 3 to 7 pages each (the slippage bound on 6, a quote's
//   next.kind in 5 subsets, the requote window in 3 sections), almost never word for word. So a reader met every
//   subject several times, and a fix on one page left the others stale. scripts/fact-homes.json names each shared
//   fact's owner page and the patterns of a line that DEFINES it.
//   1. FACT_OFF_HOME: a paragraph, list item or table row off the owner that matches a fact's patterns fails unless it
//      links the owner, so a restatement becomes one line and a link.
//   2. DUPLICATE_PASSAGES: eight-word passages shared by two or more guides (headings, table rules and Needs lines
//      excluded) may only fall below passages.baseline. A page listed under retiring (merged into another, about to
//      be archived) is left out, since its text is meant to sit in its new home too until it goes.
//   pending lists the fact/page pairs found when the rule began. Each passes as FACT_PENDING until it is fixed;
//   --update-baseline drops fixed entries and lowers the passage baseline, and never adds.
//
//   node scripts/fact-homes.mjs                    check
//   node scripts/fact-homes.mjs --update-baseline  shrink pending and the passage baseline to the current tree
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.TETRAFI_DOCS_ROOT ?? path.resolve(import.meta.dirname, '..');
const registryFile = path.join(root, 'scripts', 'fact-homes.json');
const SHINGLE = 8;

const prose = (text) => text.replace(/^---[\s\S]*?---/, '').replace(/^import .*$/gm, '').replace(/```[\s\S]*?```/g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

// The units a reader takes as one statement: a paragraph, a list item or a table row.
export function blocks(text) {
  const out = [];
  for (const para of prose(text).split(/\n\s*\n/)) {
    let current = null;
    for (const line of para.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/^(\||[-*] |\d+\. )/.test(trimmed) || current === null) { current = [trimmed]; out.push(current); }
      else current.push(trimmed);
    }
  }
  return out.map((lines) => lines.join(' '));
}

const matches = (fact, block) => (fact.all ?? []).every((p) => new RegExp(p).test(block))
  && (!fact.any || fact.any.filter((p) => new RegExp(p).test(block)).length >= (fact.min ?? 1));
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const linksOwner = (block, owner) => new RegExp(`\\]\\(/${escape(owner)}(#[^)]*)?\\)`).test(block);

// [key, message] for every defining block off its home that does not link the owner.
export function offHome(facts, pages) {
  const found = [];
  for (const fact of facts) {
    for (const [page, text] of pages) {
      if (page === fact.owner || (fact.also ?? []).includes(page)) continue;
      const hit = blocks(text).find((block) => matches(fact, block) && !linksOwner(block, fact.owner));
      if (hit) found.push([`${fact.fact} ${page}`, `FACT_OFF_HOME ${fact.fact} ${page}: "${hit.slice(0, 90)}…" restates it; say it in one line and link /${fact.owner}`]);
    }
  }
  return found;
}

// Eight-word passages that two or more pages share, structure lines excluded.
export function sharedPassages(pages) {
  const owners = new Map();
  for (const [page, text] of pages) {
    const seen = new Set();
    for (const block of blocks(text)) {
      if (/^(#|\|\s*-|\*\*Needs)/.test(block)) continue;
      const tokens = block.replace(/\]\([^)\s]*\)/g, ']').replace(/<[^>]+>/g, ' ').toLowerCase().match(/[a-z0-9][\w'.-]*/g) ?? [];
      for (let i = 0; i + SHINGLE <= tokens.length; i += 1) seen.add(tokens.slice(i, i + SHINGLE).join(' '));
    }
    for (const shingle of seen) owners.set(shingle, [...(owners.get(shingle) ?? []), page]);
  }
  return [...owners].filter(([, where]) => where.length > 1);
}

function guidePages() {
  const nav = JSON.parse(readFileSync(path.join(root, 'docs.json'), 'utf8'));
  const guides = nav.navigation.tabs.find((tab) => tab.tab === 'Guides');
  const list = (group) => (group.pages ?? []).flatMap((page) => (typeof page === 'string' ? [page] : list(page)));
  return guides.groups.flatMap(list).filter((page) => existsSync(path.join(root, `${page}.mdx`)))
    .map((page) => [page, readFileSync(path.join(root, `${page}.mdx`), 'utf8')]);
}

function main() {
  const registry = JSON.parse(readFileSync(registryFile, 'utf8'));
  const pages = guidePages();
  const pageNames = new Set(pages.map(([page]) => page));
  const problems = [];
  for (const fact of registry.facts) if (!pageNames.has(fact.owner) && !existsSync(path.join(root, `${fact.owner}.mdx`))) problems.push(`FACT_OWNER_MISSING ${fact.fact}: ${fact.owner}.mdx does not exist`);
  const found = offHome(registry.facts, pages);
  // A page being merged away shares its text with its new home until the merge archives it.
  const shared = sharedPassages(pages.filter(([page]) => !(registry.retiring ?? []).includes(page)));
  const first = registry.passages?.baseline == null;

  if (process.argv.includes('--update-baseline')) {
    registry.pending = found.map(([key]) => key).filter((key) => first || registry.pending.includes(key)).sort();
    registry.passages = { baseline: first ? shared.length : Math.min(registry.passages.baseline, shared.length) };
    writeFileSync(registryFile, `${JSON.stringify(registry, null, 1).replace(/\{\n\s+("fact"[\s\S]*?)\n\s+\}/g, (m) => m.replace(/\n\s+/g, ' '))}\n`);
    console.log(`fact-homes --update-baseline: ${registry.pending.length} pending, ${registry.passages.baseline} shared passages`);
    process.exit(0);
  }

  const keys = new Set(found.map(([key]) => key));
  for (const [key, message] of found) {
    if (registry.pending.includes(key)) console.log(`FACT_PENDING ${message}`);
    else problems.push(message);
  }
  for (const key of registry.pending) if (!keys.has(key)) console.log(`FACT_PENDING_DONE ${key}: fixed (fact-homes --update-baseline drops it)`);
  if (!first && shared.length > registry.passages.baseline) {
    const top = shared.slice(0, 5).map(([s, where]) => `"${s}" (${where.join(', ')})`).join('; ');
    problems.push(`DUPLICATE_PASSAGES ${shared.length} eight-word passages shared by two or more guides, baseline ${registry.passages.baseline}: say it once and link it. Some: ${top}`);
  } else if (!first && shared.length < registry.passages.baseline) console.log(`DUPLICATE_PASSAGES_FELL ${shared.length}, baseline ${registry.passages.baseline} (fact-homes --update-baseline lowers it)`);
  for (const problem of problems) console.log(problem);
  console.log(`fact-homes: ${registry.facts.length} facts on ${pages.length} guides, ${found.length - problems.filter((p) => p.startsWith('FACT_OFF_HOME')).length} pending, ${shared.length} shared passages, ${problems.length} problems`);
  process.exit(problems.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
