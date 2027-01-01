// API reference presentation data: Webhooks. Keys and their meaning: ../index.mjs.
//
// Examples continue the shared story (../examples.mjs): the workspace registers one endpoint for `order.updated`,
// tests it, and the endpoint receives `order.updated` for the story's market order. The webhook answers follow the
// spec's own examples and a real List webhooks answer (a TetraFi test stack, 2026-12-14) for the fields a stored
// endpoint carries (`lastDelivery`, `principalStatus`, `deliveryRetention`), with the story's ids and times. A
// signing secret is never shown: the placeholder below is the one the spec's examples use.
import { IDS } from '../examples.mjs';

const ranked = (table) => Object.fromEntries(Object.entries(table).flatMap(([group, tiers]) =>
  Object.entries(tiers).flatMap(([tier, fields]) => fields.map((field) => [field, { tier, group }]))));

const W = '/api/v1/workspaces/{workspaceId}/webhooks';
const ONE = `${W}/{webhookId}`;

// ---- Ranks --------------------------------------------------------------------------------------------------------
// A webhook has 14 fields (WebhookConfig and the read's additions), under the 15 an object page needs: each page shows
// the essentials first.
const WEBHOOK = ranked({
  identity: { essential: ['id'], common: ['workspaceId'] },
  what: { essential: ['url', 'events'] },
  status: { essential: ['active', 'pausedAt', 'consecutiveFailures'] },
  when: { common: ['createdAt', 'updatedAt'] },
});
const WEBHOOK_READ = ranked({
  status: { essential: ['lastDelivery', 'principalStatus'], common: ['deliveryRetention'], rare: ['automationAmounts'] },
  diagnostics: { rare: ['unreachable'] },
});
const DELIVERY = ranked({
  identity: { essential: ['id'], common: ['webhookId', 'redeliveryOf'] },
  what: { essential: ['eventType'], common: ['test'], rare: ['payload'] },
  status: { essential: ['success', 'httpStatus', 'errorMessage', 'attempt', 'redeliverAvailable'] },
  when: { essential: ['deliveredAt'] },
});
const CREATED = ranked({ other: { essential: ['webhook', 'secret', 'secretShownOnce'] } });
const ROTATED = ranked({ other: { essential: ['secret', 'secretShownOnce'] } });

// ---- Examples -----------------------------------------------------------------------------------------------------
const WEBHOOK_ID = '7c2e5a91-4b8d-4f3e-a6c1-9d0b2e8f4a57';
const TEST_DELIVERY = '3d8f1b6e-2a4c-4e97-b5d0-8c1f7a2e9b46';
const ORDER_DELIVERY = '0193c4b2-7e31-7d42-9f6a-2b8c5e1d7a03';
const REDELIVERY = '0193c4b2-9a10-7e55-8b3d-4f6a2c9e1b78';
// The spec's own placeholder: obviously not a secret, and the leak check accepts it.
const SECRET = 'whsec_REPLACE_WITH_YOUR_WEBHOOK_SECRET';

const CREATE_BODY = { url: 'https://hooks.example.com/tetrafi/orders', events: ['order.updated'] };
const STORED = {
  id: WEBHOOK_ID, workspaceId: IDS.workspace, url: CREATE_BODY.url, events: CREATE_BODY.events, active: true,
  createdAt: '2026-12-13T15:30:04.118Z', updatedAt: '2026-12-13T15:30:04.118Z', consecutiveFailures: 0,
};
const CREATED_ANSWER = { webhook: STORED, secret: SECRET, secretShownOnce: true };
// The story's order reached the endpoint: its newest delivery is that `order.updated`.
const ORDER_DELIVERY_ROW = {
  id: ORDER_DELIVERY, webhookId: WEBHOOK_ID, eventType: 'order.updated', success: true, attempt: 1, httpStatus: 200,
  deliveredAt: '2026-12-13T15:42:27.684Z', test: false, redeliverAvailable: true,
};
const TEST_DELIVERY_ROW = {
  id: TEST_DELIVERY, webhookId: WEBHOOK_ID, eventType: 'webhook.test', success: true, attempt: 1, httpStatus: 200,
  deliveredAt: '2026-12-13T15:31:10.402Z', test: true,
};
const READ = {
  ...STORED,
  lastDelivery: { at: ORDER_DELIVERY_ROW.deliveredAt, success: true, test: false, httpStatus: 200 },
  principalStatus: 'bound', deliveryRetention: { scope: 'persistent_latest_receipts', capacity: 100 },
};
const UPDATE_BODY = { url: 'https://hooks.example.com/tetrafi/order-updates' };
const UPDATED = { ...READ, url: UPDATE_BODY.url, updatedAt: '2026-12-13T16:02:41.907Z' };
const ROTATED_ANSWER = { secret: SECRET, secretShownOnce: true };
const REDELIVERED = {
  id: REDELIVERY, webhookId: WEBHOOK_ID, eventType: 'order.updated', success: true, attempt: 1, httpStatus: 200,
  deliveredAt: '2026-12-13T16:05:12.330Z', test: false, redeliverAvailable: true, redeliveryOf: ORDER_DELIVERY,
};
// Resume answers the stored endpoint (no delivery facts), active again with its failure count reset.
const RESUMED = { ...STORED, updatedAt: '2026-12-13T16:04:55.021Z' };
const WEBHOOK_PAGE = { items: [READ], nextCursor: null };
const DELIVERY_PAGE = { items: [ORDER_DELIVERY_ROW, TEST_DELIVERY_ROW], totalCount: 2, nextCursor: null };

export default {
  endpoints: {
    [`POST ${W}`]: {
      purpose: 'Register an HTTPS address that TetraFi calls with the events you choose.',
      useItTo: [
        'Hear about every change to your orders with `order.updated`.',
        'Get its signing secret, which only this call and [Rotate webhook secret](/api-reference/webhooks/rotate-webhook-secret) ever show.',
      ],
      notThis: 'Change an endpoint you have? Use [Update webhook](/api-reference/webhooks/update-webhook).',
      rate: 'per key',
      places: false,
      next: [
        [`POST ${ONE}/deliveries`, 'check that your receiver verifies and acknowledges a signed event'],
        [`GET ${ONE}`, 'read it back with the `ETag` you need to change it'],
      ],
      webhooks: [],
      likely: ['IDEMPOTENCY_KEY_REQUIRED', 'INVALID_REQUEST', 'WEBHOOK_EVENT_UNKNOWN', 'WEBHOOK_EXISTS', 'WEBHOOK_LIMIT_REACHED', 'INSUFFICIENT_SCOPE', 'IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_UNAVAILABLE'],
    },
    [`GET ${W}`]: {
      purpose: 'List your workspace\'s webhook endpoints, newest first, a page at a time.',
      useItTo: [
        'Find an endpoint\'s `id` before you change, test or delete it.',
        'Spot a paused endpoint: `active` is false and `pausedAt` is set.',
      ],
      notThis: 'One endpoint? Use [Get webhook](/api-reference/webhooks/get-webhook).',
      rate: 'per key',
      next: [
        [`GET ${ONE}`, 'read one endpoint with its `ETag`'],
        [`GET ${ONE}/deliveries`, 'see what an endpoint\'s receiver answered'],
      ],
      webhooks: [],
      likely: ['CURSOR_INVALID', 'INSUFFICIENT_SCOPE', 'WORKSPACE_NOT_FOUND', 'AUTH_REQUIRED', 'RATE_LIMITED'],
    },
    [`GET ${ONE}`]: {
      purpose: 'Read one webhook endpoint, with the `ETag` you send to change it.',
      useItTo: [
        'Read its address, its events and whether it is on.',
        'Check whether its last delivery succeeded.',
        'Check that it is `bound`: an `unbound` endpoint gets no order events.',
      ],
      notThis: 'Every endpoint? Use [List webhooks](/api-reference/webhooks/list-webhooks).',
      rate: 'per key',
      next: [
        [`PATCH ${ONE}`, 'change its address, events or on-off setting'],
        [`GET ${ONE}/deliveries`, 'read its recent deliveries'],
      ],
      webhooks: [],
      likely: ['WEBHOOK_NOT_FOUND', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
    },
    [`PATCH ${ONE}`]: {
      purpose: 'Change an endpoint\'s address, events or on-off setting without creating it again.',
      useItTo: [
        'Move deliveries to a new HTTPS address.',
        'Add or remove events.',
        'Switch the endpoint off with `active: false`, or back on.',
      ],
      notThis: 'Paused after failed deliveries? Use [Resume webhook](/api-reference/webhooks/resume-webhook).',
      rate: 'per key',
      places: false,
      next: [
        [`POST ${ONE}/deliveries`, 'test the new address'],
      ],
      webhooks: [],
      likely: ['WEBHOOK_VERSION_REQUIRED', 'WEBHOOK_VERSION_CONFLICT', 'INVALID_REQUEST', 'WEBHOOK_EVENT_UNKNOWN', 'WEBHOOK_EXISTS', 'WEBHOOK_NOT_FOUND', 'WEBHOOK_AUTOMATION_AMOUNTS_NOT_READABLE', 'INSUFFICIENT_SCOPE'],
    },
    [`DELETE ${ONE}`]: {
      purpose: 'Delete an endpoint you no longer use, so it receives no more events.',
      useItTo: [
        'Remove an address you no longer run.',
        'Free a place when your workspace has the most endpoints it may have.',
      ],
      notThis: 'Stop it for a while? Use [Update webhook](/api-reference/webhooks/update-webhook) with `active: false`.',
      rate: 'per key',
      places: false,
      next: [
        [`GET ${W}`, 'check which endpoints are left'],
      ],
      webhooks: [],
      likely: ['WEBHOOK_NOT_FOUND', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
    },
    [`POST ${ONE}/rotate`]: {
      purpose: 'Replace an endpoint\'s signing secret, keeping the old one valid for 24 hours while you deploy.',
      useItTo: [
        'Replace a secret that was lost or exposed.',
        'Get the new signing secret, which only this call and [Create webhook](/api-reference/webhooks/create-webhook) ever show.',
      ],
      rate: 'per key',
      places: false,
      next: [
        [`POST ${ONE}/deliveries`, 'check that your receiver verifies with the new secret'],
        [`POST ${ONE}/rotation/cancel`, 'keep the secret before, if the new one was lost'],
      ],
      webhooks: [],
      likely: ['IDEMPOTENCY_KEY_REQUIRED', 'WEBHOOK_NOT_FOUND', 'IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_UNAVAILABLE', 'INSUFFICIENT_SCOPE'],
    },
    [`POST ${ONE}/rotation/cancel`]: {
      purpose: 'Go back to the signing secret from before the last rotation, while it still verifies.',
      useItTo: [
        'Keep the secret you have when the new one was lost or never reached you.',
      ],
      notThis: 'Was a secret exposed? Use [Rotate webhook secret](/api-reference/webhooks/rotate-webhook-secret).',
      rate: 'per key',
      places: false,
      next: [
        [`POST ${ONE}/deliveries`, 'check that your receiver verifies with the secret you kept'],
      ],
      webhooks: [],
      likely: ['WEBHOOK_ROTATION_ENDED', 'WEBHOOK_ROTATION_CHANGED', 'WEBHOOK_NOT_FOUND', 'IDEMPOTENCY_KEY_REQUIRED', 'INSUFFICIENT_SCOPE'],
    },
    [`POST ${ONE}/deliveries`]: {
      purpose: 'Send a signed test event to an endpoint, to check that your receiver verifies and acknowledges it.',
      useItTo: [
        'Check a new endpoint before live events arrive.',
        'Check your receiver after you change its address or rotate the secret.',
      ],
      notThis: 'Send a real event again? Use [Retry delivery](/api-reference/webhooks/retry-delivery).',
      rate: 'per key',
      places: false,
      next: [
        [`GET ${ONE}/deliveries`, 'see it beside the endpoint\'s other deliveries'],
      ],
      webhooks: [],
      likely: ['IDEMPOTENCY_KEY_REQUIRED', 'INVALID_REQUEST', 'WEBHOOK_NOT_FOUND', 'IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_UNAVAILABLE', 'INSUFFICIENT_SCOPE'],
    },
    [`GET ${ONE}/deliveries`]: {
      purpose: 'Read an endpoint\'s recent deliveries: what your receiver answered, and which you can send again.',
      useItTo: [
        'Find out why your receiver refused a delivery.',
        'Find a delivery to send again: `redeliverAvailable` is true.',
      ],
      rate: 'per key',
      next: [
        [`POST ${ONE}/deliveries/{deliveryId}/retry`, 'send one again'],
      ],
      webhooks: [],
      likely: ['WEBHOOK_NOT_FOUND', 'CURSOR_INVALID', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
    },
    [`POST ${ONE}/deliveries/{deliveryId}/retry`]: {
      purpose: 'Send one stored delivery again, for example after you fixed your receiver.',
      useItTo: [
        'Recover events your receiver missed while it was down.',
        'Recover events missed while the endpoint was paused, once you resume it.',
      ],
      notThis: 'Only checking your receiver? Use [Send test delivery](/api-reference/webhooks/send-test-delivery).',
      rate: 'per key',
      places: false,
      next: [
        [`GET ${ONE}/deliveries`, 'confirm the new delivery succeeded'],
      ],
      webhooks: [],
      likely: ['WEBHOOK_REDELIVERY_REFUSED', 'WEBHOOK_REDELIVERY_NOT_AVAILABLE', 'WEBHOOK_DELIVERY_NOT_FOUND', 'WEBHOOK_NOT_FOUND', 'IDEMPOTENCY_IN_FLIGHT', 'IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_UNAVAILABLE', 'INSUFFICIENT_SCOPE'],
    },
    [`POST ${ONE}/resume`]: {
      purpose: 'Turn a paused endpoint back on once your receiver works again.',
      useItTo: [
        'Restart deliveries after five deliveries in a row failed every retry.',
      ],
      notThis: 'Switched off with `active: false`? Use [Update webhook](/api-reference/webhooks/update-webhook).',
      rate: 'per key',
      places: false,
      next: [
        [`GET ${ONE}/deliveries`, 'find the deliveries it missed'],
        [`POST ${ONE}/deliveries/{deliveryId}/retry`, 'send each missed delivery again'],
      ],
      webhooks: [],
      likely: ['WEBHOOK_NOT_FOUND', 'INSUFFICIENT_SCOPE', 'AUTH_REQUIRED', 'RATE_LIMITED'],
    },
  },
  ranks: {
    WebhookConfig: WEBHOOK, WebhookConfigView: WEBHOOK_READ, WebhookDelivery: DELIVERY,
    CreateWebhookResponse: CREATED, RotateSecretResponse: ROTATED,
  },
  parameterOrder: {
    [`GET ${W}`]: ['limit', 'cursor'],
    [`GET ${ONE}/deliveries`]: ['limit', 'cursor'],
  },
  pageExamples: {
    [`POST ${W}`]: { requests: { 'Order updates': CREATE_BODY }, answer: CREATED_ANSWER, answerName: 'Created, secret shown once' },
    [`GET ${W}`]: { answer: WEBHOOK_PAGE, answerName: 'One endpoint, the last page' },
    [`GET ${ONE}`]: { answer: READ, answerName: 'After the order\'s delivery' },
    [`PATCH ${ONE}`]: { requests: { 'New address': UPDATE_BODY }, answer: UPDATED, answerName: 'Address changed' },
    [`POST ${ONE}/rotate`]: { answer: ROTATED_ANSWER, answerName: 'New secret, shown once' },
    [`POST ${ONE}/deliveries`]: { requests: { Test: { kind: 'test' } }, answer: TEST_DELIVERY_ROW, answerName: 'Receiver acknowledged' },
    [`GET ${ONE}/deliveries`]: { answer: DELIVERY_PAGE, answerName: 'The order\'s update and the test' },
    [`POST ${ONE}/deliveries/{deliveryId}/retry`]: { answer: REDELIVERED, answerName: 'The order\'s update, sent again' },
    [`POST ${ONE}/resume`]: { answer: RESUMED, answerName: 'Active again' },
  },
  exampleChecks: {
    WEBHOOK_CREATE_BODY: { value: CREATE_BODY, schema: { $ref: '#/components/schemas/CreateWebhookRequest' } },
    WEBHOOK_CREATED: { value: CREATED_ANSWER, schema: { $ref: '#/components/schemas/CreateWebhookResponse' } },
    WEBHOOK_PAGE: { value: WEBHOOK_PAGE, schema: { $ref: '#/components/schemas/PaginatedWebhooks' } },
    WEBHOOK_READ: { value: READ, schema: { $ref: '#/components/schemas/WebhookConfigView' } },
    WEBHOOK_UPDATE_BODY: { value: UPDATE_BODY, schema: { $ref: '#/components/schemas/UpdateWebhookRequest' } },
    WEBHOOK_UPDATED: { value: UPDATED, schema: { $ref: '#/components/schemas/WebhookConfigView' } },
    WEBHOOK_ROTATED: { value: ROTATED_ANSWER, schema: { $ref: '#/components/schemas/RotateSecretResponse' } },
    WEBHOOK_TEST_BODY: { value: { kind: 'test' }, schema: { $ref: '#/components/schemas/CreateWebhookDeliveryRequest' } },
    WEBHOOK_TEST_DELIVERY: { value: TEST_DELIVERY_ROW, schema: { $ref: '#/components/schemas/WebhookDelivery' } },
    WEBHOOK_DELIVERY_PAGE: { value: DELIVERY_PAGE, schema: { $ref: '#/components/schemas/PaginatedWebhookDeliveries' } },
    WEBHOOK_REDELIVERED: { value: REDELIVERED, schema: { $ref: '#/components/schemas/WebhookDelivery' } },
    WEBHOOK_RESUMED: { value: RESUMED, schema: { $ref: '#/components/schemas/WebhookConfig' } },
  },
};
