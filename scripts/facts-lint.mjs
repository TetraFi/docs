#!/usr/bin/env node
// C4 Facts (docs-readability spec, part 3): a sentence about a tracked fact says what the facts table says.
// The table is data: scripts/structure/facts.json.
//   FACT_DIFFERS  a sentence off the fact's home page matches the fact's matcher (every "all" pattern, and at least
//                 "min" of "any"), links neither the home page (homeToday, or the home address once it exists) nor
//                 matches one of the fact's allowed statement forms. Such a sentence restates the fact in its own
//                 words, or contradicts it: say it as an allowed form, or say it in five words and link the home.
// Read: every sentence a reader sees, tables and toggles included (code is not read; it matches as written).
// Skipped: rows whose status is pending-truth (contested facts with no assertion yet), and the home page itself.
//
//   node scripts/facts-lint.mjs [--strict] [--details] [--pages]
import { pathToFileURL } from 'node:url';
import { readJson, runCheck, sentences, units } from './lint-text.mjs';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function compileFacts(data) {
  if (!Array.isArray(data?.facts)) throw new Error('FACTS_INVALID scripts/structure/facts.json: "facts" must be a list');
  const ids = new Set();
  return data.facts.filter((fact) => {
    if (ids.has(fact.id)) throw new Error(`FACTS_INVALID duplicate id ${fact.id}`);
    ids.add(fact.id);
    if (fact.status === 'pending-truth') return false;
    if (fact.status !== 'active') throw new Error(`FACTS_INVALID ${fact.id}: status is active or pending-truth`);
    if (!fact.fact || !fact.allowed?.length || !(fact.matcher?.all?.length || fact.matcher?.any?.length)) throw new Error(`FACTS_INVALID ${fact.id}: an active fact needs its sentence, a matcher and allowed forms`);
    return true;
  }).map((fact) => ({
    ...fact,
    all: (fact.matcher.all ?? []).map((p) => new RegExp(p)),
    any: (fact.matcher.any ?? []).map((p) => new RegExp(p)),
    min: fact.matcher.min ?? 1,
    forms: fact.allowed.map((p) => new RegExp(p)),
    links: new RegExp(`\\]\\((?:https?://[^)/]+)?/(?:${[fact.homeToday, fact.home].filter(Boolean).map(escape).join('|')})(?:[#?][^)]*)?\\)`),
    homes: new Set([fact.homeToday, fact.home].filter(Boolean).map((page) => `${page}.mdx`)),
  }));
}

export const about = (fact, sentence) => fact.all.every((re) => re.test(sentence))
  && (!fact.any.length || fact.any.filter((re) => re.test(sentence)).length >= fact.min);

export function factFindings(file, text, facts) {
  const found = [];
  const own = facts.filter((fact) => !fact.homes.has(file));
  if (!own.length) return found;
  for (const unit of units(text, { tables: true, toggles: true })) {
    if (unit.kind === 'heading' || unit.kind === 'title') continue;
    for (const { text: sentence, line } of sentences(unit)) {
      for (const fact of own) {
        if (!about(fact, sentence) || fact.links.test(sentence) || fact.forms.some((re) => re.test(sentence))) continue;
        const short = sentence.length > 100 ? `${sentence.slice(0, 97)}…` : sentence;
        found.push({ file, line, rule: 'FACT_DIFFERS', message: `${fact.id}: "${short}" differs from "${fact.fact}" (home /${fact.homeToday})` });
      }
    }
  }
  return found;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCheck({
    name: 'facts-lint',
    code: 'C4',
    collect: (files, root) => {
      const facts = compileFacts(readJson(root, 'scripts/structure/facts.json'));
      return files.flatMap(({ file, text }) => factFindings(file, text, facts));
    },
    describe: (findings, root) => {
      const data = readJson(root, 'scripts/structure/facts.json');
      return `${data.facts.filter((f) => f.status === 'active').length} facts checked, ${data.facts.filter((f) => f.status === 'pending-truth').length} pending truth`;
    },
  });
}
