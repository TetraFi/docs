#!/usr/bin/env node
// Every source reason a published page names must be one the API declares in
// tetrafi-rfq docs/api/integrator/error-codes.json (sourceReasons, or an error code's own
// `reasons`: the details.reason values that code answers, such as invalidApiKey on AUTH_REQUIRED),
// or a public spec enum named for a reason (such as WorkspaceBalancesIncompleteReason). A token counts as a reason only
// in a reason context, so ordinary backticked words never do:
//   - a JSON "reason": "<token>" pair;
//   - prose "the reason `<token>`" or "reason `<token>`";
//   - a table cell "`<status>`, `<token>`" whose status is a source outcome.
// The changelog's generated entries (its date pages, and the main page between its markers) are not read: they are the rfq changelog fragments verbatim, which also
// record values on surfaces outside the integrator contract and values a later entry retires.
// A missing or unreadable catalogue, or a site with no reasons at all, fails rather than passes.
//
//   node scripts/reason-coverage.mjs
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { listedValues } from './open-enum.mjs';
import { START as CHANGELOG_START, END as CHANGELOG_END } from './changelog-page.mjs';

const listed = (schema) => listedValues(schema) ?? [];

const root = path.resolve(import.meta.dirname, '..');
// Source outcomes come from the public spec (the `status` of QuoteSourceEntry and PriceRowStatus),
// so an outcome is never mistaken for a reason and no outcome list is kept by hand. Each variant
// is a named schema the union references (`#/components/schemas/QuoteSourceEntryAnswered`), so
// local `$ref`s are followed, each schema once. Only the union's own variants are read (oneOf,
// anyOf, allOf), never a field's nested schema, whose `status` is not a source outcome.
export function outcomesFrom(spec) {
  const found = new Set();
  const schemas = spec?.components?.schemas ?? {};
  const visited = new Set();
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const ref = typeof node.$ref === 'string' ? node.$ref.match(/^#\/components\/schemas\/(.+)$/)?.[1] : undefined;
    if (ref && !visited.has(ref)) {
      if (!schemas[ref]) throw new Error(`REASON_OUTCOMES_UNREADABLE ${node.$ref} is not in the spec`);
      visited.add(ref);
      walk(schemas[ref]);
    }
    const status = node.properties?.status;
    if (status) {
      if (typeof status.const === 'string') found.add(status.const);
      for (const value of listed(status)) if (typeof value === 'string') found.add(value);
    }
    for (const key of ['oneOf', 'anyOf', 'allOf']) walk(node[key]);
  };
  for (const name of ['QuoteSourceEntry', 'PriceRowStatus']) walk(spec?.components?.schemas?.[name]);
  if (!found.size) throw new Error('REASON_OUTCOMES_UNREADABLE no source outcome statuses in the spec');
  return found;
}
let OUTCOMES = new Set();
const TOKEN = '([a-z][A-Za-z0-9]*)';

export function reasonsIn(text, outcomes = OUTCOMES) {
  const found = [];
  let generated = false;
  text.split('\n').forEach((line, index) => {
    if (line.includes(CHANGELOG_START)) generated = true;
    if (line.includes(CHANGELOG_END)) generated = false;
    if (generated) return;
    const add = (token) => { if (!outcomes.has(token)) found.push({ line: index + 1, token }); };
    for (const m of line.matchAll(new RegExp(`"reason"\\s*:\\s*"${TOKEN}"`, 'g'))) add(m[1]);
    for (const m of line.matchAll(new RegExp(`\\breason \`${TOKEN}\``, 'g'))) add(m[1]);
    for (const m of line.matchAll(new RegExp(`\`([a-zA-Z]+)\`, \`${TOKEN}\``, 'g'))) if (outcomes.has(m[1])) add(m[2]);
  });
  return found;
}

export function declaredReasons(json) {
  if (!Array.isArray(json?.sourceReasons) || !json.sourceReasons.length) throw new Error('REASON_CATALOGUE_UNREADABLE no sourceReasons');
  if (json.codes !== undefined && !Array.isArray(json.codes)) throw new Error('REASON_CATALOGUE_UNREADABLE codes is not a list');
  const codeReasons = (json.codes ?? []).flatMap((row) => Array.isArray(row?.reasons) ? row.reasons.filter((value) => typeof value === 'string') : []);
  return new Set([...json.sourceReasons.map((row) => row.reason), ...codeReasons]);
}

// Other reason enums the public spec declares, such as a list's incomplete reason, are reasons too.
// Only schemas named for a reason count, so a status or kind enum never declares one.
// An open reason set has no enum; its schema's or `reason` property's description names each fixed value in
// backticks, such as `accessSettingsUnavailable`, and those count too.
export function specReasonEnums(spec) {
  const reasons = new Set();
  const named = (description) => {
    for (const m of String(description ?? '').matchAll(/`([a-z][a-zA-Z0-9]+)`/g)) reasons.add(m[1]);
  };
  for (const [name, schema] of Object.entries(spec?.components?.schemas ?? {})) {
    if (name.endsWith('Reason')) {
      listed(schema).forEach((value) => reasons.add(value));
      named(schema?.description);
    }
    named(schema?.properties?.reason?.description);
  }
  // A security scheme's request-signing refusal lists the `details.reason` values it answers
  // (x-request-signing.refusal.reasons, for example signatureInvalid on AUTH_REQUIRED).
  for (const scheme of Object.values(spec?.components?.securitySchemes ?? {})) {
    const declared = scheme?.['x-request-signing']?.refusal?.reasons;
    if (Array.isArray(declared)) declared.filter((value) => typeof value === 'string').forEach((value) => reasons.add(value));
  }
  return reasons;
}

function publishedPages() {
  const ignored = readFileSync(path.join(root, '.mintignore'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => l.replace(/^\//, '').replace(/\/$/, ''));
  return execFileSync('git', ['-C', root, 'ls-files', '*.mdx'], { encoding: 'utf8' }).split('\n').filter(Boolean)
    .filter((f) => !ignored.some((i) => f === i || f.startsWith(`${i}/`)))
    .filter((f) => !f.startsWith('changelog/'))
    // A tracked page moved to .archive but not yet committed is not published.
    .filter((f) => existsSync(path.join(root, f)));
}

export function main() {
  const from = path.join(process.env.TETRAFI_RFQ_API_DOCS ?? path.join(root, '..', 'tetrafi-rfq', 'docs', 'api'), 'integrator', 'error-codes.json');
  if (!existsSync(from)) { console.log(`REASON_CATALOGUE_MISSING ${from}`); return 1; }
  const spec = JSON.parse(readFileSync(path.join(path.dirname(from), 'openapi.json'), 'utf8'));
  const declared = new Set([...declaredReasons(JSON.parse(readFileSync(from, 'utf8'))), ...specReasonEnums(spec)]);
  OUTCOMES = outcomesFrom(spec);
  // A value listed in the same spec enum as a source outcome is that enum's sibling (a compared corridor's
  // `timedOut`, `notSent`), never a reason: a generated page lists such values side by side.
  const siblings = new Set();
  for (const schema of Object.values(spec?.components?.schemas ?? {})) {
    for (const node of [schema, ...Object.values(schema?.properties ?? {})]) {
      const values = listed(node);
      if (values.some((value) => OUTCOMES.has(value))) values.forEach((value) => siblings.add(value));
    }
  }
  let seen = 0;
  let undeclared = 0;
  for (const file of publishedPages()) {
    for (const { line, token } of reasonsIn(readFileSync(path.join(root, file), 'utf8'))) {
      seen += 1;
      if (!declared.has(token) && !siblings.has(token)) { undeclared += 1; console.log(`REASON_UNDECLARED ${file}:${line} ${token}`); }
    }
  }
  if (!seen) { console.log('REASON_NONE_FOUND no source reason found on any page'); return 1; }
  console.log(`reason-coverage: ${seen} reasons named, ${declared.size} declared, ${undeclared} undeclared`);
  return undeclared ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(main());
