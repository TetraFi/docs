// Shared reader for the docs readability checks (C2 prose, C3 terms, C4 facts, C6 headings): which files a reader
// sees, the prose units in them, the sentences in a unit, and the report/strict runner every check uses.
//   Files: every page in docs.json (all four tabs) that exists as .mdx, plus each .mdx snippet a page imports, each
//   reported under its own path. A snippet is read once, under the tab of the first page that imports it.
//   Units: a paragraph, a list item, a table row, a heading, or a component title attribute (title="…"), each with
//   the line it starts on. Never read: frontmatter, import lines, comments, fenced code. Optional: tables, toggles
//   (<Accordion> and <Expandable> bodies; a toggle's own title is still read).
//   Sentences: a unit split after . ! ? before a capital, a digit, a code span or a link, and at <br />. Code spans
//   (`x` and <code>…</code>) stay whole, as one token each.
//
//   Strict mode, for every check: report mode lists findings and exits 0; --strict exits 1 on any finding; a finding
//   in a path named by scripts/structure/areas-done.json fails without --strict. A broken data file exits 2.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const docsRoot = () => process.env.TETRAFI_DOCS_ROOT ?? path.resolve(import.meta.dirname, '..');
export const readJson = (root, file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));

// The pages of each tab, in sidebar order, with the group they sit in.
export function navPages(root) {
  const nav = readJson(root, 'docs.json');
  const out = [];
  const walk = (tab, group, node) => {
    for (const page of node.pages ?? []) {
      if (typeof page === 'string') out.push({ tab: tab.tab, group, page });
      else walk(tab, page.group, page);
    }
  };
  for (const tab of nav.navigation.tabs) for (const group of tab.groups ?? []) walk(tab, group.group, group);
  return out;
}

export function frontmatter(text) {
  const block = (text.match(/^---\n([\s\S]*?)\n---/) ?? [])[1] ?? '';
  const out = {};
  for (const line of block.split('\n')) {
    const m = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
  }
  return out;
}

// Every file a reader sees: nav pages, then the .mdx snippets they import.
export function readerFiles(root) {
  const files = [];
  const seen = new Set();
  const add = (file, extra) => {
    if (seen.has(file) || !existsSync(path.join(root, file))) return null;
    seen.add(file);
    const entry = { file, text: readFileSync(path.join(root, file), 'utf8'), ...extra };
    files.push(entry);
    return entry;
  };
  const pages = navPages(root).map((p) => add(`${p.page}.mdx`, p)).filter(Boolean);
  for (const page of pages) {
    for (const [, target] of page.text.matchAll(/^import \w+ from ['"]\/?([^'"]+\.mdx)['"]/gm)) {
      add(target, { tab: page.tab, group: page.group, page: null, importedBy: page.page });
    }
  }
  return files;
}

const CODE = '\u0001';
// The page as lines, the same count as the source, with what a check never reads blanked.
export function maskLines(text, { tables = true, toggles = true } = {}) {
  const lines = text.split('\n');
  const blank = (from, to) => { for (let i = from; i <= to && i < lines.length; i += 1) lines[i] = ''; };
  if (lines[0] === '---') { const end = lines.indexOf('---', 1); if (end > 0) blank(0, end); }
  let fence = null;
  let comment = false;
  let toggleDepth = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (fence !== null) { if (trimmed.startsWith(fence)) fence = null; lines[i] = ''; continue; }
    const open = trimmed.match(/^(```+|~~~+)/);
    if (open) { fence = open[1]; lines[i] = ''; continue; }
    if (comment || /^\{\/\*/.test(trimmed) || /^<!--/.test(trimmed)) {
      comment = !(/\*\/\}\s*$/.test(trimmed) || /-->\s*$/.test(trimmed));
      lines[i] = '';
      continue;
    }
    if (/^import\s.+from\s/.test(trimmed) || /^export\s/.test(trimmed)) { lines[i] = ''; continue; }
    if (!toggles) {
      const opens = (line.match(/<(Accordion|Expandable)\b(?![^>]*\/>)/g) ?? []).length;
      const closes = (line.match(/<\/(Accordion|Expandable)>/g) ?? []).length;
      if (toggleDepth > 0 || opens) {
        // Keep the opening tag's title: a toggle title is visible before it opens.
        lines[i] = toggleDepth === 0 ? (line.match(/<(?:Accordion|Expandable)\b[^>]*>/) ?? [''])[0] : '';
        toggleDepth += opens - closes;
        if (toggleDepth < 0) toggleDepth = 0;
        continue;
      }
    }
    if (!tables && /^\|/.test(trimmed)) lines[i] = '';
  }
  return lines;
}

// Inline code becomes one placeholder token; tables, links and tags lose their markup but keep their words.
export function protect(text) {
  const code = [];
  const keep = (s) => { code.push(s); return `${CODE}${code.length - 1}${CODE}`; };
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  const out = text.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? ' '))
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/g, (_, inner) => keep(`\`${inner.replace(/<[^>]+>/g, '')}\``))
    .replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (m) => keep(m));
  return { text: out, code };
}

const titleAttrs = (line) => [...line.matchAll(/\btitle=(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/g)].map((m) => m[1] ?? m[2] ?? m[3]);

// Paragraphs, list items, table rows, headings and component titles, each with its starting line (1-based).
export function units(text, opts = {}) {
  const lines = maskLines(text, opts);
  const out = [];
  let current = null;
  const flush = () => { if (current && current.text.trim()) out.push(current); current = null; };
  lines.forEach((raw, index) => {
    const line = index + 1;
    let trimmed = raw.trim();
    if (!trimmed) { flush(); return; }
    for (const title of titleAttrs(trimmed)) if (title.trim()) out.push({ kind: 'title', line, text: title.trim() });
    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) { flush(); out.push({ kind: 'heading', level: heading[1].length, line, text: heading[2].trim() }); return; }
    if (/^\|/.test(trimmed)) {
      flush();
      if (!/^\|[\s:|-]+\|?$/.test(trimmed)) out.push({ kind: 'table', line, text: trimmed });
      return;
    }
    // A line that is only component markup carries no prose of its own.
    const stripped = trimmed.replace(/<\/?[A-Z][\w.]*\b(?:[^>"'{]|"[^"]*"|'[^']*'|\{[^}]*\}+)*?\/?>/g, '').trim();
    if (!stripped) { flush(); return; }
    trimmed = stripped;
    const item = trimmed.match(/^(?:[-*+]|\d+\.)\s+(.*)$/);
    if (item) { flush(); current = { kind: 'item', line, text: item[1] }; return; }
    if (/^>/.test(trimmed)) trimmed = trimmed.replace(/^>\s?/, '');
    if (!current) current = { kind: 'paragraph', line, text: trimmed };
    else current.text += ` ${trimmed}`;
  });
  flush();
  return out;
}

// Markdown and markup removed, code kept as written: what a reader reads.
export function plain(text) {
  return text.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)\s]*\)/g, '$1')
    .replace(/<br\s*\/?>/g, ' ').replace(/<\/?[A-Za-z][^>]*>/g, ' ').replace(/\*\*|__/g, '')
    .replace(/(^|\s)[*_]([^*_\s][^*_]*)[*_](?=\s|[.,;:!?)]|$)/g, '$1$2').replace(/\s+/g, ' ').trim();
}

// The sentences of one unit, each { text (as written), line }.
export function sentences(unit) {
  if (unit.kind === 'heading' || unit.kind === 'title') return [{ text: unit.text, line: unit.line }];
  if (unit.kind === 'table') {
    return unit.text.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).flatMap((cell) => sentences({ kind: 'paragraph', line: unit.line, text: cell.trim() }));
  }
  const { text, code } = protect(unit.text);
  const restore = (s) => s.replace(new RegExp(`${CODE}(\\d+)${CODE}`, 'g'), (_, i) => code[Number(i)]);
  const guarded = text.replace(/\b(e\.g|i\.e|etc|vs|approx|incl)\./gi, '$1\u0002').replace(/\]\(([^)]*)\)/g, (m) => m.replace(/\./g, '\u0002'));
  return guarded.split(/<br\s*\/?>|(?<=[.!?])\s+(?=[A-Z0-9\u0001[("*_])/)
    .map((s) => restore(s.replace(/\u0002/g, '.')).trim()).filter((s) => s.length > 1)
    .map((s) => ({ text: s, line: unit.line }));
}

// Words a reader counts: a code span is one word, a link is its label.
export function wordCount(sentence) {
  const { text } = protect(sentence);
  return (plain(text).replace(new RegExp(`${CODE}\\d+${CODE}`, 'g'), ' x ').match(/[A-Za-z0-9À-ɏ][\w'’.:/-]*/g) ?? []).length;
}
export const codeSpans = (sentence) => protect(sentence).code.length;
// Bracket pairs in the sentence's own words: link targets, code and JSX expressions are not brackets.
export function bracketPairs(sentence) {
  const { text } = protect(sentence);
  const bare = text.replace(/\]\([^)]*\)/g, ']').replace(/\{[^}]*\}/g, '');
  return Math.min((bare.match(/\(/g) ?? []).length, (bare.match(/\)/g) ?? []).length);
}

// ---------------------------------------------------------------------------------------------------------------
// The runner. collect(files, root) returns findings { file, line, rule, message }; this prints and sets the exit.
export function strictAreas(root, code) {
  const file = path.join(root, 'scripts', 'structure', 'areas-done.json');
  if (!existsSync(file)) return [];
  const { areas } = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(areas)) throw new Error('AREAS_INVALID scripts/structure/areas-done.json: "areas" must be a list');
  return areas.filter((a) => typeof a === 'string' || !a.checks || a.checks.includes(code)).map((a) => (typeof a === 'string' ? a : a.path));
}
export const inArea = (file, areas) => areas.some((area) => file === area || file.startsWith(area.endsWith('/') ? area : `${area}.`) || file.startsWith(`${area.replace(/\/$/, '')}/`));

export function worst(findings, n = 10) {
  const per = new Map();
  for (const f of findings) per.set(f.file, (per.get(f.file) ?? 0) + 1);
  return [...per].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
}

export function runCheck({ name, code, collect, describe }) {
  const args = process.argv.slice(2);
  const root = docsRoot();
  let findings;
  let files;
  let areas;
  try {
    areas = strictAreas(root, code);
    files = readerFiles(root);
    findings = collect(files, root);
  } catch (error) {
    // A data file the check cannot read is never "no findings".
    console.log(`${name}: ${error.message}`);
    process.exit(2);
  }
  const strict = args.includes('--strict');
  const failing = findings.filter((f) => strict || inArea(f.file, areas));
  const show = args.includes('--details') ? findings : failing;
  for (const f of show) console.log(`${f.rule} ${f.file}:${f.line} ${f.message}`);
  if (args.includes('--pages')) for (const [file, count] of worst(findings, Infinity)) console.log(`  ${String(count).padStart(4)} ${file}`);
  const byRule = new Map();
  for (const f of findings) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);
  const rules = [...byRule].map(([rule, count]) => `${rule} ${count}`).join(', ') || 'none';
  const top = worst(findings, 3).map(([file, count]) => `${file} ${count}`).join(', ');
  const mode = strict ? 'strict' : areas.length ? `report, strict in ${areas.length} areas` : 'report';
  console.log(`${name} (${code}, ${mode}): ${findings.length} findings on ${new Set(findings.map((f) => f.file)).size} of ${files.length} files${describe ? `, ${describe(findings, root)}` : ''} [${rules}]${top ? `; worst: ${top}` : ''}; ${failing.length} failing`);
  process.exit(failing.length ? 1 : 0);
}

// ---------------------------------------------------------------------------------------------------------------
// Verbs, for the "clause with no verb" and "heading with no verb" heuristics. No part-of-speech tagger runs here
// (the repo takes no dependencies), so a word counts as a verb when it is a form of one of these: base, -s/-es,
// -ed/-d, -ing, plus the irregular forms listed. Words that are also nouns ("order", "quote", "list") count as verbs:
// the check under-reports rather than flag a heading such as "Order types" wrongly; it never guesses the other way.
const BASE_VERBS = `accept act add adjust agree allow answer apply approve arrive ask authenticate avoid bind block book
  build buy call cancel carry catch change charge check choose claim clear close come compare complete confirm connect
  contain continue convert copy count cover create debit decide decline define delete deliver deposit describe differ
  disable drop earn enable end enter exchange execute expire explain export fail fall fetch fill filter find finish
  fire fit fix follow fund gather generate give go grant group handle happen help hold identify import include
  integrate join keep know land last learn leave let limit link list load lock look lose make manage map mark match
  mean meet move name need note notify offer open order own page pass pause pay place plan point post prefer prepare
  price probe prove provide publish pull push put queue quote reach read receive recover redeliver refresh refund
  refuse register reject release remain remove renew repeat replace replay report request requote require reserve
  reset resolve respond rest restore resume retry return reuse revoke rotate route run save scan see select sell
  send serve set settle share show sign skip sort split start stay step stop store stream submit subscribe succeed
  supply support swap switch take tell test track trade transfer trigger trust try turn understand undo unlock update
  use validate verify view wait want watch withdraw work write say treat widen belong resubmit admit ignore
  state become appear sit attach poll mint measure involve depend drive ship reflect sum net wrap edit invite enrol
  enroll encode decode hash compute round vary exceed raise lower increase decrease grow shrink expose hide omit
  outlive override survive tag label rank collect aggregate inherit mention cite echo dedupe deduplicate retain
  purge archive reopen migrate rename deprecate mirror sync emit broadcast relay forward redirect consume spend cost
  owe borrow lend repay bridge burn stake reject dispute attest audit flag suit lead precede win pick opt apply
  happen reach differ last own fire base cap rate log review monitor paste browse
  explore detect inspect recheck ride resend hand`.split(/\s+/).filter(Boolean);
const IRREGULAR = `is are was were be been being am has have had do does did done can cannot could may might must shall
  should will would won't can't doesn't don't isn't aren't wasn't weren't hasn't haven't didn't got gotten gave given
  went gone kept knew known left lost made meant met paid put ran read said saw seen sent set sold spent stood took
  taken told thought understood went won wrote written held brought bought built caught chose chosen fell found
  began begun broke broken says led spent wins won lent owed it's that's there's here's what's`.split(/\s+/).filter(Boolean);
const inflect = (base) => {
  const forms = [base, `${base}s`, `${base}ed`, `${base}d`, `${base}ing`];
  if (/(s|sh|ch|x|z|o)$/.test(base)) forms.push(`${base}es`);
  if (/[^aeiou]y$/.test(base)) forms.push(`${base.slice(0, -1)}ies`, `${base.slice(0, -1)}ied`);
  if (/e$/.test(base)) forms.push(`${base.slice(0, -1)}ing`);
  if (/[^aeiou][aeiou][bdgmnprt]$/.test(base)) forms.push(`${base}${base.at(-1)}ed`, `${base}${base.at(-1)}ing`);
  return forms;
};
export const VERBS = new Set([...BASE_VERBS.flatMap(inflect), ...IRREGULAR]);
export const IMPERATIVES = new Set(BASE_VERBS);
// A code span is one token (x): neither a verb nor a determiner, so "a `PATCH` sends" keeps its verb.
export const tokens = (text) => plain(protect(text).text.replace(/\u0001\d+\u0001/g, ' x ')).toLowerCase().match(/[a-z][a-z'’-]*/g) ?? [];
// A word right after a determiner is a noun or an adjective ("the order", "a funded account"), never the verb.
const DETERMINERS = new Set(['a', 'an', 'the', 'your', 'its', 'their', 'our', 'my', 'every', 'any', 'no']);
export const hasVerb = (text) => tokens(text).some((word, i, all) => VERBS.has(word) && !DETERMINERS.has(all[i - 1]));
