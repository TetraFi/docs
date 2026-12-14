// The published API reference's view of the integrator spec (api-reference/openapi.json).
//
// The rfq spec is correct OpenAPI 3.1; Mintlify draws some of its correct shapes badly. This is the one place the
// docs adapt them, and it changes how the spec is shown, never what it says:
//   1. Prose: a description's hard-wrapped lines (doc comments wrap at ~120 columns) are joined into paragraphs.
//      Mintlify renders a single newline as a line break, which cut sentences in the middle. Blank lines, list
//      items, table rows and code fences keep their breaks.
//   2. "X or null" (`oneOf`/`anyOf` of one schema and `{type: null}`) shows as X. Mintlify drew it as two tabs
//      "Option 1 / Option 2", the second empty. Whether a field can be null is in its description.
//   3. An open value set (`anyOf` of an enum and a plain string, how the projection marks every response enum
//      open) shows as the enum's known values. That every response value set is open is stated once, in
//      reference/conventions.
//   4. A real choice (`oneOf`/`anyOf` of several schemas) names each option: its `kind`/`type` constant when
//      it has one ("Market", "Take profit", "TWAP"), else its component name without the parent's prefix.
//      Mintlify otherwise labels them "Option 1 … Option 10".
//   5. Auth: an operation that takes an API key shows only the API key. Member sessions (bearer) are the app's
//      and are described on the Authentication page; two schemes made every page open on a switcher.
// Nothing here may drop a field, a value or an operation: spec-view.test.mjs pins each rule.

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

const isNull = (schema) => schema && typeof schema === 'object' && (schema.type === 'null' || (Array.isArray(schema.enum) && schema.enum.length === 1 && schema.enum[0] === null && !schema.type));
const refName = (schema) => (typeof schema?.$ref === 'string' ? schema.$ref.split('/').pop() : null);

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

// Rules 2-4 on one schema node; returns the node to publish in its place.
function viewComposite(node, parentName, resolve) {
  for (const key of ['oneOf', 'anyOf']) {
    const options = node[key];
    if (!Array.isArray(options)) continue;
    const rest = Object.fromEntries(Object.entries(node).filter(([k]) => k !== key));
    const real = options.filter((option) => !isNull(option));
    // 2. X or null → X (the outer node's own description and keywords win over the option's).
    if (real.length === 1 && real.length < options.length) {
      const only = real[0];
      if (only.$ref) return Object.keys(rest).length ? { allOf: [only], ...rest } : { ...only };
      return { ...only, ...rest };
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
      node[key] = options.map((option) => {
        if (!option || typeof option !== 'object' || option.title || isNull(option)) return option;
        const title = optionTitle(option, parentName, resolve);
        if (!title) return option;
        // A referenced option is named on its component (Mintlify reads the target's title); the first name wins.
        if (option.$ref) { const target = resolve(option); if (target && !target.title) target.title = title; return option; }
        return { ...option, title };
      });
    }
  }
  return node;
}

export function specView(input) {
  const spec = structuredClone(input);
  const schemas = spec.components?.schemas ?? {};
  const resolve = (schema) => {
    let current = schema;
    for (let hops = 0; current?.$ref && hops < 10; hops += 1) current = schemas[refName(current)];
    return current;
  };
  const walk = (node, parentName) => {
    if (Array.isArray(node)) return node.map((item) => walk(item, parentName));
    if (!node || typeof node !== 'object') return node;
    let current = node;
    if (Array.isArray(current.oneOf) || Array.isArray(current.anyOf)) current = viewComposite(current, parentName, resolve);
    const out = {};
    for (const [key, value] of Object.entries(current)) {
      if ((key === 'description' || key === 'summary') && typeof value === 'string') out[key] = unwrapProse(value);
      else if (key === 'example' || key === 'examples' || key === 'enum' || key === 'const') out[key] = value;
      else out[key] = walk(value, parentName);
    }
    return out;
  };
  for (const [name, schema] of Object.entries(schemas)) schemas[name] = walk(schema, name);
  for (const [route, item] of Object.entries(spec.paths ?? {})) {
    for (const [method, operation] of Object.entries(item ?? {})) {
      if (!operation || typeof operation !== 'object') continue;
      const walked = walk(operation, null);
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
  if (spec.info?.description) spec.info.description = unwrapProse(spec.info.description);
  for (const tag of spec.tags ?? []) if (tag.description) tag.description = unwrapProse(tag.description);
  return spec;
}
