#!/usr/bin/env node
// C6 Headings (docs-readability spec, part 3): a heading says what the section does or holds, and a sidebar names
// each page once.
//   HEADING_BARE        an H2 that is only "Steps", "Result" or "Overview" (any page): name the step or the check.
//   HEADING_NO_VERB     an H2 on a task page with no verb ("Next" excepted: the template's last section). A page is a
//                       task page when its frontmatter says pageType: task (or how-to); until pages carry pageType,
//                       a Guides-tab page whose title opens with an imperative verb ("Place a market order") is one.
//                       "Order", "Price" and "Quote" read as nouns unless a determiner, preposition or "and"
//                       follows ("Order a firm quote" is a task; "Order types", "Price books" are concepts).
//                       Verbs come from lint-text.mjs VERBS; a word that is also a noun counts, so "Order types"
//                       passes (the check under-reports, never guesses).
//   SIDEBAR_DUPLICATE   two pages in one tab show the same sidebar label (sidebarTitle, else title; case ignored).
//
//   node scripts/heading-lint.mjs [--strict] [--details] [--pages]
import { pathToFileURL } from 'node:url';
import { frontmatter, hasVerb, IMPERATIVES, runCheck, units } from './lint-text.mjs';

export const BARE = new Set(['steps', 'result', 'overview']);
const TEMPLATE_HEADINGS = new Set(['next']);
const TASK_TYPES = new Set(['task', 'how-to']);
const NOUN_FIRST = new Set(['order', 'price', 'quote']);
const VERB_CUE = /^(?:a|an|the|your|one|each|every|several|and|on|in|at|by|for|from|to|with)$/;

export function isTaskPage({ tab, text }) {
  const meta = frontmatter(text);
  if (meta.pageType) return TASK_TYPES.has(meta.pageType);
  const [first = '', second = ''] = (meta.title ?? '').trim().toLowerCase().split(/\s+/);
  return tab === 'Guides' && IMPERATIVES.has(first) && (!NOUN_FIRST.has(first) || VERB_CUE.test(second));
}

export function headingFindings(entry) {
  const { file, text } = entry;
  const found = [];
  const task = entry.page != null && isTaskPage(entry);
  for (const unit of units(text, { tables: false, toggles: true })) {
    if (unit.kind !== 'heading' || unit.level !== 2) continue;
    const name = unit.text.replace(/\{#[^}]*\}\s*$/, '').replace(/[*_`]/g, '').trim();
    if (BARE.has(name.toLowerCase())) found.push({ file, line: unit.line, rule: 'HEADING_BARE', message: `"## ${name}": name the step or what to check` });
    else if (task && !TEMPLATE_HEADINGS.has(name.toLowerCase()) && !hasVerb(name)) found.push({ file, line: unit.line, rule: 'HEADING_NO_VERB', message: `"## ${name}" on a task page: start it with what the reader does` });
  }
  return found;
}

// Pages in one tab that share a sidebar label. Snippets are not sidebar entries.
export function duplicateLabels(entries) {
  const byTab = new Map();
  for (const entry of entries) {
    if (entry.page == null) continue;
    const meta = frontmatter(entry.text);
    const label = (meta.sidebarTitle ?? meta.title ?? '').trim();
    if (!label) continue;
    const key = `${entry.tab}\u0000${label.toLowerCase()}`;
    byTab.set(key, [...(byTab.get(key) ?? []), { ...entry, label }]);
  }
  return [...byTab.values()].filter((list) => list.length > 1).flatMap((list) => list.map((entry) => ({
    file: entry.file, line: 1, rule: 'SIDEBAR_DUPLICATE',
    message: `"${entry.label}" also labels ${list.filter((other) => other !== entry).map((other) => other.page).join(', ')} in ${entry.tab}`,
  })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCheck({
    name: 'heading-lint',
    code: 'C6',
    collect: (files) => [...files.flatMap(headingFindings), ...duplicateLabels(files)],
    describe: (findings) => `${new Set(findings.filter((f) => f.rule === 'HEADING_NO_VERB').map((f) => f.file)).size} task pages without verb headings`,
  });
}
