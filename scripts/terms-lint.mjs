#!/usr/bin/env node
// C3 Terms (docs-readability spec, part 3): one name per thing, and no internal words, in what a reader reads.
// The vocabulary is data: scripts/structure/terms.json.
//   TERM_BANNED    a banned synonym (lint: true) in prose. Prose here is every paragraph, list item, table cell,
//                  heading and component title, toggles included. Not prose: frontmatter, code (fenced, `inline`,
//                  <code>), link targets, and bold spans, which the docs use to quote app labels ("**Counterparties**").
//                  A match is allowed when one of the synonym's allow patterns matches over it in the same sentence
//                  (its context note says why), or the file is under one of its allowFiles prefixes.
//   TERM_INTERNAL  an internal word (host names, environment names, retired stages) anywhere in that prose.
// A word banned under several terms is one finding naming each term.
//
//   node scripts/terms-lint.mjs [--strict] [--details] [--pages]
import { pathToFileURL } from 'node:url';
import { protect, readJson, runCheck, sentences, units } from './lint-text.mjs';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The default pattern: the word as written, plural allowed; an all-capitals word is matched case-sensitively.
const patternOf = (banned) => {
  if (banned.pattern) return new RegExp(banned.pattern, /[a-z]/.test(banned.word) ? 'gi' : 'g');
  const body = escape(banned.word).replace(/\s+/g, '\\s+');
  return /^[A-Z0-9/]+$/.test(banned.word) ? new RegExp(`\\b${body}\\b`, 'g') : new RegExp(`\\b${body}(?:s|es)?\\b`, 'gi');
};

// One rule per distinct pattern: the terms it belongs to, its allow patterns and files.
export function compileTerms(data) {
  if (!Array.isArray(data?.terms)) throw new Error('TERMS_INVALID scripts/structure/terms.json: "terms" must be a list');
  const rules = new Map();
  for (const term of data.terms) {
    for (const banned of term.banned ?? []) {
      if (banned.lint === false) continue;
      const re = patternOf(banned);
      const key = re.source;
      const rule = rules.get(key) ?? { word: banned.word, re, terms: [], allow: [], allowFiles: [] };
      rule.terms.push(term.term);
      for (const a of banned.allow ?? []) rule.allow.push(new RegExp(a, 'gi'));
      rule.allowFiles.push(...(banned.allowFiles ?? []));
      rules.set(key, rule);
    }
  }
  const internal = (data.internal ?? []).map((w) => ({ word: w.word, re: new RegExp(w.pattern ?? `\\b${escape(w.word)}\\b`, 'gi'), why: w.why }));
  return { banned: [...rules.values()], internal };
}

// What the check reads of a sentence: code, link targets and bold spans become spaces, so offsets stay put.
export function readable(sentence) {
  const { text } = protect(sentence);
  const blank = (m) => ' '.repeat(m.length);
  return text.replace(/\u0001\d+\u0001/g, blank).replace(/\]\([^)]*\)/g, (m) => `]${blank(m.slice(1))}`)
    .replace(/\*\*[^*]+\*\*/g, blank).replace(/<[^>]+>/g, blank).replace(/\bhttps?:\/\/\S+/g, blank);
}

const covered = (patterns, text, index, length) => patterns.some((re) => [...text.matchAll(re)]
  .some((m) => m.index <= index && m.index + m[0].length >= index + length));

export function termFindings(file, text, compiled) {
  const found = [];
  for (const unit of units(text, { tables: true, toggles: true })) {
    for (const { text: sentence, line } of sentences(unit)) {
      const seen = readable(sentence);
      for (const rule of compiled.banned) {
        if (rule.allowFiles.some((prefix) => file.startsWith(prefix))) continue;
        for (const m of seen.matchAll(rule.re)) {
          if (covered(rule.allow, seen, m.index, m[0].length)) continue;
          found.push({ file, line, rule: 'TERM_BANNED', message: `"${m[0]}": say ${rule.terms.map((t) => `"${t}"`).join(' or ')} (scripts/structure/terms.json)` });
        }
      }
      for (const word of compiled.internal) {
        for (const m of seen.matchAll(word.re)) found.push({ file, line, rule: 'TERM_INTERNAL', message: `"${m[0]}": ${word.why}` });
      }
    }
  }
  return found;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCheck({
    name: 'terms-lint',
    code: 'C3',
    collect: (files, root) => {
      const compiled = compileTerms(readJson(root, 'scripts/structure/terms.json'));
      return files.flatMap(({ file, text }) => termFindings(file, text, compiled));
    },
  });
}
