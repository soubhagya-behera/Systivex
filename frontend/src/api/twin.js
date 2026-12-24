import { ApiError, ErrorKind } from './errors.js';
import { createApiClient } from './client.js';
import { ENTITY_TYPES, RELATIONSHIP_TYPES } from '../lib/constants.js';

// Verified twin endpoints (SecurityConfig.java, D28/D52):
//   GET  /api/v1/twin/entities            -> TWIN_READ
//   GET  /api/v1/twin/entities/{id}       -> TWIN_READ
//   POST /api/v1/twin/entities            -> TWIN_ADMIN
//   GET  /api/v1/twin/relationships       -> TWIN_READ
//   GET  /api/v1/twin/relationships/{id}  -> TWIN_READ
//   POST /api/v1/twin/relationships       -> TWIN_ADMIN
const ENTITIES = '/api/v1/twin/entities';
const RELATIONSHIPS = '/api/v1/twin/relationships';

function expectArray(value) {
  if (!Array.isArray(value)) {
    throw new ApiError(ErrorKind.UNEXPECTED);
  }
  return value;
}

function malformed() {
  throw new ApiError(ErrorKind.UNEXPECTED);
}

function expectObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    malformed();
  }
  return value;
}

function expectString(value) {
  if (typeof value !== 'string') malformed();
  return value;
}

function expectNonEmptyString(value) {
  const text = expectString(value);
  if (text.length === 0) malformed();
  return text;
}

function expectNullableString(value) {
  if (value === null) return value;
  return expectString(value);
}

function expectEntity(value) {
  const body = expectObject(value);
  return {
    id: expectNonEmptyString(body.id),
    type: expectNonEmptyString(body.type),
    name: expectString(body.name),
    externalRef: expectNullableString(body.externalRef),
    environment: expectNullableString(body.environment),
    metadata: body.metadata === null || body.metadata === undefined ? body.metadata ?? null : expectObject(body.metadata),
    createdAt: expectNonEmptyString(body.createdAt),
    updatedAt: expectNonEmptyString(body.updatedAt)
  };
}

function expectRelationship(value) {
  const body = expectObject(value);
  return {
    id: expectNonEmptyString(body.id),
    sourceId: expectNonEmptyString(body.sourceId),
    targetId: expectNonEmptyString(body.targetId),
    type: expectNonEmptyString(body.type),
    createdAt: expectNonEmptyString(body.createdAt)
  };
}

// --- Twin writes (D52, PR 3B) ---
// Token-first standalone signatures (same pattern as proposals.js):
// accepts a bearer-token string or an existing api client. Inputs are
// validated defensively BEFORE any request; failures reject BAD_REQUEST.

function invalidInput() {
  throw new ApiError(ErrorKind.BAD_REQUEST);
}

function resolveClient(tokenOrClient, options = {}) {
  if (typeof tokenOrClient === 'string') {
    return createApiClient({ getToken: () => tokenOrClient, fetchImpl: options.fetchImpl });
  }
  if (tokenOrClient && typeof tokenOrClient.request === 'function') {
    return tokenOrClient;
  }
  invalidInput();
}

function optionalBounded(value, max) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max) invalidInput();
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function normalizeMetadata(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) invalidInput();
  return value;
}

export async function createEntity(tokenOrClient, payload, options = {}) {
  const client = resolveClient(tokenOrClient, options);
  if (!payload || typeof payload !== 'object') invalidInput();
  if (!ENTITY_TYPES.includes(payload.type)) invalidInput();
  if (typeof payload.name !== 'string' || payload.name.trim().length === 0 || payload.name.length > 256) {
    invalidInput();
  }
  const body = {
    type: payload.type,
    name: payload.name,
    externalRef: optionalBounded(payload.externalRef, 512),
    environment: optionalBounded(payload.environment, 64),
    metadata: normalizeMetadata(payload.metadata)
  };
  return client
    .request(ENTITIES, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    .then((response) => expectEntity(response));
}

export async function createRelationship(tokenOrClient, payload, options = {}) {
  const client = resolveClient(tokenOrClient, options);
  if (!payload || typeof payload !== 'object') invalidInput();
  const { sourceId, targetId, type } = payload;
  if (typeof sourceId !== 'string' || sourceId.trim().length === 0) invalidInput();
  if (typeof targetId !== 'string' || targetId.trim().length === 0) invalidInput();
  if (sourceId.trim() === targetId.trim()) invalidInput();
  if (!RELATIONSHIP_TYPES.includes(type)) invalidInput();
  return client
    .request(RELATIONSHIPS, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceId: sourceId.trim(),
        targetId: targetId.trim(),
        type
      })
    })
    .then((response) => expectRelationship(response));
}

export function createTwinApi(client) {
  return {
    listEntities: () => client.request(ENTITIES).then(expectArray),
    getEntity: (id) => client.request(`${ENTITIES}/${encodeURIComponent(id)}`),
    listRelationships: () => client.request(RELATIONSHIPS).then(expectArray),
    getRelationship: (id) =>
      client.request(`${RELATIONSHIPS}/${encodeURIComponent(id)}`),
    createEntity: (payload, options) => createEntity(client, payload, options),
    createRelationship: (payload, options) => createRelationship(client, payload, options),
  };
}

export { ENTITIES, RELATIONSHIPS };
