#!/usr/bin/env node
// Every refusal code the API declares has an entry on its area's page, reference/errors/<area>.mdx
// (generated; reference/error-codes.mdx is their overview and names any withheld rows). The hand-written
// refusal tables on the guide pages may select a subset, but never name undeclared codes.
// The declared list is the API's own file, never a list kept here:
//   - tetrafi-rfq/docs/api/integrator/error-codes.json   (TETRAFI_RFQ_API_DOCS overrides docs/api)
// A row is a table row under a "## Refusals…", "## Errors you may see" or "## If it fails" (or ### of any) heading, or in a
// toggle titled "Refusals…" or "If it fails…", of any guide page (every
// published .mdx except the generated reference pages); its codes are the backticked SCREAMING_SNAKE
// tokens in its first cell (`400 ASSET_UNKNOWN` or 400 `ASSET_UNKNOWN`). Source reason tokens are an
// open list on that page and are not checked here.
//
//   node scripts/refusal-coverage.mjs   exit 1 on REFUSAL_UNDOCUMENTED <code> or REFUSAL_UNKNOWN <code>
//
// Until the API publishes error-codes.json this prints REFUSAL_COVERAGE_PENDING and exits 0. A file
// that exists but yields no codes is refused (REFUSAL_COVERAGE_UNREADABLE), never read as empty.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const CODE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
const ROW_CODE = /`(?:\d{3} )?([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)`/g;
// "If it fails" is the task template's troubleshooting section; "Errors you may see" is its older name.
const SECTION = /^(#{2,3}) (Refusals\b|Errors you may see\b|If it fails\b)/;
// Refusals may sit in a closed toggle: <Accordion title="Refusals…"> or <Accordion title="If it fails…">.
const TOGGLE = /^\s*<Accordion title="(?:Refusals|If it fails)\b/;
// Generated from the API's own files, so never hand-written refusal tables.
const GENERATED = new Set(['compatibility.mdx', 'reference/error-codes.mdx', 'reference/source-reasons.mdx', 'reference/read-values.mdx', 'reference/webhook-events.mdx', 'reference/permissions.mdx']);
const AREA_DIR = 'reference/errors';
const SKIP_DIRS = new Set(['node_modules', 'snippets', 'api-reference']);

export function sourcePath(env = process.env) {
  const docs = env.TETRAFI_RFQ_API_DOCS ?? path.join(root, '..', 'tetrafi-rfq', 'docs', 'api');
  return path.join(docs, 'integrator', 'error-codes.json');
}

// The file's shape is the contract owner's. Accepted: an array of codes or of {code}, or an object
// whose `codes` (or `errors`) is such an array or an object keyed by code. Anything else yields
// no codes, which the caller refuses.
export function declaredCodes(json) {
  const fromList = (list) => list.map((entry) => (typeof entry === 'string' ? entry : entry?.code ?? entry?.error));
  let raw = [];
  if (Array.isArray(json)) raw = fromList(json);
  else if (json && typeof json === 'object') {
    const inner = json.codes ?? json.errors;
    if (Array.isArray(inner)) raw = fromList(inner);
    else if (inner && typeof inner === 'object') raw = Object.keys(inner);
  }
  return new Set(raw.filter((code) => typeof code === 'string' && CODE.test(code)));
}

function tableCodes(lines) {
  const codes = new Set();
  for (const line of lines) {
    if (!line.startsWith('|') || /^\|[\s:|-]+\|?\s*$/.test(line)) continue;
    const first = line.split('|')[1] ?? '';
    for (const match of first.matchAll(ROW_CODE)) codes.add(match[1]);
  }
  return codes;
}

// Only code cells count, never incidental mentions in prose or the source-reason table.
// The codes in one page's refusal sections; null when the page has none.
export function documentedCodes(page) {
  const lines = page.split('\n');
  let codes = null;
  lines.forEach((line, start) => {
    if (TOGGLE.test(line)) {
      const end = lines.findIndex((next, index) => index > start && /^\s*<\/Accordion>/.test(next));
      codes ??= new Set();
      for (const code of tableCodes(lines.slice(start + 1, end < 0 ? undefined : end).map((l) => l.trim()))) codes.add(code);
      return;
    }
    const heading = line.match(SECTION);
    if (!heading) return;
    const closes = new RegExp(`^#{1,${heading[1].length}} `);
    const end = lines.findIndex((next, index) => index > start && closes.test(next));
    codes ??= new Set();
    for (const code of tableCodes(lines.slice(start + 1, end < 0 ? undefined : end))) codes.add(code);
  });
  return codes;
}

function guidePages(siteRoot, dir = '') {
  const pages = [];
  for (const entry of readdirSync(path.join(siteRoot, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.name.startsWith('.')) continue;
    if (entry.isDirectory()) {
      // Of the snippets, only the endpoint notes are hand-written refusal tables.
      if (rel === 'snippets') {
        if (existsSync(path.join(siteRoot, 'snippets', 'endpoints'))) pages.push(...guidePages(siteRoot, 'snippets/endpoints'));
      } else if (!SKIP_DIRS.has(entry.name)) pages.push(...guidePages(siteRoot, rel));
    } else if (entry.name.endsWith('.mdx') && !GENERATED.has(rel) && path.posix.dirname(rel) !== AREA_DIR) pages.push(rel);
  }
  return pages;
}

// Every guide page's refusal codes together. No refusal section anywhere is refused, never read as
// an empty subset.
export function documentedSiteCodes(siteRoot) {
  const codes = new Set();
  let sections = 0;
  for (const page of guidePages(siteRoot)) {
    const found = documentedCodes(readFileSync(path.join(siteRoot, page), 'utf8'));
    if (!found) continue;
    sections += 1;
    for (const code of found) codes.add(code);
  }
  if (!sections) throw new Error('REFUSAL_TABLES_MISSING');
  return codes;
}

// Each area page gives each code one entry line (scripts/sync-contract.mjs): its anchor, then its
// name, which may break after an underscore, then its status, retry and whether nothing was sent. Only
// an entry's head counts, never a code named in an entry's text; a head whose shown name is not its
// anchor is refused. A page with no entry is refused, never read as an empty area.
const ENTRY_HEAD = /^<span id="([^"]+)" style=\{\{ scrollMarginTop: '10rem' \}\}><\/span><code style=\{\{ overflowWrap: 'anywhere', whiteSpace: 'normal' \}\}>([^<]*(?:<wbr \/>[^<]*)*)<\/code> · [^<]+ · Retry: (?:yes|no)(?: · Nothing sent)?(?:<br \/>|$)/;
export function generatedCodes(page) {
  const codes = new Set();
  let entries = 0;
  for (const line of page.split('\n')) {
    const head = line.match(ENTRY_HEAD);
    if (!head) continue;
    entries += 1;
    if (head[2].replace(/<wbr \/>/g, '') !== head[1]) throw new Error(`REFUSAL_ENTRY_MISMATCH ${head[1]}`);
    if (CODE.test(head[1])) codes.add(head[1]);
  }
  if (!entries) throw new Error('REFUSAL_TABLES_MISSING no code entry');
  return codes;
}

// Rows the generator withheld under the leak rules are declared, named on the overview, and owned by
// the API's text; count them as covered so the gap shows as ERROR_CODE_ROW_WITHHELD, not here.
export function withheldCodes(overview) {
  const withheld = overview.match(/\{\/\* Withheld by the leak rules until the API changes its text: ([^*]+) \*\/\}/);
  return new Set(withheld ? withheld[1].split(',').map((c) => c.trim()).filter(Boolean) : []);
}

// Every area page's codes, plus the overview's withheld rows. No area page is refused.
export function generatedSiteCodes(siteRoot) {
  const dir = path.join(siteRoot, AREA_DIR);
  const pages = readdirSync(dir).filter((f) => f.endsWith('.mdx'));
  if (!pages.length) throw new Error('REFUSAL_TABLES_MISSING no area page');
  const codes = withheldCodes(readFileSync(path.join(siteRoot, 'reference', 'error-codes.mdx'), 'utf8'));
  for (const page of pages) for (const code of generatedCodes(readFileSync(path.join(dir, page), 'utf8'))) codes.add(code);
  return codes;
}

export function coverage(declared, documented, generated) {
  return {
    undocumented: [...declared].filter((code) => !generated.has(code)).sort(),
    unknown: [...documented].filter((code) => !declared.has(code)).sort(),
  };
}

export function main({ env = process.env, log = console.log, siteRoot = root } = {}) {
  const from = sourcePath(env);
  if (!existsSync(from)) {
    log('REFUSAL_COVERAGE_PENDING error-codes.json not published');
    return 0;
  }
  let declared;
  try {
    declared = declaredCodes(JSON.parse(readFileSync(from, 'utf8')));
  } catch {
    declared = new Set();
  }
  if (!declared.size) {
    log(`REFUSAL_COVERAGE_UNREADABLE ${from}`);
    return 1;
  }
  let documented;
  try {
    documented = documentedSiteCodes(siteRoot);
  } catch {
    log('REFUSAL_COVERAGE_UNREADABLE guide refusal tables');
    return 1;
  }
  let generated;
  try {
    generated = generatedSiteCodes(siteRoot);
  } catch {
    log('REFUSAL_COVERAGE_UNREADABLE reference/errors and reference/error-codes.mdx');
    for (const code of [...documented].filter((code) => !declared.has(code)).sort()) log(`REFUSAL_UNKNOWN ${code}`);
    return 1;
  }
  const { undocumented, unknown } = coverage(declared, documented, generated);
  for (const code of undocumented) log(`REFUSAL_UNDOCUMENTED ${code}`);
  for (const code of unknown) log(`REFUSAL_UNKNOWN ${code}`);
  log(`refusal-coverage: ${declared.size} declared, ${generated.size} generated, ${documented.size} documented, ${undocumented.length} undocumented, ${unknown.length} unknown`);
  return undocumented.length || unknown.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
