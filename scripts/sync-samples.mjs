#!/usr/bin/env node
// Every code sample on the site comes from a runnable source, so a published sample is one a test
// has executed. Sources:
//   - samples/http/*.sh                          curl, owned by this repo
//   - samples/node/*.mjs, samples/python/*.py    Node.js and Python, owned by this repo
//   - ../tetrafi-ui/packages/sdk/examples/*.ts   TypeScript SDK (TETRAFI_SDK_EXAMPLES overrides)
// A region `# region <name>` … `# endregion` (shell, Python) or `// #region <name>` … `// #endregion`
// (JavaScript, TypeScript) becomes snippets/samples/<name>.mdx: one <CodeGroup> holding every language that
// defines that region. Pages import the snippet; they never hold inline request samples.
//
// A step's answer, samples/answers/<name>.json, follows its code group as "Answer" ("Answer
// (shortened)" when it holds a `…` line). Its first line, `// <where it came from>`, is kept in the
// generated header only. A helper region (`request-helper`, `stream-helper`) renders inside the
// toggle "Set up the <name> helper (N lines)"; the request helper must stay identical to the `call` the
// Quickstart's first step defines (HELPER_DRIFT otherwise). Rules: samples/README.md.
//
//   node scripts/sync-samples.mjs           write snippets
//   node scripts/sync-samples.mjs --check   exit 1 on drift (SNIPPET_DRIFT <name>)
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'snippets', 'samples');
const check = process.argv.includes('--check');

// The order of this list is the order of the tabs on every page: cURL, Python, Node.js (writing guide,
// docs-readability v1 part 1, section 7).
const SOURCES = [
  { dir: path.join(root, 'samples', 'http'), ext: '.sh', lang: 'bash', title: 'cURL', open: /^\s*# region (\S+)\s*$/, close: /^\s*# endregion(?:\s+(\S+))?\s*$/ },
  { dir: path.join(root, 'samples', 'python'), ext: '.py', lang: 'python', title: 'Python', open: /^\s*# region (\S+)\s*$/, close: /^\s*# endregion(?:\s+(\S+))?\s*$/ },
  { dir: path.join(root, 'samples', 'node'), ext: '.mjs', lang: 'javascript', title: 'Node.js', open: /^\s*\/\/ #region (\S+)\s*$/, close: /^\s*\/\/ #endregion(?:\s+(\S+))?\s*$/ },
  {
    dir: process.env.TETRAFI_SDK_EXAMPLES ?? path.join(root, '..', 'tetrafi-ui', 'packages', 'sdk', 'examples'),
    // The banner names SDK sources by their package path, never the checkout they are read from.
    label: 'sdk/examples', ext: '.ts', lang: 'typescript', title: 'TypeScript SDK', open: /^\s*\/\/ #region (\S+)\s*$/, close: /^\s*\/\/ #endregion(?:\s+(\S+))?\s*$/,
  },
];

// Without the map no SDK region is published; removing it changes every paired snippet, which
// --check reports as drift.
const sdkMapFile = path.join(root, 'samples', 'sdk-regions.json');
const sdkMap = existsSync(sdkMapFile) ? JSON.parse(readFileSync(sdkMapFile, 'utf8')).regions : null;
function dedent(lines) {
  const indents = lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(cut)).join('\n').replace(/^\n+|\n+$/g, '');
}

function regions(source) {
  // A source this repo publishes from must exist; a missing one would silently drop its language.
  if (!existsSync(source.dir)) {
    if (source.lang === 'typescript' && !sdkMap) return [];
    throw new Error(`SAMPLE_SOURCE_MISSING ${source.dir}`);
  }
  const found = [];
  for (const file of readdirSync(source.dir).filter((f) => f.endsWith(source.ext)).sort()) {
    const lines = readFileSync(path.join(source.dir, file), 'utf8').split('\n');
    let name = null;
    let body = [];
    lines.forEach((line, i) => {
      const opened = line.match(source.open);
      if (opened) {
        if (name) throw new Error(`${file}:${i + 1} region ${opened[1]} opens inside ${name}`);
        [name, body] = [opened[1], []];
      } else if (source.close.test(line)) {
        if (!name) throw new Error(`${file}:${i + 1} endregion without region`);
        const closes = line.match(source.close)[1];
        if (closes && closes !== name) throw new Error(`${file}:${i + 1} endregion ${closes} closes region ${name}`);
        found.push({ name, file, code: dedent(body) });
        name = null;
      } else if (name) {
        body.push(line);
      }
    });
    if (name) throw new Error(`${file}: region ${name} is never closed`);
  }
  return found;
}

// The SDK publishes only the regions samples/sdk-regions.json names, renamed to the docs snippet
// they pair with; a listed region the examples no longer define is drift, never a silent gap.
function published(source) {
  if (source.lang === 'typescript' && !sdkMap) return [];
  const found = regions(source);
  if (source.lang !== 'typescript') return found;
  const missing = Object.keys(sdkMap).filter((name) => !found.some((r) => r.name === name));
  if (missing.length) throw new Error(`SDK_REGION_MISSING ${missing.join(', ')} (listed in samples/sdk-regions.json)`);
  return found.filter((r) => sdkMap[r.name]).map((r) => ({ ...r, name: sdkMap[r.name] }));
}

const byName = new Map();
for (const source of SOURCES) {
  for (const region of published(source)) {
    const entry = byName.get(region.name) ?? [];
    if (entry.some((e) => e.lang === source.lang)) throw new Error(`region ${region.name} is defined twice in ${source.lang}`);
    entry.push({ ...region, lang: source.lang, title: source.title, dir: source.dir, label: source.label });
    byName.set(region.name, entry);
  }
}

// The helper the guides show once per page is the Quickstart's own `call`, byte for byte.
const HELPER = 'request-helper';
const HELPER_TWIN = 'first-call-me';
for (const helper of byName.get(HELPER) ?? []) {
  const twin = (byName.get(HELPER_TWIN) ?? []).find((e) => e.lang === helper.lang);
  if (helper.lang !== 'bash' && (!twin || !twin.code.includes(helper.code))) {
    throw new Error(`HELPER_DRIFT ${helper.lang}: ${HELPER} must appear unchanged in ${HELPER_TWIN}`);
  }
}

// An answer: what the API returns, shortened only with visible `…`. samples/answers/<name>.json is the
// body; it must still parse once the `…` marks are taken out, so a broken brace never reaches a page.
// samples/answers/<name>.http is a whole response (status line, headers, blank line, body), for a step
// whose point is a header. An optional second line `// status: <code>` titles an error answer.
const answersDir = path.join(root, 'samples', 'answers');
const WIDE = 80; // scripts/page-shape.mjs fails a snippet line over this
function parses(text) {
  const stripped = text.replace(/^\s*…,?\s*$/gm, '').replace(/,\s*…/g, '').replace(/…\s*,?/g, '')
    .replace(/,(\s*[}\]])/g, '$1');
  JSON.parse(stripped);
}
function answerOf(name) {
  const ext = ['json', 'http'].find((e) => existsSync(path.join(answersDir, `${name}.${e}`)));
  if (!ext) return null;
  const where = `samples/answers/${name}.${ext}`;
  const lines = readFileSync(path.join(answersDir, `${name}.${ext}`), 'utf8').replace(/\n+$/, '').split('\n');
  const source = lines.shift().match(/^\/\/ (.+)$/);
  if (!source) throw new Error(`ANSWER_SOURCE_MISSING ${where}: first line is // <where it came from>`);
  const status = (lines[0].match(/^\/\/ status: (\d{3})$/) ?? [])[1];
  if (status) lines.shift();
  const text = lines.join('\n');
  const body = ext === 'http' ? text.slice(text.indexOf('\n\n') + 2) : text;
  try { parses(body); } catch (error) { throw new Error(`ANSWER_INVALID ${where}: ${error.message}`); }
  for (const line of lines) if (line.length > WIDE) throw new Error(`ANSWER_TOO_WIDE ${where}: a line over ${WIDE} columns`);
  const shortened = text.includes('…');
  const title = `Answer${status ? `: ${status}` : ''}${shortened ? ' (shortened)' : ''}`;
  return { source: source[1], text, title, lang: ext };
}

function render(name, entries) {
  const from = entries.map((e) => (e.label ? `${e.label}/${e.file}` : path.relative(root, path.join(e.dir, e.file)))).join(', ');
  const blocks = entries.map((e) => `\`\`\`${e.lang} ${e.title}\n${e.code}\n\`\`\``).join('\n\n');
  const answer = answerOf(name);
  const header = `{/* Generated by scripts/sync-samples.mjs from ${from}${answer ? `; answer: ${answer.source}` : ''}. Edit the source, then run npm run sync. */}`;
  let body = `<CodeGroup>\n\n${blocks}\n\n</CodeGroup>`;
  // A helper (`request-helper`, `stream-helper`) is set up once per page, folded away.
  const helper = name.match(/^(\w+)-helper$/);
  if (helper) {
    const lines = Math.max(...entries.map((e) => e.code.split('\n').length));
    body = `<Accordion title="Set up the ${helper[1]} helper (${lines} lines)">\n\n${body}\n\n</Accordion>`;
  }
  if (answer) body += `\n\n\`\`\`${answer.lang} ${answer.title}\n${answer.text}\n\`\`\``;
  return `${header}\n\n${body}\n`;
}
const answerFiles = existsSync(answersDir) ? readdirSync(answersDir).filter((f) => /\.(json|http)$/.test(f)) : [];
const orphanAnswers = answerFiles.filter((f) => !byName.has(f.replace(/\.(json|http)$/, '')));
if (orphanAnswers.length) throw new Error(`ANSWER_WITHOUT_SAMPLE ${orphanAnswers.join(', ')}`);

const expected = new Map([...byName].map(([name, entries]) => [`${name}.mdx`, render(name, entries)]));
const existing = existsSync(outDir) ? readdirSync(outDir).filter((f) => f.endsWith('.mdx')) : [];
const drift = [];
for (const [file, content] of expected) {
  const target = path.join(outDir, file);
  if (!existsSync(target) || readFileSync(target, 'utf8') !== content) drift.push(file);
}
for (const file of existing) if (!expected.has(file)) drift.push(file);

if (check) {
  for (const file of drift) console.log(`SNIPPET_DRIFT ${file.replace(/\.mdx$/, '')}`);
  console.log(`sync-samples --check: ${expected.size} snippets, ${drift.length} drifted`);
  process.exit(drift.length ? 1 : 0);
}
mkdirSync(outDir, { recursive: true });
for (const [file, content] of expected) { const target = path.join(outDir, file); if (!existsSync(target) || readFileSync(target, 'utf8') !== content) writeFileSync(target, content); }
// A snippet whose source region is gone is archived, not left published.
const stale = existing.filter((f) => !expected.has(f));
if (stale.length) {
  console.log(`stale snippets (no source region): ${stale.join(', ')}; archive them with mv into .archive/snippets/samples/`);
  process.exit(1);
}
console.log(`sync-samples: wrote ${expected.size} snippets`);
