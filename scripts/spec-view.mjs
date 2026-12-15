// The published API reference's view of the integrator spec (api-reference/openapi.json).
//
// The rfq spec is correct OpenAPI 3.1; Mintlify draws some of its correct shapes badly, and draws every field at
// full length in the spec's order. This is the one place the docs adapt them. It changes how the spec is shown,
// never what it says:
//   1. Prose: a description's hard-wrapped lines (doc comments wrap at ~120 columns) are joined into paragraphs.
//      Mintlify renders a single newline as a line break, which cut sentences in the middle. Blank lines, list
//      items, table rows and code fences keep their breaks.
//   2. "X or null" (`oneOf`/`anyOf` of one schema and `{type: null}`) shows as X with its type union kept
//      (`type: [T, "null"]`, drawn "T | null"). Mintlify drew the composite as two tabs "Option 1 / Option 2",
//      the second empty. A referenced X keeps its reference (`allOf`) beside the union.
//   3. An open value set (`anyOf` of an enum and a plain string, how the projection marks every response enum
//      open) shows as the enum's known values. That every response value set is open is stated once, in
//      reference/conventions.
//   4. A real choice (`oneOf`/`anyOf` of several schemas) names each option: its `kind`/`type` constant when
//      it has one ("Market", "Take profit", "TWAP"), else its component name without the parent's prefix.
//      Mintlify otherwise labels them "Option 1 … Option 10".
//      A one-option choice (`Order` is `oneOf [OrderBasic]`) is inlined: one tab with no alternative is noise.
//      A validation-only branch (`{not: …}`, the "whole block or none of it" predicate of an optional flattened
//      object) is hidden; the node keeps the block and says so in `x-tetrafi-constraints`.
//   5. Auth: an operation that takes an API key shows only the API key. Member sessions (bearer) are the app's
//      and are described on the Authentication page; two schemes made every page open on a switcher.
//   6. Order: an object's properties read required, then essential, common, rare, and inside each rank by
//      purpose (identity, what, how much, price, status, …, paging). Ranks are derived (required is essential,
//      the rest common) unless scripts/structure/fields.mjs ranks the object by hand.
//   7. Layers: a long description keeps its first sentence as the lead and puts the rest in a closed
//      `<details>` toggle titled by what is inside ("Rules", "What each value means", "When it is empty"), one
//      bullet per sentence. A closing fixed-form "Null when …"/"Absent when …" sentence stays visible, last.
//      Operation descriptions (the page subtitle) are left whole.
//   8. Answers: an operation that answers an object with its own object page (fields.mjs `objects`) shows that
//      object's essential fields, and its answer's description links the object page; a list shows one item so.
// Nothing here may drop a field, a value or an operation, and no sentence is deleted: spec-view.test.mjs pins
// each rule. The full objects stay in components, where object pages and the text export read them.

const ACRONYMS = new Map([['twap', 'TWAP'], ['oco', 'OCO'], ['oto', 'OTO'], ['rfq', 'RFQ'], ['gtd', 'GTD'], ['ioc', 'IOC'], ['fok', 'FOK'], ['gtc', 'GTC'], ['otc', 'OTC'], ['kyc', 'KYC'], ['api', 'API'], ['id', 'ID'], ['url', 'URL']]);

// `takeProfit` → "Take profit", `twap` → "TWAP", `OrderRequestBodyStop` → "Stop".
export function humanize(token) {
  const words = String(token).replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim().split(/\s+/).filter(Boolean);
  return words.map((word, i) => {
    const lower = word.toLowerCase();
    if (ACRONYMS.has(lower)) return ACRONYMS.get(lower);
    return i === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
  }).join(' ');
}

const BLOCK_START = /^\s*(?:[-*+]\s|\d+[.)]\s|\||#|>|```)/;

// Joins hard-wrapped lines into paragraphs; keeps paragraph breaks, lists, tables and code fences.
export function unwrapProse(text) {
  if (typeof text !== 'string' || !text.includes('\n')) return text;
  const out = [];
  let inFence = false;
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) { inFence = !inFence; out.push(line); continue; }
    if (inFence) { out.push(line); continue; }
    const previous = out.length ? out[out.length - 1] : null;
    const joinable = previous !== null && previous.trim() !== '' && line.trim() !== '' &&
      !BLOCK_START.test(line) && !/^\s*\|/.test(previous) && !/^\s*```/.test(previous) && !/^\s*#/.test(previous);
    if (joinable) out[out.length - 1] = `${previous.replace(/\s+$/, '')} ${line.trim()}`;
    else out.push(line);
  }
  return out.join('\n');
}

// ---- Rule 7: layers ------------------------------------------------------------------------------------------

// A description longer than this many words, with more than one sentence, folds all but its lead.
export const LEAD_FOLD_WORDS = 25;
const wordCount = (text) => (String(text).match(/\S+/g) ?? []).length;
// "Null when …", "Absent on …", "Empty before …": the fixed form a field states when it can be empty.
export const NULL_WHEN = /^(?:Null|Absent|Empty)\s+(?:when|on|otherwise|for|where|before|until|while|only|with|without|once|unless|under|off|if|elsewhere|after|in|outside)\b/;

// Splits one paragraph into sentences at ". " / "! " / "? " before a capital, a backtick, a quote or a bracket.
// Code spans, links and abbreviations never split.
export function splitSentences(paragraph) {
  const held = [];
  const masked = paragraph
    .replace(/`[^`]*`|\[[^\]]*\]\([^)]*\)|\b(?:e\.g|i\.e|etc|vs|cf|approx|incl|No|no)\.(?=\s)/g, (span) => { held.push(span); return `\u0000${held.length - 1}\u0000`; });
  const parts = masked.split(/(?<=[.!?])\s+(?=[A-Z`"'(\[*\u0000])/);
  return parts.map((part) => part.replace(/\u0000(\d+)\u0000/g, (_, i) => held[Number(i)]).trim()).filter(Boolean);
}

// What the folded part holds, so the toggle's title says it ("never More or Details").
function summaryFor(rest, values = []) {
  const named = values.filter((v) => rest.includes(`\`${v}\``)).length;
  if (values.length && named >= Math.min(2, values.length)) return 'What each value means';
  const codes = new Set(rest.match(/\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b/g) ?? []);
  if (codes.size >= 2) return 'What each code means';
  return 'Rules';
}

// Lead, then (when there is one) the closing "Null when …" sentence, then everything else in a closed toggle.
// Already-layered text, short text and one-sentence text are returned as they are.
// `values` are the field's listed values, if it has any (a toggle that explains them is titled so).
export function layerDescription(text, values = []) {
  if (typeof text !== 'string' || text.includes('<details') || wordCount(text) <= LEAD_FOLD_WORDS) return text;
  const blocks = text.split(/\n{2,}/);
  if (BLOCK_START.test(blocks[0]) || blocks[0].includes('\n')) return text;
  const sentences = splitSentences(blocks[0]);
  const lead = sentences.shift();
  const restBlocks = blocks.slice(1);
  if (!sentences.length && !restBlocks.length) return text;
  // The closing empty-case sentence: the last sentence of the last plain paragraph.
  let nullWhen = null;
  const lastPlain = restBlocks.length ? restBlocks[restBlocks.length - 1] : null;
  if (!lastPlain && NULL_WHEN.test(sentences[sentences.length - 1] ?? '')) nullWhen = sentences.pop();
  else if (lastPlain && !BLOCK_START.test(lastPlain) && !lastPlain.includes('\n')) {
    const tail = splitSentences(lastPlain);
    if (NULL_WHEN.test(tail[tail.length - 1] ?? '')) {
      nullWhen = tail.pop();
      if (tail.length) restBlocks[restBlocks.length - 1] = tail.join(' ');
      else restBlocks.pop();
    }
  }
  const folded = [
    ...(sentences.length > 1 ? [sentences.map((s) => `- ${s}`).join('\n')] : sentences),
    ...restBlocks,
  ];
  // A short closing "when empty" line with nothing else to fold stays visible; a long one folds on its own.
  if (!folded.length) {
    if (!nullWhen) return text;
    if (wordCount(nullWhen) <= 20) return `${lead}\n\n${nullWhen}`;
    return `${lead}\n\n<details><summary>When it is empty</summary>\n\n${nullWhen}\n\n</details>`;
  }
  const visible = nullWhen && wordCount(nullWhen) <= 20 ? `\n\n${nullWhen}` : '';
  if (nullWhen && !visible) folded.push(nullWhen);
  const body = folded.join('\n\n');
  return `${lead}${visible}\n\n<details><summary>${summaryFor(body, values)}</summary>\n\n${body}\n\n</details>`;
}

// The inverse of layerDescription for text shown as one paragraph (a page subtitle, a table cell): the toggle's
// markup goes and its sentences rejoin the lead, so every word is still there.
export function unfold(text) {
  if (typeof text !== 'string' || !text.includes('<details>')) return text;
  return text.replace(/\n*<details><summary>[^<]*<\/summary>\n*([\s\S]*?)\n*<\/details>/g, (_, body) =>
    ` ${body.split(/\n\s*\n/).map((block) => (block.split('\n').every((line) => line.startsWith('- '))
      ? block.split('\n').map((line) => line.slice(2)).join(' ') : block)).join(' ')}`).trim();
}

// ---- Rule 6: order ---------------------------------------------------------------------------------------------

export const TIERS = ['required', 'essential', 'common', 'rare'];
export const GROUPS = ['identity', 'what', 'howMuch', 'price', 'status', 'fills', 'fees', 'settlement', 'when', 'how', 'links', 'diagnostics', 'other', 'paging'];
export const GROUP_TITLES = { identity: 'Identity', what: 'What', howMuch: 'How much', price: 'Price', status: 'Status', fills: 'Fills', fees: 'Fees', settlement: 'Settlement', when: 'Timing', how: 'Routing and venue', links: 'Links and actions', diagnostics: 'Diagnostics', other: 'Other', paging: 'Paging' };

const refName = (schema) => (typeof schema?.$ref === 'string' ? schema.$ref.split('/').pop() : null);

// A field's purpose group from its name and type, so only exceptions are ranked by hand.
export function derivedGroup(name, schema = {}) {
  const ref = refName(schema) ?? refName(schema.items) ?? refName(schema.allOf?.[0]) ?? '';
  if (/^(limit|cursor|nextCursor|sort|fields|pageSize)$/.test(name)) return 'paging';
  if (/^(id|.*Id|.*Ids)$/.test(name)) return 'identity';
  if (/(Url|Href|^links?|^next$|^actions$)/.test(name)) return 'links';
  if (/(At|Time|Date)$|^(timeInForce|expire|deadline|ttl|from|to|endedFrom|endedTo)/.test(name) || schema.format === 'date-time') return 'when';
  if (/fees?$|Fees?$/i.test(name)) return 'fees';
  if (/^fill|Fills?$/.test(name)) return 'fills';
  if (/^settle|Settle/.test(name)) return 'settlement';
  if (/^(status|terminal|state)$|Status$|Reason$|Code$/.test(name)) return 'status';
  if (/price|Price|^slippage|Slippage|^minReceive$|^maxPay$/.test(name)) return 'price';
  if (/Amount$|^amount$|^quantity|Quantity$|^asked$|^done$/.test(name) || /Amount|Money|Quantity/.test(ref)) return 'howMuch';
  if (/^(routing|venues?|filters|route|accounts?|account|wallet|owner|origin)$|Venue|Account/.test(name)) return 'how';
  if (/^(kind|side|sell|buy|base|quote|asset|assets|type|mode|pair|then|trigger|legs|list)$/.test(name)) return 'what';
  return 'other';
}

// `owner` is the component an object belongs to: its hand ranks (fields.mjs `ranks[owner]`) apply to it.
export function rankOf(name, schema, { required = false, ranks = null } = {}) {
  const hand = ranks?.[name];
  const tier = (typeof hand === 'string' ? hand : hand?.tier) ?? (required ? 'essential' : 'common');
  const group = (typeof hand === 'object' && hand?.group) || derivedGroup(name, schema);
  if (!TIERS.includes(tier)) throw new Error(`FIELD_TIER_UNKNOWN ${name} ${tier}`);
  if (!GROUPS.includes(group)) throw new Error(`FIELD_GROUP_UNKNOWN ${name} ${group}`);
  return { tier, group };
}

export function orderProperties(properties, required = [], ranks = null) {
  const req = new Set(required);
  const entries = Object.entries(properties).map(([name, schema], index) => ({ name, schema, index, ...rankOf(name, schema, { required: req.has(name), ranks }) }));
  entries.sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.index - b.index);
  return Object.fromEntries(entries.map(({ name, schema }) => [name, schema]));
}

// ---- Rules 2-4: composites --------------------------------------------------------------------------------------

const isNull = (schema) => schema && typeof schema === 'object' && (schema.type === 'null' || (Array.isArray(schema.enum) && schema.enum.length === 1 && schema.enum[0] === null && !schema.type));
const VALIDATION_KEYS = new Set(['not', 'x-undiscriminated-union-reason', 'description']);
const isValidationOnly = (schema) => schema && typeof schema === 'object' && schema.not && Object.keys(schema).every((k) => VALIDATION_KEYS.has(k));

function constantOf(schema, resolve) {
  const target = resolve(schema);
  const props = target?.properties ?? {};
  for (const key of ['kind', 'type', 'mode', 'status', 'method']) {
    const p = props[key];
    if (!p) continue;
    if (typeof p.const === 'string') return p.const;
    if (Array.isArray(p.enum) && p.enum.length === 1 && typeof p.enum[0] === 'string') return p.enum[0];
  }
  return null;
}

function optionTitle(option, parentName, resolve) {
  const constant = constantOf(option, resolve);
  if (constant) return humanize(constant);
  const name = refName(option);
  if (name) {
    const stripped = parentName && name.startsWith(parentName) && name.length > parentName.length ? name.slice(parentName.length) : name;
    return humanize(stripped);
  }
  return null;
}

// The JSON type a schema draws as, for "T | null"; null when it cannot be told.
function typeOf(schema, resolve) {
  const target = schema?.$ref ? resolve(schema) : schema;
  if (!target || typeof target !== 'object') return null;
  if (typeof target.type === 'string') return target.type;
  if (Array.isArray(target.type)) return target.type.find((t) => t !== 'null') ?? null;
  if (target.properties || target.additionalProperties) return 'object';
  // A choice or composition has its members' type when they agree (an open enum is a string, not an object).
  const members = target.oneOf ?? target.anyOf ?? target.allOf;
  if (Array.isArray(members)) {
    const types = new Set(members.filter((m) => !isNull(m)).map((m) => typeOf(m, resolve)));
    return types.size === 1 ? [...types][0] : (target.allOf ? 'object' : null);
  }
  if (Array.isArray(target.enum)) return typeof target.enum.find((v) => v !== null) === 'number' ? 'number' : 'string';
  if (target.const !== undefined) return typeof target.const;
  return null;
}

function withNull(only, rest, resolve) {
  const type = typeOf(only, resolve);
  const union = type ? { type: [type, 'null'] } : {};
  if (only.$ref) {
    const { $ref, ...siblings } = only;
    return { allOf: [{ $ref }], ...siblings, ...rest, ...union };
  }
  const own = Array.isArray(only.type) ? { type: [...new Set([...only.type, 'null'])] } : union;
  return { ...only, ...rest, ...own };
}

// Rules 2-4 on one schema node; returns the node to publish in its place.
function viewComposite(node, parentName, resolve) {
  for (const key of ['oneOf', 'anyOf']) {
    const all = node[key];
    if (!Array.isArray(all)) continue;
    const rest = Object.fromEntries(Object.entries(node).filter(([k]) => k !== key));
    // 4. A validation-only branch is hidden; the block it guarded is kept whole.
    const options = all.filter((option) => !isValidationOnly(option));
    const hidden = options.length < all.length;
    if (hidden) delete rest['x-undiscriminated-union-reason'];
    const real = options.filter((option) => !isNull(option));
    // 2. X or null → X | null (the outer node's own description and keywords win over the option's).
    if (real.length === 1 && real.length < options.length) return withNull(view(real[0], parentName, resolve), rest, resolve);
    // 4. One option → that option.
    if (real.length === 1) {
      const only = view(real[0], parentName, resolve);
      delete rest.discriminator;
      const constraint = hidden && refName(only) ? { 'x-tetrafi-constraints': [{ wholeBlockOrNone: refName(only) }] } : {};
      if (only.$ref) return Object.keys(rest).length ? { allOf: [only], ...rest, ...constraint } : { ...only, ...constraint };
      return { ...only, ...rest, ...constraint };
    }
    // 3. An open value set: an enum beside a plain string of the same type.
    if (options.length === 2) {
      const enumOption = options.find((o) => Array.isArray(o?.enum));
      const plain = options.find((o) => o !== enumOption && o && typeof o === 'object' && !o.enum && !o.$ref && !o.oneOf && !o.anyOf && !o.allOf &&
        (o.type === (enumOption?.type ?? 'string') || o.type === 'string') && !o.properties);
      if (enumOption && plain) return { ...plain, ...enumOption, type: enumOption.type ?? plain.type, ...rest };
    }
    // 4. A real choice: name each option.
    if (options.length > 1) {
      node = { ...node, [key]: options.map((option) => {
        if (!option || typeof option !== 'object' || option.title || isNull(option)) return option;
        const title = optionTitle(option, parentName, resolve);
        if (!title) return option;
        // A referenced option is named on its component (Mintlify reads the target's title); the first name wins.
        if (option.$ref) { const target = resolve(option); if (target && !target.title) target.title = title; return option; }
        return { ...option, title };
      }) };
    }
  }
  return node;
}

// Rules 2-4 until the node is stable (an option may itself be a composite).
function view(node, parentName, resolve) {
  let current = node;
  for (let hops = 0; hops < 4; hops += 1) {
    const options = current && typeof current === 'object' ? current.oneOf ?? current.anyOf : null;
    if (!Array.isArray(options)) break;
    const next = viewComposite(current, parentName, resolve);
    const after = next.oneOf ?? next.anyOf;
    current = next;
    // A named choice keeps its options: done.
    if (Array.isArray(after) && after.length === options.length) break;
  }
  return current;
}

// ---- Rule 8: answers ---------------------------------------------------------------------------------------------

// Every property an object carries, following `allOf` and references (its parts in order).
export function flattenObject(schema, resolve, seen = new Set()) {
  const out = { properties: {}, required: new Set() };
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    const name = refName(node);
    if (name) { if (seen.has(name)) return; seen.add(name); visit(resolve(node)); }
    for (const part of node.allOf ?? []) visit(part);
    for (const [key, value] of Object.entries(node.properties ?? {})) out.properties[key] ??= value;
    for (const key of node.required ?? []) out.required.add(key);
    // A one-option choice reads as its option.
    const options = (node.oneOf ?? node.anyOf ?? []).filter((o) => !isNull(o) && !isValidationOnly(o));
    if (options.length === 1) visit(options[0]);
  };
  visit(schema);
  return { properties: out.properties, required: [...out.required] };
}

// The object's essentials, as one inline object, in rank order.
export function essentialsOf(name, object, resolve, ranks = null) {
  const flat = flattenObject({ $ref: `#/components/schemas/${name}` }, resolve);
  const missing = object.essential.filter((field) => !flat.properties[field]);
  if (missing.length) throw new Error(`FIELD_TIER_UNKNOWN ${name} essential ${missing.join(', ')} (not a field of ${name})`);
  const picked = Object.fromEntries(object.essential.map((field) => [field, flat.properties[field]]));
  const ordered = orderProperties(picked, [], Object.fromEntries(object.essential.map((f) => [f, { tier: 'essential', ...(ranks?.[f]?.group ? { group: ranks[f].group } : {}) }])));
  return { type: 'object', required: object.essential.filter((f) => flat.required.includes(f)), properties: ordered, 'x-tetrafi-object': name };
}

// One object, or several (an envelope holding two kinds of object, such as firm and market quotes).
export function linkLine(objects) {
  const list = (Array.isArray(objects) ? objects : [objects]).map((object) => `[${object.title}](${object.page})`);
  return `Essential fields only. ${list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)} have` : `${list[0]} has`} every field.`;
}

// The paragraph after the lead (or the end), where the object page's link goes.
function withLink(description, line) {
  const text = description ?? '';
  if (text.includes(line)) return text;
  const at = text.indexOf('\n\n');
  return at < 0 ? (text ? `${text}\n\n${line}` : line) : `${text.slice(0, at)}\n\n${line}${text.slice(at)}`;
}

function trimAnswers(spec, objects, resolve, ranksFor) {
  const schemas = spec.components?.schemas ?? {};
  // A list or envelope that holds the object (as a property, or an array's items) is copied with the object trimmed.
  const trim = (schema, depth) => {
    const name = refName(schema);
    if (name && objects[name]) return { schema: essentialsOf(name, objects[name], resolve, ranksFor[name]), object: objects[name] };
    // An answer named as an alias of its envelope (`QuotesResponseBody` is `$ref: PairQuoteSet`) is read through it.
    const envelope = schemas[name]?.properties ? schemas[name] : schemas[refName(schemas[name] ?? {})];
    if (depth > 0 || !name || !envelope?.properties) return null;
    const found = [];
    const properties = {};
    for (const [key, value] of Object.entries(envelope.properties)) {
      const itemName = refName(value.items ?? {});
      const direct = refName(value);
      if (itemName && objects[itemName]) { found.push(objects[itemName]); properties[key] = { ...value, items: essentialsOf(itemName, objects[itemName], resolve, ranksFor[itemName]) }; }
      else if (direct && objects[direct]) { found.push(objects[direct]); properties[key] = essentialsOf(direct, objects[direct], resolve, ranksFor[direct]); }
      else properties[key] = value;
    }
    return found.length ? { schema: { ...envelope, ...(schemas[name].description ? { description: schemas[name].description } : {}), properties }, object: [...new Set(found)] } : null;
  };
  for (const item of Object.values(spec.paths ?? {})) {
    for (const operation of Object.values(item ?? {})) {
      for (const response of Object.values(operation?.responses ?? {})) {
        for (const media of Object.values(response?.content ?? {})) {
          const trimmed = media?.schema ? trim(media.schema, 0) : null;
          if (!trimmed) continue;
          media.schema = trimmed.schema;
          response.description = withLink(response.description, linkLine(trimmed.object));
        }
      }
    }
  }
}

// ---- The view --------------------------------------------------------------------------------------------------

// `structure` is scripts/structure/fields.mjs: `ranks` (component → field → tier or {tier, group}) and `objects`
// (component → {page, title, essential}).
export function specView(input, structure = {}) {
  const spec = structuredClone(input);
  const schemas = spec.components?.schemas ?? {};
  const ranksFor = structure.ranks ?? {};
  const resolve = (schema) => {
    let current = schema;
    for (let hops = 0; current?.$ref && hops < 10; hops += 1) current = schemas[refName(current)];
    return current;
  };
  const valuesOf = (node) => {
    const target = node?.schema ?? node;
    const listed = target?.enum ?? resolve(target?.allOf?.[0] ?? target)?.enum ?? target?.items?.enum ?? resolve(target?.items ?? {})?.enum;
    return Array.isArray(listed) ? listed.filter((v) => typeof v === 'string') : [];
  };
  // `owner`: the component whose top-level object (or one of its allOf parts) this is; null below that.
  const walk = (node, parentName, owner = null) => {
    if (Array.isArray(node)) return node.map((item) => walk(item, parentName, owner));
    if (!node || typeof node !== 'object') return node;
    const current = view(node, parentName, resolve);
    const out = {};
    for (const [key, value] of Object.entries(current)) {
      if (key === 'description' && typeof value === 'string') out[key] = layerDescription(unwrapProse(value), valuesOf(current));
      else if (key === 'summary' && typeof value === 'string') out[key] = unwrapProse(value);
      else if (key === 'example' || key === 'examples' || key === 'enum' || key === 'const') out[key] = value;
      else if (key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)) {
        const walked = Object.fromEntries(Object.entries(value).map(([name, schema]) => [name, walk(schema, parentName)]));
        out[key] = orderProperties(walked, current.required ?? [], owner ? ranksFor[owner] : null);
      } else if (key === 'allOf') out[key] = value.map((part) => walk(part, parentName, owner));
      else out[key] = walk(value, parentName);
    }
    return out;
  };
  for (const [name, schema] of Object.entries(schemas)) schemas[name] = walk(schema, name, name);
  for (const [route, item] of Object.entries(spec.paths ?? {})) {
    for (const [method, operation] of Object.entries(item ?? {})) {
      if (!operation || typeof operation !== 'object') continue;
      const walked = walk(operation, null);
      // The operation's description is its page subtitle: joined, never folded.
      if (typeof operation.description === 'string') walked.description = unwrapProse(operation.description);
      // 5. Show the API key only, where the operation takes one.
      if (Array.isArray(walked.security)) {
        const keyed = walked.security.filter((requirement) => requirement && Object.hasOwn(requirement, 'api_key'));
        if (keyed.length) walked.security = keyed;
      }
      spec.paths[route][method] = walked;
    }
  }
  for (const section of ['parameters', 'responses', 'requestBodies', 'headers', 'securitySchemes']) {
    const group = spec.components?.[section];
    if (group) for (const [name, value] of Object.entries(group)) group[name] = walk(value, name);
  }
  if (structure.objects) trimAnswers(spec, structure.objects, resolve, ranksFor);
  if (spec.info?.description) spec.info.description = unwrapProse(spec.info.description);
  for (const tag of spec.tags ?? []) if (tag.description) tag.description = unwrapProse(tag.description);
  return spec;
}
