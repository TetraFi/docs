// Test helper for the readability checks (prose, terms, facts, headings): a throwaway docs root with a docs.json,
// pages and scripts/structure data, and a runner that calls a check against it the way npm does.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// pages: { 'trade/a': { tab, title, body, sidebarTitle?, extra? } }; data: { 'terms.json': {...}, ... }
export function fixture(pages, data = {}) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-lint-')));
  const tabs = new Map();
  for (const [page, spec] of Object.entries(pages)) {
    const file = path.join(root, `${page}.mdx`);
    mkdirSync(path.dirname(file), { recursive: true });
    const meta = [`title: "${spec.title ?? page}"`, spec.sidebarTitle ? `sidebarTitle: "${spec.sidebarTitle}"` : null, spec.extra ?? null].filter(Boolean).join('\n');
    writeFileSync(file, `---\n${meta}\n---\n\n${spec.body ?? ''}\n`);
    const tab = spec.tab ?? 'Guides';
    tabs.set(tab, [...(tabs.get(tab) ?? []), page]);
  }
  writeFileSync(path.join(root, 'docs.json'), JSON.stringify({ navigation: { tabs: [...tabs].map(([tab, list]) => ({ tab, groups: [{ group: 'G', pages: list }] })) } }));
  mkdirSync(path.join(root, 'scripts', 'structure'), { recursive: true });
  for (const [name, value] of Object.entries(data)) writeFileSync(path.join(root, 'scripts', 'structure', name), typeof value === 'string' ? value : JSON.stringify(value));
  return root;
}

export function run(script, root, ...args) {
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, script), ...args], { encoding: 'utf8', env: { ...process.env, TETRAFI_DOCS_ROOT: root } });
  return { status: r.status, output: r.stdout + r.stderr };
}
