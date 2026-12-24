#!/usr/bin/env node
// Every in-site link with a #fragment must land on a heading or an explicit anchor of its target page.
// `mint broken-links` checks pages only, so a renamed heading silently breaks deep links.
// An explicit anchor (`<span id="old-name" />`, `<a id="old-name">`) keeps an old link alive after its
// heading is renamed; it is a real target in the rendered page, so it counts like a heading.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const slug = (heading) =>
  heading
    .replace(/`/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .toLowerCase()
    // Mintlify curls an apostrophe inside a word first ("key's" renders id "key’s"), so it stays.
    .replace(/(\w)'(\w)/g, '$1’$2')
    // Mintlify drops ASCII punctuation but keeps other characters (a curly apostrophe stays).
    .replace(/[!-,./:-@[-^`{-~]/g, '')
    .trim()
    .replace(/\s+/g, '-');

// An `<Update label="2026-12-24">` is a target by its label.
const UPDATE = /^<Update\s+label=["']([^"']+)["']/gm;
const EXPLICIT = /<(?:span|a)\s+(?:[^>]*\s)?id=["']([^"']+)["']/g;

// The link targets one page offers: its headings' slugs and its explicit span/a ids. Code blocks are
// not rendered as headings or anchors, so they are skipped.
export function anchorsIn(text) {
  const body = text.replace(/```[\s\S]*?```/g, '');
  return new Set([
    ...[...body.matchAll(/^#{1,6}\s+(.+?)\s*$/gm)].map((m) => slug(m[1])),
    ...[...body.matchAll(EXPLICIT)].map((m) => m[1]),
    ...[...body.matchAll(UPDATE)].map((m) => slug(m[1])),
  ]);
}

const LINK = /(?:\]\(|href=["'])(\/[a-z0-9/_-]*)?#([a-z0-9_’-]+)[)"']/g;

// Broken links in `files`, each read through `read(file)`; `read` returns null for a missing page,
// which `mint broken-links` reports, not this check.
export function brokenAnchors(files, read) {
  const anchorsOf = new Map();
  const anchors = (page) => {
    if (!anchorsOf.has(page)) {
      const text = read(`${page}.mdx`);
      anchorsOf.set(page, text === null ? null : anchorsIn(text));
    }
    return anchorsOf.get(page);
  };
  const broken = [];
  for (const file of files) {
    const self = file.replace(/\.mdx$/, '');
    for (const [, page, anchor] of read(file).matchAll(LINK)) {
      const target = page ? page.slice(1) : self;
      const set = anchors(target);
      if (set && !set.has(anchor)) broken.push(`${file}: /${target}#${anchor}`);
    }
  }
  return broken;
}

function main() {
  const files = execFileSync('git', ['ls-files', '*.mdx'], { encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && !f.startsWith('.archive/') && !f.startsWith('snippets/') && existsSync(f));
  const broken = brokenAnchors(files, (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null));
  if (broken.length) {
    console.error(`anchor-check: ${broken.length} link(s) point at a heading that does not exist:\n  ${broken.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`anchor-check: ${files.length} pages, every #anchor resolves`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
