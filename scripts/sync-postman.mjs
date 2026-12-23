#!/usr/bin/env node
// Generate the Postman collection from the same integrator contract as sync-contract.mjs.
// TETRAFI_RFQ_API_DOCS overrides the source directory. --check refuses generated-file drift.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { endpointName, endpointResources } from './endpoint-names.mjs';
import { allowedInternalNames, rulesFor, scanText } from './leak-rules.mjs';

const root = path.resolve(import.meta.dirname, '..');
const output = 'api-reference/tetrafi.postman_collection.json';
const methods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];

// Canonical form mirrors samples/http/request-helper.sh: timestamp, then for a write
// (POST, PUT, PATCH, DELETE) a fresh X-Nonce, uppercase method, path INCLUDING query,
// SHA-256 of exact UTF-8 body bytes; secret decoded from hex. A read signs no nonce.
export const signingScript = `const cryptoJs = require('crypto-js');
// Never retain headers from an earlier signed send when signing is turned off.
pm.request.headers.remove('X-Timestamp');
pm.request.headers.remove('X-Nonce');
pm.request.headers.remove('X-Signature');

// Resolve variables ONCE, including dynamic variables, before hashing and sending.
const resolvedUrl = pm.variables.replaceIn(pm.request.url.toString());
const parts = /^(https?:\\/\\/[^/?#]+)([^#]*)/.exec(resolvedUrl);
if (!parts) throw new Error('Set baseUrl to an absolute HTTP or HTTPS URL');
const target = parts[2].startsWith('/') ? parts[2] : '/' + parts[2];
// Encode explicitly and disable subsequent transport encoding, so the signed
// target is exactly what is sent. Keep already percent-encoded bytes unchanged.
const pathWithQuery = encodeURI(target).replace(/%25([0-9a-f]{2})/gi, '%$1').replace(/'/g, '%27');
pm.request.url.update(parts[1] + pathWithQuery);
let body = '';
if (pm.request.body && !pm.request.body.disabled) {
  if (pm.request.body.mode !== 'raw') throw new Error('Signing supports raw request bodies only');
  body = pm.variables.replaceIn(pm.request.body.raw || '');
  // JSON comments are not valid API input and Postman would strip them AFTER
  // signing. Refuse them rather than signing bytes different from the wire.
  if (body && pm.request.headers.get('Content-Type')?.includes('application/json')) JSON.parse(body);
  pm.request.body.update(body);
}
const secret = pm.variables.get('signingSecret');
if (secret) {
  if (!/^[0-9a-f]{64}$/i.test(secret)) throw new Error('signingSecret must contain 64 hexadecimal characters');
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = cryptoJs.SHA256(body).toString(cryptoJs.enc.Hex);
  const method = pm.request.method.toUpperCase();
  // A write needs a nonce accepted once per key: a new random UUID on every send.
  const nonce = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? pm.variables.replaceIn('{{$guid}}') : null;
  if (nonce !== null && !/^[A-Za-z0-9_-]{16,128}$/.test(nonce)) throw new Error('Could not generate an X-Nonce');
  const canonical = [timestamp, ...(nonce === null ? [] : [nonce]), method, pathWithQuery, digest].join('\\n');
  const signature = cryptoJs.HmacSHA256(canonical, cryptoJs.enc.Hex.parse(secret)).toString(cryptoJs.enc.Hex);
  pm.request.headers.upsert({ key: 'X-Timestamp', value: timestamp });
  if (nonce !== null) pm.request.headers.upsert({ key: 'X-Nonce', value: nonce });
  pm.request.headers.upsert({ key: 'X-Signature', value: signature });
}`;

// Runs after every answer and keeps the id a later request needs, so nobody copies one by hand. `ids` names, per
// request, the variable its own record fills. A record just created or read replaces the variable; a list fills it
// only while it is empty, so an id someone chose stays. `workspaceId` is always the key's own.
export const captureScript = (ids) => `const idName = ${JSON.stringify(ids)}[pm.info.requestName];
const keep = (name, value) => { if (typeof value === 'string' && value) pm.collectionVariables.set(name, value); };
const fill = (name, value) => { if (!pm.collectionVariables.get(name)) keep(name, value); };
let answer = null;
if (pm.response.code >= 200 && pm.response.code < 300) {
  keep('etag', pm.response.headers.get('ETag'));
  try { answer = pm.response.json(); } catch (error) { answer = null; }
}
if (answer && typeof answer === 'object') {
  if (answer.keyId) {
    keep('workspaceId', answer.workspaceId);
    keep('integrationId', answer.integration && answer.integration.id);
  }
  if (answer.quoteRequestId) {
    keep('quoteRequestId', answer.quoteRequestId);
    const firm = (answer.quotes || []).find((quote) => quote.executable !== 'no');
    keep('quoteId', firm && firm.quoteId);
  }
  const rows = Array.isArray(answer.items) ? answer.items : [];
  if (idName) {
    const id = (record) => record && (record[idName] || record.id);
    const record = [answer, ...Object.values(answer).filter((value) => value && !Array.isArray(value))].find(id);
    if (record) keep(idName, id(record)); else fill(idName, id(rows[0]));
  }
  const venueAccount = rows.find((row) => row && row.kind === 'venueAccount');
  if (venueAccount) {
    fill('venueAccountId', venueAccount.ref && venueAccount.ref.resourceId);
    fill('connectionId', venueAccount.connections && venueAccount.connections[0] && venueAccount.connections[0].connectionId);
  }
}`;

// A bare send of these acts on everything at once; the collection asks which one instead.
const SAFE_BODIES = { 'POST /api/v1/orders:cancel': { clientOrderId: '<clientOrderId>' } };

// The variable a request's own record fills: `/orders` fills what `/orders/{orderId}` asks for.
function idNameOf(routes, route) {
  if (route === '/api/v1/workspaces') return undefined;
  const child = routes.find((other) => other.startsWith(`${route}/{`));
  return child?.slice(route.length + 2).split('}')[0];
}

function resolve(spec, node) {
  if (!node?.$ref) return node ?? {};
  if (!node.$ref.startsWith('#/')) throw new Error(`POSTMAN_REFERENCE_UNSUPPORTED ${node.$ref}`);
  const target = node.$ref.slice(2).split('/').reduce((value, key) => value?.[key.replace(/~1/g, '/').replace(/~0/g, '~')], spec);
  if (!target) throw new Error(`POSTMAN_REFERENCE_MISSING ${node.$ref}`);
  return resolve(spec, target);
}

// Explicit examples/defaults win; otherwise render required fields only, never
// invent an id or a signature. Angle-bracket strings ask the caller for real data.
function example(spec, input, name = 'value', seen = new Set()) {
  if (input?.$ref) {
    if (seen.has(input.$ref)) throw new Error(`POSTMAN_SCHEMA_CYCLE ${input.$ref}`);
    seen = new Set([...seen, input.$ref]);
  }
  const schema = resolve(spec, input);
  if (schema.example !== undefined) return schema.example;
  if (schema.examples?.length) return schema.examples[0];
  if (schema.default !== undefined) return schema.default;
  if (schema.enum?.length) return schema.enum[0];
  const variant = (schema.oneOf ?? schema.anyOf)?.find((entry) => entry.type !== 'null');
  if (variant) return example(spec, variant, name, seen);
  if (schema.allOf) return Object.assign({}, ...schema.allOf.map((entry) => example(spec, entry, name, seen)));
  const type = Array.isArray(schema.type) ? schema.type.find((entry) => entry !== 'null') : schema.type;
  if (type === 'object' || schema.properties) return Object.fromEntries((schema.required ?? [])
    .map((key) => [key, example(spec, schema.properties?.[key], key, seen)]));
  if (type === 'array') return [example(spec, schema.items, name, seen)];
  if (type === 'boolean') return false;
  if (type === 'number' || type === 'integer') return schema.minimum ?? 0;
  return `<${name}>`;
}

export function collectionFromSpec(spec) {
  if (!spec.openapi?.startsWith('3.') || !spec.paths) throw new Error('POSTMAN_SPEC_INVALID expected OpenAPI 3 paths');
  const requests = new Map(), variables = new Map(), ids = {};
  const routes = Object.keys(spec.paths);
  for (const [route, input] of Object.entries(spec.paths).sort(([a], [b]) => a.localeCompare(b, 'en'))) {
    const pathItem = resolve(spec, input);
    for (const method of methods) {
      if (!pathItem[method]) continue;
      const operation = resolve(spec, pathItem[method]);
      const key = `${method.toUpperCase()} ${route}`;
      const success = Object.entries(operation.responses ?? {}).filter(([status]) => status < '400');
      // A connection upgrade (the WebSocket) is no HTTP request: Postman opens one from its own request type.
      if (success.length && success.every(([status]) => status === '101')) continue;
      const answers = success.flatMap(([, response]) => Object.keys(resolve(spec, response).content ?? {}));
      const parameters = new Map();
      for (const input of [...(pathItem.parameters ?? []), ...(operation.parameters ?? [])]) {
        const parameter = resolve(spec, input);
        parameters.set(`${parameter.in}:${parameter.name}`, parameter);
      }
      const query = [];
      const header = [{ key: 'Accept', value: answers.length && !answers.includes('application/json') ? answers[0] : 'application/json' }];
      for (const parameter of parameters.values()) {
        const value = String(parameter.example ?? example(spec, parameter.schema, parameter.name));
        if (parameter.in === 'query') query.push({ key: parameter.name, value,
          disabled: !parameter.required, description: parameter.description ?? '' });
        // API keys imply the workspace. Do not require a fourth variable because
        // the shared session/API-key spec marks its session-only header required.
        if (parameter.in === 'header' && !['x-workspace-id', 'x-api-key', 'x-timestamp', 'x-nonce', 'x-signature'].includes(parameter.name.toLowerCase())) {
          // One new key per send. Repeating a write whose answer never came needs the first send's key.
          const own = { 'idempotency-key': '{{$guid}}', 'if-match': '{{etag}}' }[parameter.name.toLowerCase()];
          header.push({ key: parameter.name, value: own ?? value, disabled: !parameter.required, description: parameter.description ?? '' });
        }
      }
      // An id is a collection variable, filled once and used by every request that names it.
      const routePath = route.replace(/\{([^}]+)\}/g, '{{$1}}');
      for (const [, name] of route.matchAll(/\{([^}]+)\}/g)) {
        if (!variables.has(name)) variables.set(name, parameters.get(`path:${name}`)?.description ?? '');
      }
      const request = {
        method: method.toUpperCase(), header,
        description: [operation.summary, operation.description].filter(Boolean).join('\n\n'),
        url: { raw: `{{baseUrl}}${routePath}`, host: ['{{baseUrl}}'], path: routePath.slice(1).split('/'),
          ...(query.length ? { query } : {}) },
      };
      // An empty requirement is the spec's "no credential" (the OAuth token exchange
      // carries its key in the form), so the request must not inherit X-API-Key.
      if (operation.security?.length && operation.security.every((entry) => !Object.keys(entry).length)) {
        request.auth = { type: 'noauth' };
      }
      if (operation.requestBody) {
        const body = resolve(spec, operation.requestBody);
        const media = body.content?.['application/json'];
        const form = body.content?.['application/x-www-form-urlencoded'];
        if (media) {
          const firstExample = Object.values(media.examples ?? {})[0];
          const value = SAFE_BODIES[key] ?? media.example ?? (firstExample ? resolve(spec, firstExample).value : undefined) ?? example(spec, media.schema);
          request.header.push({ key: 'Content-Type', value: 'application/json' });
          request.body = { mode: 'raw', raw: JSON.stringify(value?.quoteId ? { ...value, quoteId: '{{quoteId}}' } : value, null, 2), options: { raw: { language: 'json' } } };
        } else if (form) {
          // Raw, not Postman's urlencoded mode: the signing script hashes raw bytes only.
          // A form is flat, so every field is shown, not just the required ones.
          const schema = resolve(spec, form.schema);
          const fields = Object.entries(schema.properties ?? {}).map(([key, property]) => `${key}=${example(spec, property, key)}`);
          request.header.push({ key: 'Content-Type', value: 'application/x-www-form-urlencoded' });
          request.body = { mode: 'raw', raw: fields.join('&') };
        } else {
          throw new Error(`POSTMAN_BODY_UNSUPPORTED ${method.toUpperCase()} ${route}`);
        }
      }
      const name = endpointName(method, route);
      const idName = idNameOf(routes, route);
      if (idName) ids[name] = idName;
      requests.set(key, { name, request, response: [] });
    }
  }
  if (!requests.size) throw new Error('POSTMAN_SPEC_EMPTY no operations');
  const item = endpointResources()
    .map(({ resource, keys }) => ({ name: resource, item: keys.map((key) => requests.get(key)).filter(Boolean) }))
    .filter((folder) => folder.item.length);
  const grouped = item.reduce((count, folder) => count + folder.item.length, 0);
  if (grouped !== requests.size) throw new Error(`POSTMAN_UNGROUPED ${requests.size - grouped} operations are in no folder`);
  return {
    info: { name: 'TetraFi API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Generated from the TetraFi integrator specification. Set baseUrl, apiKey and signingSecret in your local collection variables, then send Get current credential: it fills workspaceId. Lists and new records fill the other ids. Replace angle-bracket placeholders with real values; review each write rather than running the entire collection. Never share populated credentials.' },
    auth: { type: 'apikey', apikey: [{ key: 'key', value: 'X-API-Key', type: 'string' },
      { key: 'value', value: '{{apiKey}}', type: 'string' }, { key: 'in', value: 'header', type: 'string' }] },
    variable: [
      { key: 'baseUrl', value: 'https://api.tetrafi.io', type: 'string' },
      { key: 'apiKey', value: '', type: 'string' },
      { key: 'signingSecret', value: '', type: 'string' },
      ...[...variables].map(([key, description]) => ({ key, value: '', type: 'string', description })),
      { key: 'etag', value: '', type: 'string', description: 'The version of the record you read last, for the request that updates it.' },
    ],
    protocolProfileBehavior: { disableUrlEncoding: true },
    event: [{ listen: 'prerequest', script: { type: 'text/javascript', exec: signingScript.split('\n') } },
      { listen: 'test', script: { type: 'text/javascript', exec: captureScript(ids).split('\n') } }],
    item,
  };
}

export function main({ siteRoot = root, env = process.env, check = process.argv.includes('--check'), log = console.log } = {}) {
  const rfqRoot = path.join(siteRoot, '..', 'tetrafi-rfq');
  const source = path.join(env.TETRAFI_RFQ_API_DOCS ?? path.join(rfqRoot, 'docs', 'api'), 'integrator', 'openapi.json');
  // Match sync-contract: the default source is committed HEAD, not a peer's
  // working tree. Explicit source overrides remain useful for fixtures/exports.
  let text;
  if (!env.TETRAFI_RFQ_API_DOCS && existsSync(path.join(rfqRoot, '.git'))) {
    try {
      text = execFileSync('git', ['-C', rfqRoot, 'show', 'HEAD:docs/api/integrator/openapi.json'],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      throw new Error('POSTMAN_SPEC_UNREADABLE integrator/openapi.json at committed HEAD');
    }
  } else {
    if (!existsSync(source)) throw new Error('POSTMAN_SPEC_MISSING integrator/openapi.json');
    text = readFileSync(source, 'utf8');
  }
  const content = `${JSON.stringify(collectionFromSpec(JSON.parse(text)), null, 2)}\n`;
  const hits = scanText(content, rulesFor(siteRoot, allowedInternalNames(source)));
  if (hits.length) throw new Error(`POSTMAN_WITHHELD ${hits.length} leak hits; fix the source before publishing`);
  const destination = path.join(siteRoot, output);
  const drift = !existsSync(destination) || readFileSync(destination, 'utf8') !== content;
  if (check) {
    if (drift) log(`POSTMAN_DRIFT ${output}`);
    log(`sync-postman --check: 1 files, ${drift ? 1 : 0} drifted`);
    return drift ? 1 : 0;
  }
  mkdirSync(path.dirname(destination), { recursive: true });
  if (!existsSync(destination) || readFileSync(destination, 'utf8') !== content) writeFileSync(destination, content);
  log(`sync-postman: wrote ${output}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { process.exitCode = main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
