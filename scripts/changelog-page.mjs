// The changelog page's newest entries, generated from the API changelog the rfq export assembles
// (docs/api/CHANGELOG.md, one entry per changelog.d fragment), so the page can never lag the contract.
// Entries up to CUTOVER were curated by hand on the page and stay there as written; every later date
// becomes one <Update> generated between the page's markers: its Breaking changes, one line each, and how
// many others there were. The full texts stand on that date's own page (`changelog/<date>`): a release holds
// more than a thousand, which no single page can show.

export const CUTOVER = '2026-12-11';
export const START = '{/* changelog: generated from the API changelog fragments, newest first; do not edit between these markers */}';
export const END = '{/* changelog: end of generated entries; the entries below were curated by hand */}';

// `- <date>, API-13 **Breaking** …`. Many fragments name no label (`API-13 in place (…)`, `wording only.`):
// those read as a plain change, never refused, so a fragment's wording can never stop the sync.
const ENTRY = /^- (\d{4}-\d{2}-\d{2}),\s*(?:API-\d+(?:,\s*API-\d+)*[,:]?\s*)?(?:\*\*([^*]+)\*\*\s*|(Breaking|Additive)\b\s*)?/i;

// MDX reads `{`, `}` and `<` outside code spans as expressions and tags: make them literal text.
export function mdxText(text) {
  return text.split(/(`[^`]*`)/).map((part, i) => (i % 2 ? part
    : part.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;').replace(/</g, '&lt;'))).join('');
}

const capitalise = (word) => word.charAt(0).toUpperCase() + word.slice(1);

// A fragment may cite its internal design record or ticket in brackets, by its number. This page is public, so a
// bracket holding only such a reference is dropped; the leak gate still refuses one written any other way.
const REFERENCE_ID = '`?(?:ADR[ -]?\\d{3,4}|(?:KO|AQ|FD|CEX|BACKEND|CHAIN|INFRA|PLAN|FRONTEND|IB|WA)-\\d+[a-z]?)`?';
const INTERNAL_CITATION = new RegExp(`\\s*\\(${REFERENCE_ID}(?:,\\s*${REFERENCE_ID})*\\)`, 'gi');
// The same reference at the start or the end of a bracket that says more: the reference goes, the words stay.
const CITATION_BEFORE_WORDS = new RegExp(`\\(${REFERENCE_ID}[,:;]\\s+`, 'gi');
const CITATION_AFTER_WORDS = new RegExp(`[,;]\\s+${REFERENCE_ID}(?=\\))`, 'gi');

// TetraFi's own admin routes are not part of the public API, so the page never names one.
const ADMIN_ROUTE = /\/admin\//;
// A bracket at the start of an entry, with at most one level inside it; a code span may hold anything.
const BRACKET = /^\(((?:`[^`]*`|\((?:`[^`]*`|[^()`])*\)|[^()`])*)\)/;
const ROUTE = /`[^`]*\/[^`]*`/g;
// An admin route as one item of a list: the item goes with the separator that joined it.
const ADMIN_FIRST_ITEM = /(\(\s*)`[^`]*\/admin\/[^`]*`(?:,?\s+and\s+|,\s*)/g;
const ADMIN_LATER_ITEM = /,?\s*(?:\band\s+|,\s*)`[^`]*\/admin\/[^`]*`(?=\s*[,;)])/g;

/** Splits text into sentences, never inside a code span. */
const sentences = (text) => text.split(/(?<=[.!?])\s+(?=[A-Z`*])/);

/** Whether an entry is about TetraFi's admin surface: its own bracket says so, or it names no area and only admin routes. */
function adminOnly(text) {
  const named = (BRACKET.exec(text)?.[1] ?? '').split(/[;,]/).map((part) => part.trim()).filter((part) => part && !part.includes('/'));
  if (named.length) return /^(?:platform )?admin(?: only)?$/i.test(named[0]);
  return (text.match(ROUTE) ?? []).filter((span) => span.includes('/api/v1/')).every((span) => ADMIN_ROUTE.test(span));
}

/**
 * An entry without TetraFi's admin routes: null when it is about nothing else, otherwise its text with each admin
 * item taken out of its list and any other sentence that names one dropped.
 */
export function withoutAdminRoutes(text) {
  if (!ADMIN_ROUTE.test(text)) return text;
  if (adminOnly(text)) return null;
  const [first, ...rest] = sentences(text.replace(ADMIN_FIRST_ITEM, '$1').replace(ADMIN_LATER_ITEM, ''));
  return ADMIN_ROUTE.test(first) ? null : [first, ...rest.filter((sentence) => !ADMIN_ROUTE.test(sentence))].join(' ');
}

// The separator a fragment leaves between its label and its words: `: `, `, `, `— `.
const LEADING_SEPARATOR = /^[\s:;,.\u2013\u2014-]+/;

// The assembled block's public entries: { date, label, text }, in the order the export wrote them (newest first).
export function changelogEntries(changelog) {
  const start = changelog.indexOf('<!-- changelog.d:');
  const end = changelog.indexOf('<!-- end of assembled entries');
  if (start < 0 || end < 0) throw new Error('CHANGELOG_MARKERS_MISSING docs/api/CHANGELOG.md');
  const block = changelog.slice(changelog.indexOf('\n', start) + 1, end);
  const entries = [];
  for (const chunk of block.split(/\n(?=- \d{4}-\d{2}-\d{2},)/)) {
    const text = chunk.trim();
    if (!text) continue;
    const match = ENTRY.exec(text);
    if (!match) throw new Error(`CHANGELOG_ENTRY_UNREADABLE ${text.slice(0, 80)}`);
    const words = withoutAdminRoutes(text.slice(match[0].length).replace(/\s*\n\s*/g, ' ').replace(INTERNAL_CITATION, '').replace(CITATION_BEFORE_WORDS, '(').replace(CITATION_AFTER_WORDS, '').replace(LEADING_SEPARATOR, '').trim());
    if (words === null) continue;
    entries.push({ date: match[1], label: capitalise((match[2] ?? match[3] ?? 'Change').trim()), text: words });
  }
  return entries;
}

const bullet = ({ label, text }) => `  - **${label}:** ${mdxText(text)}`;

const backticksBalanced = (text) => (text.match(/`/g) ?? []).length % 2 === 0;
const LINE_WORDS = 20;

// What may stand before an entry's first sentence besides its brackets: how it landed, never what changed.
const LEAD_IN = /^(?:(?:behaviou?r |code )?in place|behaviou?r(?=,)|(?:and |code and )?behaviou?r change(?:, no shape change)?|code|app contract|integrator contract|wording only|(?:not in|absent from) the integrator reference|and \*\*[^*]+\*\*(?: codes?)?)(?=[\s,.:;(]|$)/i;
// A bracket that says where an entry is documented names no area either.
const NOT_AN_AREA = /^(?:not in|absent from) the integrator reference/i;

// Words before the area's bracket belong to the lead-in when a new sentence starts after it: `a corrected meaning (orders) The …`.
const WORDS_BEFORE_AREA = /^[^()`.:]{1,60}(?=\([^()]*\)\s+[A-Z`])/;

/** An entry's area (its first bracket that names one) and its words after every bracket and lead-in. */
function areaAndBody(text) {
  let area = '';
  let body = text;
  for (let before = ''; before !== body;) {
    before = body;
    const bracket = BRACKET.exec(body);
    if (bracket) {
      const named = (bracket[1].match(/^(?:`[^`]*`|[^;,`])*/) ?? [''])[0].trim();
      if (!area && !LEAD_IN.test(named) && !NOT_AN_AREA.test(named)) area = named;
      body = body.slice(bracket[0].length);
    } else body = body.replace(LEAD_IN, '').replace(area ? /^$/ : WORDS_BEFORE_AREA, '');
    body = body.replace(LEADING_SEPARATOR, '');
  }
  return { area, body };
}

// Where an entry says it belongs, in its own brackets or lead-in. The fragment is the owner of that fact.
// `admin only` is TetraFi's own administration; a workspace's admins read their entries here.
const SAYS_INTERNAL = /(?:not (?:(?:in|on) )?|absent from )the integrator (?:reference|spec)|(?<!workspace )\badmin only\b/i;
const SAYS_PUBLISHED = /\bintegrator (?:reference|API)\b/i;
const METHODS = 'GET|POST|PUT|PATCH|DELETE';
// A code span that is a call: `POST /x`, `GET, PUT /x`, `/api/v1/x`, `…/x`. A bare `/x` is a call only when published.
const CALL = new RegExp(`^((?:(?:${METHODS})(?:,\\s*|\\s+))*)(?:/api/v1(?=/)|(…))?(/[^\\s?#]*)`);
const template = (route) => route.replace(/\{\s*["a-z]+\s*:.*$/i, '').replace(/\{[^}]*\}|<[^>]*>/g, '{}').replace(/[/,.;]+$/, '');
// One plain word (`status`, `all`) is in the reference whatever an entry is about, so it proves nothing.
const DISTINCTIVE = /[a-z][A-Z]|[_-]|\w\.\w/;

/**
 * What the published reference names: `calls` maps a path template to its methods, `names` holds every field,
 * parameter, header, value, schema, error code and webhook event a reader can look up there.
 */
export function publishedReference({ spec, errorCodes = {}, webhookEvents = [] }) {
  const calls = new Map(Object.entries(spec.paths ?? {}).map(([route, item]) =>
    [template(route.replace(/^\/api\/v1(?=\/)/, '')), new Set(Object.keys(item).map((method) => method.toUpperCase()))]));
  const names = new Set([...Object.keys(spec.components?.schemas ?? {}), ...webhookEvents]);
  const walk = (node) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== 'object') return;
    for (const group of [node.properties, node.headers]) if (group && typeof group === 'object') Object.keys(group).forEach((name) => names.add(name));
    if (Array.isArray(node.enum)) node.enum.forEach((value) => names.add(String(value)));
    if (typeof node.const === 'string') names.add(node.const);
    if (typeof node.in === 'string' && typeof node.name === 'string') names.add(node.name);
    Object.values(node).forEach(walk);
  };
  walk(spec);
  for (const { code } of errorCodes.codes ?? []) names.add(code);
  for (const { reason } of errorCodes.sourceReasons ?? []) names.add(reason);
  return { calls, names };
}

/** Why an entry is not for a reader of the published reference, or null when it is. */
export function leftOutReason(text, { calls, names }) {
  const lead = text.slice(0, text.length - areaAndBody(text).body.length);
  if (SAYS_INTERNAL.test(lead)) return 'markedInternal';
  const spans = [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
  const published = (methods, short, route) => [...calls].some(([known, has]) => (known === route || (short && known.endsWith(route)))
    && (!methods.length || methods.some((method) => has.has(method))));
  const named = spans.flatMap((span) => {
    const call = CALL.exec(span);
    if (!call) return [];
    const methods = call[1].match(new RegExp(METHODS, 'g')) ?? [];
    const full = /\/api\/v1\//.test(call[0]);
    const known = published(methods, Boolean(call[2]), template(call[3]));
    return known || methods.length || call[2] || full ? [{ full, short: Boolean(call[2]), known }] : [];
  });
  // `…/x` shortens a path the entry gave in full, so it decides only in an entry that gives none.
  const called = named.filter(({ short }) => !short || !named.some(({ full }) => full)).map(({ known }) => known);
  if (called.length) return called.includes(true) ? null : 'operationsUnpublished';
  if (SAYS_PUBLISHED.test(lead)) return null;
  const words = spans.flatMap((span) => [span, ...span.split(/[^A-Za-z0-9_-]+/)]);
  return words.some((word) => DISTINCTIVE.test(word) && names.has(word)) ? null : 'namesNothingPublished';
}

/** The entries the page shows, and those it leaves out with why, so a wrongly dropped Breaking entry is seen. */
export function readerEntries(changelog, reference, cutover = CUTOVER) {
  const shown = [];
  const leftOut = [];
  for (const entry of changelogEntries(changelog)) {
    if (entry.date <= cutover) continue;
    const reason = leftOutReason(entry.text, reference);
    if (reason) leftOut.push({ ...entry, reason }); else shown.push(entry);
  }
  return { shown, leftOut };
}

/** The sync's report: how many entries were left out and why, then every Breaking one by its date and first words. */
export function leftOutReport({ shown, leftOut }) {
  const counts = new Map();
  for (const { reason } of leftOut) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [`CHANGELOG ${shown.length} entries shown, ${leftOut.length} left out${counts.size ? ` (${[...counts].map(([reason, count]) => `${reason} ${count}`).join(', ')})` : ''}`,
    ...leftOut.filter(({ label }) => /^breaking\b/i.test(label)).map(({ date, reason, text }) => `CHANGELOG_BREAKING_LEFT_OUT ${date} ${reason} ${text.slice(0, 110)}`)];
}

// The one plain line an entry shows: its area, then its first sentence with bracketed asides dropped, at most
// LINE_WORDS words. The entry's whole text stays on the date's page, so the line may stop short with "…".
// An entry with no words of its own is refused: an empty line on a public page tells a reader nothing.
export function entryLine({ date, label, text }) {
  const { area, body: rest } = areaAndBody(text);
  let body = sentences(rest)[0];
  let bare = body;
  for (let before = ''; before !== bare;) { before = bare; bare = bare.replace(/\s*\([^()]*\)/g, ''); }
  if (backticksBalanced(bare)) body = bare;
  let words = body.split(' ');
  let cut = false;
  if (words.length > LINE_WORDS) { words = words.slice(0, LINE_WORDS); cut = true; }
  while (!backticksBalanced(words.join(' '))) { words.pop(); cut = true; }
  const line = `${words.join(' ').replace(/[\s,;:]+$/, '')}${cut ? ' …' : ''}`;
  if (!/[A-Za-z]{2}/.test(line)) throw new Error(`CHANGELOG_ENTRY_EMPTY ${date} ${label} ${text.slice(0, 80)}`);
  const lead = area ? `${area.charAt(0).toUpperCase()}${area.slice(1)}: ` : '';
  return `  - **${label}** · ${mdxText(`${lead}${line.charAt(0).toUpperCase()}${line.slice(1)}`)}`;
}

// The entries by date, newest first, each date's Breaking ones first.
function byDate(shown) {
  const dates = new Map();
  for (const entry of shown) {
    if (!dates.has(entry.date)) dates.set(entry.date, { breaking: [], other: [] });
    dates.get(entry.date)[/^breaking\b/i.test(entry.label) ? 'breaking' : 'other'].push(entry);
  }
  return [...dates].sort(([a], [b]) => (a < b ? 1 : -1)).map(([date, { breaking, other }]) => ({ date, breaking, other }));
}

const changes = (count, kind = '') => `${count} ${kind}${count === 1 ? 'change' : 'changes'}`;
const countsOf = ({ breaking, other }) => [breaking.length && `${breaking.length} breaking`, other.length && `${other.length} other`]
  .filter(Boolean).join(', ') + (breaking.length + other.length === 1 ? ' change' : ' changes');

// A page of full texts is cut here, between two entries: a longer one is slow to open and hard to search.
const DATE_PAGE_LIMIT = 300_000;

// Each date's full texts: [file, page] per page, `changelog/<date>.mdx`, then `changelog/<date>-2.mdx` and on.
export function datePages(shown, limit = DATE_PAGE_LIMIT) {
  return byDate(shown).flatMap((day) => {
    const parts = [[]];
    let size = 0;
    for (const line of [...day.breaking, ...day.other].map(bullet)) {
      const bytes = Buffer.byteLength(line) + 1;
      if (size && size + bytes > limit) { parts.push([]); size = 0; }
      parts.at(-1).push(line);
      size += bytes;
    }
    return parts.map((lines, i) => [`changelog/${day.date}${i ? `-${i + 1}` : ''}.mdx`, [
      '---',
      `title: "Changes of ${day.date}${parts.length > 1 ? `, part ${i + 1} of ${parts.length}` : ''}"`,
      `description: "${countsOf(day)}, each in full, with what to do."`,
      '---',
      '',
      `Every change of this day in full, Breaking first. The [Changelog](/changelog#${day.date}) has one line for each Breaking change.`,
      '',
      ...lines,
      '',
    ].join('\n')]);
  });
}

// One <Update> per date after CUTOVER: one plain line per Breaking entry, the count of the rest, and the date's page.
export function generatedUpdates(shown, limit = DATE_PAGE_LIMIT) {
  const files = datePages(shown, limit).map(([file]) => file.replace(/\.mdx$/, ''));
  // The one line is what a reader scans, so an entry with no words of its own stops the sync whatever its label.
  shown.forEach(entryLine);
  return byDate(shown).map((day) => {
    const [first, ...more] = files.filter((file) => file === `changelog/${day.date}` || file.startsWith(`changelog/${day.date}-`));
    const total = day.breaking.length + day.other.length;
    const rest = day.other.length ? `${day.breaking.length ? `And ${changes(day.other.length, 'other ')}.` : `${changes(day.other.length)}, none Breaking.`} ` : '';
    const full = `[${total === 1 ? 'Read it' : 'Read them all'} in full, with what to do](/${first})${more.map((file, i) => `, [part ${i + 2}](/${file})`).join('')}`;
    return [
      `<Update label="${day.date}" description="${countsOf(day)}">`,
      '',
      ...day.breaking.map(entryLine),
      ...(day.breaking.length ? [''] : []),
      `  ${rest}${full}.`,
      '</Update>',
    ].join('\n');
  }).join('\n\n');
}

// Every generated file, the changelog page first, with its generated region replaced; the region is created above
// the first <Update> once.
export function changelogPages(page, shown, limit = DATE_PAGE_LIMIT) {
  const pages = [['changelog.mdx', withRegion(page, `${START}\n\n${generatedUpdates(shown, limit)}\n\n${END}`)], ...datePages(shown, limit)];
  for (const [file, text] of pages) {
    const admin = text.split('\n').findIndex((line) => ADMIN_ROUTE.test(line));
    if (admin >= 0) throw new Error(`CHANGELOG_ADMIN_ROUTE ${file}:${admin + 1}`);
  }
  return pages;
}

function withRegion(page, region) {
  const start = page.indexOf(START);
  const end = page.indexOf(END);
  if (start >= 0 && end > start) return page.slice(0, start) + region + page.slice(end + END.length);
  const first = page.indexOf('<Update');
  if (first < 0) throw new Error('CHANGELOG_PAGE_HAS_NO_UPDATE changelog.mdx');
  return `${page.slice(0, first)}${region}\n\n${page.slice(first)}`;
}
