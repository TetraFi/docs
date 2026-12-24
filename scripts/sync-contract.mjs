#!/usr/bin/env node
// The public contract pages come from the RFQ repository's committed contract files, never from a hand copy:
//   - tetrafi-rfq/docs/api/COMPATIBILITY.md         → compatibility.mdx
//   - tetrafi-rfq/docs/api/integrator/openapi.json  → api-reference/openapi.json (when it exists), reference/permissions.mdx,
//     reference/endpoints.mdx and the API reference tab's endpoint groups in docs.json
//   - tetrafi-rfq/docs/api/integrator/error-codes.json → reference/error-codes.mdx (overview), reference/errors/<area>.mdx,
//     reference/source-reasons.mdx, reference/read-values.mdx and error-anchor.js (old #<CODE> links)
//   - tetrafi-rfq/docs/api/openapi.json, its x-tetrafi-webhook-event-catalogue → reference/webhook-events.mdx
//   - tetrafi-contracts/deployments/mainnet.json  → snippets/generated/networks.mdx (execution/venues.mdx)
// TETRAFI_RFQ_API_DOCS overrides the source directory; TETRAFI_REGISTRY_FILE the registry file.
//
//   node scripts/sync-contract.mjs           write
//   node scripts/sync-contract.mjs --check   exit 1 on drift (CONTRACT_DRIFT <file>)
//   add --only <output file> (repeatable) to write or check just that file, e.g. --only reference/error-codes.mdx
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { changelogPage, leftOutReport, publishedReference, readerEntries } from './changelog-page.mjs';
import { checkEndpointNames, checkSplit, endpointGuide, endpointName, endpointSplit, referenceNav, splitSlug } from './endpoint-names.mjs';
import { allowedInternalNames, rulesFor, scanText } from './leak-rules.mjs';
import { listedValues } from './open-enum.mjs';
import { blockAbove, checkStructure, generatedPage, likelyErrorsTable, nextLines, objectPage, prunedSpec, retryCell, shapePage } from './reference-pages.mjs';
import { specView, unfold } from './spec-view.mjs';
import { ENDPOINTS, EXAMPLE_CHECKS, GENERATED_PAGES, MEMBER_ONLY_HEADERS, OBJECTS, PAGE_EXAMPLES, PARAMETER_ORDER, RANKS, SHAPES } from './structure/index.mjs';

const root = path.resolve(import.meta.dirname, '..');
const source = process.env.TETRAFI_RFQ_API_DOCS ?? path.join(root, '..', 'tetrafi-rfq', 'docs', 'api');
const check = process.argv.includes('--check');

// Contract sources are read from tetrafi-rfq's committed HEAD, never its working tree: a peer's
// uncommitted edit there must not reach the public site. With TETRAFI_RFQ_API_DOCS set (tests,
// scratch copies), the files are read as they are. A file HEAD does not have reads as unpublished;
// any other failed read throws rather than passing for an empty contract.
const rfqRoot = path.join(root, '..', 'tetrafi-rfq');
const fromHead = !process.env.TETRAFI_RFQ_API_DOCS && existsSync(path.join(rfqRoot, '.git'));
function repoText(relative, scratchFile) {
  if (!fromHead) return existsSync(scratchFile) ? readFileSync(scratchFile, 'utf8') : null;
  try {
    return execFileSync('git', ['-C', rfqRoot, 'show', `HEAD:${relative}`],
      { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if (/does not exist in|exists on disk, but not in/.test(String(error.stderr ?? ''))) return null;
    throw new Error(`CONTRACT_SOURCE_UNREADABLE ${relative} at tetrafi-rfq HEAD`);
  }
}
function sourceText(relative) {
  return repoText(`docs/api/${relative}`, path.join(source, relative));
}

// The routes an app's own key may call, by app type, from the table the API enforces. Only its `allow`
// rows are read: the refusals carry internal notes. Where that table lives is an internal path, so it is
// named in the private repository beside the leak terms; a scratch source keeps the table beside the spec.
function appRoutes() {
  let relative = null;
  if (fromHead) {
    relative = JSON.parse(readFileSync(path.join(root, '..', 'tetrafi-docs', 'public-site', 'contract-sources.json'), 'utf8')).appRoutes;
    if (!relative) throw new Error('APP_ROUTES_SOURCE_UNNAMED contract-sources.json has no appRoutes');
  }
  const text = repoText(relative, path.join(source, 'integrator/integration-routes.json'));
  if (text === null) {
    if (fromHead) throw new Error(`APP_ROUTES_MISSING ${relative} at tetrafi-rfq HEAD`);
    return null;
  }
  const { allow } = JSON.parse(text);
  for (const row of Array.isArray(allow) ? allow : [{}]) {
    if (!row.method || !row.template || !row.types?.length || row.types.some((type) => !['customers', 'members'].includes(type)) ||
        (row.cell !== null && !(row.cell?.resource && ['read', 'write'].includes(row.cell.level)))) {
      throw new Error(`APP_ROUTES_INVALID ${row.method} ${row.template}`);
    }
  }
  return allow;
}

// Every generated page carries the same frontmatter a hand-written guide does: its title, a one-sentence
// search description and the search keywords a reader types for it.
export function frontmatter({ title, sidebarTitle, description, keywords }) {
  if (!title || !description || !keywords?.length) throw new Error(`GENERATED_FRONTMATTER_INCOMPLETE ${title ?? '(untitled)'}`);
  return ['---', `title: "${title}"`, ...(sidebarTitle ? [`sidebarTitle: "${sidebarTitle}"`] : []), `description: "${description}"`, `keywords: ${JSON.stringify(keywords).replace(/","/g, '", "')}`, '---'];
}

// A page path from a title: lower case, words joined by hyphens, apostrophes dropped. Declared here so
// every generator (the error pages run first) can name its pages the same way.
function pageSlug(text) {
  return text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function compatibilityPage() {
  const from = path.join(source, 'COMPATIBILITY.md');
  const text = sourceText('COMPATIBILITY.md');
  if (text === null) throw new Error(`missing contract source ${from}`);
  const lines = text.split('\n');
  if (!lines[0].startsWith('# ')) throw new Error(`${from}: expected a level-1 heading on line 1`);
  const body = lines.slice(1).join('\n').replace(/^\n+/, '')
    // Links that point inside the RFQ repository become site links.
    // The reference section exists only once the integrator spec is published.
    .replace(/\[`?integrator\/openapi\.json`?\]\(integrator\/openapi\.json\)/g, reference.spec ? '[API reference](/reference/introduction)' : '[API overview](/overview)')
    .replace(/\]\(CHANGELOG\.md\)/g, '](/changelog)');
  const unmapped = body.match(/\]\((?!https?:|\/|#)[^)]+\)/g);
  if (unmapped) throw new Error(`${from}: relative links with no site page: ${unmapped.join(', ')}`);
  return [
    ...frontmatter({
      title: 'Compatibility policy',
      description: 'How the API changes in place, what never changes without a changelog entry, and how your client stays compatible.',
      keywords: ['breaking changes', 'changelog', 'stability', 'backwards compatibility'],
    }),
    '',
    '{/* Generated by scripts/sync-contract.mjs from tetrafi-rfq docs/api/COMPATIBILITY.md. Edit the source, then run npm run sync. */}',
    '',
    foldSections(body).trimEnd(),
    '',
  ].join('\n');
}

// The policy's rules table (in its intro) stays open; every section keeps its heading (so its anchor
// and the table of contents survive) and its first paragraph, and folds the rest into one accordion.
const COMPATIBILITY_OPEN = new Set();

export function foldSections(body, open = COMPATIBILITY_OPEN) {
  const [intro, ...sections] = body.split(/^(?=## )/m);
  return [intro, ...sections.map((section) => {
    const [heading, ...rest] = section.split('\n');
    const title = heading.slice(3).trim();
    const blocks = markdownBlocks(rest.join('\n'));
    if (open.has(title) || blocks.length < 2) return section;
    const [lead, ...detail] = blocks;
    const words = detail.join(' ').split(/\s+/).filter(Boolean).length;
    if (words < 40) return section;
    return [heading, '', lead, '', `<Accordion title="More on ${title.charAt(0).toLowerCase()}${title.slice(1)}">`, '',
      detail.join('\n\n'), '', '</Accordion>', '', ''].join('\n');
  })].join('');
}

// Blank-line separated blocks, never splitting inside a fenced code block.
function markdownBlocks(text) {
  const blocks = [];
  let current = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    if (!fenced && line.trim() === '') {
      if (current.length) blocks.push(current.join('\n'));
      current = [];
    } else current.push(line);
  }
  if (current.length) blocks.push(current.join('\n'));
  return blocks;
}

// An unchanged file is left alone: the preview recompiles every file whose mtime moves, and a sync that rewrote all
// its outputs froze it for minutes.
function writeIfChanged(file, content) {
  const target = path.join(root, file);
  if (existsSync(target) && readFileSync(target, 'utf8') === content) return;
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

// The reference's presentation data (scripts/structure/): ranks and object pages for the view, shapes, header
// audience and parameter order for the pages that have endpoint facts, and the examples those pages show.
const STRUCTURE = { ranks: RANKS, objects: OBJECTS, shapes: SHAPES, parameterOrder: PARAMETER_ORDER, memberOnlyHeaders: MEMBER_ONLY_HEADERS };

// The reference is published only when the spec passes the same leak rules as every page; until
// then it is withheld (never partly scrubbed here: the generator owns its text).
function referenceSpec() {
  const from = path.join(source, 'integrator', 'openapi.json');
  const raw = sourceText('integrator/openapi.json');
  if (raw === null) return { spec: null, withheld: 'not published yet' };
  // Leak rules read the spec as rfq wrote it; the page shows its view (spec-view.mjs: prose, null, open sets, choices,
  // auth, field order, layers, answers). A fixture spec (tests) is shown without the reference's structure data.
  const text = `${JSON.stringify(specView(JSON.parse(raw), referenceNav() ? STRUCTURE : {}), null, 2)}\n`;
  const hits = scanText(text, rulesFor(root, allowedInternalNames(from)));
  if (hits.length) return { spec: null, withheld: `${hits.length} leak hits (${[...new Set(hits.map((h) => h.match))].slice(0, 5).join(', ')}, …)` };
  const hazards = mdxHazards(JSON.parse(raw));
  if (hazards.length) throw new Error(`SPEC_DESCRIPTION_MDX_HAZARD ${hazards.length} descriptions hold {, } or < outside backticks, which Mintlify drops as MDX; the API must backtick them or use a [link](url):\n${hazards.slice(0, 10).join('\n')}`);
  return { spec: text, withheld: null };
}

// Mintlify renders every OpenAPI description as MDX: a bare {orderId} is an empty expression and a
// bare <https://…> or <placeholder> an unknown tag, so the text silently disappears on the page.
function mdxHazards(spec) {
  const found = [];
  const walk = (node, at) => {
    if (Array.isArray(node)) { node.forEach((item, i) => walk(item, `${at}/${i}`)); return; }
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'description' && typeof value === 'string') {
        const bare = value.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
        const match = bare.match(/.{0,30}[{}<].{0,30}/);
        if (match) found.push(`  ${at} ${JSON.stringify(match[0])}`);
      } else walk(value, `${at}/${key}`);
    }
  };
  walk(spec, '#');
  return found;
}
const reference = referenceSpec();

// The codes a client meets in a first integration, in the order it meets them, each with the one
// line it acts on. Chosen from the hand guides' refusal tables (Errors and refusals, the Quickstart,
// Place an order) and the endpoint refusal tables; every line restates that guide's own advice.
const FIRST_CODES = [
  ['AUTH_REQUIRED', 'Not authenticated. Act on `details.reason`: send a valid key, or fix the signature it names ([Authentication](/authentication)).'],
  ['WORKSPACE_REQUIRED', 'A session, or a key bound to no workspace, sent no `X-Workspace-Id`. Send it.'],
  ['INSUFFICIENT_SCOPE', 'Use a key that holds `details.requiredScope` ([Permissions](/authentication#permissions)).'],
  ['INSUFFICIENT_PERMISSION', 'The key\'s owner no longer holds the permission `details.permission` names. Ask a workspace admin.'],
  ['IP_NOT_ALLOWED', 'Call from an address on the key\'s IP allowlist, or update the allowlist.'],
  ['STEP_UP_REQUIRED', 'Signed-in members only; API keys never get it. Complete the step-up `details.stepUpSubject` names, then retry with its proof in the `X-Step-Up-Proof` header.'],
  ['INVALID_REQUEST', 'Correct the request as `message` and `details` say, then send it again.'],
  ['RATE_LIMITED', 'Wait `Retry-After` seconds, then retry ([Rate limits](/reference/rate-limits)).'],
  ['QUOTE_NOT_FOUND', 'No quote with this id is available to you. Check the id, or request a new quote.'],
  ['QUOTE_EXPIRED', 'Past `expiresAt` or `orderableUntil`; `next` is `requote`: [requote it](/search/requote#refresh-an-expired-quote).'],
  ['QUOTE_NOT_HELD', 'The quote is no longer held, so nothing was sent: [requote it](/search/requote).'],
  ['PROTECTION_REQUIRED', 'A market order needs exactly one of `slippageBps`, `minReceive` or `maxPay`; `details.field` names what to send ([Market orders](/trade/market-orders)).'],
  ['INSUFFICIENT_BALANCE', 'Add funds or lower the amount, then place the order again.'],
  ['IDEMPOTENCY_KEY_REQUIRED', 'Send an `Idempotency-Key` header with every `POST /api/v1/orders`.'],
  ['IDEMPOTENCY_CONFLICT', 'The key was used for a different body. Fix your code, then [recover by quote](/trade/orders#recover-an-order-by-its-quote).'],
  ['IDEMPOTENCY_OUTCOME_UNKNOWN', 'The first request may or may not have taken effect. Stop sending this key and read the resource back (`details.readTarget`).'],
  ['ORDER_IN_PROGRESS', 'An order with this key is still being placed. Wait `Retry-After`, then read the order.'],
  ['QUOTE_ALREADY_ORDERED', 'Another order already used this quote. It is not a failure: [recover it by its quote](/trade/orders#recover-an-order-by-its-quote).'],
  ['ORDER_NOT_FOUND', 'Check the order id and the workspace.'],
  ['SERVICE_UNAVAILABLE', 'It may not have completed. Retry a read with backoff; read a write back first ([Retries and recovery](/trade/orders#retries-and-recovery)).'],
];
const FIRST_CODE_TODO = new Map(FIRST_CODES);

// Escapes contract text for a Markdown table cell or an MDX line; never alters its wording.
const cell = (value) => String(value).replace(/&/g, '&amp;').replace(/\|/g, '&#124;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\{/g, '&#123;').replace(/\}/g, '&#125;').replace(/\r?\n/g, '<br />');

// The error body's fields, from the spec's ApiError and ApiErrorDetails schemas: the one home of what each field
// means, so a guide links here instead of keeping its own table. A field the page names that the spec lost, or left
// undescribed, refuses the page: the API owns the wording.
const ERROR_BODY_FIELDS = ['error', 'message', 'retryable', 'docUrl', 'requestId', 'timestamp', 'next', 'details'];
const ERROR_DETAIL_KEYS = ['field', 'value', 'reason', 'retryAfter', 'remediation', 'legId', 'stepId', 'venueId'];
export function errorBodyLines(spec) {
  const schemas = spec?.components?.schemas ?? {};
  // A description sits on the property, or on the branch of its allOf/oneOf that carries one; the first paragraph is
  // the meaning (a later one lists tokens), and the spec's hard line breaks are not sentences.
  const describe = (schema, name) => {
    const property = schema?.properties?.[name];
    const text = unfold(property?.description ?? [...(property?.allOf ?? []), ...(property?.oneOf ?? [])].find((branch) => branch?.description)?.description);
    if (!text) throw new Error(`ERROR_BODY_FIELD_UNDESCRIBED ${name}: the spec's error schema has no description for it`);
    return text.split(/\n\s*\n/)[0].replace(/\s*\n\s*/g, ' ').trim();
  };
  const body = schemas.ApiError;
  const details = schemas.ApiErrorDetails;
  if (!body || !details) throw new Error('ERROR_BODY_SCHEMA_MISSING ApiError and ApiErrorDetails must be in the spec');
  const required = new Set(body.required ?? []);
  return [
    '| Field | What it is |',
    '| :--- | :--- |',
    ...ERROR_BODY_FIELDS.map((name) => `| \`${name}\` | ${cell(describe(body, name))}${required.has(name) ? '' : ' Optional.'} |`),
    '',
    '## The `details` keys',
    '',
    '| Key | What it is |',
    '| :--- | :--- |',
    ...ERROR_DETAIL_KEYS.map((name) => `| \`details.${name}\` | ${cell(describe(details, name))} |`),
    '',
    ...(details.description ? [cell(details.description.split(/\n\s*\n/)[0].replace(/\s*\n\s*/g, ' ').trim()), ''] : []),
    '`legId`, `stepId` and `venueId` let one refusal on a route over several venues (coming) say which part failed.',
  ];
}

const ERROR_CODE_TOKEN = /(?:\b([45]\d\d) )?\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b/g;
// Every [status, code] an operation's 4xx/5xx responses name, in their description or as their example's `error`; a
// code written with its own status ("answers 409 VENUE_QUOTE_SEND_WINDOW_CLOSED instead") goes under that status.
// Uncatalogued names come back too: each caller keeps only what the catalogue publishes.
function responseCodes(responses) {
  const found = [];
  for (const [status, response] of Object.entries(responses ?? {})) {
    if (!/^[45]\d\d$/.test(status)) continue;
    for (const [, stated, code] of String(response?.description ?? '').matchAll(ERROR_CODE_TOKEN)) found.push([stated ?? status, code]);
    for (const media of Object.values(response?.content ?? {})) {
      for (const example of [media.example, ...Object.values(media.examples ?? {}).map((e) => e?.value)]) {
        if (typeof example?.error === 'string') found.push([status, example.error]);
      }
    }
  }
  return found;
}

function errorCodesPage() {
  const from = path.join(source, 'integrator', 'error-codes.json');
  const raw = sourceText('integrator/error-codes.json');
  // No catalogue publishes no error page, so endpoint pages have no codes to link either.
  if (raw === null) return { page: null, withheld: 'not published yet', hits: [], published: new Map() };
  const contract = JSON.parse(raw);
  if (typeof contract.version !== 'string' || !contract.version || !Array.isArray(contract.codes) || !contract.codes.length || !Array.isArray(contract.readValues) || !Array.isArray(contract.sourceReasons) || !contract.sourceReasons.length) {
    throw new Error(`${from}: expected version, nonempty codes, readValues and nonempty sourceReasons`);
  }
  // A lower-case read value (`stale`, `provider_read_failed`) is a value a 200 read carries in a field, published in
  // readValues and never as a code (rfq AS2-71). One in codes is the export's defect: refuse rather than file it in an area.
  const misfiled = contract.codes.filter((row) => typeof row.code === 'string' && /[a-z]/.test(row.code)).map((row) => row.code);
  if (misfiled.length) throw new Error(`ERROR_CODE_READ_VALUE_IN_CODES ${misfiled.join(', ')}: rfq's export must list read values in readValues`);
  const rules = rulesFor(root, allowedInternalNames(path.join(source, 'integrator', 'openapi.json')));
  const specRaw = sourceText('integrator/openapi.json');
  if (specRaw === null) throw new Error('ERROR_BODY_SPEC_MISSING the error catalogue is published without integrator/openapi.json');
  const errorBody = errorBodyLines(JSON.parse(specRaw));
  const hits = [];
  for (const [kind, rows] of [['code', contract.codes], ['code', contract.readValues], ['reason', contract.sourceReasons]]) {
    const seen = new Set();
    for (const row of rows) {
      if (typeof row[kind] !== 'string' || !row[kind] || seen.has(row[kind]) ||
          typeof row.meaning !== 'string' || typeof row.remedy !== 'string' || typeof row.retryable !== 'boolean' ||
          (kind === 'code' && (!Array.isArray(row.status) || row.status.some((status) => !Number.isInteger(status) || status < 400 || status > 599)))) {
        throw new Error(`${from}: invalid or duplicate ${kind} row`);
      }
      seen.add(row[kind]);
      // A leak in the row's own name cannot be withheld by naming it: refuse the page instead.
      if (scanText(row[kind], rules).length) throw new Error(`ERROR_CODE_NAME_LEAKS a ${kind} name fails the leak rules; the API must rename it`);
      for (const hit of scanText(JSON.stringify(row), rules)) hits.push({ row: row[kind], rule: hit.rule });
    }
  }
  // A row whose own text fails the leak rules is left off the public page, never rewritten here:
  // the API owns the wording. The page names what it withholds so coverage reads it as declared,
  // and --check stays red unless samples/withheld-rows.json records why that row may stay off.
  const withheldRows = [...new Set(hits.map((hit) => hit.row))].sort();
  const allowFile = path.join(root, 'samples', 'withheld-rows.json');
  const allowed = existsSync(allowFile) ? JSON.parse(readFileSync(allowFile, 'utf8')).rows ?? {} : {};
  const unexplained = withheldRows.filter((row) => typeof allowed[row] !== 'string' || !allowed[row].trim());
  const keep = (key) => (row) => !withheldRows.includes(row[key]);
  // Each row carries its own name as an anchor: an error body's docUrl ends in #<CODE>. A name that is
  // not a plain identifier would make a broken anchor, so it refuses the page instead.
  const anchor = (name) => {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) throw new Error(`ERROR_CODE_ANCHOR_INVALID ${JSON.stringify(name)}`);
    return `<span id="${name}"></span>`;
  };
  const sorted = (rows, key) => [...rows].sort((a, b) => a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
  // Codes are grouped by product area, in the order an integration meets them, so a reader holding
  // a code from one task finds its neighbours. Status is a column: a code's status says what kind of
  // refusal it is, its area says where it came from. An area owns a code by its longest matching
  // prefix (the whole code, or the code up to an underscore). A code no area claims refuses the page
  // (ERROR_CODE_AREA_UNMAPPED): name it here, never let it fall into a catch-all.
  const STATUS = {
    400: 'Bad request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not found', 405: 'Method not allowed',
    408: 'Request timeout', 409: 'Conflict', 410: 'Gone', 412: 'Precondition failed', 413: 'Payload too large', 414: 'URI too long',
    415: 'Unsupported media type', 422: 'Unprocessable', 423: 'Locked', 428: 'Precondition required',
    429: 'Too many requests', 500: 'Internal error', 501: 'Not implemented', 502: 'Bad gateway',
    503: 'Unavailable', 504: 'Gateway timeout',
  };
  const AREAS = [
    ['Requests, keys and access', 'Malformed requests, credentials, request signing, permissions, workspaces, idempotency, paging and batch reads.', [
      'INDIVIDUAL_WORKSPACE', 'REVISION', 'VERSION', 'ABILITY', 'ACCESS', 'ACCOUNT_KEY', 'API_KEY_ID', 'ASSURANCE', 'API_KEY_UNAVAILABLE', 'AUTH', 'AUTHORIZATION', 'BATCH', 'CALLER', 'CATEGORY', 'CHANNEL',
      'CREDENTIAL', 'CSV', 'CURSOR', 'CODE', 'CUSTOM_ROLE', 'CUSTOMER_STANDING', 'INVITATION', 'MEMBERS', 'SANDBOX_KEY',
      'EMAIL', 'EXPORT', 'FORBIDDEN', 'IDEMPOTENCY', 'IDEMPOTENT', 'INCLUDE', 'INSUFFICIENT_PERMISSION', 'INSUFFICIENT_SCOPE',
      'INSUFFICIENT_WORKSPACE_PERMISSION', 'INTEGRATION', 'INVALID', 'IP', 'KEY', 'METADATA', 'METHOD', 'MFA', 'MISSING',
      'LIMIT', 'MEMBER', 'NOT', 'ON_BEHALF_OF', 'PROGRAMMATIC', 'RATE', 'READ_REFRESH', 'REPLAY', 'REQUEST_BODY_TOO_LARGE', 'REQUEST_UNPROCESSABLE', 'RESOURCE', 'RETURN_URL', 'SCHEMA', 'SCOPE',
      'SECOND_FACTOR', 'SECOND_PROOF', 'SERVICE_ACCOUNT', 'SESSION', 'SIGNED_KEY', 'STAFF_WORKSPACE', 'STEP_UP', 'SUB', 'SUBSCRIPTION', 'TOKEN', 'UNSUPPORTED', 'USER', 'VALIDATION', 'WORKSPACE', 'WORKSPACES',
      'WS']],
    ['Quotes, prices and assets', 'Asking venues for quotes, requoting, prices, assets, networks and routes.', [
      'AGGREGATION', 'ALL', 'ALLOWANCE', 'AMOUNT', 'ASSET', 'ASSETS', 'BRIDGE', 'BUDGET', 'CHAIN', 'CONVERSION', 'CORRIDOR', 'COUNTERPARTY_NOT_READY', 'DELIVER',
      'DESK', 'DISPLAY', 'ELIGIBILITY', 'EXACT', 'FOCUS', 'GAS', 'HOT_CAP', 'MORE', 'NETWORK', 'NO', 'PAIR', 'PRICES', 'PRODUCT', 'QUOTE', 'REFERENCE', 'REQUOTE', 'RFQ', 'ROUTING', 'SAME',
      'UNKNOWN', 'USABLE', 'VENUE_QUOTE_RATE_LIMITED']],
    ['Orders', 'Placing, following and cancelling an order: protection, slippage, time in force, limits, caps, the source it trades from and its execution.', [
      'BOOK', 'LIST_REPLACE', 'PLACEMENT', 'STANDING_ORDER', 'MAPPING', 'NOTIONAL',
      'ABOVE', 'ACCEPT', 'ADJUST', 'ADVANCED', 'ALLOCATION', 'CUSTOMER', 'HEDGE', 'LATE', 'MINIMUM', 'PIECE', 'PRIVATE', 'REST_WAIT', 'UNWRAP', 'WASTED', 'WATCHED', 'WRAPPED', 'ARCHIVED_ATTEMPT', 'AUTOMATION', 'BELOW', 'BROWSER', 'CANCEL', 'CLIENT', 'DEFAULT_SLIPPAGE', 'DEV_MAINNET', 'DIRECT', 'END', 'EXECUTION', 'EXPIRE',
      'EXPIRY', 'FILL', 'FIRM', 'FOK', 'HELD', 'HIGH', 'IOC', 'LIST_LEGS', 'REFUSAL', 'REPLACE', 'SYSTEM', 'TRAILING', 'TRIGGER', 'TWAP', 'WORKING',
      'INSUFFICIENT_BALANCE', 'INSUFFICIENT_LIQUIDITY', 'INSUFFICIENT_LP_BALANCE', 'LAST_LOOK', 'LEGACY', 'LEVEL', 'MARKET', 'MIN', 'NEAR_INTENTS', 'OPENED', 'OPERATION', 'ORDER', 'OWN_ORDER',
      'PERIOD', 'PILOT', 'POST_ONLY', 'PREFLIGHT', 'PRICE', 'PROTECTION', 'QUANTITY', 'RECORDED', 'RECOVERY', 'REFIRM', 'REMAINDER', 'REPLACEMENT',
      'REPRICING', 'RESTING', 'RETRY', 'REVIEW', 'ROUTE', 'SELF', 'SLIPPAGE', 'SMART_ROUTING', 'SOURCE', 'STOP', 'STRAY_ORDER', 'SUBMIT', 'SWAP', 'TIME_IN_FORCE', 'TOO_MANY_OPEN_ORDERS', 'TRADING',
      'TRANSPORT', 'VENUE_ACCOUNT_ORDER_PLACING', 'UNCONFIRMED_SHARE', 'VENUE_QUOTE', 'WORKSPACE_SLIPPAGE']],
    ['Signing and grants', 'Signing grants, wallet signatures, signed steps and owner authorizations.', [
      'EIP712', 'EXPIRED', 'FUNDER', 'GRANT', 'NATIVE', 'OWNER', 'PERMIT', 'RELEASE', 'SIGN', 'SIGNATURE', 'SIGNED', 'SIGNER', 'SIGNING',
      'PREPARATION', 'RENEWAL', 'STEP', 'TRADER']],
    ['Venues and accounts', 'Connecting and reading venue and LP accounts, onboarding and company details.', [
      'ALLOWLIST', 'DESTINATIONS', 'FIX', 'INDEPENDENT', 'MECHANISM', 'PERMISSION_DISABLED', 'VERIFICATION', 'PUBLIC_RFQ', 'CURRENT_ACCOUNT',
      'ACCOUNT', 'ACTIVATION', 'AGENT', 'BASE', 'COMPANY', 'CONNECTION', 'COUNTERPARTY_STANDING', 'EDD', 'INVENTORY', 'KYC', 'LP', 'NONCE', 'OBSERVATION',
      'ONBOARDED', 'PERMISSION_NOT_REPORTED', 'PERMISSION_REPORTED', 'PERMISSION_UNSCOPED', 'PROFILE', 'TAKER', 'VENUE']],
    ['Wallets and custody', 'Organisation, personal and custody wallets, and which wallet a key may trade from.', [
      'API_KEY_ORGANISATION_WALLET', 'API_KEY_WALLET', 'AUTO', 'CUSTODIAN', 'CUSTODY', 'DELEGATE', 'DELEGATION', 'DESTINATION', 'ONCHAIN', 'OWNERSHIP', 'PERSONAL', 'TARGET',
      'WALLET']],
    ['Funding, balances and treasury', 'Funding shortfalls, pay-ins, deposits, withdrawals, bank and fiat legs, and fees.', [
      'API_KEY_MAY_NOT_PAY', 'API_KEY_REVOKED', 'INITIATOR', 'SEND_CHECKS', 'SENDER', 'BALANCE', 'BANK', 'DEPOSIT', 'FEE', 'FIAT', 'FUNDING', 'LINKED_BANK', 'MOVEMENT', 'MOVEMENTS', 'PAY', 'PAYOUT', 'INSUFFICIENT_AVAILABLE', 'OCCURRENCE', 'PAYMENT', 'PLATFORM_FEE', 'REMINDER', 'REMINDERS', 'SEND_AT', 'TESTNET', 'TREASURY', 'WHITELIST', 'WITHDRAWAL']],
    ['Settlement, credit and trades', 'Settlement windows and obligations, credit, the ledger and trade records.', [
      'CREDIT', 'DEAL', 'DEFERRED', 'LEDGER', 'RECORDS', 'RUN', 'SETTLEMENT', 'TRADE', 'VIEW_CREDIT']],
    ['Webhooks', 'Creating, testing and redelivering webhook endpoints.', ['MAX_WEBHOOKS', 'WEBHOOK']],
    ['Compliance', 'Capabilities, jurisdiction, screening, compliance policy, identity evidence and data erasure.', [
      'ADDRESS', 'ATTESTATION', 'JURISDICTION', 'CAPABILITIES', 'CAPABILITY', 'COMPLIANCE', 'ERASURE', 'IDENTITY_EVIDENCE', 'PLATFORM_JURISDICTION', 'PLATFORM_POLICY', 'POLICY', 'SCREENING',
      'WORKSPACE_COMPLIANCE', 'WORKFLOW']],
    ['Availability', 'TetraFi or an upstream provider could not answer: retry as each row says.', [
      'CLOCK', 'COHORT', 'DATABASE', 'EGRESS', 'EVENTS', 'INTEGRITY', 'INTERNAL', 'PAUSED', 'PLATFORM_PROVIDER', 'PROVIDER', 'REQUEST_TIMEOUT', 'RESPONSE', 'SERIALIZATION', 'SERVER',
      'RPC', 'SERVICE_BUSY', 'SERVICE_UNAVAILABLE', 'STORAGE', 'SYNC', 'TYCHO_HOSTED_ENDPOINT', 'UPSTREAM']],
    ['Other execution', 'Route continuations, server-side source execution and escrow settlement, mostly Advanced, which is not open yet.', [
      'ON_CHAIN', 'PROCESS', 'RECEIPT', 'SVM',
      'CONTINUATION', 'COUNTERPARTY_ROUTER', 'DELEGATED', 'DEPLOYMENT', 'PROGRAMMABLE', 'ROUTER', 'SOLANA', 'SOLVER']],
  ];
  const owner = new Map();
  for (const [index, [, , prefixes]] of AREAS.entries()) for (const prefix of prefixes) {
    if (owner.has(prefix)) throw new Error(`ERROR_CODE_AREA_DUPLICATE ${prefix}`);
    owner.set(prefix, index);
  }
  const areaOf = (code) => {
    const parts = code.split('_');
    for (let length = parts.length; length > 0; length -= 1) {
      const prefix = parts.slice(0, length).join('_');
      if (owner.has(prefix)) return owner.get(prefix);
    }
    throw new Error(`ERROR_CODE_AREA_UNMAPPED ${code}: name its prefix in sync-contract.mjs AREAS`);
  };
  const codes = contract.codes.filter(keep('code'));
  const groups = new Map();
  for (const row of sorted(codes, 'code')) {
    for (const status of row.status) if (!STATUS[status]) throw new Error(`ERROR_CODE_STATUS_UNNAMED ${status}: name it in sync-contract.mjs`);
    const area = areaOf(row.code);
    if (!groups.has(area)) groups.set(area, []);
    groups.get(area).push(row);
  }
  const order = [...groups.keys()].sort((a, b) => a - b);
  const statusCell = (row) => row.status.length ? row.status.join(', ') : 'no HTTP status';
  const byCode = new Map(codes.map((row) => [row.code, row]));
  // The first table names the refusals a first integration meets (keys, quotes, orders, idempotency,
  // rate limits, step-up). Its status comes from the contract; a listed code the contract no longer
  // publishes refuses the page (ERROR_CODE_FIRST_UNKNOWN), so the table never names a dead code.
  const firstCodes = (process.env.TETRAFI_FIRST_CODES ?? FIRST_CODES.map(([code]) => code).join(','))
    .split(',').map((code) => code.trim()).filter(Boolean).map((code) => {
      const todo = FIRST_CODE_TODO.get(code);
      if (!todo) throw new Error(`ERROR_CODE_FIRST_UNNAMED ${code}: give it a What to do line in sync-contract.mjs FIRST_CODES`);
      const row = byCode.get(code);
      if (!row) throw new Error(`ERROR_CODE_FIRST_UNKNOWN ${code}: the contract does not publish it; replace it in sync-contract.mjs FIRST_CODES`);
      return [row, todo];
    });
  // One page holds every code of one area (reference/errors/<area>), the source reasons and the read
  // values have a page each, and reference/error-codes is the short overview that links them. Each page is a
  // lookup page: one table per group (an HTTP status, or for reasons whether a retry can clear it), the same
  // columns throughout, the most used entries first. A row is one source line: the name (its anchor, clear of
  // the sticky header; an error body's docUrl ends in #<CODE>) with its status, the first sentence of what it
  // means and of what to do, then the flags. Nothing is cut: whatever the row leaves out (the rest of the
  // text, the details keys it names, its details.reason values) sits in a titled toggle under the tables, which
  // the row links. The docUrl names the overview: error-anchor.js (generated below) moves
  // /reference/error-codes#<CODE> to the code's own page, since a redirect cannot carry a fragment.
  const rowAnchor = (name) => anchor(name).replace('></span>', ' style={{ scrollMarginTop: \'10rem\' }}></span>');
  const nameCell = (name) => `<code style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>${name.replace(/_/g, '_<wbr />')}</code>`;
  const flat = (text) => String(text).replace(/\s+/g, ' ').trim();
  // The first sentence only; brackets stay, so the row never says less than the sentence it shows.
  const firstSentence = (text) => flat(text).split(/(?<=[.!?])\s+(?=[A-Z`])/)[0];
  const detailKeys = (row) => [...new Set([...`${row.meaning} ${row.remedy}`.matchAll(/\bdetails\.([A-Za-z]+)/g)].map((m) => m[1]))];
  // A row that shows its whole text needs no toggle; one that names details keys lists them in the toggle it already has.
  const toggleNeeded = (row) => firstSentence(row.meaning) !== flat(row.meaning) || firstSentence(row.remedy) !== flat(row.remedy)
    || (Array.isArray(row.reasons) && row.reasons.length > 0);
  const said = (name, row) => `${cell(firstSentence(row.meaning))}${row.remedy ? ` **Do:** ${cell(firstSentence(row.remedy))}` : ''}${toggleNeeded(row) ? ` [In full](#${name}-in-full)` : ''}`;
  // Placed anything: No when the catalogue promises nothing was sent; n/a when only reads answer with the code;
  // otherwise Check (read the resource back before acting).
  const placedCell = (row) => (row.definitelyNotSent === true ? 'No' : onlyReads(row.code) ? 'n/a' : 'Check');
  const toggle = (name, row) => [
    `<span id="${name}-in-full" style={{ scrollMarginTop: '10rem' }}></span>`,
    `<Accordion title="${name}: what it means and what to do, in full">`,
    '',
    cell(flat(row.meaning)),
    '',
    ...(row.remedy ? [`**Do:** ${cell(flat(row.remedy))}`, ''] : []),
    ...(detailKeys(row).length ? [`**\`details\` keys it names:** ${detailKeys(row).map((key) => `\`details.${key}\``).join(', ')}.`, ''] : []),
    ...(row.reasons?.length ? [`**\`details.reason\` values:** ${row.reasons.map((reason) => `\`${cell(reason)}\``).join(', ')}.`, ''] : []),
    '</Accordion>',
    '',
  ];
  // groups: [{ heading, rows }], each row { name, row, status }. Columns are the same on every table of the page.
  const lookupBody = (groups, { columns, cells }) => {
    const tables = groups.flatMap(({ heading, rows }) => [
      `## ${heading}`, '',
      `| ${columns.join(' | ')} |`, `| ${columns.map(() => ':---').join(' | ')} |`,
      ...rows.map((entry) => `| ${cells(entry).join(' | ')} |`), '',
    ]);
    const full = groups.flatMap(({ rows }) => rows).filter(({ row }) => toggleNeeded(row));
    return [...tables, ...(full.length ? ['## Entries in full', '', ...full.flatMap(({ name, row }) => toggle(name, row))] : [])];
  };
  const codeColumns = ['Code', 'What happened, what to do', 'Placed anything?', 'Retry?'];
  const codeCells = ({ name, row, status }) => [`${rowAnchor(name)}${nameCell(name)}<br />${status}`, said(name, row), placedCell(row), retryCell(row)];
  // How many public operations answer with each code: the most used codes lead their table, after the codes a
  // first integration meets (FIRST_CODES, in its order). Ties read A to Z.
  const spec = JSON.parse(specRaw);
  const answeredBy = new Map();
  const answeredByWrite = new Set();
  for (const methods of Object.values(spec.paths ?? {})) for (const [method, operation] of Object.entries(methods ?? {})) {
    for (const code of new Set(responseCodes(operation?.responses).map(([, mentioned]) => mentioned))) {
      answeredBy.set(code, (answeredBy.get(code) ?? 0) + 1);
      if (!['get', 'head', 'options'].includes(method)) answeredByWrite.add(code);
    }
  }
  const onlyReads = (code) => answeredBy.has(code) && !answeredByWrite.has(code);
  const firstRank = new Map(FIRST_CODES.map(([code], index) => [code, index]));
  const byUse = (a, b) => (firstRank.get(a.code) ?? Infinity) - (firstRank.get(b.code) ?? Infinity)
    || (answeredBy.get(b.code) ?? 0) - (answeredBy.get(a.code) ?? 0) || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
  const statusGroups = (rows) => {
    const groups = new Map();
    for (const row of rows) {
      const key = row.status.length ? row.status[0] : 0;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    return [...groups.keys()].sort((a, b) => (a || 1000) - (b || 1000)).map((key) => ({
      heading: key ? `${key} ${STATUS[key]}` : 'No HTTP status',
      rows: groups.get(key).sort(byUse).map((row) => ({ name: row.code, row, status: row.status.length ? row.status.join(', ') : 'no HTTP status' })),
    }));
  };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const generatedNote = '{/* Generated by scripts/sync-contract.mjs from tetrafi-rfq docs/api/integrator/error-codes.json. Edit the source, then run npm run sync. */}';
  const backTo = 'How to retry, and every area: [Error codes](/reference/error-codes).';
  const readValues = sorted(contract.readValues.filter(keep('code')), 'code');
  const sourceReasons = sorted(contract.sourceReasons.filter(keep('reason')), 'reason');
  // A source reason the public spec names more often leads its table; ties read A to Z.
  const citations = new Map(sourceReasons.map((row) => [row.reason, (specRaw.match(new RegExp(`\\b${row.reason}\\b`, 'g')) ?? []).length]));
  const cited = (reason) => citations.get(reason);
  const reasonGroups = [
    { heading: 'Clears on its own: ask again shortly', rows: sourceReasons.filter((row) => row.retryable) },
    { heading: 'Needs a change before this venue quotes', rows: sourceReasons.filter((row) => !row.retryable) },
  ].filter(({ rows }) => rows.length).map(({ heading, rows }) => ({ heading,
    rows: [...rows].sort((a, b) => cited(b.reason) - cited(a.reason) || (a.reason < b.reason ? -1 : 1)).map((row) => ({ name: row.reason, row })) }));
  // Every page this run writes, in sidebar order: the areas in journey order, then the source reasons and read values.
  const pages = [
    ...order.map((area) => {
      const [name, covers] = AREAS[area];
      const rows = groups.get(area);
      return { page: `reference/errors/${pageSlug(name)}`, slug: pageSlug(name), name, covers, names: rows.map((row) => row.code), lines: [
        ...frontmatter({
          title: `${name} error codes`,
          sidebarTitle: name,
          description: `The ${plural(rows.length, 'API refusal code')} for ${name.charAt(0).toLowerCase()}${name.slice(1)}, each with its HTTP status, meaning, what to do and whether to retry.`,
          keywords: [`${name.toLowerCase()} errors`, 'error codes', 'refusal', 'HTTP status', 'retryable'],
        }),
        '',
        generatedNote,
        '',
        `This page lists the ${plural(rows.length, 'refusal code')} for ${name.charAt(0).toLowerCase()}${name.slice(1)} by HTTP status, most used first. Search the page for the \`error\` value in your answer.`,
        '',
        backTo,
        '',
        ...lookupBody(statusGroups(rows), { columns: codeColumns, cells: codeCells }),
      ] };
    }),
    { page: 'reference/source-reasons', slug: 'source-reasons', name: 'Source reasons', covers: 'Why one venue did not quote; the request as a whole still succeeded.', names: sourceReasons.map((row) => row.reason), lines: [
      ...frontmatter({
        title: 'Source reasons',
        description: 'Why a venue did not quote: every source reason a quote request can list, with what it means and what to do.',
        keywords: ['source reasons', 'sources', 'venue did not quote', 'no quote', 'fix'],
      }),
      '',
      generatedNote,
      '',
      `These ${plural(sourceReasons.length, 'reason')} say why one venue did not quote, while the request as a whole succeeded. Search the page for the reason your quote answer lists.`,
      '',
      backTo,
      '',
      ...lookupBody(reasonGroups, { columns: ['Reason', 'What happened, what to do'], cells: ({ name, row }) => [`${rowAnchor(name)}${nameCell(name)}`, said(name, row)] }),
    ] },
    ...(readValues.length ? [{ page: 'reference/read-values', slug: 'read-values', name: 'Read values', covers: 'Why part of a successful read could not be read.', names: readValues.map((row) => row.code), lines: [
      ...frontmatter({
        title: 'Read values',
        description: 'Values a successful read carries in a field to say why that part could not be read, with what each means and what to do.',
        keywords: ['read values', 'lastAttempt', 'partial read', 'error codes'],
      }),
      '',
      generatedNote,
      '',
      'A read value is not a refusal. A successful read carries it in one of its fields (for example a copy\'s `lastAttempt.code`) to say why that part could not be read.',
      '',
      `Each entry names the field that carries it. ${backTo}`,
      '',
      ...lookupBody([{ heading: 'Read values', rows: readValues.map((row) => ({ name: row.code, row })) }],
        { columns: ['Value', 'What happened, what to do', 'Retry?'], cells: ({ name, row }) => [`${rowAnchor(name)}${nameCell(name)}`, said(name, row), retryCell(row)] }),
    ] }] : []),
  ];
  // Where each name's entry lives. A name on two pages would make its docUrl ambiguous: refuse it.
  const hrefs = new Map();
  for (const { page, names } of pages) for (const name of names) {
    if (hrefs.has(name)) throw new Error(`ERROR_CODE_NAME_TWICE ${name}: a code, read value or source reason must have one entry`);
    hrefs.set(name, `/${page}#${name}`);
  }
  const overview = [
    ...frontmatter({
      title: 'Error codes',
      sidebarTitle: 'Overview',
      description: 'How to read an API refusal and retry it safely, the codes a first integration meets, and every code by product area.',
      keywords: ['error codes', 'errors', 'refusal', 'HTTP status', 'retryable', 'definitelyNotSent', 'source reasons', 'troubleshooting'],
    }),
    '',
    generatedNote,
    ...(withheldRows.length ? [`{/* Withheld by the leak rules until the API changes its text: ${withheldRows.join(', ')} */}`] : []),
    '',
    'This page links every refusal code by product area and explains the error body they share. Match on the body\'s `error` code; its `docUrl` opens that code\'s row.',
    '',
    // The areas come first: a reader holding a code finds its page without scrolling past anything else.
    '## Refusal codes by area',
    '',
    '| Area | Codes | What it covers |',
    '| :--- | ---: | :--- |',
    ...pages.map(({ page, name, covers, names }) => `| [${name}](/${page}) | ${names.length} | ${covers} |`),
    '',
    ...(firstCodes.length ? [
      '## Codes you will meet first',
      '',
      `| ${codeColumns.join(' | ')} |`,
      `| ${codeColumns.map(() => ':---').join(' | ')} |`,
      ...firstCodes.map(([row, todo]) => `| [${nameCell(row.code)}](${hrefs.get(row.code)})<br />${statusCell(row)} | ${todo} | ${placedCell(row)} | ${retryCell(row)} |`),
      '',
    ] : []),
    '## The error body',
    '',
    ...errorBody,
    '',
    '## Retry safely',
    '',
    '- **Retry?** is the code\'s `retryable`. "Yes, same key" means wait (`Retry-After` when sent), then send the same request with the same `Idempotency-Key`. "No" means fix what the row says first.',
    '- "Yes, see **Do**" marks a code that arrives inside a `200` answer, such as why an order ended. No call was refused, so there is none to repeat: do what the row says. **A new order needs a new `Idempotency-Key`**; the old key answers with the order that ended.',
    '- **Placed anything?** "No" marks a code catalogued `definitelyNotSent`. Nothing reached a venue and no order exists, so fix the request and send it again.',
    '- "Check" means there is no such promise. On an order, a timeout or `5xx` leaves the outcome unknown until you [recover the order by its quote](/trade/orders#retries-and-recovery).',
    '- "n/a" means only reads answer with the code, so nothing can have been placed.',
    '- Act on each code\'s own row, not on its status alone. Codes with one status can need different steps.',
    '- New codes can appear at any time. Handle one you do not know by its HTTP status ([Codes you do not know](/trade/errors#codes-you-do-not-know)).',
    '- [Handle errors](/trade/errors) says how to act on each class of refusal.',
    '',
  ];
  return { page: overview.join('\n'), pages: pages.map(({ page, lines }) => [`${page}.mdx`, lines.join('\n')]),
    hrefs, sections: pages.map(({ page, slug }) => [slug, `/${page}`]),
    withheld: null, hits, unexplained, published: new Map(codes.map((row) => [row.code, row])) };
}
const errorCodes = errorCodesPage();

// The page that holds a code's entry (a refusal code, source reason or read value). Every generated link
// to a code goes here, never to the overview's #<CODE>; a name the catalogue does not publish refuses.
function errorCodeHref(code) {
  const href = errorCodes.hrefs?.get(code);
  if (!href) throw new Error(`ERROR_CODE_HREF_UNKNOWN ${code}: the catalogue publishes no entry for it`);
  return href;
}

// An error body's docUrl names /reference/error-codes#<CODE>, and a site redirect cannot carry a
// fragment. This root script (Mintlify loads every root .js on every page) moves such a link to the
// code's own page; #<area> and the old section anchors (#source-reasons, #read-values) open their page.
function errorAnchorScript() {
  if (!errorCodes.hrefs) return null;
  const byPage = new Map();
  for (const [name, href] of errorCodes.hrefs) {
    const page = href.slice(0, href.indexOf('#'));
    if (!byPage.has(page)) byPage.set(page, []);
    byPage.get(page).push(name);
  }
  return [
    '// Generated by scripts/sync-contract.mjs from tetrafi-rfq docs/api/integrator/error-codes.json. Edit the source, then run npm run sync.',
    '// Every error body links /reference/error-codes#<CODE>. Each code\'s entry now lives on its area\'s page, and',
    '// a redirect cannot carry a fragment, so this moves the reader to /reference/errors/<area>#<CODE>.',
    '(function () {',
    '  var OVERVIEW = \'/reference/error-codes\';',
    `  var SECTIONS = ${JSON.stringify(Object.fromEntries(errorCodes.sections))};`,
    `  var PAGES = ${JSON.stringify([...byPage.keys()])};`,
    `  var NAMES = ${JSON.stringify([...byPage.values()].map((names) => names.join(' ')))};`,
    '  var index = null;',
    '  function target(name) {',
    '    if (Object.prototype.hasOwnProperty.call(SECTIONS, name)) return SECTIONS[name];',
    '    if (!index) {',
    '      index = {};',
    '      for (var i = 0; i < PAGES.length; i++) NAMES[i].split(\' \').forEach(function (n) { index[n] = PAGES[i]; });',
    '    }',
    '    return Object.prototype.hasOwnProperty.call(index, name) ? index[name] + \'#\' + name : null;',
    '  }',
    '  function route() {',
    '    var path = window.location.pathname.replace(/\\/$/, \'\');',
    '    if (path.slice(-OVERVIEW.length) !== OVERVIEW || window.location.hash.length < 2) return;',
    '    var name;',
    '    try { name = decodeURIComponent(window.location.hash.slice(1)); } catch (e) { return; }',
    '    var to = target(name);',
    '    if (to) window.location.replace(path.slice(0, path.length - OVERVIEW.length) + to);',
    '  }',
    '  route();',
    '  window.addEventListener(\'hashchange\', route);',
    '  window.addEventListener(\'popstate\', route);',
    '  var push = window.history.pushState;',
    '  window.history.pushState = function () {',
    '    var result = push.apply(this, arguments);',
    '    setTimeout(route, 0);',
    '    return result;',
    '  };',
    '})();',
    '',
  ].join('\n');
}

// The webhook event catalogue lives only in the full spec, as one extension; nothing else of that spec
// is read. Only subscribable events are listed, in the catalogue's own group order. A row whose text
// fails the leak rules is withheld like an error-code row. A name that is not the dotted canonical
// form (a spec exported before the names were canonical) refuses the page, so a refused name is never
// published as one to subscribe to.
const WEBHOOK_OPEN_GROUPS = ['orders', 'settlement', 'credit', 'wallets', 'api_keys', 'webhooks'];

function webhookEventsPage() {
  const from = path.join(source, 'openapi.json');
  const raw = sourceText('openapi.json');
  if (raw === null) return { page: null, withheld: 'full spec not found', hits: [] };
  const catalogue = JSON.parse(raw)['x-tetrafi-webhook-event-catalogue'];
  if (!Array.isArray(catalogue?.events) || !catalogue.events.length || !Array.isArray(catalogue?.groups) || !catalogue.groups.length) {
    return { page: null, withheld: 'no x-tetrafi-webhook-event-catalogue in the full spec', hits: [] };
  }
  const events = catalogue.events.filter((row) => row.subscribable === true);
  const stale = events.filter((row) => typeof row.event !== 'string' || !/^[a-z][a-z_]*(?:\.[a-z][a-z_]*)+$/.test(row.event));
  if (stale.length) return { page: null, withheld: `event names not canonical: ${stale.slice(0, 5).map((row) => row.event).join(', ')}${stale.length > 5 ? ', …' : ''}`, hits: [] };
  const rules = rulesFor(root, allowedInternalNames(path.join(source, 'integrator', 'openapi.json')));
  const hits = [];
  for (const row of events) {
    if (typeof row.label !== 'string' || typeof row.description !== 'string' || typeof row.group !== 'string') throw new Error(`${from}: invalid webhook event row ${row.event}`);
    if (scanText(row.event, rules).length) throw new Error(`WEBHOOK_EVENT_NAME_LEAKS ${row.event}; the API must rename it`);
    for (const hit of scanText(JSON.stringify(row), rules)) hits.push({ row: row.event, rule: hit.rule });
  }
  const withheldRows = [...new Set(hits.map((hit) => hit.row))].sort();
  const allowFile = path.join(root, 'samples', 'withheld-rows.json');
  const allowed = existsSync(allowFile) ? JSON.parse(readFileSync(allowFile, 'utf8')).rows ?? {} : {};
  const unexplained = withheldRows.filter((row) => typeof allowed[row] !== 'string' || !allowed[row].trim());
  // The events a trading integration subscribes to stay open, first; every other area (treasury
  // automation, workspace administration) folds into one accordion per area below them.
  const table = (rows) => ['| Event | What it means |', '| :--- | :--- |',
    ...rows.map((row) => `| <span id="${row.event}"></span>\`${row.event}\` | ${cell(row.description)} |`)];
  const shown = catalogue.groups.map((group) => ({ group, rows: events.filter((row) => row.group === group.id && !withheldRows.includes(row.event)) }))
    .filter(({ rows }) => rows.length);
  const open = WEBHOOK_OPEN_GROUPS.flatMap((id) => shown.filter(({ group }) => group.id === id));
  const folded = shown.filter(({ group }) => !WEBHOOK_OPEN_GROUPS.includes(group.id));
  const sections = [
    ...open.flatMap(({ group, rows }) => [`## ${cell(group.label)}`, '', ...table(rows), '']),
    ...(folded.length ? ['## Treasury and workspace events', '', 'Events from the app\'s treasury, automation and workspace features, by area.', '', '<AccordionGroup>',
      ...folded.flatMap(({ group, rows }) => [`<Accordion title="${cell(group.label)}">`, '', ...table(rows), '', '</Accordion>']),
      '</AccordionGroup>', ''] : []),
  ];
  const ungrouped = events.filter((row) => !catalogue.groups.some((group) => group.id === row.group));
  if (ungrouped.length) throw new Error(`${from}: events in no listed group: ${ungrouped.map((row) => row.event).join(', ')}`);
  return { page: [
    ...frontmatter({
      title: 'Webhook events',
      description: 'Every event a webhook can subscribe to, by area, with what it means.',
      keywords: ['webhook events', 'event types', 'subscribe', 'events', 'notifications', 'order events', 'settlement events'],
    }),
    '',
    '{/* Generated by scripts/sync-contract.mjs from tetrafi-rfq docs/api/openapi.json (x-tetrafi-webhook-event-catalogue). Edit the source, then run npm run sync. */}',
    ...(withheldRows.length ? [`{/* Withheld by the leak rules until the API changes its text: ${withheldRows.join(', ')} */}`] : []),
    '',
    'This page lists every event a webhook can subscribe to, by area. [Webhooks](/trade/webhooks) shows how to verify and handle them.',
    '',
    '- Every event arrives in one envelope: `{id, type, occurredAt, data}`.',
    '- Every event is signed with Standard Webhooks.',
    '- New events can appear. Answer one you do not handle with a `2xx`.',
    '',
    ...sections,
  ].join('\n'), withheld: null, hits, unexplained, events: new Set(events.map((row) => row.event)) };
}
const webhookEvents = webhookEventsPage();

// Scope and checkbox names belong to the integrator export. Until scopes are exported, publish
// only an unavailable notice, never rows that turn missing metadata into "no permission needed".
function permissionsPage() {
  if (!reference.spec) return { page: null, withheld: reference.withheld, missingLabels: [] };
  const spec = JSON.parse(reference.spec);
  const methods = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);
  const operations = [];
  for (const [route, item] of Object.entries(spec.paths ?? {})) {
    if (item.$ref) throw new Error(`PERMISSIONS_PATH_REFERENCE_UNRESOLVED ${route}`);
    for (const [method, operation] of Object.entries(item)) {
      if (!methods.has(method)) continue;
      const security = operation.security ?? spec.security ?? [];
      if (!Array.isArray(security) || security.some((requirement) => !requirement ||
          typeof requirement !== 'object' || Array.isArray(requirement) ||
          Object.values(requirement).some((scopes) => !Array.isArray(scopes) ||
            scopes.some((scope) => typeof scope !== 'string' || !scope.trim())))) {
        throw new Error(`PERMISSIONS_SECURITY_INVALID ${method.toUpperCase()} ${route}`);
      }
      operations.push({ route, method: method.toUpperCase(), security, tag: Array.isArray(operation.tags) && typeof operation.tags[0] === 'string' ? operation.tags[0] : 'Other' });
    }
  }
  const hasScopes = operations.some(({ security }) => security.some((requirement) =>
    Object.values(requirement).some((scopes) => scopes.length)));
  const heading = [
    ...frontmatter({
      title: 'Permissions',
      description: 'API-key scopes and the app permissions that grant them, for each API operation.',
      keywords: ['permissions', 'scopes', 'API key scopes', 'access', 'FORBIDDEN', 'least privilege'],
    }),
    '',
    '{/* Generated by scripts/sync-contract.mjs from tetrafi-rfq docs/api/integrator/openapi.json. Edit the source, then run npm run sync. */}',
    '',
  ];
  if (!hasScopes) return { page: [
    ...heading,
    'The permission matrix is not yet available because the API specification has not exported operation scopes. This does not mean that operations need no permissions. See [Authentication permissions](/authentication#permissions) for the app permissions you can select.',
    '',
  ].join('\n'), withheld: null, missingLabels: [], scopesNotExported: true, operations,
    access: () => ({ scopes: 'Not exported yet', permissions: 'Not exported yet' }), code: (value) => `\`${value.replace(/\|/g, '\\|')}\`` };

  const labels = spec.components?.securitySchemes?.api_key?.['x-tetrafi-scopes'];
  const missingLabels = new Set();
  const cell = (value) => value.replace(/&/g, '&amp;').replace(/\|/g, '&#124;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\{/g, '&#123;').replace(/\}/g, '&#125;')
    .replace(/`/g, '&#96;').replace(/\r?\n/g, '<br />');
  // Code spans are literal in MDX: only a pipe, which would split the table cell, is escaped.
  const code = (value) => `\`${value.replace(/\|/g, '\\|')}\``;
  const permission = (scope) => {
    const label = labels && Object.hasOwn(labels, scope) ? labels[scope]?.label : undefined;
    if (typeof label === 'string' && label.trim()) return cell(label);
    missingLabels.add(scope);
    return `SCOPE_LABEL_MISSING (${cell(scope)})`;
  };
  const access = ({ security }) => {
    const keyRequirements = security.filter((requirement) => Object.hasOwn(requirement, 'api_key'));
    let scopes;
    let permissions;
    if (keyRequirements.length) {
      scopes = keyRequirements.map(({ api_key }) => api_key.length ?
        api_key.map(code).join('<br />') : 'None').join(' or ');
      permissions = keyRequirements.map(({ api_key }) => api_key.length ?
        api_key.map(permission).join('<br />') : 'None').join(' or ');
    } else {
      scopes = !security.length || security.some((requirement) => !Object.keys(requirement).length) ?
        'No API key required' : 'Session only';
      permissions = 'Not applicable';
    }
    return { scopes, permissions };
  };
  const row = (op) => {
    const { scopes, permissions } = access(op);
    return `| ${endpointName(op.method, op.route)}<br />${op.method} ${code(op.route)} | ${scopes} | ${permissions} |`;
  };
  // Operations are grouped by their tag, in the spec's tag order, so each section matches the API reference.
  const byRoute = (a, b) => a.route < b.route ? -1 : a.route > b.route ? 1 : a.method < b.method ? -1 : a.method > b.method ? 1 : 0;
  const tagOrder = (spec.tags ?? []).map((tag) => tag.name);
  const tagDescription = new Map((spec.tags ?? []).map((tag) => [tag.name, typeof tag.description === 'string' ? tag.description.trim() : '']));
  const tags = [...new Set(operations.map((op) => op.tag))]
    .sort((a, b) => (tagOrder.includes(a) ? tagOrder.indexOf(a) : 1e3) - (tagOrder.includes(b) ? tagOrder.indexOf(b) : 1e3) || (a < b ? -1 : 1));
  const usedScopes = [...new Set(operations.flatMap(({ security }) => security.flatMap((r) => r.api_key ?? [])))].sort();
  // Every published scope, in the spec's order, then any used scope it does not describe.
  const listedScopes = [...new Set([...(labels && typeof labels === 'object' ? Object.keys(labels) : []), ...usedScopes])];
  const described = (scope) => {
    const text = labels && Object.hasOwn(labels, scope) ? unfold(labels[scope]?.description) : undefined;
    return typeof text === 'string' && text.trim() ? cell(text) : '';
  };
  // What an app's own key may call: the published operations of the API's route table, one list per app type.
  const nameless = (route) => route.replace(/\{[^}]*\}/g, '{}');
  const appAllowed = appRoutes();
  const appRow = (op) => {
    const { cell: needs } = appAllowed.find((entry) => entry.method === op.method && nameless(entry.template) === nameless(op.route));
    const resource = needs?.resource.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    return `| ${endpointName(op.method, op.route)}<br />${op.method} ${code(op.route)} | ${needs ? `${code(resource)} at ${needs.level}` : 'Any app key'} |`;
  };
  const appCalls = (type) => {
    const allowed = new Set(appAllowed.filter((entry) => entry.types.includes(type)).map((entry) => `${entry.method} ${nameless(entry.template)}`));
    return operations.filter((op) => allowed.has(`${op.method} ${nameless(op.route)}`)).sort((a, b) => tags.indexOf(a.tag) - tags.indexOf(b.tag) || byRoute(a, b));
  };
  const appSection = !appAllowed ? [] : [
    "## Calls an app key can make",
    '',
    "The key of an [app](/integrations/overview) can make only the calls listed for its type. The app and the key both need the permission shown. Any other call on this page is refused with `403 INTEGRATION_ROUTE_NOT_ALLOWED` or `403 ASSURANCE_REQUIRED`. A customer app's pricing calls are in [Charge your customers a markup](/monetize).",
    '',
    '<AccordionGroup>',
    ...[['customers', 'Customer app'], ['members', 'Member app']].flatMap(([type, title]) => [
      `<Accordion title="${title}">`,
      '',
      '| Call | App permission |',
      '| :--- | :--- |',
      ...appCalls(type).map(appRow),
      '',
      '</Accordion>',
    ]),
    '</AccordionGroup>',
    '',
  ];
  return { page: [
    ...heading,
    'Each API operation below lists the API-key scopes it needs. A key names its scopes when you create it ([Authentication](/authentication#permissions)); each scope is `<resource>_read` or `<resource>_write`.',
    '',
    '| Entry | Meaning |',
    '| :--- | :--- |',
    '| Two scopes in one cell | The key needs both. |',
    '| Scopes joined by “or” | Either set is enough. |',
    `| **None** | Any valid key may call it; it still needs authentication.${appAllowed ? " An app's key also needs the call on [its own list](#calls-an-app-key-can-make)." : ''} |`,
    '| **Session only** | Signed-in app users only; an API key is refused. |',
    '| **No API key required** | Called without an API key; the request carries its own credentials. |',
    '',
    ...(missingLabels.size ? ['<Warning>', 'Some scopes have no exported label. Entries marked `SCOPE_LABEL_MISSING` are incomplete; do not infer what a scope allows from its name.', '</Warning>', ''] : []),
    '## Scopes',
    '',
    '| Scope | Label | What it allows |',
    '| :--- | :--- | :--- |',
    ...listedScopes.map((scope) => `| ${code(scope)} | ${permission(scope)} | ${described(scope)} |`),
    '',
    ...appSection,
    '## Operations',
    '',
    'Open an area to see what each of its operations needs.',
    '',
    '<AccordionGroup>',
    ...tags.flatMap((tag) => [
      `<Accordion title="${cell(tag.charAt(0).toUpperCase() + tag.slice(1).replace(/-/g, " "))}">`,
      '',
      ...(tagDescription.get(tag) ? [cell(tagDescription.get(tag)), ''] : []),
      '| Operation | API-key scopes | Scope label |',
      '| :--- | :--- | :--- |',
      ...operations.filter((op) => op.tag === tag).sort(byRoute).map(row),
      '',
      '</Accordion>',
    ]),
    '</AccordionGroup>',
    '',
  ].join('\n'), withheld: null, missingLabels: [...missingLabels].sort(), operations, access, code };
}
const permissions = permissionsPage();

// The API reference tab is declared in scripts/endpoint-names.mjs (sections, resources, names, order).
// Generator tests name a bare fixture spec instead: their tab is one group per spec tag.
const WORKSPACE_PREFIX = '/api/v1/workspaces/{workspaceId}';
// A refusal code as the spec's response descriptions name it: SCREAMING_SNAKE with at least one
// underscore, optionally right after its own HTTP status ("answers 410 QUOTE_EXPIRED").
const tagTitle = (tag) => tag.charAt(0).toUpperCase() + tag.slice(1).replace(/-/g, ' ');
// A page this run generates is read as generated, not as it stands on disk (it may not be written yet).
const generatedErrorPages = new Map(errorCodes.page ? [['reference/error-codes', errorCodes.page],
  ...errorCodes.pages.map(([file, text]) => [file.replace(/\.mdx$/, ''), text])] : []);
const frontmatterOf = (page) => {
  const file = path.join(root, `${page}.mdx`);
  const text = generatedErrorPages.get(page) ?? (existsSync(file) ? readFileSync(file, 'utf8') : null);
  if (text === null) throw new Error(`REFERENCE_PAGE_MISSING ${page}`);
  return (text.match(/^---\n([\s\S]*?)\n---/) ?? [])[1] ?? '';
};
// A split operation's choices, read from the published view of the spec: the union its JSON body names, each
// tag value's schema (the discriminator's mapping, else each option's constant tag), checked against the
// declaration, and for each value a pruned spec that holds only this operation with that value's schema as its
// body, its description as the operation's, its example, and only the components it reaches. The responses,
// parameters and security stay the operation's own.
const refTarget = (ref) => (typeof ref === 'string' && ref.startsWith('#/components/') ? ref.slice('#/components/'.length).split('/') : null);
function splitOf(doc, op, stub) {
  const split = endpointSplit(op.method, op.route);
  if (!split) return null;
  const key = `${op.method} ${op.route}`;
  const method = op.method.toLowerCase();
  const operation = doc.paths?.[op.route]?.[method];
  const media = operation?.requestBody?.content?.['application/json'];
  if (media?.schema?.$ref !== `#/components/schemas/${split.schema}`) throw new Error(`ENDPOINT_SPLIT_SCHEMA_MISMATCH ${key} (its JSON body is not ${split.schema})`);
  const schemas = doc.components?.schemas ?? {};
  const union = schemas[split.schema];
  const components = new Map();
  const mapping = union?.discriminator?.propertyName === split.by ? union.discriminator.mapping : null;
  if (mapping) for (const [value, ref] of Object.entries(mapping)) components.set(value, refTarget(ref)?.[1]);
  else {
    for (const option of union?.oneOf ?? union?.anyOf ?? []) {
      const name = refTarget(option.$ref)?.[1];
      const tag = schemas[name]?.properties?.[split.by];
      const value = typeof tag?.const === 'string' ? tag.const : tag?.enum?.length === 1 ? tag.enum[0] : null;
      if (!name || typeof value !== 'string') throw new Error(`ENDPOINT_SPLIT_UNTAGGED ${key} an option of ${split.schema} has no constant ${split.by}`);
      components.set(value, name);
    }
  }
  if (!components.size) throw new Error(`ENDPOINT_SPLIT_UNTAGGED ${key} ${split.schema} is not a ${split.by}-tagged union`);
  for (const [value, name] of components) if (!schemas[name]) throw new Error(`ENDPOINT_SPLIT_SCHEMA_MISSING ${key} ${split.by} ${value} (${name})`);
  checkSplit(key, split, [...components.keys()]);
  const dir = path.posix.dirname(stub);
  const verb = pageSlug(endpointName(op.method, op.route).split(' ')[0]);
  const entries = split.kinds.map((declared) => {
    const component = components.get(declared.kind);
    const schema = schemas[component];
    const example = schema.example !== undefined ? schema.example
      : Array.isArray(schema.examples) && schema.examples.length ? schema.examples[0]
        : Object.values(media.examples ?? {}).find((named) => named?.value?.[split.by] === declared.kind)?.value
          ?? (media.example?.[split.by] === declared.kind ? media.example : undefined);
    const slug = splitSlug(declared.kind);
    const body = { schema: { $ref: `#/components/schemas/${component}` }, ...(example !== undefined ? { example } : {}) };
    const narrowed = { ...structuredClone(operation), requestBody: { ...(operation.requestBody.required !== undefined ? { required: operation.requestBody.required } : {}), content: { 'application/json': body } } };
    // The choice's own description is the page subtitle: shown whole, never folded.
    if (schema.description) narrowed.description = unfold(schema.description);
    else delete narrowed.description;
    // Only the components this operation reaches (reference-pages.mjs prunedSpec). A choice with endpoint facts is
    // shown as its page shows it (shapePage: purpose, shapes, named examples, header audience).
    const facts = referenceNav() ? ENDPOINTS[`${key} ${split.by}=${declared.kind}`] : null;
    const spec = facts ? shapePage(prunedSpec(doc, op.route, method, narrowed), op.route, method, { facts, structure: STRUCTURE, examples: PAGE_EXAMPLES[`${key} ${split.by}=${declared.kind}`] })
      : prunedSpec(doc, op.route, method, narrowed);
    return { ...declared, component, pitch: unfold(schema.description) ?? null, example, spec, facts,
      page: `${dir}/${verb}-${slug}`, specFile: `api-reference/${path.posix.basename(stub)}/${slug}.json` };
  });
  return { ...split, entries };
}

function endpointMap() {
  if (!permissions.operations) return { page: null, nav: null };
  const ops = permissions.operations;
  checkEndpointNames(ops);
  const declared = referenceNav();
  const key = (op) => `${op.method} ${op.route}`;
  const byKey = new Map(ops.map((op) => [key(op), op]));
  const specDoc = JSON.parse(reference.spec ?? '{}');
  const specPaths = specDoc.paths ?? {};
  // One stub page per operation, so the sidebar, the links below and `mint broken-links` all see a
  // real page; Mintlify renders it from the spec.
  const stubPath = (op) => `api-reference/${pageSlug(op.tag)}/${pageSlug(endpointName(op.method, op.route))}`;
  // Each stub links the guide that walks through its operation, named by that guide's own title.
  // A guide with an #anchor is named by that heading, so the link text says where it lands.
  const guideTitle = (guide) => {
    const [page, anchor] = guide.split('#');
    const file = path.join(root, `${page.replace(/^\//, '')}.mdx`);
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    const heading = anchor && [...text.matchAll(/^#{2,4} (.+)$/gm)].map((m) => m[1].trim())
      .find((h) => h.toLowerCase().replace(/[^a-z0-9 -]/g, '').trim().replace(/\s+/g, '-') === anchor);
    const title = anchor ? heading : (text.match(/^title:\s*"([^"]+)"/m) ?? [])[1];
    if (!title) throw new Error(`ENDPOINT_GUIDE_MISSING ${guide}`);
    return title;
  };
  const guideFor = (op) => endpointGuide(op.method, op.route);
  const snippetPath = (op) => `snippets/endpoints/${pageSlug(op.tag)}/${pageSlug(endpointName(op.method, op.route))}.mdx`;
  const needs = (op) => {
    const { scopes, permissions: labels } = permissions.access(op);
    // "None" means no extra permission, never no credential: the call still needs a valid key or token.
    if (labels === 'None') return 'any valid API key or token';
    if (labels !== 'Not applicable') return labels.replace(/<br \/>/g, ' and ');
    if (scopes === 'Session only') return 'a signed-in member';
    // The token exchange authenticates with the service account's own credentials in the body.
    return op.route === '/api/v1/oauth/token' ? "your service account's client id and secret" : 'no API key';
  };
  // The fact row under the method box: what the call needs, whether a retry is safe, whether it pages,
  // and where it is explained. Every endpoint page has the same row, read from the spec.
  const facts = (op, guide = guideFor(op), more = []) => {
    const params = specPaths[op.route]?.[op.method.toLowerCase()]?.parameters ?? [];
    const has = (where, name) => params.some((p) => p.in === where && p.name?.toLowerCase() === name.toLowerCase());
    return [
      `**Needs** ${needs(op)}`,
      ...(has('header', 'Idempotency-Key') ? ['**Retry-safe** with `Idempotency-Key`'] : []),
      ...(has('query', 'cursor') ? ['**Paged** by `cursor`'] : []),
      ...(guide ? [`**Guide** [${guideTitle(guide)}](${guide})`] : []),
      ...more,
    ].join(' · ');
  };
  // The errors an operation answers with: every catalogued code its 4xx/5xx responses name, in their
  // description or as their example's `error`, under that response's status; a code written with its
  // own status ("answers 409 VENUE_QUOTE_SEND_WINDOW_CLOSED instead") goes under that status. A code
  // under a status the catalogue does not give it is a cross-reference, not this response's code, so it
  // is left out; a code the catalogue does not publish (or withholds) has no entry to link, so it is
  // left out too. Closed by default: the title counts toward the page budget, the table does not.
  const answered = (op) => {
    const responses = specPaths[op.route]?.[op.method.toLowerCase()]?.responses ?? {};
    const rows = new Map();
    const add = (status, code) => {
      const row = errorCodes.published.get(code);
      if (!row || (row.status.length && !row.status.includes(Number(status)))) return;
      rows.set(`${status} ${code}`, { status: Number(status), row });
    };
    for (const [status, code] of responseCodes(responses)) add(status, code);
    return { rows, codes: new Set([...rows.values()].map(({ row }) => row.code)), statuses: new Set(Object.keys(responses).map(Number)) };
  };
  const errors = (op) => {
    const { rows } = answered(op);
    if (!rows.size) return [];
    // One entry per code under its status, not a table: a three-column table scrolls sideways at 375 px
    // and splits a 50-character code mid-word. The name may break after an underscore, as on its own page.
    const sorted = [...rows.values()].sort((a, b) => a.status - b.status || (a.row.code < b.row.code ? -1 : 1));
    const statuses = [...new Set(sorted.map(({ status }) => status))];
    const name = (code) => `<code style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>${code.replace(/_/g, '_<wbr />')}</code>`;
    return ['', `<Accordion title="Errors (${sorted.length})">`, '',
      ...statuses.flatMap((status) => [`**${status}**`, '',
        ...sorted.filter((entry) => entry.status === status).map(({ row }) => `- [${name(row.code)}](${errorCodeHref(row.code)})<br />${cell(row.remedy)}`),
        '']),
      '</Accordion>'];
  };
  // The overview of a split operation: its purpose, a table of its choices (each one's pitch is its schema's own
  // description, budgeted by spec-budget), then what every choice shares: the fact row, the endpoint notes and
  // every error the operation answers. The table sits between markers so page-shape can tell spec text from notes.
  const splitOverview = (op, split, { notes, snippet, facts: row, errors: errorLines }) => {
    const name = endpointName(op.method, op.route);
    const operation = specPaths[op.route][op.method.toLowerCase()];
    const noun = split.noun.charAt(0).toUpperCase() + split.noun.slice(1);
    const oneLine = (text) => String(text ?? '').replace(/\s*\n+\s*/g, ' ').replace(/\|/g, '\\|').trim();
    return [
      ...frontmatter({
        title: name,
        sidebarTitle: 'Overview',
        description: `Pick the ${split.noun} you want: its page shows only its fields and an example. What every ${split.noun} shares is below.`,
        keywords: [name.toLowerCase(), `${split.noun}s`, split.by, ...split.entries.map((entry) => entry.name)],
      }),
      '',
      ...(notes ? [`import Notes from '/${snippet}'`, ''] : []),
      `{/* Generated by scripts/sync-contract.mjs from tetrafi-rfq docs/api/integrator/openapi.json (${split.schema}) and scripts/endpoint-names.mjs. Edit the source, then run npm run sync. */}`,
      `{/* operation: ${op.method} ${op.route} */}`,
      '',
      `**\`${op.method} ${op.route}\`** · ${oneLine(operation.description ?? operation.summary)}`,
      '',
      '{/* split-table */}',
      // Two columns, so the table fits a 375 px phone: the choice's reference page, with its guide under it.
      `| ${noun} | What it does |`,
      '| :--- | :--- |',
      ...split.entries.map((entry) => `| [${entry.name}](/${entry.page})${entry.guide ? `<br />[Guide](${entry.guide})` : ''} | ${oneLine(entry.pitch)} |`),
      '{/* /split-table */}',
      '',
      `## What every ${split.noun} shares`,
      '',
      row,
      ...(notes ? ['', '<Notes />'] : []),
      ...errorLines,
      '',
    ].join('\n');
  };
  // A split operation (endpoint-names.mjs ORDER_KINDS): each tag value gets a reference page drawn from its own
  // pruned spec, and the operation's page becomes the overview.
  const splits = new Map(ops.map((op) => [key(op), splitOf(specDoc, op, stubPath(op))]).filter(([, split]) => split));
  // Pages with endpoint facts (scripts/structure/ endpoints) follow template T1. Route (a): Mintlify draws the
  // fields from the page's own shaped spec, with blockAbove's text over them. Route (b), for a multi-shape body (a
  // section's `generatedPages`): the same content generated whole as MDX, at the page's own address, in place of (a).
  const factsOf = (op, kind) => (declared ? ENDPOINTS[kind ? `${key(op)} kind=${kind}` : key(op)] ?? null : null);
  const opLink = (k) => { const o = byKey.get(k); return `[${endpointName(o.method, o.route)}](/${stubPath(o)})`; };
  const beforeYouCall = (op, f, guide, more = []) => {
    const params = specPaths[op.route]?.[op.method.toLowerCase()]?.parameters ?? [];
    const has = (where, name) => params.some((p) => p.in === where && p.name?.toLowerCase() === name.toLowerCase());
    // Before you call: permission, signing, rate class, then the guide. Retry safety is the Idempotency-Key header's
    // own line, paging the cursor parameter's. A call that takes no API key (the token exchange) signs nothing.
    const keyed = (specPaths[op.route]?.[op.method.toLowerCase()]?.security ?? specDoc.security ?? []).some((s) => s && Object.hasOwn(s, 'api_key'));
    return [`**Needs** ${needs(op)}`, ...(keyed ? ['**Signs** [if your key does](/sign-requests)'] : []), `**Rate** [${f.rate}](/reference/rate-limits)`,
      ...(guide ? [`[Guide](${guide})`] : []), ...more].join(' · ');
  };
  // A call that answers its own error format (the token exchange answers RFC 6749 bodies, never ApiError) names those
  // codes in its facts' `ownErrors` { code: { status, meaning, remedy, retryable, href } }; they join the catalogue for
  // that page only and are checked against its spec below. `places: false` marks a write that places nothing at a
  // venue (a webhook, a token, a batch of reads): its table has no "Placed anything?" column, as a read's has none.
  const ownRows = (f) => Object.entries(f.ownErrors ?? {}).map(([c, row]) => [c, { code: c, ...row, status: [row.status], definitelyNotSent: false }]);
  const likelyLines = (op, f) => likelyErrorsTable(f.likely, new Map([...errorCodes.published, ...ownRows(f)]),
    { write: op.method !== 'GET' && f.places !== false, href: (c) => f.ownErrors?.[c]?.href ?? errorCodeHref(c) });
  const routeA = (op, f, { title, sidebarTitle, specFile, guide, more, shapes, notes, allErrors }) => ['---', `title: "${title}"`,
    ...(sidebarTitle ? [`sidebarTitle: "${sidebarTitle}"`] : []), `openapi: "${specFile} ${op.method} ${op.route}"`, '---', '',
    ...(notes ? [`import Notes from '/${snippetPath(op)}'`, ''] : []),
    `{/* Generated by scripts/sync-contract.mjs from the published spec and scripts/structure/ (template T1, route a). Edit those, then run npm run sync. */}`, '',
    ...blockAbove({ facts: f, needs: beforeYouCall(op, f, guide, more), shapes, errors: likelyLines(op, f), next: nextLines(f, opLink),
      allErrors: typeof allErrors === 'string' ? allErrors : null }),
    ...(notes ? ['', '<Notes />'] : []),
    ...(Array.isArray(allErrors) ? allErrors : []), ''].join('\n');
  // Route (b): the answer's object (the view marks it x-tetrafi-object) gives the page its "has every field" link.
  const routeB = (op, f, spec, { title, sidebarTitle, body, needs: row, allErrors, notes = null }) => {
    const responses = spec.paths[op.route][op.method.toLowerCase()].responses ?? {};
    const answer = Object.entries(responses).find(([code, r]) => /^2\d\d$/.test(code) && r?.content?.['application/json'])?.[1];
    return generatedPage({ spec, route: op.route, method: op.method.toLowerCase(), title, sidebarTitle, facts: f, structure: STRUCTURE, needs: row,
      errors: likelyLines(op, f), allErrors, next: nextLines(f, opLink), object: OBJECTS[answer?.content?.['application/json']?.schema?.['x-tetrafi-object']] ?? null,
      generatedFrom: { body, answer: answerComponent(op) }, notes });
  };
  // The 2xx answer's component as rfq names it (the view inlines a trimmed answer), through an alias
  // (`QuotesResponseBody` is `$ref: PairQuoteSet`): its ranks order an envelope answer's fields.
  const rawSpec = JSON.parse(sourceText('integrator/openapi.json') ?? '{}');
  const answerComponent = (op) => {
    const responses = rawSpec.paths?.[op.route]?.[op.method.toLowerCase()]?.responses ?? {};
    const answer = Object.entries(responses).find(([code, r]) => /^2\d\d$/.test(code) && r?.content?.['application/json'])?.[1];
    let name = answer?.content?.['application/json']?.schema?.$ref?.split('/').pop() ?? null;
    for (let hops = 0; name && rawSpec.components?.schemas?.[name]?.$ref && hops < 10; hops += 1) name = rawSpec.components.schemas[name].$ref.split('/').pop();
    return name;
  };
  const viewSpecs = [];
  const stubs = ops.flatMap((op) => {
    const notes = existsSync(path.join(root, snippetPath(op)));
    const split = splits.get(key(op));
    if (split) return [[`${stubPath(op)}.mdx`, splitOverview(op, split, { notes, snippet: snippetPath(op), facts: facts(op), errors: errors(op) })],
      ...split.entries.map((entry) => {
        const every = `**Every ${split.noun}** [${endpointName(op.method, op.route)}](/${stubPath(op)})`;
        const f = entry.facts;
        if (!f) {
          return [`${entry.page}.mdx`, ['---', `title: "${entry.title}"`, `sidebarTitle: "${entry.name}"`,
            `openapi: "${entry.specFile} ${op.method} ${op.route}"`, '---', '', facts(op, entry.guide ?? null, [every]), ''].join('\n')];
        }
        const shapes = STRUCTURE.shapes[entry.component] ?? null;
        const allErrors = `Every error it can answer: [${endpointName(op.method, op.route)}](/${stubPath(op)}#what-every-${pageSlug(split.noun)}-shares).`;
        if (GENERATED_PAGES[`${key(op)} kind=${entry.kind}`]) {
          entry.generated = true;
          return [`${entry.page}.mdx`, routeB(op, f, entry.spec, { title: entry.title, sidebarTitle: entry.name, body: entry.component,
            needs: beforeYouCall(op, f, entry.guide ?? null, [every]), allErrors })];
        }
        return [`${entry.page}.mdx`, routeA(op, f, { title: entry.title, sidebarTitle: entry.name, specFile: entry.specFile, guide: entry.guide ?? null, shapes, allErrors })];
      })];
    const f = factsOf(op);
    if (f) {
      const method = op.method.toLowerCase();
      const viewFile = `api-reference/views/${pageSlug(endpointName(op.method, op.route))}.json`;
      const spec = shapePage(prunedSpec(specDoc, op.route, method, structuredClone(specPaths[op.route][method])), op.route, method,
        { facts: f, structure: STRUCTURE, examples: PAGE_EXAMPLES[key(op)] });
      if (GENERATED_PAGES[key(op)]) {
        const bodyRef = specPaths[op.route][method].requestBody?.content?.['application/json']?.schema?.$ref;
        return [[`${stubPath(op)}.mdx`, routeB(op, f, spec, { title: endpointName(op.method, op.route), body: bodyRef ? bodyRef.split('/').pop() : null,
          needs: beforeYouCall(op, f, guideFor(op)), allErrors: errors(op), notes: notes ? snippetPath(op) : null })]];
      }
      viewSpecs.push([viewFile, `${JSON.stringify(spec, null, 2)}\n`]);
      // A body with named shapes (or rules) shows them above the fields, as a split page's does.
      const body = specPaths[op.route][method].requestBody?.content?.['application/json']?.schema?.$ref?.split('/').pop();
      return [[`${stubPath(op)}.mdx`, routeA(op, f, { title: endpointName(op.method, op.route), specFile: viewFile, guide: guideFor(op),
        shapes: (body && STRUCTURE.shapes[body]) ?? null, notes, allErrors: errors(op) })]];
    }
    return [[`${stubPath(op)}.mdx`, ['---', `title: "${endpointName(op.method, op.route)}"`, `openapi: "api-reference/openapi.json ${op.method} ${op.route}"`, '---', '',
      ...(notes ? [`import Notes from '/${snippetPath(op)}'`, ''] : []),
      facts(op), ...(notes ? ['', '<Notes />'] : []), ...errors(op), ''].join('\n')]];
  });
  // Object pages (fields.mjs OBJECTS): what it is, its states, its essentials, every field by purpose; returned by
  // every operation whose answer the view trimmed to it.
  const objectPages = declared ? Object.entries(OBJECTS).map(([name, object]) => {
    const returnedBy = ops.filter((op) => Object.values(specPaths[op.route]?.[op.method.toLowerCase()]?.responses ?? {}).some((r) => {
      const schema = r?.content?.['application/json']?.schema;
      return schema?.['x-tetrafi-object'] === name || Object.values(schema?.properties ?? {}).some((p) => (p.items ?? p)?.['x-tetrafi-object'] === name);
    })).map((op) => opLink(key(op)));
    return [`${object.page.replace(/^\//, '')}.mdx`, objectPage({ spec: specDoc, name, object, ranks: STRUCTURE.ranks[name] ?? null, returnedBy,
      webhooks: (object.webhooks ?? []).map((e) => `[\`${e}\`](/reference/webhook-events#${e})`) })];
  }) : [];
  if (declared) {
    const operationKeys = new Set(ops.map(key));
    const own = Object.entries(ENDPOINTS).filter(([, f]) => f.ownErrors);
    const problems = checkStructure(specDoc, { ranks: STRUCTURE.ranks, objects: OBJECTS, shapes: STRUCTURE.shapes, endpoints: ENDPOINTS,
      operations: operationKeys, events: webhookEvents.events ?? new Set(), catalogue: new Map([...errorCodes.published, ...own.flatMap(([, f]) => ownRows(f))]),
      codesOf: (k) => answered(byKey.get(k)),
      examples: EXAMPLE_CHECKS });
    // An own error code is a value of the call's own error body's `error`, named in the description of its status, and
    // listed only on that call's page.
    for (const [k, f] of Object.entries(ENDPOINTS)) {
      for (const c of f.likely) if (!errorCodes.published.has(c) && !f.ownErrors?.[c]) problems.push(`ENDPOINT_FACTS_UNKNOWN ${k} likely ${c} (neither catalogued nor in its ownErrors)`);
      const responses = specPaths[k.split(' ')[1]]?.[k.split(' ')[0].toLowerCase()]?.responses ?? {};
      for (const [c, row] of Object.entries(f.ownErrors ?? {})) {
        const response = responses[String(row.status)];
        const body = response?.content?.['application/json']?.schema;
        const named = specDoc.components.schemas[body?.$ref?.split('/').pop()]?.properties?.error;
        const values = specDoc.components.schemas[named?.$ref?.split('/').pop()]?.enum ?? named?.enum ?? [];
        if (!values.includes(c) || !new RegExp(`\\b${c}\\b`).test(response?.description ?? '')) problems.push(`ENDPOINT_OWN_ERROR_UNKNOWN ${k} ${c} (not an error value its ${row.status} answer names)`);
        if (!f.likely.includes(c)) problems.push(`ENDPOINT_OWN_ERROR_UNUSED ${k} ${c} (list it in likely or drop it)`);
      }
    }
    for (const page of Object.keys(GENERATED_PAGES)) if (!ENDPOINTS[page]) problems.push(`GENERATED_PAGE_WITHOUT_FACTS ${page} (route b needs its endpoints entry)`);
    for (const object of Object.values(OBJECTS)) for (const event of object.webhooks ?? []) if (!(webhookEvents.events ?? new Set()).has(event)) problems.push(`OBJECT_WEBHOOK_UNKNOWN ${event}`);
    if (problems.length) throw new Error(`STRUCTURE_INVALID scripts/structure/ names what the spec does not have:\n${problems.join('\n')}`);
  }
  // A choice generated whole (route b) names no spec file, so none is written for it.
  const splitSpecs = [...splits.values()].flatMap((split) => split.entries.filter((entry) => !entry.generated).map((entry) => [entry.specFile, `${JSON.stringify(entry.spec, null, 2)}\n`]))
    .concat(viewSpecs, objectPages);
  const seen = new Set();
  for (const [file] of stubs) {
    if (seen.has(file)) throw new Error(`ENDPOINT_PAGE_DUPLICATE ${file}`);
    seen.add(file);
  }
  // Sections in declared order; under a fixture spec, one section per tag.
  const sections = declared ?? [...new Set(ops.map((op) => op.tag))].map((tag) => ({
    section: tagTitle(tag), purpose: '', items: [{ resource: tagTitle(tag), ops: ops.filter((op) => op.tag === tag).map((op) => [key(op), endpointName(op.method, op.route)]) }],
  }));
  // A resource's intro and a section's overview read "Overview" in the sidebar, never the group's name again.
  for (const page of sections.flatMap((s) => [s.overview, ...s.items.map((item) => item.intro)]).filter(Boolean)) {
    if (!/^sidebarTitle:\s*"Overview"\s*$/m.test(frontmatterOf(page))) throw new Error(`REFERENCE_INTRO_TITLE ${page} (set sidebarTitle: "Overview")`);
  }
  // The error pages' group lists exactly the pages this run generates, in their order, so an area
  // added, renamed or merged in AREAS is never missing from the sidebar or left there as a dead page.
  const errorGroup = sections.flatMap((s) => s.items).find((item) => item.intro === 'reference/error-codes');
  if (errorGroup && errorCodes.pages) {
    const want = errorCodes.pages.map(([file]) => file.replace(/\.mdx$/, ''));
    if (JSON.stringify(errorGroup.pages ?? []) !== JSON.stringify(want)) throw new Error(`REFERENCE_ERROR_PAGES_MISMATCH list these in endpoint-names.mjs, in order: ${want.join(', ')}`);
  }
  // A split operation is a group of its own: the overview, then one page per tag value in declared order.
  const opPages = (k) => {
    const split = splits.get(k);
    const stub = stubPath(byKey.get(k));
    return split ? { group: endpointName(byKey.get(k).method, byKey.get(k).route), pages: [stub, ...split.entries.map((entry) => entry.page)] } : stub;
  };
  const resourcePages = (r) => [...(r.intro ? [r.intro] : []), ...(r.object ? [r.object] : []), ...r.ops.map(([k]) => opPages(k)), ...(r.pages ?? [])];
  // Under a fixture spec each tag is one flat group of its stubs.
  const nav = !declared ? sections.map((s) => ({ group: s.section, pages: s.items[0].ops.map(([k]) => opPages(k)) })) : sections.map((s) => ({
    group: s.section,
    pages: [...(s.overview ? [s.overview] : []), ...s.items.flatMap((item) => {
      if (typeof item === 'string') { frontmatterOf(item); return [item]; }
      return [{ group: item.resource, pages: resourcePages(item) }];
    })],
  }));
  const sectionOps = (s) => s.items.filter((item) => typeof item === 'object').flatMap((r) => r.ops.map(([k]) => byKey.get(k)));
  const listed = sections.filter((s) => sectionOps(s).length);
  const page = [
    ...frontmatter({
      title: 'Endpoints at a glance',
      sidebarTitle: 'All endpoints',
      description: `All ${ops.length} API operations by section, with the scopes each needs and the guide that walks through it.`,
      keywords: ['endpoints', 'API operations', 'routes', 'endpoint list', 'scopes'],
    }),
    '',
    '{/* Generated by scripts/sync-contract.mjs from tetrafi-rfq docs/api/integrator/openapi.json and scripts/endpoint-names.mjs. Edit the source, then run npm run sync. */}',
    '',
    `Every call, one row each, in sidebar order. Paths are relative to the [base URL](/reference/conventions#requests); \`…\` stands for \`${WORKSPACE_PREFIX}\`. A call's page has its parameters, responses and a request you can try; [Permissions](/reference/permissions) explains the scopes. First trade? Start with the [Quickstart](/quickstart).`,
    '',
    '| Section | Calls | What for |',
    '| :--- | :--- | :--- |',
    ...listed.map((s) => `| [${s.section}](#${pageSlug(s.section)}) | ${sectionOps(s).length} | ${s.purpose} |`),
    '',
    ...listed.flatMap((s) => [
      `## ${s.section}`,
      '',
      '| Endpoint | Method and path | API-key scopes |',
      '| :--- | :--- | :--- |',
      ...sectionOps(s).map((op) => {
        const shown = op.route.replace(WORKSPACE_PREFIX, '…');
        return `| [${endpointName(op.method, op.route)}](/${stubPath(op)}) | ${op.method} ${permissions.code(shown)} | ${permissions.access(op).scopes} |`;
      }),
      '',
    ]),
  ].join('\n');
  const splitGaps = [...splits.entries()].flatMap(([k, split]) => split.entries.flatMap((entry) => [
    ...(entry.pitch ? [] : [`SPLIT_PITCH_MISSING ${k} ${split.by} ${entry.kind} (${entry.component} has no description)`]),
    ...(entry.example === undefined ? [`SPLIT_EXAMPLE_MISSING ${k} ${split.by} ${entry.kind} (${entry.component} has no example; the page shows one Mintlify draws from the schema)`] : []),
  ]));
  return { page, nav, stubs, splitSpecs, splitGaps, declared: Boolean(declared) };
}
const endpoints = endpointMap();
// The Guides tab is skimmed by its sidebar: a group that holds subgroups has at most one page of its own,
// first (its overview), never a lone page between groups; and every page names itself in the sidebar with
// a short noun of at most three words, an acronym in brackets not counted ("Good till date (GTD)"). The
// page's title stays the task it walks through.
function checkGuidesNav(doc) {
  const guides = doc.navigation?.tabs?.find((t) => t.tab === 'Guides');
  if (!guides) return;
  const walk = (group) => {
    const own = group.pages.filter((p) => typeof p === 'string');
    const nested = group.pages.filter((p) => typeof p !== 'string');
    if (nested.length && (own.length > 1 || (own.length && typeof group.pages[0] !== 'string'))) {
      throw new Error(`GUIDES_LONE_PAGE ${group.group}: ${own.join(', ')} (put it in a group, or make it the group's first page)`);
    }
    for (const page of own) {
      const title = (frontmatterOf(page).match(/^sidebarTitle:\s*"([^"]+)"\s*$/m) ?? [])[1];
      if (!title) throw new Error(`GUIDES_SIDEBAR_TITLE_MISSING ${page} (set sidebarTitle: a short noun)`);
      if (title.replace(/\s*\([^)]*\)$/, '').split(/\s+/).length > 3) throw new Error(`GUIDES_SIDEBAR_TITLE_LONG ${page}: "${title}" (at most 3 words, an acronym in brackets aside)`);
    }
    nested.forEach(walk);
  };
  guides.groups.forEach(walk);
}
// docs.json keeps its hand-written navigation; the API reference tab is generated whole from the declaration.
function docsJson() {
  if (!endpoints.nav) return null;
  const doc = JSON.parse(readFileSync(path.join(root, 'docs.json'), 'utf8'));
  const tab = doc.navigation?.tabs?.find((t) => t.tab === 'API reference');
  if (!tab) throw new Error('DOCS_JSON_API_REFERENCE_TAB_MISSING');
  checkGuidesNav(doc);
  if (endpoints.declared) {
    tab.groups = endpoints.nav;
  } else {
    // A fixture spec: its tag groups replace the generated groups among the hand-written ones.
    const generated = (g) => g.openapi || (g.pages?.length && g.pages.every((p) => (typeof p === 'string' ? p.startsWith('api-reference/') : generated(p))));
    const first = tab.groups.findIndex(generated);
    if (first < 0) throw new Error('DOCS_JSON_ENDPOINT_GROUPS_MISSING');
    const kept = tab.groups.filter((g) => !generated(g));
    kept.splice(first, 0, ...endpoints.nav);
    tab.groups = kept;
  }
  return `${JSON.stringify(doc, null, 2)}\n`;
}

// The asset classes a page names come from the spec's AssetKind, the `kind` of every
// GET /api/v1/assets entry, so the site never lists a class the API does not return.
function assetKindsSnippet() {
  if (!reference.spec) return null;
  const schemas = JSON.parse(reference.spec).components?.schemas ?? {};
  // A spec without the assets entry schema publishes no asset list to describe.
  if (!schemas.AssetEntry) return null;
  const kinds = listedValues(schemas.AssetKind);
  if (!Array.isArray(kinds) || !kinds.length || kinds.some((kind) => typeof kind !== 'string')) throw new Error('ASSET_KIND_ENUM_MISSING');
  const kindRef = schemas.AssetEntry?.properties?.kind;
  const refs = [kindRef?.$ref, ...(kindRef?.allOf ?? []).map((part) => part.$ref)];
  if (!refs.includes('#/components/schemas/AssetKind')) throw new Error('ASSET_ENTRY_KIND_NOT_ASSET_KIND');
  const list = kinds.map((kind) => `\`${kind}\``);
  return [
    '{/* Generated by scripts/sync-contract.mjs from tetrafi-rfq docs/api/integrator/openapi.json (AssetKind). Edit the source, then run npm run sync. */}',
    '',
    `Every asset \`GET /api/v1/assets\` lists carries a \`kind\`: ${list.slice(0, -1).join(', ')} or ${list.at(-1)}. The list can grow: treat a value you do not know as other ([Conventions](/reference/conventions#values)).`,
    '',
  ].join('\n');
}

// The network table comes from the production deployment registry (tetrafi-contracts
// deployments/mainnet.json at its committed HEAD), projected as rfq's GET /api/v1/networks projects it
// (its `registry_networks`): a chain with a non-zero chainId, its
// CAIP-2 id (declared `caip2`, else `eip155:<chainId>` for an EVM kind; never guessed otherwise), a family
// its kind maps to, its display name, and its native currency's symbol. A chain whose id or family is not
// named is left out, as the API leaves it out. TETRAFI_REGISTRY_FILE overrides the source file (tests).
const contractsRoot = path.join(root, '..', 'tetrafi-contracts');
function registryText() {
  if (process.env.TETRAFI_REGISTRY_FILE) return readFileSync(process.env.TETRAFI_REGISTRY_FILE, 'utf8');
  // Scratch copies and tests without a registry publish no network table.
  if (process.env.TETRAFI_RFQ_API_DOCS || !existsSync(path.join(contractsRoot, '.git'))) return null;
  try {
    return execFileSync('git', ['-C', contractsRoot, 'show', 'HEAD:deployments/mainnet.json'],
      { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    throw new Error('REGISTRY_SOURCE_UNREADABLE deployments/mainnet.json at tetrafi-contracts HEAD');
  }
}
// rfq normalize_chain_kind aliases, then NetworkFamily::of_kind. An absent chainKind is EVM.
const NETWORK_FAMILY = { '': 'evm', evm: 'evm', 'external-evm': 'evm', external: 'evm', svm: 'svm', solana: 'svm',
  tron: 'tron', tvm: 'tron', cosmos: 'cosmos', cosmwasm: 'cosmos', bitcoin: 'bitcoin', near: 'near' };
const EVM_KINDS = new Set(['', 'evm', 'external-evm', 'external']);
// rfq chain_display_name: a slug ("base-sepolia") reads "Base Sepolia"; a name with a capital or a space is kept.
const displayName = (name) => (/[A-Z ]/.test(name) ? name
  : name.split('-').filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(' '));
function networksSnippet() {
  const text = registryText();
  if (text === null) return null;
  const chains = JSON.parse(text).chains;
  if (!Array.isArray(chains) || !chains.length) throw new Error('REGISTRY_CHAINS_MISSING deployments/mainnet.json');
  const rows = new Map();
  for (const chain of chains) {
    if (!Number.isInteger(chain.chainId) || chain.chainId === 0) continue;
    const kind = typeof chain.chainKind === 'string' ? chain.chainKind.trim().toLowerCase() : '';
    const family = NETWORK_FAMILY[kind];
    const id = chain.caip2 || (EVM_KINDS.has(kind) ? `eip155:${chain.chainId}` : null);
    if (!family || !id) continue;
    // Production lists main networks only; a chain the registry marks as a testnet is not one.
    if (chain.isTestnet === true) continue;
    const name = typeof chain.name === 'string' && chain.name.trim() ? displayName(chain.name.trim()) : id;
    const native = chain.nativeCurrency?.symbol;
    if (!rows.has(id)) rows.set(id, { id, name, family, native: typeof native === 'string' ? native : null });
  }
  if (!rows.size) throw new Error('REGISTRY_NETWORKS_EMPTY deployments/mainnet.json names no network');
  const sorted = [...rows.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return [
    '{/* Generated by scripts/sync-contract.mjs from tetrafi-contracts deployments/mainnet.json. Edit the source, then run npm run sync. */}',
    '',
    '| Network | CAIP-2 | Family | Native asset |',
    '| --- | --- | --- | --- |',
    ...sorted.map((row) => `| ${row.name} | \`${row.id}\` | \`${row.family}\` | ${row.native ? `\`${row.native}\`` : 'none'} |`),
    '',
  ].join('\n');
}

const outputs = [['compatibility.mdx', compatibilityPage()]];
const assetKinds = assetKindsSnippet();
if (assetKinds) outputs.push([path.join('snippets', 'generated', 'asset-kinds.mdx'), assetKinds]);
const networks = networksSnippet();
if (networks) outputs.push([path.join('snippets', 'generated', 'networks.mdx'), networks]);
if (reference.spec) outputs.push([path.join('api-reference', 'openapi.json'), reference.spec]);
// The order-check vectors (one case per check and bound, with the answer each gets) are published as rfq wrote
// them, under the same leak rules as the spec; withheld, never scrubbed.
const orderChecks = (() => {
  const raw = sourceText('integrator/order-checks.vectors.json');
  if (raw === null) return { text: null, withheld: 'not published yet' };
  const hits = scanText(raw, rulesFor(root, allowedInternalNames(path.join(source, 'integrator', 'order-checks.vectors.json'))));
  if (hits.length) return { text: null, withheld: `${hits.length} leak hits (${[...new Set(hits.map((h) => h.match))].slice(0, 5).join(', ')})` };
  return { text: `${JSON.stringify(JSON.parse(raw), null, 2)}\n`, withheld: null };
})();
if (orderChecks.text) outputs.push([path.join('api-reference', 'order-checks.vectors.json'), orderChecks.text]);
// The changelog page's newest entries come from the changelog the export assembles, so it never lags.
// It is for readers of the published reference: an entry about anything else is left out, and the sync says which.
const changelog = (() => {
  const text = sourceText('CHANGELOG.md');
  if (!text || !reference.spec || !existsSync(path.join(root, 'changelog.mdx'))) return null;
  const catalogue = JSON.parse(sourceText('openapi.json') ?? '{}')['x-tetrafi-webhook-event-catalogue'];
  return readerEntries(text, publishedReference({ spec: JSON.parse(sourceText('integrator/openapi.json')),
    errorCodes: JSON.parse(sourceText('integrator/error-codes.json') ?? '{}'),
    webhookEvents: (catalogue?.events ?? []).filter((row) => row.subscribable === true).map((row) => row.event) }));
})();
if (changelog) outputs.push(['changelog.mdx', changelogPage(readFileSync(path.join(root, 'changelog.mdx'), 'utf8'), changelog.shown)]);
if (errorCodes.page) outputs.push([path.join('reference', 'error-codes.mdx'), errorCodes.page], ...errorCodes.pages, ['error-anchor.js', errorAnchorScript()]);
if (webhookEvents.page) outputs.push([path.join('reference', 'webhook-events.mdx'), webhookEvents.page]);
if (permissions.page) outputs.push([path.join('reference', 'permissions.mdx'), permissions.page]);
if (endpoints.page) outputs.push([path.join('reference', 'endpoints.mdx'), endpoints.page], ['docs.json', docsJson()], ...endpoints.stubs, ...endpoints.splitSpecs);
// An operation page (or a split page's spec) the spec no longer has is stale: archive it.
const apiPages = () => (existsSync(path.join(root, 'api-reference')) ? readdirSync(path.join(root, 'api-reference'), { withFileTypes: true }) : [])
  .filter((entry) => entry.isDirectory() && entry.name !== 'intros')
  .flatMap((dir) => readdirSync(path.join(root, 'api-reference', dir.name)).filter((f) => f.endsWith('.mdx') || f.endsWith('.json')).map((f) => `api-reference/${dir.name}/${f}`));
const staleEndpointPages = endpoints.stubs ? apiPages().filter((f) => ![...endpoints.stubs, ...endpoints.splitSpecs].some(([stub]) => stub === f)) : [];
// An area page AREAS no longer names (renamed or merged) is stale too.
const staleErrorPages = errorCodes.pages && existsSync(path.join(root, 'reference', 'errors'))
  ? readdirSync(path.join(root, 'reference', 'errors')).filter((f) => f.endsWith('.mdx')).map((f) => `reference/errors/${f}`)
    .filter((f) => !errorCodes.pages.some(([page]) => page === f)) : [];

const staleReference = !reference.spec && existsSync(path.join(root, 'api-reference', 'openapi.json'));
const staleErrorCodes = !errorCodes.page && existsSync(path.join(root, 'reference', 'error-codes.mdx'));
const staleWebhookEvents = !webhookEvents.page && existsSync(path.join(root, 'reference', 'webhook-events.mdx'));
const stalePermissions = !permissions.page && existsSync(path.join(root, 'reference', 'permissions.mdx'));
function reportWithheld() {
  if (changelog) for (const line of leftOutReport(changelog)) console.log(line);
  if (reference.withheld) console.log(`REFERENCE_WITHHELD ${reference.withheld}`);
  if (orderChecks.withheld) console.log(`ORDER_CHECKS_WITHHELD ${orderChecks.withheld}`);
  if (errorCodes.withheld) console.log(`ERROR_CODES_WITHHELD ${errorCodes.withheld}`);
  for (const hit of errorCodes.hits) console.log(`ERROR_CODE_ROW_WITHHELD ${hit.row} ${hit.rule}`);
  for (const row of errorCodes.unexplained ?? []) console.log(`ERROR_CODE_ROW_UNEXPLAINED ${row} (record why in samples/withheld-rows.json, or fix the API text)`);
  if (webhookEvents.withheld) console.log(`WEBHOOK_EVENTS_WITHHELD ${webhookEvents.withheld}`);
  for (const hit of webhookEvents.hits) console.log(`WEBHOOK_EVENT_ROW_WITHHELD ${hit.row} ${hit.rule}`);
  for (const row of webhookEvents.unexplained ?? []) console.log(`WEBHOOK_EVENT_ROW_UNEXPLAINED ${row} (record why in samples/withheld-rows.json, or fix the API text)`);
  if (permissions.withheld) console.log(`PERMISSIONS_WITHHELD ${permissions.withheld}`);
  if (permissions.scopesNotExported) console.log('SCOPES_NOT_EXPORTED permission matrix is not yet available');
  // A split choice without its own pitch or example is the spec's gap: reported, never filled in here.
  for (const gap of endpoints.splitGaps ?? []) console.log(gap);
  for (const scope of permissions.missingLabels) console.log(`SCOPE_LABEL_MISSING ${scope}`);
}
// --only <file> (repeatable) writes or checks just the named outputs and leaves every other generated
// file alone, so one page can be regenerated while the rest wait for a newer contract export. A name
// that is not an output of this run (a typo, or a page withheld) refuses the run rather than doing nothing.
export function onlyOutputs(argv, files) {
  const named = argv.flatMap((arg, i) => (arg === '--only' ? [argv[i + 1]] : arg.startsWith('--only=') ? [arg.slice(7)] : []));
  if (!named.length) return null;
  const known = new Set(files);
  const wanted = new Set();
  for (const name of named) {
    if (!name || name.startsWith('--')) throw new Error('SYNC_ONLY_VALUE_MISSING --only needs an output file, e.g. --only reference/error-codes.mdx');
    const file = path.normalize(name).replace(/^\.\//, '');
    if (!known.has(file)) throw new Error(`SYNC_ONLY_UNKNOWN_OUTPUT ${name} is not an output of this run (outputs include ${[...known].filter((f) => !f.startsWith('api-reference/')).join(', ')})`);
    wanted.add(file);
  }
  return wanted;
}
const only = onlyOutputs(process.argv.slice(2), outputs.map(([file]) => file));
const drift = outputs.filter(([file, content]) => !existsSync(path.join(root, file)) || readFileSync(path.join(root, file), 'utf8') !== content);
if (only) {
  const selected = outputs.filter(([file]) => only.has(file));
  const unexplained = only.has(path.join('reference', 'error-codes.mdx')) ? errorCodes.unexplained ?? [] : [];
  for (const row of unexplained) console.log(`ERROR_CODE_ROW_UNEXPLAINED ${row} (record why in samples/withheld-rows.json, or fix the API text)`);
  if (check) {
    const drifted = drift.filter(([file]) => only.has(file));
    for (const [file] of drifted) console.log(`CONTRACT_DRIFT ${file}`);
    console.log(`sync-contract --check --only: ${selected.length} files, ${drifted.length} drifted`);
    process.exit(drifted.length || unexplained.length ? 1 : 0);
  }
  for (const [file, content] of selected) {
    writeIfChanged(file, content);
  }
  console.log(`sync-contract --only: wrote ${selected.length} files`);
  process.exit(unexplained.length ? 1 : 0);
}
if (check) {
  for (const [file] of drift) console.log(`CONTRACT_DRIFT ${file}`);
  if (staleReference) console.log('CONTRACT_DRIFT api-reference/openapi.json (present while the reference is withheld)');
  if (staleErrorCodes) console.log('CONTRACT_DRIFT reference/error-codes.mdx (present while the error codes are withheld)');
  if (staleWebhookEvents) console.log('CONTRACT_DRIFT reference/webhook-events.mdx (present while the webhook events are withheld)');
  if (stalePermissions) console.log('CONTRACT_DRIFT reference/permissions.mdx (present while the permissions are withheld)');
  for (const file of staleEndpointPages) console.log(`CONTRACT_DRIFT ${file} (no current operation has this page: renamed or removed; archive it)`);
  for (const file of staleErrorPages) console.log(`CONTRACT_DRIFT ${file} (no error-code area has this page: renamed or merged; archive it)`);
  reportWithheld();
  console.log(`sync-contract --check: ${outputs.length} files, ${drift.length} drifted`);
  process.exit(drift.length || staleEndpointPages.length || staleErrorPages.length || staleReference || errorCodes.withheld || staleErrorCodes || errorCodes.unexplained?.length || staleWebhookEvents || webhookEvents.unexplained?.length || stalePermissions || permissions.missingLabels.length ? 1 : 0);
}
for (const [file, content] of outputs) {
  writeIfChanged(file, content);
}
reportWithheld();
if (staleReference) {
  console.log('api-reference/openapi.json is present while the reference is withheld; archive it: mv api-reference/openapi.json .archive/api-reference/');
  process.exitCode = 1;
}
if (staleErrorCodes) console.log('reference/error-codes.mdx is present while the error codes are withheld; archive it before publishing.');
if (errorCodes.withheld || staleErrorCodes) process.exitCode = 1;
if (stalePermissions) {
  console.log('reference/permissions.mdx is present while the permissions are withheld; archive it before publishing.');
  process.exitCode = 1;
}
for (const file of staleEndpointPages) {
  console.log(`${file} is not a current operation page (renamed or removed); archive it.`);
  process.exitCode = 1;
}
for (const file of staleErrorPages) {
  console.log(`${file} is not a current error-code area page (renamed or merged); archive it.`);
  process.exitCode = 1;
}
console.log(`sync-contract: wrote ${outputs.length} files`);
