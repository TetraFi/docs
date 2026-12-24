#!/usr/bin/env node
// Every `parent.child` field the guides name in backticks is one the API has: `child` is a property of
// something the spec calls `parent`. Catches a field written under the wrong parent, which a strict
// request then refuses as unknown. Run by hand or in CI: node scripts/field-check.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The netting and collateral pages document other APIs, and the changelog names retired fields.
// Parents whose keys the spec leaves open: an error's `details` (per code), `included` (per relation).
const OPEN = new Set(['details', 'included', 'values']);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** parent property name -> the child property names reachable directly under it. */
export function pairsOf(spec) {
  const schemas = spec.components?.schemas ?? {};
  const deref = (node) => {
    let current = node;
    for (let hops = 0; current?.$ref && hops < 20; hops += 1) current = current.$ref.slice(2).split('/').reduce((at, key) => at?.[key], spec);
    return current;
  };
  const childrenOf = (node, seen = new Set()) => {
    const schema = deref(node);
    if (!schema || typeof schema !== 'object' || seen.has(schema)) return [];
    seen.add(schema);
    const own = Object.keys(schema.properties ?? {});
    const nested = [...(schema.oneOf ?? []), ...(schema.anyOf ?? []), ...(schema.allOf ?? []), schema.items,
      typeof schema.additionalProperties === 'object' ? schema.additionalProperties : null].filter(Boolean);
    return own.concat(nested.flatMap((part) => childrenOf(part, seen)));
  };
  const pairs = new Map();
  const walk = (node, seen) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    for (const [name, child] of Object.entries(node.properties ?? {})) {
      const known = pairs.get(name) ?? new Set();
      for (const grandchild of childrenOf(child)) known.add(grandchild);
      pairs.set(name, known);
    }
    for (const value of Object.values(node)) walk(value, seen);
  };
  walk(schemas, new Set());
  walk(spec.paths ?? {}, new Set());
  walk(spec.webhooks ?? {}, new Set());
  return pairs;
}

/** Every dotted word the spec uses as a value (an event type such as `order.updated`), which is no field. */
export function dottedValuesOf(spec) {
  return new Set([...JSON.stringify(spec).matchAll(/"([a-z][A-Za-z]*(?:\.[a-z][A-Za-z]*)+)"/g)].map((match) => match[1]));
}

/** The dotted fields a page names that the spec does not have, as [line, field]. `values` are not fields. */
export function unknownFields(text, pairs, values = new Set()) {
  const found = [];
  text.split('\n').forEach((line, index) => {
    for (const [, span] of line.matchAll(/`([^`]+)`/g)) {
      const names = span.replace(/\[[^\]]*\]/g, '');
      if (!/^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$/.test(names)) continue;
      if ([...values].some((value) => names === value || names.startsWith(`${value}.`))) continue;
      const parts = names.split('.');
      for (let at = 0; at + 1 < parts.length; at += 1) {
        const children = pairs.get(parts[at]);
        if (OPEN.has(parts[at])) break;
        // A parent the spec doesn't have is something else (a file, a host, an SDK object).
        if (!children?.size || children.has(parts[at + 1])) continue;
        found.push([index + 1, span]);
        break;
      }
    }
  });
  return found;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const spec = JSON.parse(fs.readFileSync(path.join(ROOT, process.argv[2] ?? 'api-reference/openapi.json'), 'utf8'));
  const pairs = pairsOf(spec);
  const values = dottedValuesOf(spec);
  // An event the webhook page lists is a name too, published in the spec or not.
  for (const [, id] of fs.readFileSync(path.join(ROOT, 'reference/webhook-events.mdx'), 'utf8').matchAll(/<span id="([a-z][A-Za-z.]*)"/g)) values.add(id);
  const pages = [];
  const visit = (dir) => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'changelog', 'changelog.mdx', 'netting-api', 'collateral-api'].includes(entry.name) || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) visit(full); else if (entry.name.endsWith('.mdx')) pages.push(full);
  } };
  visit(ROOT);
  const failures = pages.flatMap((page) => unknownFields(fs.readFileSync(page, 'utf8'), pairs, values).map(([line, field]) => `${path.relative(ROOT, page)}:${line} \`${field}\``));
  if (failures.length) { console.error(failures.join('\n')); console.error(`field-check: ${failures.length} field(s) the API does not have`); process.exit(1); }
  console.log(`field-check: ${pages.length} pages, every dotted field is in the spec`);
}
