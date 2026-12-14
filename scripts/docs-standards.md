# Docs standards (user-approved 2026-12-14)

Every page, every tab. Guide page types and budgets: `guide-templates.md`. Endpoint pages: `endpoint-names.mjs`
(REFERENCE) and the generator `sync-contract.mjs`. The gates in `npm run -s check` enforce what they can; a rule a
gate cannot check is still the rule.

## 1. Structure: one taxonomy, everything grouped

- The same topic names in Concepts, How-to and the API reference: **Prices and quotes · Orders · Wallets ·
  Balances and settlement · Stay in sync** (plus Platform in Concepts, Get started's own groups).
- A sidebar section holds collapsible groups and at most one top-level page (its "Overview"). Never a lone
  endpoint or a lone guide beside groups: a group of one is fine.
- Order inside a group: overview or concept first, then the common case, then the rare case, then managing it.

## 2. Sidebar names: the thing, short, standard

- `sidebarTitle` names the thing in at most 3 words (an acronym in brackets does not count): **Market**,
  **Limit**, **Firm quote (RFQ)**, **Stop and take-profit (SL/TP)**, **Trailing stop**, **Order lists (OCO, OTO,
  bracket)**, **TWAP**, **Good till date (GTD)**. Siblings follow one pattern (all nouns, or all verbs, never mixed).
- The page `title` (its H1) carries the task: "Place a market order". The sidebar is for skimming, the H1 for reading.
- An acronym is spelled out once on its page, at first use: "time-weighted average price (TWAP)".

## 3. Templates (one per page type)

- **Endpoint:** spec summary (at most 50 words) → fact row (Needs · Retry-safe · Paged · Guide) → at most 3
  "Use it to" bullets or a 3-row table → generated panels → generated Errors list. No hand Refusals, no example
  copies, no "Fields to read" that repeat the response panel.
- **How-to:** one-sentence lead → What you need → Steps → Result → Errors you may see → Next (at most 3 links).
- **Concept:** two-sentence definition → one table or diagram → details by heading → Related how-tos.
- **Overview / intro:** one paragraph → a table of what is in the section, one line each.

## 4. Length

- A lead (the paragraph under the H1) is at most 2 sentences.
- Budgets (all prose a reader can open, code excluded): how-to 600, concept 900, recipe 900, quickstart 600,
  endpoint notes 110 visible words. A page over budget is split or cut, never exempted.
- A sentence carries one idea. Cut "note that", "please", "in order to", restated headings and throat-clearing.

## 5. No repetition

- A fact has one home: statuses on Order lifecycle, slippage and protection on Slippage, idempotency on Retry and
  recover, every field on its endpoint page, every code on its error page. Elsewhere, one line and a link.
- The endpoint page never re-states the guide; the guide never re-documents fields (no ParamField/ResponseField).

## 6. Skimmable formatting

- Bullets start with a **bold lead-in** naming the thing, then the sentence.
- Three or more comparable items are a table, not prose.
- Callouts: `<Warning>` (money or irreversible) and `<Note>` (a rule that surprises) only, at most 2 per page.
- At most 4 accordions per page, for optional depth only; nothing that can lose money is folded.

## 7. Accuracy and freshness

- What the spec can generate is generated (reference, errors, changelog, permissions, webhook events). Hand pages
  explain; they never copy spec text.
- A fact a page states must be true on the deployed API today. Retired things (the dev mainnet trade cap, the
  Pilot stage) are removed, not footnoted.

## 8. Examples

- One example trade site-wide where it fits: sell 10 USDC for USDT. Samples run as written against a test environment.
- A response example shows only the fields the reader acts on, with `"…": "…"` for the rest.

## 9. Wayfinding

- Each endpoint page links its guide (fact row); each how-to links its endpoints in its steps.
- Each how-to ends with Next (at most 3); each concept ends with the how-tos that use it.

## 10. Phone width (375 px)

- No table wider than 3 columns of prose; prefer a list. Headings fit 2 lines. Code blocks scroll, never clip text.
- Every changed page is screenshotted at 1440 and 375 on the local Mintlify dev server and judged before commit.

## 11. Spec text (what the API reference shows)

The API reference is generated from the rfq spec, so its text is written in rfq (utoipa descriptions and `///` on
DTO fields) and shown through `scripts/spec-view.mjs`.
- **Budgets** (`scripts/spec-budget.mjs`, shrink-only baseline): a header or parameter 25 words, a request body 25,
  a schema or field 30. A description says what the thing is, its unit and format, and when it is absent; then one
  link to the page that owns the rules.
- **One home:** a refusal and its condition live in the error catalogue row (the page lists every code it can
  answer); a behaviour rule lives in its guide or `reference/conventions`. Field text never lists error codes.
- **Choices are named:** a `kind`-tagged union is split per kind (each kind's schema description is its pitch: what
  it does and when to use it), and the view names every option; no "Option N".
- **The view adapts, never rewrites:** `spec-view.mjs` changes only how the spec is drawn (prose, null, open sets,
  option names, the auth shown); every rule there is pinned by `spec-view.test.mjs`.
