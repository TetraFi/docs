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

// The assembled block's entries: { date, label, text }, in the order the export wrote them (newest first).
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
    entries.push({ date: match[1], label: capitalise((match[2] ?? match[3] ?? 'Change').trim()), text: text.slice(match[0].length).replace(/\s*\n\s*/g, ' ').replace(INTERNAL_CITATION, '').trim() });
  }
  return entries;
}

const bullet = ({ label, text }) => `  - **${label}:** ${mdxText(text)}`;

const backticksBalanced = (text) => (text.match(/`/g) ?? []).length % 2 === 0;
const LINE_WORDS = 20;

// The one plain line an entry shows: its area, then its first sentence with bracketed asides dropped, at most
// LINE_WORDS words. The entry's whole text stays in the date's toggle, so the line may stop short with "…".
export function entryLine({ label, text }) {
  const tagged = /^[^()`]{0,60}?\(([^()]*)\)\s*/.exec(text);
  const area = tagged ? tagged[1].split(/[;,]/)[0].trim() : '';
  let body = tagged ? text.slice(tagged[0].length) : text;
  body = body.split(/(?<=[.!?])\s+(?=[A-Z`])/)[0];
  let bare = body;
  for (let before = ''; before !== bare;) { before = bare; bare = bare.replace(/\s*\([^()]*\)/g, ''); }
  if (backticksBalanced(bare)) body = bare;
  let words = body.split(' ');
  let cut = false;
  if (words.length > LINE_WORDS) { words = words.slice(0, LINE_WORDS); cut = true; }
  while (!backticksBalanced(words.join(' '))) { words.pop(); cut = true; }
  const line = `${words.join(' ').replace(/[\s,;:]+$/, '')}${cut ? ' …' : ''}`;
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
  const region = `${START}\n\n${generatedUpdates(changelog)}\n\n${END}`;
  const start = page.indexOf(START);
  const end = page.indexOf(END);
  if (start >= 0 && end > start) return page.slice(0, start) + region + page.slice(end + END.length);
  const first = page.indexOf('<Update');
  if (first < 0) throw new Error('CHANGELOG_PAGE_HAS_NO_UPDATE changelog.mdx');
  return `${page.slice(0, first)}${region}\n\n${page.slice(first)}`;
}
