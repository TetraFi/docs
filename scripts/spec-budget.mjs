// Spec text budgets (docs-standards §11): what the API reference shows for each header, body and field before a
// reader opens anything.
//
//   parameter or header description   25 words
//   request body description          25 words
//   schema or field description       30 words
//
// The budget counts the visible lead (director ruling, 2026-12-14): the view folds a long description into its lead
// and a titled <details> toggle (spec-view.mjs layerDescription), and only the text outside that toggle counts. The
// whole text may be as long as its meaning needs: nothing is deleted to fit. A description whose visible lead is
// over budget (one long sentence, or text the fold leaves open) still fails: its first sentence is what to shorten. Descriptions over budget when this gate began
// are in spec-budget-baseline.json at their word count then; each may only shrink, and leaves the baseline
// (npm run spec-budget -- --update, which only ever removes or lowers entries) once it fits. A new or grown
// description over its budget fails the gate.
//
// Usage: node scripts/spec-budget.mjs [--update] [--list <tag>]

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { layerDescription } from './spec-view.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(root, 'scripts', 'spec-budget-baseline.json');
export const BUDGETS = { parameter: 25, body: 25, schema: 30 };
// The words a reader sees: the description folded as the view folds it (a description already folded stays as it
// is), with the toggle's body and title left out.
export const visibleLead = (text) => String(layerDescription(text)).replace(/\s*<details>[\s\S]*?<\/details>/g, '');
const words = (text) => (visibleLead(text).match(/\S+/g) ?? []).length;

export function overBudget(spec) {
  const found = [];
  const visit = (node, pointer, kind) => {
    if (Array.isArray(node)) { node.forEach((item, i) => visit(item, `${pointer}/${i}`, kind)); return; }
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'description' && typeof value === 'string') {
        const count = words(value);
        if (count > BUDGETS[kind]) found.push({ pointer: `${pointer}/description`, kind, words: count, budget: BUDGETS[kind], text: value });
      } else if (key !== 'example' && key !== 'examples') {
        visit(value, `${pointer}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`, kind);
      }
    }
  };
  for (const [route, item] of Object.entries(spec.paths ?? {})) {
    for (const [method, op] of Object.entries(item ?? {})) {
      if (!op || typeof op !== 'object') continue;
      const at = `#/paths/${route.replace(/~/g, '~0').replace(/\//g, '~1')}/${method}`;
      (op.parameters ?? []).forEach((p, i) => visit(p, `${at}/parameters/${i}`, 'parameter'));
      if (op.requestBody?.description && words(op.requestBody.description) > BUDGETS.body) {
        found.push({ pointer: `${at}/requestBody/description`, kind: 'body', words: words(op.requestBody.description), budget: BUDGETS.body, text: op.requestBody.description, tag: op.tags?.[0] });
      }
    }
  }
  for (const [name, schema] of Object.entries(spec.components?.schemas ?? {})) visit(schema, `#/components/schemas/${name}`, 'schema');
  for (const [name, p] of Object.entries(spec.components?.parameters ?? {})) visit(p, `#/components/parameters/${name}`, 'parameter');
  return found;
}

export function checkBudget(found, baseline) {
  const problems = [];
  for (const f of found) {
    const allowed = baseline[f.pointer];
    if (allowed === undefined) problems.push(`SPEC_TEXT_OVER_BUDGET ${f.pointer} ${f.words} words, ${f.kind} budget ${f.budget}`);
    else if (f.words > allowed) problems.push(`SPEC_TEXT_GREW ${f.pointer} ${f.words} words, baseline ${allowed}`);
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const spec = JSON.parse(readFileSync(path.join(root, 'api-reference', 'openapi.json'), 'utf8'));
  const found = overBudget(spec);
  const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : null;
  if (process.argv.includes('--update')) {
    const next = {};
    for (const f of found) {
      if (baseline === null) next[f.pointer] = f.words;
      else if (baseline[f.pointer] !== undefined) next[f.pointer] = Math.min(baseline[f.pointer], f.words);
    }
    writeFileSync(BASELINE, `${JSON.stringify(Object.fromEntries(Object.entries(next).sort()), null, 1)}\n`);
    console.log(`spec-budget: baseline ${Object.keys(next).length} descriptions (was ${baseline ? Object.keys(baseline).length : 'none'})`);
    process.exit(0);
  }
  const problems = checkBudget(found, baseline ?? {});
  for (const p of problems) console.log(p);
  console.log(`spec-budget: ${found.length} descriptions over budget (${Object.keys(baseline ?? {}).length} baselined), ${problems.length} problems`);
  process.exit(problems.length ? 1 : 0);
}
