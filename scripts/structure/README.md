# Docs structure data

Presentation data for the docs site, kept out of the pages so that one fact, one name and one label live in one place.
`scripts/` is never published (`.mintignore` lists `/scripts/`), so nothing here is served. Other files in this folder
belong to the reference pages (fields, endpoints) and say so in their own `about`.

| File | What it holds | Read by |
| --- | --- | --- |
| `terms.json` | One row per term: its plain meaning (20 words or fewer), the words the docs never use for it, and whether the app's label differs (`status`, `appLabel`). `internal` lists words that are never public. | `scripts/terms-lint.mjs` (C3) |
| `permissions.json` | One row per API-key scope: the one label used in the spec, the docs and the app, and the labels each surface shows today. | writers; the spec and app follow it in their repos |
| `facts.json` | 30 to 50 single-source facts: the sentence, its home, a matcher that finds sentences about it, and the allowed ways to state it. `pending-truth` rows are contested and carry no assertion yet. | `scripts/facts-lint.mjs` (C4) |
| `areas-done.json` | Paths where the four checks below fail instead of report. | all four checks |

`scripts/fact-homes.json` is a separate, older registry (C11, one home per fact, in `npm run check`); it keeps
restatements to one page, while `facts.json` keeps them true.

## Who may change it

- **Terms and permission labels** are product vocabulary: change a row only with the docs owner's agreement, in the
  same change as the pages that use the word. A label in `permissions.json` that differs from the spec or the app is a
  request to that repo, not a docs edit.
- **Facts**: a row's sentence must be checked against `api-reference/openapi.json` or the page that owns it (say where
  in `verified`). Settling a `pending-truth` row means writing `fact` and `allowed` and setting `status` to `active`, in
  the change that makes the pages agree.
- **A banned word with a legitimate other meaning** gets an `allow` pattern (matched over the word in its sentence),
  `allowFiles` (path prefixes) or `lint: false`, each with a `context` note saying why. Never widen an allow pattern to
  silence a page that uses the word wrongly: fix the page.

## The checks

`npm run lint:docs` runs all four; each prints one summary line and, in report mode, exits 0.

| Check | Script | Finds |
| --- | --- | --- |
| C2 Prose | `scripts/prose-lint.mjs` | a verbless clause after `;`, more than 2 code terms, more than 1 bracket pair, or more than 30 words in a sentence outside code, tables and toggles |
| C3 Terms | `scripts/terms-lint.mjs` | a banned synonym or an internal word in prose |
| C4 Facts | `scripts/facts-lint.mjs` | a sentence about a tracked fact, off its home, that links no home and matches no allowed form |
| C6 Headings | `scripts/heading-lint.mjs` | a bare Steps, Result or Overview H2; a task page H2 with no verb; a sidebar label used twice in one tab |

Flags: `--details` lists every finding, `--pages` counts per file, `--strict` fails on any finding. A data file the
check cannot read exits 2. The verb and sentence heuristics are in `scripts/lint-text.mjs`, with what they miss.

## Making a check strict

1. Rewrite an area (for example `trade/orders` or `trade/`) until the check reports nothing there.
2. In the same commit, add the area to `areas-done.json`: a string for all four checks, or
   `{"path": "trade/", "checks": ["C3"]}` for some.
3. From then on a finding there fails the check without `--strict`. The list only grows. When every area is listed,
   the check joins `npm run check`.
