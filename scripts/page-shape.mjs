#!/usr/bin/env node
// Keeps the guides short, keeps their facts, and keeps code samples inside the code block.
//   1. Budget: each guide page (the Guides tab) holds at most its type's budget of prose words, counting
//      everything a reader can open: accordion and expandable bodies, tables, callouts and headings. Code
//      blocks and imported samples do not count. A page with views (With the API / In the app) counts its
//      shared text plus its longest view, because a reader sees one view at a time.
//      The type comes from the page's top-level Guides group (GROUP_TYPES), or PAGE_TYPES for a page that
//      differs from its group. TYPE_BUDGETS, in prose words:
//        quickstart   600  one runnable path: key, price, quote, order, status
//        how-to       600  one task: Goal, What you need, Steps, Result, Errors you may see, Next
//        concept      900  one idea, explained once; every other page links to it
//        recipe       900  one end-to-end scenario that strings several tasks together
//      Layers (user, 2026-12-14 evening; replaces that morning's total-word rule): a page shows a short
//      first layer and keeps every detail one click away, so the budget counts what a reader sees before
//      opening anything. A toggle's title counts, its body does not, and no fact is removed to fit.
//      ACCORDION_LIMIT only stops a page turning into a list of toggles.
//      A guide never re-documents the API: no <ParamField> or <ResponseField> (GUIDE_FIELD_TAG); it links
//      the endpoint page, which owns every field.
//      BUDGET_EXCEPTIONS: a page allowed over its budget, each with its written reason. Never raise a
//      budget to let a long page pass: split the page or move the detail to the page that owns it.
//      PENDING_TRIM: pages that broke these rules when the 2026-12-14 Guides IA began, at their word count
//      then. A page there may only shrink and is exempt meanwhile; it leaves the list (by hand, in the same
//      commit) once it passes every rule, and the gate fails until it does.
//      The hand-written reference pages (REFERENCE_PAGES) keep the earlier rule: PAGE_BUDGET words visible
//      before anything is opened.
//   2. Facts: every backticked token, error code and number with a unit that scripts/page-facts.json
//      records must still appear somewhere on the site (any page, or the published spec). Removing a
//      fact on purpose means running --update, so the removal shows in that file's diff.
//   3. Width: a published code sample line longer than WIDE columns scrolls sideways in the code block
//      (it shows about 80 at 1440 px). samples/wide-lines.json records how many each snippet has; a
//      snippet may only lose wide lines. --update records the current counts.
//
//   4. Endpoint pages: the spec lead, the fits line and the page's snippet (its table and toggle titles)
//      show at most ENDPOINT_BUDGET words, and a lead at most LEAD_LIMIT. A page is held to this once it
//      is migrated (it has a snippet, or its lead is already short); the rest are counted as pending.
//      Group intros (api-reference/intros) show at most INTRO_BUDGET.
//      A page generated whole (route b: `api:` frontmatter, its fields as ParamField / ResponseField) and an object page
//      (no `openapi:` or `api:`, its fields as ResponseField) count only the words OUTSIDE their field components
//      (ParamField, ResponseField, Expandable, and the Tabs that hold them) and outside closed toggles (an Accordion or
//      <details> counts its title only): the fields are spec text, budgeted by spec-budget. Route (b) is held to
//      ENDPOINT_BUDGET, an object page to OBJECT_BUDGET (director ruling, 2026-12-14).
//   5. Spec facts: scripts/spec-facts.json froze every fact of the operation descriptions and the API-key
//      scheme text before they were shortened. Each must stay on the site, or be listed under `removed`
//      with a reason. --without-spec-descriptions strips those descriptions from the spec first, so a cut
//      is proved lossless before the rfq commit.
//   6. Shape (the 2026-12-14 Guides restructure: one tree by topic, a hub first in each group). Why: the guides read
//      as overwhelming with two topic trees (Concepts and How-to), 62 sidebar lines on load, pages of 7-10 sections
//      and the same label twice. Each rule keeps one of those from coming back:
//        NAV_TOO_DEEP            a section holds groups, a group holds pages: at most one nested level
//        GROUP_TOO_BIG           at most GROUP_PAGE_LIMIT pages in one group
//        HUB_MISSING / HUB_NOT_FIRST / HUB_CHOOSER_INCOMPLETE
//                                a nested group of HUB_FROM pages or more opens with its hub (HUBS), and the hub's
//                                text before its first section links every page of its group
//        LABEL_DUPLICATE         every sidebar label (sidebarTitle, else title) and group name in the tab is unique
//        SIDEBAR_TITLE_LONG      a sidebar label holds at most LABEL_WORDS words; a bracketed acronym does not count
//        TOO_MANY_SECTIONS       visible sections (##) per view, Next and Related not counted: SECTION_LIMITS
//        GUIDE_LEAD_LONG         the lead (first paragraph) is at most 2 sentences and GUIDE_LEAD_WORDS words
//        WHAT_YOU_NEED_HEADING   prerequisites are one "**Needs:**" line, not a section
//        WARNING_FOLDED          a <Warning> never sits inside an <Accordion>: what can lose money is never folded
//      scripts/shape-baseline.json lists the problems found when the rules began. A listed problem prints as
//      SHAPE_PENDING and passes; a new one fails. The list may only shrink: --update-baseline drops what is fixed
//      and never adds.
//
//   node scripts/page-shape.mjs            check (exit 1 with PAGE_OVER_BUDGET, FACT_LOST, SAMPLE_LINES_TOO_WIDE,
//                                          ENDPOINT_OVER_BUDGET, OBJECT_OVER_BUDGET, LEAD_TOO_LONG, INTRO_OVER_BUDGET, SPEC_FACT_LOST)
//   node scripts/page-shape.mjs --update   rewrite page-facts.json and wide-lines.json from the current tree
//   node scripts/page-shape.mjs --without-spec-descriptions   the same check with the spec descriptions removed
//   node scripts/page-shape.mjs --totals   also print every guide's words, type and budget
//   node scripts/page-shape.mjs --freeze-spec-facts           write scripts/spec-facts.json once (refuses to overwrite)
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.TETRAFI_DOCS_ROOT ?? path.resolve(import.meta.dirname, '..');
const update = process.argv.includes('--update');
const PAGE_BUDGET = 350;
const TYPE_BUDGETS = { quickstart: 600, 'how-to': 600, concept: 900, recipe: 900 };
const GROUP_TYPES = { 'Get started': 'how-to', Integrations: 'how-to', Concepts: 'concept', 'How-to': 'how-to', Trade: 'how-to', Recipes: 'recipe' };
// Each topic group's first page: what the group's pages are, when to choose each, and the rules they share.
export const HUBS = {
  'Prices and quotes': 'search/firmness-and-lifetime',
  'Place orders': 'trade/order-types',
  'Manage orders': 'trade/order-status',
  Wallets: 'trade/wallets-and-accounts',
  'Balances and settlement': 'trade/settlement-and-credit',
  'Stay in sync': 'trade/websocket',
};
// A page of rules other pages link to reads concept first; its type is concept wherever it sits.
const PAGE_TYPES = {
  'integrations/overview': 'concept',
  quickstart: 'quickstart', overview: 'concept', 'trade/errors': 'concept', 'trade/slippage': 'concept',
  'search/price-books': 'concept', 'search/quote-sources': 'concept', 'trade/signing-steps': 'concept',
  ...Object.fromEntries(Object.values(HUBS).map((page) => [page, 'concept'])),
};
const GROUP_PAGE_LIMIT = 9;
const HUB_FROM = 5;
const LABEL_WORDS = 3;
const GUIDE_LEAD_WORDS = 50;
const SECTION_LIMITS = { quickstart: 6, 'how-to': 5, concept: 6, recipe: 4 };
const UNCOUNTED_SECTIONS = new Set(['Next', 'Related']);
const baselineFile = path.join(root, 'scripts', 'shape-baseline.json');
const ACCORDION_LIMIT = 10;
const ENDPOINT_BUDGET = 110;
const LEAD_LIMIT = 50;
const OBJECT_BUDGET = 200;
const INTRO_BUDGET = 150;
const WIDE = 80;
const BUDGET_EXCEPTIONS = {};
const REFERENCE_BUDGET_EXCEPTIONS = {
  'reference/conventions': [600, 'a reference of rule tables that other pages link into, one per section'],
};
// Guides at their word count when the 2026-12-14 Guides IA began. A page here may only shrink.
const PENDING_TRIM = {
};
const REFERENCE_PAGES = ['reference/introduction', 'reference/conventions', 'reference/rate-limits'];
const factsFile = path.join(root, 'scripts', 'page-facts.json');
const specFactsFile = path.join(root, 'scripts', 'spec-facts.json');
const specFile = path.join(root, 'api-reference', 'openapi.json');
const withoutSpecDescriptions = process.argv.includes('--without-spec-descriptions');
const wideFile = path.join(root, 'samples', 'wide-lines.json');

const read = (file) => readFileSync(path.join(root, file), 'utf8');
// A link's target is never shown, so `[label](/path)` counts only its label.
const words = (text) => (text.replace(/\]\([^)\s]*\)/g, ']').replace(/<[^>]+>/g, ' ').replace(/[#*`|>\-[\]()]/g, ' ').match(/[A-Za-z0-9][\w'.:/-]*/g) ?? []).length;
const body = (text) => text.replace(/^---[\s\S]*?---/, '').replace(/^import .*$/gm, '');

// A reader sees one view at a time (the In the app / With the API switch): the shared text plus the
// longest single view counts, never both.
export function visibleWords(text) {
  const views = [];
  const shared = body(text).replace(/<View\b[^>]*>([\s\S]*?)<\/View>/g, (_, inner) => {
    views.push(inner);
    return ' ';
  });
  return sharedVisibleWords(shared) + Math.max(0, ...views.map(sharedVisibleWords));
}
function sharedVisibleWords(text) {
  return words(text.replace(/```[\s\S]*?```/g, '')
    .replace(/<Accordion\b([^>]*)>[\s\S]*?<\/Accordion>/g, (_, attributes) => ` ${(attributes.match(/title="([^"]*)"/) ?? [])[1] ?? ''} `)
    .replace(/<Expandable\b[^>]*>[\s\S]*?<\/Expandable>/g, ' '));
}

// Every prose word a reader can open on a guide, code excluded: the shared text plus its longest view.
export const guideWords = (text) => visibleWords(text);

// What a reader sees on an endpoint page before opening anything: the spec's lead above the method box,
// then the stub's fits line and the snippet's table and toggle titles.
export function endpointVisibleWords(stubText, lead, snippetText = '') {
  return words(lead ?? '') + visibleWords(stubText) + (snippetText ? visibleWords(snippetText) : 0);
}

// Replaces every <Tag …>…</Tag> block of the named tags, nested ones included, with what `replace` returns for it (a
// space by default). A ParamField's Expandable holds more ParamFields, so a lazy regex would stop at the first inner close.
export function replaceBlocks(text, tags, replace = () => ' ') {
  const pattern = new RegExp(`<(/?)(${tags.join('|')})\\b[^>]*?(/?)>`, 'g');
  let out = '';
  let depth = 0;
  let start = 0;
  let from = 0;
  for (const match of text.matchAll(pattern)) {
    const [whole, closing, , selfClosing] = match;
    const end = match.index + whole.length;
    if (selfClosing) { if (!depth) { out += `${text.slice(from, match.index)} `; from = end; } continue; }
    if (!closing) { if (!depth) { out += text.slice(from, match.index); start = match.index; } depth += 1; continue; }
    if (!depth) continue;
    depth -= 1;
    if (!depth) { out += replace(text.slice(start, end)); from = end; }
  }
  return out + (depth ? '' : text.slice(from));
}

const FIELD_TAGS = ['ParamField', 'ResponseField', 'Expandable'];
const holdsFields = (block) => new RegExp(`<(${FIELD_TAGS.join('|')})\\b`).test(block);
// What a reader sees on a page whose fields are drawn as components (route b, object pages): everything but the
// fields, the Tabs that hold them, and the bodies of closed toggles (a <details> shows its summary).
export function visibleWordsOutsideFields(text) {
  const noFields = replaceBlocks(replaceBlocks(text, ['Tabs'], (block) => (holdsFields(block) ? ' ' : block)), FIELD_TAGS);
  return visibleWords(replaceBlocks(noFields, ['details'], (block) => ` ${(block.match(/<summary>([\s\S]*?)<\/summary>/) ?? [])[1] ?? ''} `));
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
// The operation and response descriptions and the API-key scheme text: the spec text this plan shortens.
export function specDescriptions(spec) {
  const found = [];
  for (const [route, item] of Object.entries(spec.paths ?? {})) {
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      const key = `${method.toUpperCase()} ${route}`;
      if (op.description) found.push([key, op.description]);
      for (const [status, response] of Object.entries(op.responses ?? {})) if (response?.description) found.push([`${key} ${status}`, response.description]);
    }
  }
  const scheme = spec.components?.securitySchemes?.api_key?.description;
  if (scheme) found.push(['securityScheme api_key', scheme]);
  return found;
}

export function stripSpecDescriptions(spec) {
  const copy = structuredClone(spec);
  for (const item of Object.values(copy.paths ?? {})) {
    for (const method of METHODS) {
      if (!item[method]) continue;
      delete item[method].description;
      for (const response of Object.values(item[method].responses ?? {})) if (response) delete response.description;
    }
  }
  if (copy.components?.securitySchemes?.api_key) delete copy.components.securitySchemes.api_key.description;
  return copy;
}

// Every word a reader could open, toggles included; code blocks excluded.
export function totalWords(text) {
  return words(body(text).replace(/```[\s\S]*?```/g, ''));
}

export function facts(text) {
  const found = new Set();
  const source = body(text);
  for (const match of source.matchAll(/`([^`\n]{1,80})`/g)) found.add(match[1].trim());
  for (const match of source.matchAll(/\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b/g)) found.add(match[0]);
  for (const match of source.matchAll(/\b\d+(?:[.,]\d+)?\s?(?:seconds?|minutes?|hours?|days?|ms|%|bps|requests?)\b/g)) found.add(match[0]);
  found.delete('');
  return found;
}

const frontmatterOf = (text) => (text.match(/^---[\s\S]*?---/) ?? [''])[0];
const frontmatter = (text, key) => ((text.match(/^---[\s\S]*?---/) ?? [''])[0].match(new RegExp(`^${key}:\\s*"([^"]*)"`, 'm')) ?? [])[1];
// What the sidebar shows for a page.
export const sidebarLabel = (text) => frontmatter(text, 'sidebarTitle') ?? frontmatter(text, 'title') ?? '';
// "Stop and trailing (SL/TP)" is three words: a bracketed acronym names the same thing again.
export const labelWords = (label) => label.replace(/\([^)]*\)/g, ' ').split(/\s+/).filter(Boolean).length;

const prose = (text) => body(text).replace(/```[\s\S]*?```/g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

// The lead: the first paragraph of prose before the first section (not a table, list, component or Needs line).
export function guideLead(text) {
  for (const block of prose(text).split(/^## /m)[0].split(/\n\s*\n/)) {
    const para = block.trim();
    if (!para || /^(<|\||#|- |\* |\d+\. |>|\*\*Needs)/.test(para)) continue;
    return para;
  }
  return '';
}
export const sentences = (text) => text.replace(/`[^`]*`/g, 'x').replace(/\]\([^)]*\)/g, ']').replace(/\b(e\.g|i\.e|etc|vs)\./g, '$1')
  .split(/[.!?](?=\s|$)/).filter((part) => part.trim().length > 2).length;

// Sections a reader sees at once: the shared ones plus the view with the most, Next and Related not counted.
export function visibleSections(text) {
  const views = [];
  const shared = prose(text).replace(/<View\b[^>]*>([\s\S]*?)<\/View>/g, (_, inner) => { views.push(inner); return ' '; });
  const count = (part) => [...part.matchAll(/^## (.+)$/gm)].filter(([, name]) => !UNCOUNTED_SECTIONS.has(name.trim())).length;
  return count(shared) + Math.max(0, ...views.map(count));
}
export const foldedWarnings = (text) => [...prose(text).matchAll(/<Accordion\b[\s\S]*?<\/Accordion>/g)].filter(([inner]) => /<Warning\b/.test(inner)).length;

// The tab's structure: depth, group size, hubs and labels. labelOf(page) and textOf(page) read the page.
export function navShape(groups, { labelOf, textOf }) {
  const found = [];
  const labels = new Map();
  const seen = (label, where) => { const key = label.toLowerCase(); labels.set(key, [...(labels.get(key) ?? []), where]); };
  const walk = (group, depth) => {
    seen(group.group, `group ${group.group}`);
    if (depth > 1) found.push([`NAV_TOO_DEEP ${group.group}`, `NAV_TOO_DEEP ${group.group}: a section holds groups and a group holds pages, one nested level at most`]);
    const pages = (group.pages ?? []).filter((page) => typeof page === 'string');
    if (pages.length > GROUP_PAGE_LIMIT) found.push([`GROUP_TOO_BIG ${group.group}`, `GROUP_TOO_BIG ${group.group} ${pages.length} pages, limit ${GROUP_PAGE_LIMIT}: split it by task`]);
    if (depth >= 1) {
      const hub = HUBS[group.group];
      if (!hub && pages.length >= HUB_FROM) found.push([`HUB_MISSING ${group.group}`, `HUB_MISSING ${group.group} ${pages.length} pages: name its hub in HUBS and list it first`]);
      if (hub && pages[0] !== hub) found.push([`HUB_NOT_FIRST ${group.group}`, `HUB_NOT_FIRST ${group.group}: ${hub} opens the group`]);
      if (hub && pages.includes(hub)) {
        const chooser = prose(textOf(hub)).split(/^## /m)[0];
        const missing = pages.filter((page) => page !== hub && !new RegExp(`\\]\\(/${page.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[)#]`).test(chooser));
        if (missing.length) found.push([`HUB_CHOOSER_INCOMPLETE ${group.group}`, `HUB_CHOOSER_INCOMPLETE ${group.group}: ${hub} links before its first section miss ${missing.join(', ')}`]);
      }
    }
    for (const page of group.pages ?? []) {
      if (typeof page !== 'string') { walk(page, depth + 1); continue; }
      const label = labelOf(page);
      if (!label) continue;
      seen(label, page);
      if (labelWords(label) > LABEL_WORDS) found.push([`SIDEBAR_TITLE_LONG ${page}`, `SIDEBAR_TITLE_LONG ${page} "${label}" ${labelWords(label)} words, limit ${LABEL_WORDS}`]);
    }
  };
  for (const group of groups) walk(group, 0);
  for (const [label, where] of labels) if (where.length > 1) found.push([`LABEL_DUPLICATE ${label}`, `LABEL_DUPLICATE "${label}" on ${where.join(', ')}: a sidebar label names one thing`]);
  return found;
}

// One guide page's shape: sections, lead, prerequisites heading and folded warnings.
export function pageShape(page, text, type) {
  const found = [];
  const sections = visibleSections(text);
  const limit = SECTION_LIMITS[type];
  if (limit && sections > limit) found.push([`TOO_MANY_SECTIONS ${page}`, `TOO_MANY_SECTIONS ${page} ${sections} visible sections in one view, ${type} limit ${limit}`]);
  const lead = guideLead(text);
  const leadWords = words(lead);
  const leadSentences = sentences(lead);
  if (leadWords > GUIDE_LEAD_WORDS || leadSentences > 2) found.push([`GUIDE_LEAD_LONG ${page}`, `GUIDE_LEAD_LONG ${page} ${leadWords} words, ${leadSentences} sentences: a lead is at most 2 sentences and ${GUIDE_LEAD_WORDS} words`]);
  if (/^## What you need\s*$/m.test(prose(text))) found.push([`WHAT_YOU_NEED_HEADING ${page}`, `WHAT_YOU_NEED_HEADING ${page}: prerequisites are one "**Needs:**" line`]);
  const folded = foldedWarnings(text);
  if (folded) found.push([`WARNING_FOLDED ${page}`, `WARNING_FOLDED ${page} ${folded}: a <Warning> stays out of every <Accordion>`]);
  return found;
}

export function wideLines(snippet) {
  let fenced = false;
  let count = 0;
  for (const line of snippet.split('\n')) {
    if (/^```/.test(line)) { fenced = !fenced; continue; }
    if (fenced && line.length > WIDE) count += 1;
  }
  return count;
}

function main() {
  const nav = JSON.parse(read('docs.json'));
  const guides = nav.navigation.tabs.find((tab) => tab.tab === 'Guides');
  if (!guides) throw new Error('PAGE_SHAPE_GUIDES_TAB_MISSING');
  const pageList = (group) => (group.pages ?? []).flatMap((page) => (typeof page === 'string' ? [page] : pageList(page)));
  const typed = guides.groups.flatMap((group) => pageList(group).map((page) => [page, PAGE_TYPES[page] ?? GROUP_TYPES[group.group]]));
  const guidePages = typed.map(([page]) => page);
  const pages = [...guidePages, ...REFERENCE_PAGES].filter((page) => existsSync(path.join(root, `${page}.mdx`)));

  const problems = [];
  for (const [page, type] of typed) {
    if (!existsSync(path.join(root, `${page}.mdx`))) continue;
    const text = read(`${page}.mdx`);
    const count = guideWords(text);
    if (!TYPE_BUDGETS[type]) { problems.push(`PAGE_TYPE_UNKNOWN ${page}: its group has no entry in GROUP_TYPES`); continue; }
    const [budget, reason] = BUDGET_EXCEPTIONS[page] ?? [TYPE_BUDGETS[type]];
    const pending = PENDING_TRIM[page];
    if (process.argv.includes('--totals')) console.log(`WORDS ${page} ${count} of ${budget} (${type}${pending !== undefined ? ', pending' : ''})`);
    const found = [];
    if (count > budget) found.push(`PAGE_OVER_BUDGET ${page} ${count} words, ${type} budget ${budget}${reason ? ` (${reason})` : ''}`);
    const accordions = (body(text).match(/<Accordion\b/g) ?? []).length;
    if (accordions > ACCORDION_LIMIT) found.push(`TOO_MANY_ACCORDIONS ${page} ${accordions}, limit ${ACCORDION_LIMIT}: keep only optional depth folded`);
    const fields = (body(text).match(/<(ParamField|ResponseField)\b/g) ?? []).length;
    if (fields) found.push(`GUIDE_FIELD_TAG ${page} ${fields} ParamField/ResponseField: link the endpoint page instead`);
    if (pending === undefined) problems.push(...found);
    else if (count > pending) problems.push(`PAGE_GREW ${page} ${count} words, was ${pending} (pending trim to ${budget})`);
    else if (!found.length) problems.push(`PENDING_TRIM_DONE ${page} ${count} words: remove it from PENDING_TRIM`);
  }
  for (const page of REFERENCE_PAGES.filter((p) => existsSync(path.join(root, `${p}.mdx`)))) {
    const [budget, reason] = REFERENCE_BUDGET_EXCEPTIONS[page] ?? [PAGE_BUDGET];
    const count = visibleWords(read(`${page}.mdx`));
    if (count > budget) problems.push(`PAGE_OVER_BUDGET ${page} ${count} visible words, budget ${budget}${reason ? ` (${reason})` : ''}`);
  }
  for (const page of Object.keys(PENDING_TRIM)) if (!guidePages.includes(page)) problems.push(`PENDING_TRIM_STALE ${page} is not in the Guides tab: remove it from PENDING_TRIM`);

  // Shape: the tab's structure and each guide's sections, lead and folds, against the shrink-only baseline.
  const exists = (page) => existsSync(path.join(root, `${page}.mdx`));
  const shape = [
    ...navShape(guides.groups, { labelOf: (page) => (exists(page) ? sidebarLabel(read(`${page}.mdx`)) : ''), textOf: (page) => (exists(page) ? read(`${page}.mdx`) : '') }),
    ...typed.filter(([page]) => exists(page)).flatMap(([page, type]) => pageShape(page, read(`${page}.mdx`), type)),
  ];
  const baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, 'utf8')).pending : null;
  if (process.argv.includes('--update-baseline')) {
    const keys = shape.map(([key]) => key).filter((key) => !baseline || baseline.includes(key)).sort();
    writeFileSync(baselineFile, `${JSON.stringify({ about: 'Shape problems the Guides had when the shape rules began (2026-12-14). Listed ones pass as SHAPE_PENDING; the list only shrinks: page-shape --update-baseline drops fixed entries and never adds.', pending: keys }, null, 1)}\n`);
    console.log(`page-shape --update-baseline: ${keys.length} pending${baseline ? `, ${baseline.length - keys.length} fixed` : ' (first baseline)'}`);
    process.exit(0);
  }
  const shapeKeys = new Set(shape.map(([key]) => key));
  for (const [key, message] of shape) {
    if (baseline?.includes(key)) console.log(`SHAPE_PENDING ${message}`);
    else problems.push(message);
  }
  for (const key of baseline ?? []) if (!shapeKeys.has(key)) console.log(`SHAPE_PENDING_DONE ${key}: fixed (page-shape --update-baseline drops it)`);

  // The whole site counts as "somewhere": a fact may move to any page, or into the spec.
  const spec = existsSync(specFile) ? JSON.parse(readFileSync(specFile, 'utf8')) : null;
  const shownSpec = spec && withoutSpecDescriptions ? stripSpecDescriptions(spec) : spec;
  const site = [
    ...readdirSync(root, { recursive: true }).filter((file) => String(file).endsWith('.mdx') && !/^(node_modules|\.archive)\//.test(String(file)))
      .map((file) => read(String(file))),
    shownSpec ? JSON.stringify(shownSpec, null, 2) : '',
  ].join('\n');
  // Backticks are formatting: "409 `CODE`" still states the fact "409 CODE".
  const siteText = site.replace(/`/g, '');
  const onSite = (fact) => site.includes(fact) || siteText.includes(fact.replace(/`/g, ''));

  if (process.argv.includes('--freeze-spec-facts')) {
    if (existsSync(specFactsFile)) { console.log('SPEC_FACTS_EXIST scripts/spec-facts.json is frozen; edit it by hand'); process.exit(1); }
    if (!spec) { console.log('SPEC_MISSING api-reference/openapi.json'); process.exit(1); }
    const frozen = {};
    for (const [owner, text] of specDescriptions(spec)) for (const fact of facts(text)) frozen[fact] ??= owner;
    writeFileSync(specFactsFile, `${JSON.stringify({ about: 'Facts of the spec operation descriptions and API-key scheme text, frozen before they were shortened (2026-11-19). page-shape fails when one leaves the site; a deliberate drop goes under removed with its reason.', facts: Object.fromEntries(Object.entries(frozen).sort(([a], [b]) => (a < b ? -1 : 1))), removed: {} }, null, 1)}\n`);
    console.log(`page-shape --freeze-spec-facts: ${Object.keys(frozen).length} facts`);
    process.exit(0);
  }

  // Endpoint pages and group intros.
  const leads = new Map(spec ? specDescriptions(spec) : []);
  let pendingEndpoints = 0;
  const apiDir = path.join(root, 'api-reference');
  for (const dir of existsSync(apiDir) ? readdirSync(apiDir, { withFileTypes: true }).filter((e) => e.isDirectory()) : []) {
    for (const file of readdirSync(path.join(apiDir, dir.name)).filter((f) => f.endsWith('.mdx'))) {
      const page = `api-reference/${dir.name}/${file}`;
      const text = read(page);
      if (dir.name === 'intros') {
        const count = visibleWords(text);
        if (count > INTRO_BUDGET) problems.push(`INTRO_OVER_BUDGET ${page} ${count} visible words, budget ${INTRO_BUDGET}`);
        continue;
      }
      // A split operation's choice page names its own pruned spec (api-reference/<operation>/<choice>.json), whose
      // operation description is that choice's pitch; every other page names the published spec.
      // A page generated whole (route b) or an object page: its fields are spec text, so only what sits outside them
      // counts, against the endpoint budget or the object budget.
      const generatedWhole = /^api:\s*"/m.test(frontmatterOf(text));
      if (generatedWhole || (!/^openapi:/m.test(frontmatterOf(text)) && /<ResponseField\b/.test(text))) {
        const [budget, rule] = generatedWhole ? [ENDPOINT_BUDGET, 'ENDPOINT_OVER_BUDGET'] : [OBJECT_BUDGET, 'OBJECT_OVER_BUDGET'];
        const count = visibleWordsOutsideFields(text.replace(/\{\/\*[\s\S]*?\*\/\}/g, ' '));
        if (count > budget) problems.push(`${rule} ${page} ${count} visible words outside its fields, budget ${budget}`);
        continue;
      }
      const [, specPath, ...named] = text.match(/^openapi:\s*"(api-reference\/[^" ]+\.json) (\w+) ([^"]+)"/m) ?? [];
      const op = named.join(' ');
      const lead = !specPath ? '' : specPath === 'api-reference/openapi.json' ? leads.get(op) ?? ''
        : new Map(specDescriptions(JSON.parse(read(specPath)))).get(op) ?? '';
      const snippet = (text.match(/^import Notes from '\/(snippets\/[^']+)'/m) ?? [])[1];
      const leadWords = words(lead);
      if (!snippet && leadWords > LEAD_LIMIT) { pendingEndpoints += 1; continue; }
      if (leadWords > LEAD_LIMIT) problems.push(`LEAD_TOO_LONG ${op} ${leadWords} words, limit ${LEAD_LIMIT} (shorten its rfq description)`);
      // A split operation's overview (generated, no openapi frontmatter) shows its lead in its own text. Its table of
      // choices is spec text, each pitch budgeted by spec-budget, so the budget here counts the lead, fact row and
      // notes; MDX comments are never shown.
      const shown = text.replace(/\{\/\* split-table \*\/\}[\s\S]*?\{\/\* \/split-table \*\/\}/g, ' ').replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ');
      const count = endpointVisibleWords(shown, lead, snippet && existsSync(path.join(root, snippet)) ? read(snippet) : '');
      if (count > ENDPOINT_BUDGET) problems.push(`ENDPOINT_OVER_BUDGET ${page} ${count} visible words, budget ${ENDPOINT_BUDGET}`);
    }
  }

  // Facts of the original spec descriptions stay on the site.
  const specFacts = existsSync(specFactsFile) ? JSON.parse(readFileSync(specFactsFile, 'utf8')) : null;
  for (const [fact, owner] of Object.entries(specFacts?.facts ?? {})) {
    if (!Object.hasOwn(specFacts.removed ?? {}, fact) && !onSite(fact)) problems.push(`SPEC_FACT_LOST ${JSON.stringify(fact)} (${owner})`);
  }
  const current = new Map();
  for (const page of pages) for (const fact of facts(read(`${page}.mdx`))) if (!current.has(fact)) current.set(fact, page);

  const snippetDir = path.join(root, 'snippets', 'samples');
  const wide = Object.fromEntries(readdirSync(snippetDir).filter((file) => file.endsWith('.mdx')).sort()
    .map((file) => [file.replace(/\.mdx$/, ''), wideLines(readFileSync(path.join(snippetDir, file), 'utf8'))]).filter(([, count]) => count));

  if (update) {
    writeFileSync(factsFile, `${JSON.stringify({ about: 'Facts the guides state; scripts/page-shape.mjs fails when one disappears from the site. Regenerate with --update.', facts: Object.fromEntries([...current].sort(([a], [b]) => (a < b ? -1 : 1))) }, null, 1)}\n`);
    writeFileSync(wideFile, `${JSON.stringify({ about: 'Code lines over 80 columns per snippet; scripts/page-shape.mjs fails when a snippet gains one. Regenerate with --update.', snippets: wide }, null, 1)}\n`);
    console.log(`page-shape --update: ${current.size} facts, ${Object.values(wide).reduce((a, b) => a + b, 0)} wide lines in ${Object.keys(wide).length} snippets`);
    process.exit(0);
  }

  const recorded = existsSync(factsFile) ? JSON.parse(readFileSync(factsFile, 'utf8')).facts : null;
  if (!recorded) problems.push('PAGE_FACTS_MISSING scripts/page-facts.json (run --update)');
  for (const [fact, page] of Object.entries(recorded ?? {})) if (!onSite(fact)) problems.push(`FACT_LOST ${JSON.stringify(fact)} (last on ${page})`);
  const allowed = existsSync(wideFile) ? JSON.parse(readFileSync(wideFile, 'utf8')).snippets : null;
  if (!allowed) problems.push('WIDE_LINES_MISSING samples/wide-lines.json (run --update)');
  for (const [snippet, count] of Object.entries(wide)) {
    if (allowed && count > (allowed[snippet] ?? 0)) problems.push(`SAMPLE_LINES_TOO_WIDE ${snippet} ${count} lines over ${WIDE} columns, recorded ${allowed[snippet] ?? 0}`);
  }
  for (const problem of problems) console.log(problem);
  console.log(`page-shape: ${pages.length} pages, ${Object.keys(recorded ?? {}).length} facts, ${Object.keys(specFacts?.facts ?? {}).length} spec facts, ${pendingEndpoints} endpoint pages pending, ${problems.length} problems${withoutSpecDescriptions ? ' (spec descriptions removed)' : ''}`);
  process.exit(problems.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
