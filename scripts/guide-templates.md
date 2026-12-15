# Guide page templates

The Guides tab is one tree by topic (2026-12-14): **Get started**, **Trade** (closed groups, each opening with its
hub), **Recipes**. Every page reads concept first, then task: what it is, when to choose it and the rules it
owns, then the steps. Every page is one of these types, and `scripts/page-shape.mjs` holds each to its budget of
prose words (everything a reader can open, accordion bodies included; code blocks excluded), its section limit
and its lead (at most 2 sentences, 50 words):

| Type | Budget | One page is |
| --- | --- | --- |
| quickstart | 600 | one runnable path: key, price, quote, order, status |
| how-to | 600 | one task, start to finish |
| concept | 900 | one idea, explained once; every other page links to it (a hub is a concept: `HUBS`) |
| recipe | 900 | one end-to-end scenario that strings several tasks together |

Worked examples: `trade/market-orders.mdx` (how-to) and `trade/order-status.mdx` (concept).

## Rules for every guide

- **Say it once.** A fact has one owner page. Statuses live on the order lifecycle page, quote firmness on the
  quotes concept, every field on its API reference endpoint page. Elsewhere, link to the owner.
- **Never re-document the API.** No `<ParamField>` or `<ResponseField>` (the gate refuses them). Name the two or
  three fields the task needs in a sentence or a short table, then link the endpoint page:
  `[POST /api/v1/orders](/api-reference/orders/place-order)`. The endpoint pages are listed in
  `scripts/endpoint-names.mjs` (REFERENCE) and live under `api-reference/<resource>/<page>`.
- **Nothing important is folded.** Accordions are for optional depth only (a full example response, an edge
  case most readers skip), at most 4 per page. A rule, a warning or anything that can lose money is never in
  an accordion: use `<Warning>` (money or data at risk, "never do X"), `<Note>` (a rule that surprises people)
  or `<Tip>` (a shortcut). Use bold lead-ins and short tables for scanning.
- **API first.** A page with both audiences puts `<View title="With the API" icon="code">` FIRST and
  `<View title="In the app" icon="browser">` second; the API view is the default. Text both audiences need
  (the opening line, warnings, Next) sits outside the views. A page with nothing app-specific has no views.
- **Errors.** List the 3 to 6 refusals a reader of this task actually meets under `## Errors you may see`
  (a table: `` `409 CODE` `` | what it means and what to do), then link
  [Error codes](/reference/error-codes) for the rest. The full list of every code is the reference's job.
- **Voice.** Plain English, short sentences, second person, sentence-case headings. No ticket ids or internal
  service names (the leak gate refuses them).
- **Code** comes from `samples/` through `scripts/sync-samples.mjs` (read its header before editing a synced
  block). Keep one runnable sample per step; more variants go in a `<CodeGroup>` or one optional accordion.
- **Links.** When you move or merge a page, add a `redirects` entry in `docs.json` for its old path, and update
  every link to it. `npm run broken-links` and `node scripts/anchor-check.mjs` must pass.

## How-to template

```mdx
---
title: "Place a market order"            # a verb phrase: the task
description: "One sentence: what you will have done."
keywords: ["…"]
---

import Sample from '/snippets/samples/<sample>.mdx';

One or two sentences: what this does and when to choose it instead of a sibling (link the sibling).

- **The rules this page owns,** as bold lead-ins or one short table. A rule another page owns is one line and a
  link to it (`scripts/fact-homes.json` lists the owners).

**Needs:** Submit orders ([permissions](/authentication#choose-key-permissions)), a connected venue account with funds ([Set up](/before-you-trade)).

<View title="With the API" icon="code">

## Steps                                  # or one ## heading per step when steps need anchors

<Steps>
  <Step title="Get a quote">
    One sentence and the call, linked to its endpoint page. <Sample />
  </Step>
  <Step title="…">…</Step>
</Steps>

## Result

What the answer looks like and how to tell it worked (a short JSON or a sentence), and where to follow it.

## Errors you may see

| Code | What it means and what to do |
| --- | --- |
| `409 QUOTE_ALREADY_ORDERED` | … |

Every other code: [Error codes](/reference/error-codes).

</View>

<View title="In the app" icon="browser">

## Steps

<Steps>…</Steps>

</View>

## Next

<CardGroup cols={2}>
  <Card title="…" icon="…" href="/…">One line.</Card>
</CardGroup>
```

Variants of the task (another bound, another routing) are short `##` sections after Result, each with its own
sample; a variant that needs more than a screen is its own how-to.

## Concept template

```mdx
---
title: "Order lifecycle"                  # a noun phrase: the idea
description: "One sentence: what you will understand."
keywords: ["…"]
---

Two or three sentences: the idea in plain words, and the one rule a reader must not miss.

<Warning>The money-at-risk rule, if there is one.</Warning>

## <The model>                            # a diagram (mermaid) or a table that shows the whole idea

## <Each part, one short section each>

Plain explanation; a short table where readers compare. Link the how-to pages that act on it and the
reference pages that hold the fields.

## Related

<CardGroup cols={2}>…</CardGroup>
```

A concept page has no step lists and usually no views: an idea is the same in the app and over the API. When
the app shows it differently (labels, screens), add one short table or a `<Note>` that maps the app's words.
