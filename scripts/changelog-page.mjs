// The changelog page's newest entries, generated from the API changelog the rfq export assembles
// (docs/api/CHANGELOG.md, one entry per changelog.d fragment), so the page can never lag the contract.
// Entries up to CUTOVER were curated by hand on the page and stay there as written; every later date
// becomes one <Update> generated between the page's markers.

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
const INTERNAL_CITATION = /\s*\((?:ADR[ -]?\d{3,4}|(?:KO|AQ|FD|CEX|BACKEND|CHAIN|INFRA|PLAN|FRONTEND)-\d+)\)/gi;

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
    const words = withoutAdminRoutes(text.slice(match[0].length).replace(/\s*\n\s*/g, ' ').replace(INTERNAL_CITATION, '').replace(LEADING_SEPARATOR, '').trim());
    if (words === null) continue;
    entries.push({ date: match[1], label: capitalise((match[2] ?? match[3] ?? 'Change').trim()), text: words });
  }
  return entries;
}

const bullet = ({ label, text }) => `  - **${label}:** ${mdxText(text)}`;

const backticksBalanced = (text) => (text.match(/`/g) ?? []).length % 2 === 0;
const LINE_WORDS = 20;

// What may stand before an entry's first sentence besides its brackets: how it landed, never what changed.
const LEAD_IN = /^(?:(?:behaviou?r |code )?in place|behaviou?r(?=,)|(?:and |code and )?behaviou?r change(?:, no shape change)?|code|app contract|integrator contract|wording only|and \*\*[^*]+\*\*(?: codes?)?)(?=[\s,.:;(]|$)/i;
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

// The one plain line an entry shows: its area, then its first sentence with bracketed asides dropped, at most
// LINE_WORDS words. The entry's whole text stays in the date's toggle, so the line may stop short with "…".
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

// One <Update> per date after CUTOVER: one plain line per entry (Breaking first), then every entry in full in one toggle.
export function generatedUpdates(changelog, cutover = CUTOVER) {
  const byDate = new Map();
  for (const entry of changelogEntries(changelog)) {
    if (entry.date <= cutover) continue;
    if (!byDate.has(entry.date)) byDate.set(entry.date, []);
    byDate.get(entry.date).push(entry);
  }
  const blocks = [];
  for (const date of [...byDate.keys()].sort().reverse()) {
    const entries = byDate.get(date);
    const breaking = entries.filter((e) => /^breaking\b/i.test(e.label));
    const other = entries.filter((e) => !/^breaking\b/i.test(e.label));
    const ordered = [...breaking, ...other];
    const counts = [breaking.length && `${breaking.length} breaking`, other.length && `${other.length} other`].filter(Boolean).join(', ');
    blocks.push([
      `<Update label="${date}" description="${counts} ${entries.length === 1 ? 'change' : 'changes'}">`,
      '',
      ...ordered.map(entryLine),
      '',
      `  <Accordion title="${entries.length === 1 ? 'This change in full, with what to do' : `All ${entries.length} changes in full, with what to do`}">`,
      '',
      ...ordered.map(bullet),
      '',
      '  </Accordion>',
      '</Update>',
    ].join('\n'));
  }
  return blocks.join('\n\n');
}

// The page with its generated region replaced; the region is created above the first <Update> once.
export function changelogPage(page, changelog) {
  const out = withRegion(page, `${START}\n\n${generatedUpdates(changelog)}\n\n${END}`);
  const admin = out.split('\n').findIndex((line) => ADMIN_ROUTE.test(line));
  if (admin >= 0) throw new Error(`CHANGELOG_ADMIN_ROUTE changelog.mdx:${admin + 1}`);
  return out;
}

function withRegion(page, region) {
  const start = page.indexOf(START);
  const end = page.indexOf(END);
  if (start >= 0 && end > start) return page.slice(0, start) + region + page.slice(end + END.length);
  const first = page.indexOf('<Update');
  if (first < 0) throw new Error('CHANGELOG_PAGE_HAS_NO_UPDATE changelog.mdx');
  return `${page.slice(0, first)}${region}\n\n${page.slice(first)}`;
}
