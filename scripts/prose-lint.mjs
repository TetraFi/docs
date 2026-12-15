#!/usr/bin/env node
// C2 Prose (docs-readability spec, part 3): every sentence a reader sees outside code, tables, frontmatter and
// toggles reads as a full sentence of one idea. Per sentence:
//   PROSE_VERBLESS_CLAUSE  a clause after ";" has no verb. Heuristic (no tagger in this repo): the clause holds no
//                          form of a verb in lint-text.mjs VERBS before its first colon (a colon opens a list or an
//                          example, which may be verbless). A gapped clause's opening word and comma are not read
//                          ("; ordering, a funded account": the verb was dropped, "ordering" is its subject). Words that are also nouns count as verbs ("; a
//                          failed read `503`" passes), so it under-reports; it never parses grammar.
//   PROSE_CODE_DENSE       more than 2 code spans: make it a table or a list.
//   PROSE_BRACKETS         more than 1 bracket pair: one bracket per sentence, links at the end.
//   PROSE_LONG             more than 30 words (a code span is one word, a link its label).
// Headings and component titles are names, not sentences, and are not read.
//
//   node scripts/prose-lint.mjs [--strict] [--details] [--pages]
import { pathToFileURL } from 'node:url';
import { bracketPairs, codeSpans, hasVerb, protect, runCheck, sentences, units, wordCount } from './lint-text.mjs';

export const LIMITS = { words: 30, code: 2, brackets: 1 };
const GAPPED = /^[A-Za-z][\w-]*,\s/;

// The clauses after each ";" that have no verb, as written.
export function verblessClauses(sentence) {
  const { text, code } = protect(sentence);
  // A ";" inside a link label or a bracket is a list separator inside a name, not a clause break.
  const clauses = text.replace(/\([^()]*\)/g, (m) => m.replace(/;/g, ',')).split(';').slice(1);
  return clauses.map((clause) => clause.trim()).filter(Boolean)
    .filter((clause) => /[A-Za-z\u0001]/.test(clause) && !hasVerb(clause.replace(GAPPED, '').split(':')[0]))
    .map((clause) => clause.replace(/\u0001(\d+)\u0001/g, (_, i) => code[Number(i)]));
}

export function proseFindings(file, text) {
  const found = [];
  for (const unit of units(text, { tables: false, toggles: false })) {
    if (unit.kind === 'heading' || unit.kind === 'title') continue;
    for (const { text: sentence, line } of sentences(unit)) {
      const short = sentence.length > 90 ? `${sentence.slice(0, 87)}…` : sentence;
      for (const clause of verblessClauses(sentence)) found.push({ file, line, rule: 'PROSE_VERBLESS_CLAUSE', message: `"; ${clause.slice(0, 60)}" has no verb: make it a sentence` });
      const spans = codeSpans(sentence);
      if (spans > LIMITS.code) found.push({ file, line, rule: 'PROSE_CODE_DENSE', message: `${spans} code terms: "${short}"` });
      const pairs = bracketPairs(sentence);
      if (pairs > LIMITS.brackets) found.push({ file, line, rule: 'PROSE_BRACKETS', message: `${pairs} brackets: "${short}"` });
      const words = wordCount(sentence);
      if (words > LIMITS.words) found.push({ file, line, rule: 'PROSE_LONG', message: `${words} words: "${short}"` });
    }
  }
  return found;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCheck({ name: 'prose-lint', code: 'C2', collect: (files) => files.flatMap(({ file, text }) => proseFindings(file, text)) });
}
