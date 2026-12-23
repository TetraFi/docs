#!/usr/bin/env node
// Leak gate: this repository is public, so every push publishes everything it carries. Two scans:
//   1. the tree a push would publish (tracked plus untracked-not-ignored files): every rule;
//   2. every blob added or changed in the commits the push would carry (<base>..HEAD, base
//      default origin/main): the hard rules (ids, hosts, credentials). A leak committed and then
//      removed is still published by the push, so history counts.
//
//   node scripts/leak-gate.mjs [--json <report.json>] [--root <dir>] [--base <ref>] [--head <ref>] [--no-history]
//
// The pre-push hook (.githooks/pre-push) runs it with the remote's ref as base.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { allowedInternalNames, defaultPublicSpec, rulesFor, scanText } from './leak-rules.mjs';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args[i + 1];
};
const root = path.resolve(flag('--root') ?? path.join(import.meta.dirname, '..'));
const jsonOut = flag('--json');
const publicSpec = defaultPublicSpec(root);
const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const list = (...a) => git(...a).split('\0').filter(Boolean);

// The rule files describe what to look for; binary assets carry no text worth scanning.
const SKIP = [/^scripts\/leak-(?:gate|rules)\.mjs$/, /^scripts\/.*\.test\.mjs$/, /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|mp4|webm)$/i, /^package-lock\.json$/];
const skipped = (file) => SKIP.some((re) => re.test(file));
// A hit in an unpushed commit that a later commit already fixed, which history cannot drop without a force push.
// Each exemption names one commit, file and match, and says why it is harmless; the current tree is still scanned.
const HISTORY_EXEMPT = [
  // scripts/ is never served (.mintignore) and the fix is 8e3d0b8; the word names a test setup, not a secret.
  { commit: '25b50455c3a36404513ef08948a0f8a71575790b', file: 'scripts/docs-standards.md', match: 'devbox' },
];

const allowed = allowedInternalNames(publicSpec);
const rules = rulesFor(root, allowed);
const hardRules = rules.filter((r) => r.severity === 'hard');
const hits = [];
// Pages are .mdx. Mintlify serves any other .md by URL, in navigation or not, so a working note in the
// tree is published; only the names it never serves, and folders it ignores, may hold one.
const MARKDOWN_ALLOWED = new Set(['README.md', 'LICENSE.md', 'CHANGELOG.md', 'CONTRIBUTING.md']);
const MARKDOWN_UNSERVED = /^(?:\.github|\.claude|\.agents|\.archive|node_modules|scripts|samples)\//;
const strayMarkdown = (file) => /\.md$/i.test(file) && !MARKDOWN_UNSERVED.test(file) && !MARKDOWN_ALLOWED.has(file);
const stray = { rule: 'stray-markdown', line: 0, match: 'a .md file is served by URL; make it a page (.mdx) or move it out' };

const files = [...new Set([...list('ls-files', '-z'), ...list('ls-files', '-z', '--others', '--exclude-standard')])]
  .filter((f) => !skipped(f) && existsSync(path.join(root, f)));
for (const file of files) {
  if (strayMarkdown(file)) hits.push({ scope: 'tree', file, ...stray });
  for (const h of scanText(readFileSync(path.join(root, file), 'utf8'), rules)) hits.push({ scope: 'tree', file, ...h });
}

let history = null;
if (!args.includes('--no-history')) {
  // The full name: a tag called origin/main would win over the branch and could empty the range.
  const base = flag('--base') ?? 'refs/remotes/origin/main';
  // A base that cannot be resolved is a gate that cannot say what the push carries: refuse.
  git('rev-parse', '--verify', `${base}^{commit}`);
  const head = flag('--head') ?? 'HEAD';
  git('rev-parse', '--verify', `${head}^{commit}`);
  const commits = git('rev-list', `${base}..${head}`).split('\n').filter(Boolean);
  history = { base, head, commits: commits.length, blobs: 0 };
  for (const commit of commits) {
    const changed = list('diff-tree', '-r', '-z', '--no-commit-id', '--name-only', '--diff-filter=AM', '--root', commit);
    for (const file of changed.filter((f) => !skipped(f))) {
      if (strayMarkdown(file)) hits.push({ scope: 'history', commit: commit.slice(0, 7), file, ...stray });
      const text = git('show', `${commit}:${file}`);
      history.blobs += 1;
      for (const h of scanText(text, hardRules)) {
        if (HISTORY_EXEMPT.some((x) => commit === x.commit && file === x.file && h.match === x.match)) continue;
        hits.push({ scope: 'history', commit: commit.slice(0, 7), file, ...h });
      }
    }
  }
}

const report = { root, publicSpec: existsSync(publicSpec) ? publicSpec : null, allowedInternalNames: [...allowed], filesScanned: files.length, history, hits };
if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`);
for (const h of hits) console.log(`LEAK ${h.rule} ${h.scope === 'history' ? `${h.commit}:` : ''}${h.file}:${h.line} ${h.match}`);
console.log(`leak-gate: ${files.length} files${history ? `, ${history.commits} commits / ${history.blobs} blobs since ${history.base}` : ''}, ${hits.length} hits`);
process.exit(hits.length ? 1 : 0);
