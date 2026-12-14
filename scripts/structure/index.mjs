// The API reference's presentation data, one module per reference section, merged here. sync-contract reads only
// this file. The Orders section is the three files beside this one (endpoints.mjs, fields.mjs, examples.mjs); every
// other section is one file under sections/, default-exporting any of:
//
//   endpoints       { 'METHOD path': facts }             what the page says above its fields (see endpoints.mjs)
//   ranks           { Component: { field: {tier, group} } }   field tiers (see fields.mjs)
//   objects         { Name: object page }                 (see fields.mjs OBJECTS)
//   shapes          { BodyComponent: { rules, shapes? } } named request shapes (see fields.mjs SHAPES); rules alone
//                                                         for a body of one shape
//   parameterOrder  { 'METHOD path': [query names] }
//   pageExamples    { 'METHOD path': { requests?, answer, answerName, answerStatus? } }  answerStatus: the status the
//                                                         answer sits on (202 for an order that keeps working; default 200/201)
//   generatedPages  { 'METHOD path[ kind=x]': 'why' }    the page generated whole (route b) at its own address, in place
//                                                         of route (a): for a body of 3+ shapes or 20+ fields; needs its
//                                                         endpoints entry
//   exampleChecks   { NAME: { value, schema } }           every example, checked key by key against the spec
//
// A key two sections declare is refused (STRUCTURE_DUPLICATE): one home per operation, component and object.
import { ENDPOINTS as ORDER_ENDPOINTS } from './endpoints.mjs';
import { KIND_ANSWERS, KIND_REQUESTS, MARKET_ORDER, MARKET_REQUESTS, ORDER_PAGE } from './examples.mjs';
import { MEMBER_ONLY_HEADERS, OBJECTS as ORDER_OBJECTS, PARAMETER_ORDER as ORDER_PARAMETERS, RANKS as ORDER_RANKS, SHAPES as ORDER_SHAPES } from './fields.mjs';
import marketData from './sections/market-data.mjs';
import quotes from './sections/quotes.mjs';
import tradesSettlement from './sections/trades-settlement.mjs';
import accountsTreasury from './sections/accounts-treasury.mjs';
import workspaceAccess from './sections/workspace-access.mjs';
import webhooks from './sections/webhooks.mjs';

const orders = {
  endpoints: ORDER_ENDPOINTS, ranks: ORDER_RANKS, objects: ORDER_OBJECTS, shapes: ORDER_SHAPES, parameterOrder: ORDER_PARAMETERS,
  pageExamples: {
    'POST /api/v1/orders kind=market': { requests: MARKET_REQUESTS, answer: MARKET_ORDER, answerName: 'Filled market order' },
    'GET /api/v1/orders/{orderId}': { answer: MARKET_ORDER, answerName: 'Filled market order' },
    'GET /api/v1/orders': { answer: ORDER_PAGE, answerName: 'One page, the last' },
    // Every other order type: its request, and (but a firm quote, whose answer depends on its venue) what placing it
    // answers while it works.
    ...Object.fromEntries(Object.entries(KIND_REQUESTS).map(([kind, requests]) => [`POST /api/v1/orders kind=${kind}`,
      { requests, ...(KIND_ANSWERS[kind] ? { answer: KIND_ANSWERS[kind], answerName: 'Placed, working', answerStatus: 202 } : {}) }])),
  },
  // Route (b): Place a market order's body works in three shapes, so its page is generated whole.
  generatedPages: { 'POST /api/v1/orders kind=market': 'three body shapes' },
  exampleChecks: {
    MARKET_REQUESTS: { value: Object.values(MARKET_REQUESTS), schema: { type: 'array', items: { $ref: '#/components/schemas/OrderRequestBodyMarket' } } },
    MARKET_ORDER: { value: MARKET_ORDER, schema: { $ref: '#/components/schemas/Order' } },
    ORDER_PAGE: { value: ORDER_PAGE, schema: { $ref: '#/components/schemas/OrderListResponse' } },
    ...Object.fromEntries(Object.entries(KIND_REQUESTS).map(([kind, requests]) => [`KIND_REQUESTS.${kind}`,
      { value: Object.values(requests), schema: { type: 'array', items: { $ref: `#/components/schemas/OrderRequestBody${kind[0].toUpperCase()}${kind.slice(1)}` } } }])),
    KIND_ANSWERS: { value: Object.values(KIND_ANSWERS), schema: { type: 'array', items: { $ref: '#/components/schemas/Order' } } },
  },
};

const SECTIONS = { orders, 'market-data': marketData, quotes, 'trades-settlement': tradesSettlement, 'accounts-treasury': accountsTreasury,
  'workspace-access': workspaceAccess, webhooks };

const merged = (part) => {
  const out = {};
  for (const [section, data] of Object.entries(SECTIONS)) for (const [key, value] of Object.entries(data[part] ?? {})) {
    if (key in out) throw new Error(`STRUCTURE_DUPLICATE ${part} ${key}: declared twice (second in ${section})`);
    out[key] = value;
  }
  return out;
};

export { MEMBER_ONLY_HEADERS };
export const ENDPOINTS = merged('endpoints');
export const RANKS = merged('ranks');
export const OBJECTS = merged('objects');
export const SHAPES = merged('shapes');
export const PARAMETER_ORDER = merged('parameterOrder');
export const PAGE_EXAMPLES = merged('pageExamples');
export const GENERATED_PAGES = merged('generatedPages');
export const EXAMPLE_CHECKS = merged('exampleChecks');
