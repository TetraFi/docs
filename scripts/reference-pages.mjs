// Endpoint and object pages built from the published view of the spec (spec-view.mjs) and the presentation data in
// scripts/structure/ (docs-readability v1, templates T1 Endpoint and T2 Object). sync-contract calls these; every
// page here is an output of the sync, so it cannot drift from the spec.
//
//   prunedSpec      one operation with only the components it reaches (a page's own spec file)
//   shapePage       a page's spec as its page shows it: the purpose as subtitle, member-only headers off, query
//                   parameters in purpose order, a body that works in named shapes as one tab per shape, named
//                   request examples and the fixture answer
//   blockAbove      route (a): what Mintlify draws above the fields of a page it renders from that spec
//   generatedPage   route (b): the whole page as MDX (fields as ParamField / ResponseField), from the same spec
//   objectPage      an object's page: what it is, its states (when it declares them), its essentials, every field by purpose
//   checkStructure  every name the data uses exists in the spec (FIELD_TIER_UNKNOWN, SHAPE_FIELD_UNKNOWN, …)
import { GROUPS, GROUP_TITLES, flattenObject, linkLine, orderProperties, rankOf } from './spec-view.mjs';

const refName = (schema) => (typeof schema?.$ref === 'string' ? schema.$ref.split('/').pop() : null);
const refTarget = (ref) => (typeof ref === 'string' && ref.startsWith('#/components/') ? ref.slice('#/components/'.length).split('/') : null);
const resolverOf = (doc) => (schema) => {
  let current = schema;
  for (let hops = 0; current?.$ref && hops < 10; hops += 1) {
    const [section, name] = refTarget(current.$ref) ?? [];
    current = doc.components?.[section]?.[name];
  }
  return current;
};

// One operation and only the components it reaches, following every $ref and discriminator mapping. The
// operation's path-level parameters, the spec's security schemes and its own tag come along.
export function prunedSpec(doc, route, method, operation) {
  const kept = new Map();
  const visit = (node) => {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!node || typeof node !== 'object') return;
    const refs = [node.$ref, ...(node.discriminator?.mapping ? Object.values(node.discriminator.mapping) : [])];
    for (const ref of refs) {
      const target = refTarget(ref);
      if (!target) continue;
      const id = target.join('/');
      if (kept.has(id)) continue;
      const value = doc.components?.[target[0]]?.[target[1]];
      if (value === undefined) throw new Error(`ENDPOINT_SPLIT_REF_UNRESOLVED ${method.toUpperCase()} ${route} ${ref}`);
      kept.set(id, target);
      visit(value);
    }
    for (const [k, value] of Object.entries(node)) if (k !== 'example' && k !== 'examples') visit(value);
  };
  visit(operation);
  visit(doc.paths[route].parameters);
  const pruned = {};
  for (const [section, name] of kept.values()) (pruned[section] ??= {})[name] = doc.components[section][name];
  if (doc.components?.securitySchemes) pruned.securitySchemes = doc.components.securitySchemes;
  const sorted = Object.fromEntries(Object.keys(doc.components ?? {}).filter((section) => pruned[section])
    .map((section) => [section, Object.fromEntries(Object.keys(doc.components[section]).filter((name) => pruned[section][name] !== undefined).map((name) => [name, pruned[section][name]]))]));
  return {
    openapi: doc.openapi,
    info: doc.info,
    ...(doc.servers ? { servers: doc.servers } : {}),
    ...(doc.security ? { security: doc.security } : {}),
    ...(doc.tags ? { tags: doc.tags.filter((tag) => (operation.tags ?? []).includes(tag.name)) } : {}),
    paths: { [route]: { ...(doc.paths[route].parameters ? { parameters: doc.paths[route].parameters } : {}), [method]: operation } },
    components: sorted,
  };
}

// The body as one tab per shape: each shape is an object of the body's own field schemas, its `required` the fields
// that shape must send. The rules every shape shares go on the body's description, lead first. A body that is itself
// a choice (a `oneOf` of components, such as a tagged request) names per shape the `option` it draws its fields and
// ranks from: `optionOf(name)` answers that component's { properties, additionalProperties }, `ranksOf` its ranks.
export function shapesSchema(name, body, shapes, ranks = null, { optionOf = null, ranksOf = {} } = {}) {
  return {
    description: body.description,
    oneOf: shapes.shapes.map((shape) => {
      const source = shape.option ? optionOf(shape.option) : body;
      const own = shape.option ? ranksOf[shape.option] ?? null : ranks;
      const props = source.properties ?? {};
      const pick = (fields) => Object.fromEntries(fields.map((field) => [field, props[field]]));
      return {
        title: shape.title,
        type: 'object',
        description: `Send ${shape.send}.`,
        required: shape.required,
        // What the shape must send first, then the body's own ranks.
        properties: orderProperties(pick([...shape.required, ...shape.fields.filter((f) => !shape.required.includes(f))]), shape.required,
          { ...own, ...Object.fromEntries(shape.required.map((f) => [f, { tier: 'required', group: own?.[f]?.group }])) }),
        ...(source.additionalProperties === false ? { additionalProperties: false } : {}),
      };
    }),
  };
}

// A page's spec as its page shows it. `facts`: the page's ENDPOINTS entry; `examples`: { requests, answer, answerName }.
export function shapePage(spec, route, method, { facts, structure, examples = {} }) {
  const operation = spec.paths[route][method];
  const resolve = resolverOf(spec);
  operation.description = facts.purpose;
  const memberOnly = new Set((structure.memberOnlyHeaders ?? []).map((h) => h.toLowerCase()));
  const order = structure.parameterOrder?.[`${method.toUpperCase()} ${route}`] ?? [];
  const params = (operation.parameters ?? []).filter((p) => !(resolve(p)?.in === 'header' && memberOnly.has(String(resolve(p)?.name).toLowerCase())));
  const rank = (p) => { const at = order.indexOf(resolve(p)?.name); return at < 0 ? order.length : at; };
  operation.parameters = params.map((p, i) => [p, i]).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([p]) => p);
  const media = operation.requestBody?.content?.['application/json'];
  const bodyName = refName(media?.schema);
  const shapes = bodyName ? structure.shapes?.[bodyName] : null;
  const optionOf = (option) => ({ ...flattenObject({ $ref: `#/components/schemas/${option}` }, resolve),
    additionalProperties: resolve({ $ref: `#/components/schemas/${option}` })?.additionalProperties });
  if (shapes?.shapes?.length) media.schema = shapesSchema(bodyName, spec.components.schemas[bodyName], shapes, structure.ranks?.[bodyName], { optionOf, ranksOf: structure.ranks ?? {} });
  if (media && examples.requests) {
    delete media.example;
    media.examples = Object.fromEntries(Object.entries(examples.requests).map(([title, value]) => [title, { summary: title, value }]));
  }
  // The fixture answer goes on its own status (`answerStatus`, e.g. 202 for an order that keeps working), else 200/201.
  for (const status of examples.answerStatus ? [String(examples.answerStatus)] : ['200', '201']) {
    const answer = operation.responses?.[status]?.content?.['application/json'];
    if (answer && examples.answer) {
      delete answer.example;
      answer.examples = { [examples.answerName]: { summary: examples.answerName, value: examples.answer } };
    }
  }
  return prunedSpec({ ...spec, paths: { ...spec.paths, [route]: { ...spec.paths[route], [method]: operation } } }, route, method, operation);
}

// ---- Shared page text --------------------------------------------------------------------------------------------

const code = (text) => `<code style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>${text.replace(/_/g, '_<wbr />')}</code>`;
const firstSentence = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().split(/(?<=\.)\s+(?=[A-Z])/)[0];
// The first clause a reader acts on: up to the first sentence end or semicolon, asides in brackets dropped.
const firstClause = (text) => String(text ?? '').replace(/\s+/g, ' ').replace(/\s*\([^)]*\)/g, '').trim().split(/(?<=\.)\s+|;\s+/)[0].replace(/[.;:]?$/, '.');
const cell = (value) => String(value).replace(/\|/g, '&#124;').replace(/\{/g, '&#123;').replace(/\}/g, '&#125;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// A code with no HTTP status arrives inside a 200 answer: no call was refused, so there is none to repeat with its key.
export const retryCell = (row) => (!row.retryable ? 'No' : row.status?.length ? 'Yes, same key' : 'Yes, see **Do**');

// "Placed anything?" and "Safe to retry?" from the catalogue; a read places nothing, so it shows no such column.
export function likelyErrorsTable(codes, catalogue, { write, href }) {
  const rows = codes.map((c) => catalogue.get(c));
  return [
    write ? '| Code | What happened, what to do | Placed anything? | Retry? |' : '| Code | What happened, what to do | Retry? |',
    write ? '| :--- | :--- | :--- | :--- |' : '| :--- | :--- | :--- |',
    ...rows.map((row) => {
      const status = row.status?.length ? `${row.status.join(', ')} ` : '';
      const said = `${cell(firstClause(row.meaning))} ${cell(firstClause(row.remedy))}`;
      const placed = row.definitelyNotSent ? 'No' : 'Check';
      const retry = retryCell(row);
      return `| ${status}[${code(row.code)}](${href(row.code)}) | ${said} | ${write ? `${placed} | ` : ''}${retry} |`;
    }),
  ];
}

export function nextLines(facts, link) {
  return [
    ...facts.next.map(([key, why]) => `- ${link(key)}: ${why}.`),
    ...(facts.webhooks.length ? [`- Webhooks it sends: ${facts.webhooks.map((e) => `[\`${e}\`](/reference/webhook-events#${e})`).join(', ')}.`] : []),
  ];
}

// Route (a): Mintlify draws the subtitle (the purpose), the method box and every field from the page's spec; this is
// what it shows between them. What a reader must decide first is open; depth is folded.
export function blockAbove({ facts, needs, shapes, errors, next, allErrors }) {
  // A body with named shapes shows them in place of "Use it to"; a body with rules alone (no shapes) keeps both.
  const named = shapes?.shapes?.length ? shapes : null;
  const lines = named ? [...shapesTable(named), ''] : ['**Use it to**', '', ...facts.useItTo.map((item) => `- ${item}`), ''];
  lines.push(needs, '');
  if (facts.notThis) lines.push(facts.notThis, '');
  lines.push('<AccordionGroup>');
  if (shapes?.rules?.length) lines.push(`<Accordion title="Body rules (${shapes.rules.length})">`, '', ...shapes.rules.map((rule) => `- ${rule}`), '', '</Accordion>');
  lines.push(`<Accordion title="Likely errors (${facts.likely.length})">`, '', ...errors, '', ...(allErrors ? [allErrors, ''] : []), '</Accordion>');
  lines.push('<Accordion title="What next">', '', ...next, '', '</Accordion>', '</AccordionGroup>');
  return lines;
}

// A body with named shapes: one row per shape, what it sends. The body's tabs carry the same names.
export function shapesTable(shapes) {
  return ['| Shape | You send |', '| :--- | :--- |', ...shapes.shapes.map((shape) => `| ${shape.title} | ${shape.send} |`)];
}

// ---- Fields as MDX (route b and object pages) --------------------------------------------------------------------

function typeLabel(schema, resolve) {
  const nullable = Array.isArray(schema?.type) && schema.type.includes('null');
  const base = (node) => {
    if (!node) return 'any';
    if (node.$ref) return base(resolve(node));
    if (Array.isArray(node.allOf) && node.allOf.length === 1 && !node.properties) return base(node.allOf[0]);
    const type = Array.isArray(node.type) ? node.type.find((t) => t !== 'null') : node.type;
    if (type === 'array') return `${base(node.items)}[]`;
    if (type) return node.format && type === 'string' ? `string<${node.format}>` : type;
    if (node.properties || node.allOf || node.oneOf || node.anyOf) return 'object';
    if (node.enum) return 'string';
    return 'any';
  };
  return `${base(schema)}${nullable ? ' | null' : ''}`;
}

const valuesOf = (schema, resolve) => {
  const target = schema?.enum ? schema : resolve(schema?.allOf?.[0] ?? schema);
  return Array.isArray(target?.enum) ? target.enum.filter((v) => v !== null) : [];
};

// A field's own object (an object, or an array's items), flattened; null for a scalar.
function childrenOf(schema, resolve) {
  const node = schema?.items ? schema.items : schema;
  const target = resolve(node?.allOf?.length === 1 && !node.properties ? node.allOf[0] : node);
  if (!target || (!target.properties && !target.allOf && !(target.oneOf ?? target.anyOf)?.length)) return null;
  const flat = flattenObject(node?.allOf?.length === 1 && !node.properties ? node.allOf[0] : node, resolve);
  return Object.keys(flat.properties).length ? flat : null;
}

const indent = (lines, by) => lines.map((line) => (line ? `${' '.repeat(by)}${line}` : line));

// Patterns the API repeats, said in words (a reader of the page wants the format, a client reads the spec's regex).
export const PATTERN_WORDS = {
  '^(0|[1-9][0-9]*)(\\.[0-9]+)?$': 'a decimal number written as a string',
  '^(0(\\.0+)?|-?([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$': 'a signed decimal number written as a string',
  '^[A-Za-z0-9_-]+$': 'letters, digits, `_` and `-`',
};

// A range in words: "1 to 64", "at least 0", "up to 96".
function between(min, max, unit) {
  if (min !== undefined && max !== undefined) return `${min} to ${max}${unit}`;
  return min !== undefined ? `at least ${min}${unit}` : `up to ${max}${unit}`;
}

// Value lists up to this long read inline ("One of `a` · `b`"); a longer one folds behind "Every value (N)".
const INLINE_VALUES = 6;

// One field as a ParamField (request) or ResponseField (answer); objects open in an Expandable, two levels deep.
export function fieldLines(where, name, schema, { required, resolve, depth = 0, maxDepth = 2, brief = false }) {
  const tag = where === 'response' ? 'ResponseField' : 'ParamField';
  const at = where === 'response' ? `name="${name}"` : `${where}="${name}"`;
  const type = typeLabel(schema, resolve);
  const target = resolve(schema?.allOf?.[0] ?? schema) ?? {};
  const def = schema?.default ?? target.default;
  const description = schema?.description ?? target.description ?? '';
  const values = valuesOf(schema, resolve);
  const unlisted = values.filter((v) => !description.includes(`\`${v}\``));
  const constraints = [
    ...(target.pattern ? [PATTERN_WORDS[target.pattern] ?? `pattern \`${target.pattern}\``] : []),
    ...(target.minLength || target.maxLength !== undefined ? [between(target.minLength || undefined, target.maxLength, ' characters')] : []),
    ...(target.minimum !== undefined || target.maximum !== undefined ? [between(target.minimum, target.maximum, '')] : []),
  ];
  const body = [
    // The view's toggles as MDX blocks: an MDX page needs <details> and <summary> on their own lines.
    // A brief field (an answer's essentials, whose object page has the rest) shows its lead and empty case only.
    (brief ? description.replace(/\s*<details>[\s\S]*?<\/details>/g, '') : description).replace(/<details><summary>/g, '<details>\n<summary>'),
    // A short value list reads inline; a long one (it wraps over several lines) folds, every value kept.
    ...(values.length === 1 ? (unlisted.length ? [`Always \`${values[0]}\`.`] : [])
      : !unlisted.length ? []
        : values.length <= INLINE_VALUES ? [`One of ${values.map((v) => `\`${v}\``).join(' · ')}.`]
          : [`<details>\n<summary>Every value (${values.length})</summary>\n\n${values.map((v) => `\`${v}\``).join(' · ')}\n\n</details>`]),
    ...(constraints.length && !brief ? [`Format: ${constraints.join(', ')}.`] : []),
  ].filter(Boolean).join('\n\n');
  const kids = depth < maxDepth ? childrenOf(schema, resolve) : null;
  const open = `<${tag} ${at} type="${type}"${required ? ' required' : ''}${def !== undefined ? ` default="${String(def)}"` : ''}>`;
  const inner = [
    ...body.split('\n'),
    ...(kids ? ['', `<Expandable title="${schema?.items ? 'each item' : 'fields'}">`,
      ...indent(Object.entries(orderProperties(kids.properties, kids.required, null)).flatMap(([child, childSchema]) =>
        fieldLines(where, child, childSchema, { required: kids.required.includes(child), resolve, depth: depth + 1, maxDepth })), 2),
      '</Expandable>'] : []),
  ];
  return [open, ...indent(inner, 2), `</${tag}>`, ''];
}

// ---- Route (b): the generated endpoint page ------------------------------------------------------------------------

// A request as cURL: the method, the path with its example ids, the headers the operation takes, the body if any.
const curl = ({ method, path, title, body, idempotent }) => [
  `\`\`\`bash ${title}`,
  `curl --request ${method.toUpperCase()} https://api.tetrafi.io${path} \\`,
  `  --header "X-API-Key: $TETRAFI_API_KEY"${idempotent || body !== undefined ? ' \\' : ''}`,
  ...(idempotent ? [`  --header "Idempotency-Key: $(uuidgen)"${body !== undefined ? ' \\' : ''}`] : []),
  ...(body !== undefined ? ['  --header "Content-Type: application/json" \\', `  --data '${JSON.stringify(body, null, 2).replace(/\n/g, '\n  ')}'`] : []),
  '```',
];

const PARAMETER_SECTIONS = [['path', 'Path'], ['query', 'Query'], ['header', 'Headers']];

// An answer's fields: all open, or, for an object with `actOn`, those open and the rest in one titled toggle.
export function answerLines(flat, object, line, folds = 'Other essential fields') {
  const names = Object.keys(flat.properties);
  const open = object?.actOn ? names.filter((name) => object.actOn.includes(name)) : names;
  const folded = names.filter((name) => !open.includes(name));
  return [...open.flatMap((name) => line(name, flat.properties[name])),
    ...(folded.length ? [`<Accordion title="${folds} (${folded.length})">`, '', ...folded.flatMap((name) => line(name, flat.properties[name])), '</Accordion>', ''] : [])];
}

// An envelope answer (a list or set whose fields hold objects the view trimmed to their essentials): its essential
// fields open and the rest folded, by the envelope's ranks; a field holding a trimmed object shows that object's fields
// one level deep, and the line after names the object pages that have every field.
function envelopeLines(flat, ranks, objects, resolve) {
  const objectOf = (schema) => objects?.[(schema?.items ?? schema)?.['x-tetrafi-object']] ?? null;
  const open = Object.keys(flat.properties).filter((name) =>
    ['required', 'essential'].includes(rankOf(name, flat.properties[name], { required: flat.required.includes(name), ranks }).tier));
  const held = [...new Set(Object.values(flat.properties).map(objectOf).filter(Boolean))];
  return [
    ...answerLines(flat, { actOn: open }, (name, schema) => fieldLines('response', name, schema,
      { required: flat.required.includes(name), resolve, ...(objectOf(schema) ? { maxDepth: 1, brief: true } : {}) }), 'Other fields'),
    ...(held.length ? [linkLine(held).replace(/^Essential fields only\. /, ''), ''] : []),
  ];
}

// Route (b): the page generated whole. `title` and `sidebarTitle` name it; it sits at the operation's (or the split
// choice's) own address. Parameters, body and answer are drawn from the page's shaped spec (shapePage) as fields.
// `notes`: the operation's notes snippet (imported and shown after the block above, as route (a) shows it).
// `allErrors`: one line pointing to every error, or (an operation's own page) the lines of its every-error list.
export function generatedPage({ spec, route, method, title, sidebarTitle, facts, structure, needs, errors, allErrors, next, object, generatedFrom, notes = null }) {
  const resolve = resolverOf(spec);
  const operation = spec.paths[route][method];
  const params = [...(spec.paths[route].parameters ?? []), ...(operation.parameters ?? [])].map(resolve).filter(Boolean);
  const media = operation.requestBody?.content?.['application/json'];
  const shapes = media?.schema?.oneOf;
  const bodyName = generatedFrom.body;
  // The body's fields: its shapes' fields together (each once), required where every shape requires them. A field
  // whose shapes each fix one value (the `kind` of a tagged body) lists every shape's value.
  const merged = (name, schemas) => (schemas.length > 1 && schemas.every((x) => Array.isArray(x?.enum))
    ? { ...schemas[0], enum: [...new Set(schemas.flatMap((x) => x.enum))] } : schemas[0]);
  const body = shapes ? {
    properties: Object.fromEntries([...new Set(shapes.flatMap((shape) => Object.keys(shape.properties)))].map((name) =>
      [name, merged(name, [...new Map(shapes.filter((shape) => shape.properties[name]).map((shape) => [JSON.stringify(shape.properties[name]), shape.properties[name]])).values()])])),
    required: shapes.map((shape) => shape.required).reduce((a, b) => a.filter((f) => b.includes(f))),
  } : flattenObject(media?.schema ?? {}, resolve);
  // The body's own ranks, or, for a body that is a choice, its shapes' options' ranks together: the first (most read)
  // shape's fields lead as it ranks them; a field only a later shape has follows them (group `other`), a field that
  // shape requires shown among the essentials.
  const options = [...new Set((structure.shapes?.[bodyName]?.shapes ?? []).map((shape) => shape.option).filter(Boolean))];
  const optionRanks = (option, later) => Object.fromEntries(Object.entries(structure.ranks?.[option] ?? {}).map(([name, rank]) => {
    const tier = typeof rank === 'string' ? rank : rank.tier;
    return [name, later ? { tier: tier === 'required' ? 'essential' : tier, group: 'other' } : rank];
  }));
  const ranks = structure.ranks?.[bodyName] ?? (options.length ? Object.assign({}, ...options.map((option, at) => optionRanks(option, at > 0)).reverse()) : null);
  const ordered = orderProperties(body.properties, body.required, ranks);
  const essentialNames = Object.keys(ordered).filter((name) => ['required', 'essential'].includes(rankOf(name, ordered[name], { required: body.required.includes(name), ranks }).tier));
  const bodyRules = structure.shapes?.[bodyName]?.rules ?? [];
  const field = (name, schema, req) => fieldLines('body', name, schema, { required: req, resolve });
  const [status, answered] = Object.entries(operation.responses ?? {}).find(([code, r]) => /^2\d\d$/.test(code) && r?.content?.['application/json']) ?? [];
  const answer = answered?.content?.['application/json'];
  const answerFlat = answer ? flattenObject(answer.schema ?? {}, resolve) : { properties: {}, required: [] };
  const requests = media ? Object.entries(media.examples ?? {}).map(([name, { value }]) => [name, value]) : [['Request', undefined]];
  const answers = Object.entries(answer?.examples ?? {});
  const idempotent = params.some((p) => p.in === 'header' && p.name.toLowerCase() === 'idempotency-key');
  return [
    '---',
    `title: "${title}"`,
    ...(sidebarTitle ? [`sidebarTitle: "${sidebarTitle}"`] : []),
    `description: "${facts.purpose.replace(/"/g, '\\"')}"`,
    `api: "${method.toUpperCase()} https://api.tetrafi.io${route}"`,
    '---',
    '',
    ...(notes ? [`import Notes from '/${notes}'`, ''] : []),
    `{/* Generated by scripts/sync-contract.mjs (scripts/reference-pages.mjs) from the published spec and scripts/structure/ (template T1, route b). Edit those, then run npm run sync. */}`,
    '',
    ...(structure.shapes?.[bodyName]?.shapes?.length ? shapesTable(structure.shapes[bodyName]) : ['**Use it to**', '', ...facts.useItTo.map((item) => `- ${item}`)]),
    '',
    needs,
    '',
    ...(facts.notThis ? [facts.notThis, ''] : []),
    ...(notes ? ['<Notes />', ''] : []),
    // Parameters are fields like any other (T1 blocks 6 and 7), drawn as route (a) draws them: a header's rules live
    // on the page its description links.
    ...PARAMETER_SECTIONS.flatMap(([where, heading]) => {
      const list = params.filter((p) => p.in === where);
      return list.length ? [`## ${heading}`, '', ...list.flatMap((p) => fieldLines(where, p.name, { ...p.schema, description: p.description }, { required: Boolean(p.required), resolve }))] : [];
    }),
    ...(media ? [
      '## Body',
      '',
      ...(bodyRules.length ? [`<Accordion title="${shapes ? 'Rules every shape follows' : `Body rules (${bodyRules.length})`}">`, '', ...bodyRules.map((rule) => `- ${rule}`), '', '</Accordion>', ''] : []),
      '<Tabs>',
      '  <Tab title="Essentials">',
      '',
      ...indent(essentialNames.flatMap((name) => field(name, ordered[name], body.required.includes(name))), 4),
      '  </Tab>',
      `  <Tab title="All fields (${Object.keys(ordered).length})">`,
      '',
      ...indent(Object.entries(ordered).flatMap(([name, schema]) => field(name, schema, body.required.includes(name))), 4),
      '  </Tab>',
      ...(shapes ? [`  <Tab title="By shape (${shapes.length})">`, '',
        ...indent(shapes.flatMap((shape) => [`**${shape.title}.** ${shape.description} Must send: ${shape.required.map((f) => `\`${f}\``).join(', ')}. Also takes: ${Object.keys(shape.properties).filter((f) => !shape.required.includes(f)).map((f) => `\`${f}\``).join(', ')}.`, '']), 4),
        '  </Tab>'] : []),
      '</Tabs>',
      '',
    ] : []),
    ...(answer ? [
      '## Returns',
      '',
      firstSentence(answered.description),
      '',
      // The essentials alone: their nested fields and formats are on the object page the next line links. Of those, what
      // a caller acts on right after the call (the object's `actOn`) stays open; the other essentials fold.
      ...(!object && generatedFrom.answer && Object.values(answerFlat.properties).some((schema) => (schema.items ?? schema)['x-tetrafi-object'])
        ? envelopeLines(answerFlat, structure.ranks?.[generatedFrom.answer] ?? null, structure.objects, resolve)
        : [...answerLines(answerFlat, object, (name, schema) => fieldLines('response', name, schema, { required: answerFlat.required.includes(name), resolve, ...(object ? { maxDepth: 0, brief: true } : {}) })),
          ...(object ? [`[${object.title}](${object.page}) has every field.`, ''] : [])]),
    ] : []),
    // Errors and next calls fold, as route (a) folds them: the titles say what is inside.
    '## Errors and what next',
    '',
    '<AccordionGroup>',
    `<Accordion title="Likely errors (${errors.filter((line) => /^\| \d{3} /.test(line)).length})">`,
    '',
    ...errors,
    '',
    ...(typeof allErrors === 'string' ? [allErrors, ''] : []),
    '</Accordion>',
    '<Accordion title="What next">',
    '',
    ...next,
    '',
    '</Accordion>',
    '</AccordionGroup>',
    '',
    ...(Array.isArray(allErrors) && allErrors.length ? [...allErrors, ''] : []),
    '<RequestExample>',
    '',
    ...requests.flatMap(([name, value]) => [...curl({ method, path: route, title: name, body: value, idempotent }), '']),
    '</RequestExample>',
    '',
    ...(answers.length ? ['<ResponseExample>', '', ...answers.flatMap(([name, { value }]) => [`\`\`\`json ${status} ${name}`, JSON.stringify(value, null, 2), '```', '']), '</ResponseExample>', ''] : []),
  ].join('\n');
}

// ---- Object pages -------------------------------------------------------------------------------------------------

// The usual moves as a diagram (`drawn`, else every move); otherMoves lists the ones it leaves out.
const pairsOf = (moves) => moves.flatMap(([from, tos]) => tos.map((to) => [from, to]));
export function stateDiagram(states) {
  return [
    '```mermaid',
    'stateDiagram-v2',
    '  direction LR',
    `  [*] --> ${states.start}`,
    ...pairsOf(states.drawn ?? states.moves).map(([from, to]) => `  ${from} --> ${to}`),
    '```',
  ];
}
export function otherMoves(states) {
  const shown = new Set(pairsOf(states.drawn ?? states.moves).map(([from, to]) => `${from}>${to}`));
  return pairsOf(states.moves).filter(([from, to]) => !shown.has(`${from}>${to}`)).map(([from, to]) => `- \`${from}\` → \`${to}\``);
}

export function objectPage({ spec, name, object, ranks, returnedBy, webhooks }) {
  const resolve = resolverOf(spec);
  const flat = flattenObject({ $ref: `#/components/schemas/${name}` }, resolve);
  const ordered = orderProperties(flat.properties, flat.required, ranks);
  const field = (field) => fieldLines('response', field, ordered[field], { required: flat.required.includes(field), resolve });
  const byGroup = new Map(GROUPS.map((g) => [g, []]));
  for (const f of Object.keys(ordered)) byGroup.get(rankOf(f, ordered[f], { required: flat.required.includes(f), ranks }).group).push(f);
  const values = resolve({ $ref: `#/components/schemas/${object.statusSchema}` })?.enum ?? [];
  const noun = object.title.replace(/^The /, '').replace(/ object$/, '').toLowerCase();
  return [
    '---',
    `title: "${object.title}"`,
    `sidebarTitle: "${object.title.replace(/^The /, '')}"`,
    `description: "${object.lead.replace(/"/g, '\\"')}"`,
    `keywords: ["${noun}", "${noun} object", "${noun} fields", "${noun} status"]`,
    '---',
    '',
    `{/* Generated by scripts/sync-contract.mjs (scripts/reference-pages.mjs) from the published spec (${name}) and scripts/structure/fields.mjs. Edit those, then run npm run sync. */}`,
    '',
    `**Returned by** ${returnedBy.join(' · ')}${webhooks.length ? ` · **Sent by** ${webhooks.join(', ')}` : ''}`,
    '',
    // An object without `states` (no lifecycle the spec lists moves for) has no "How it moves" section.
    ...(object.states ? [
      '## How it moves',
      '',
      `Act on \`terminal\`, never on a status: statuses can be skipped, and new ones can appear ([Order lifecycle](/trade/order-status)). Final: ${object.states.final.map((s) => `\`${s}\``).join(', ')}.`,
      '',
      ...stateDiagram(object.states),
      '',
      `<Accordion title="Every status (${values.length}) and every move">`,
      '',
      ...[resolve({ $ref: `#/components/schemas/${object.statusSchema}` })?.description ?? ''].filter(Boolean),
      '',
      values.map((v) => `\`${v}\``).join(' · '),
      '',
      ...(otherMoves(object.states).length ? ['Moves the diagram leaves out:', '', ...otherMoves(object.states), ''] : []),
      '</Accordion>',
      '',
    ] : []),
    `## Essentials (${object.essential.length})`,
    '',
    ...object.essential.flatMap(field),
    `## Every field (${Object.keys(ordered).length})`,
    '',
    'By purpose, most read first in each group.',
    '',
    '<AccordionGroup>',
    ...[...byGroup].filter(([, fields]) => fields.length).flatMap(([group, fields]) => [
      `<Accordion title="${GROUP_TITLES[group]} (${fields.length})">`, '', ...fields.flatMap(field), '</Accordion>']),
    '</AccordionGroup>',
    '',
  ].join('\n');
}

// ---- Checks --------------------------------------------------------------------------------------------------------

// Every name the presentation data uses must exist in the spec: a field renamed or removed upstream fails the sync
// instead of vanishing from a page.
export function checkStructure(doc, { ranks, objects, shapes, endpoints, examples, operations, events, codesOf, catalogue }) {
  const problems = [];
  const resolve = resolverOf(doc);
  const fieldsOf = (name) => {
    if (!doc.components?.schemas?.[name]) { problems.push(`FIELD_SCHEMA_UNKNOWN ${name}`); return {}; }
    return flattenObject({ $ref: `#/components/schemas/${name}` }, resolve).properties;
  };
  for (const [name, table] of Object.entries(ranks)) {
    const known = fieldsOf(name);
    for (const field of Object.keys(table)) if (!known[field]) problems.push(`FIELD_TIER_UNKNOWN ${name}.${field}`);
  }
  for (const [name, object] of Object.entries(objects)) {
    const known = fieldsOf(name);
    for (const field of object.essential) if (!known[field]) problems.push(`FIELD_TIER_UNKNOWN ${name}.${field} (essential)`);
    if (object.essential.length > 12) problems.push(`FIELD_ESSENTIALS_TOO_MANY ${name} ${object.essential.length} (at most 12)`);
    for (const field of object.actOn ?? []) if (!object.essential.includes(field)) problems.push(`OBJECT_ACT_ON_NOT_ESSENTIAL ${name}.${field} (actOn picks among the essentials)`);
    if (!object.states) continue;
    const values = resolve({ $ref: `#/components/schemas/${object.statusSchema}` })?.enum ?? [];
    const drawn = new Set([object.states.start, ...object.states.final, ...object.states.moves.flatMap(([from, tos]) => [from, ...tos])]);
    const real = new Set(pairsOf(object.states.moves).map(([from, to]) => `${from}>${to}`));
    for (const [from, to] of pairsOf(object.states.drawn ?? [])) if (!real.has(`${from}>${to}`)) problems.push(`OBJECT_MOVE_UNKNOWN ${name} ${from} -> ${to} (draw only moves listed in moves)`);
    const inDiagram = new Set([object.states.start, ...pairsOf(object.states.drawn ?? object.states.moves).flat()]);
    for (const v of values) if (!inDiagram.has(v)) problems.push(`OBJECT_STATE_NOT_DRAWN ${name} ${v}`);
    for (const v of values) if (!drawn.has(v)) problems.push(`OBJECT_STATE_MISSING ${name} ${v} (draw it in fields.mjs states)`);
    for (const v of drawn) if (!values.includes(v)) problems.push(`OBJECT_STATE_UNKNOWN ${name} ${v}`);
  }
  for (const [name, shape] of Object.entries(shapes)) {
    // A body with rules alone (no `shapes`) places no field.
    if (!shape.shapes?.length) { fieldsOf(name); continue; }
    // Each shape draws on the body, or on its `option` when the body is a choice; every field of each is placed.
    const used = new Map();
    for (const s of shape.shapes) {
      const owner = s.option ?? name;
      if (!used.has(owner)) used.set(owner, { known: fieldsOf(owner), fields: new Set() });
      const { known, fields } = used.get(owner);
      for (const field of [...s.required, ...s.fields]) { fields.add(field); if (!known[field]) problems.push(`SHAPE_FIELD_UNKNOWN ${owner}.${field} (${s.title})`); }
    }
    for (const [owner, { known, fields }] of used) for (const field of Object.keys(known)) if (!fields.has(field)) problems.push(`SHAPE_FIELD_UNPLACED ${owner}.${field} (every body field belongs to a shape)`);
  }
  for (const [key, facts] of Object.entries(endpoints)) {
    const [method, route] = key.split(' ');
    const opKey = `${method} ${route}`;
    if (!operations.has(opKey)) { problems.push(`ENDPOINT_FACTS_UNKNOWN ${key} (no such operation)`); continue; }
    if (facts.purpose.split(/\s+/).length > 20) problems.push(`ENDPOINT_PURPOSE_LONG ${key} (20 words at most)`);
    if (facts.useItTo.length > 3) problems.push(`ENDPOINT_USE_IT_TO_LONG ${key} (3 bullets at most)`);
    for (const [next] of facts.next) if (!operations.has(next)) problems.push(`ENDPOINT_FACTS_UNKNOWN ${key} next ${next}`);
    for (const event of facts.webhooks) if (!events.has(event)) problems.push(`ENDPOINT_FACTS_UNKNOWN ${key} webhook ${event}`);
    if (facts.likely.length > 8) problems.push(`ENDPOINT_LIKELY_TOO_MANY ${key} ${facts.likely.length} (8 at most)`);
    const answers = codesOf(opKey);
    for (const code of facts.likely) {
      const row = catalogue.get(code);
      if (!row) problems.push(`ENDPOINT_FACTS_UNKNOWN ${key} likely ${code} (not in the error catalogue)`);
      else if (!answers.codes.has(code) && !row.status.some((s) => answers.statuses.has(s))) problems.push(`ENDPOINT_FACTS_UNKNOWN ${key} likely ${code} (the operation answers neither it nor its status)`);
    }
  }
  // Every key of every example must be a field of the schema it illustrates (recursively, through arrays).
  // The field sets a value may take: the object's own fields, then each option of every choice it reaches through
  // `$ref` and `allOf` (a tagged balance, a settlement method merged into its terms), and a map's value schema.
  const choicesOf = (schema, seen) => {
    const node = resolve(schema);
    if (!node || typeof node !== 'object' || seen.has(node)) return [];
    seen.add(node);
    return [...(node.oneOf ?? node.anyOf ?? []), ...(node.allOf ?? []).flatMap((part) => choicesOf(part, seen))];
  };
  const fieldSets = (schema, seen = new Set()) => [flattenObject(schema, resolve).properties,
    ...choicesOf(schema, seen).flatMap((option) => fieldSets(option, seen))];
  const mapValues = (schema) => [resolve(schema), ...(resolve(schema)?.allOf ?? []).map(resolve)].find((n) => n?.additionalProperties && typeof n.additionalProperties === 'object')?.additionalProperties;
  // A free-form object (`type: object` naming no fields, no choice and no closed map) takes any key: an order event's
  // `data` is one ("Fields may be added").
  const freeForm = (schema) => {
    const node = resolve(schema);
    return node?.type === 'object' && !node.properties && !node.allOf && !node.oneOf && !node.anyOf && (node.additionalProperties ?? true) === true;
  };
  const checkExample = (value, schema, at) => {
    if (value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) { const items = resolve(schema)?.items ?? schema?.items; value.forEach((item, i) => checkExample(item, items, `${at}[${i}]`)); return; }
    if (freeForm(schema)) return;
    const [flat, ...options] = fieldSets(schema);
    const map = mapValues(schema);
    for (const [k, v] of Object.entries(value)) {
      const child = flat?.[k] ?? options.find((o) => o[k])?.[k] ?? map;
      if (!child) { problems.push(`EXAMPLE_FIELD_UNKNOWN ${at}.${k}`); continue; }
      checkExample(v, child?.items && Array.isArray(v) ? child : child, `${at}.${k}`);
    }
  };
  for (const [label, { value, schema }] of Object.entries(examples)) checkExample(value, schema, label);
  return problems;
}
