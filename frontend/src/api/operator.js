import { ApiError, ErrorKind } from './errors.js';
import { createApiClient } from './client.js';

// Operator triggers (D52, PR 3B):
//   POST /api/v1/twin/sync          -> TWIN_OPERATOR + loopback peer guard
//   POST /api/v1/twin/observations  -> TWIN_OPERATOR + loopback peer guard
// Neither mutation ever runs automatically: views invoke them only from
// explicit button clicks. Token-first standalone signatures mirror
// proposals.js/twin.js (a client object is also accepted).
const SYNC = '/api/v1/twin/sync';
const OBSERVATIONS = '/api/v1/twin/observations';

function malformed() {
  throw new ApiError(ErrorKind.UNEXPECTED);
}

function invalidInput() {
  throw new ApiError(ErrorKind.BAD_REQUEST);
}

function expectObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    malformed();
  }
  return value;
}

function expectArray(value) {
  if (!Array.isArray(value)) malformed();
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

function expectBoolean(value) {
  if (typeof value !== 'boolean') malformed();
  return value;
}

function expectNonNegativeInteger(value) {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) malformed();
  return value;
}

function expectStringArray(value) {
  expectArray(value).forEach((item) => expectString(item));
  return value;
}

function expectCounters(value) {
  expectObject(value);
  for (const counter of Object.values(value)) {
    if (!Number.isFinite(counter) || !Number.isInteger(counter)) malformed();
  }
  return value;
}

function expectSyncResult(value) {
  const body = expectObject(value);
  return {
    entitiesCreated: expectNonNegativeInteger(body.entitiesCreated),
    entitiesUpdated: expectNonNegativeInteger(body.entitiesUpdated),
    entitiesUnchanged: expectNonNegativeInteger(body.entitiesUnchanged),
    relationshipsCreated: expectNonNegativeInteger(body.relationshipsCreated),
    relationshipsUnchanged: expectNonNegativeInteger(body.relationshipsUnchanged),
    repositoryRoot: expectNonEmptyString(body.repositoryRoot),
    revision: expectNullableString(body.revision),
    completedAt: expectNonEmptyString(body.completedAt)
  };
}

function expectServiceObservation(value) {
  const body = expectObject(value);
  return {
    externalRef: expectNonEmptyString(body.externalRef),
    healthStatus: expectNullableString(body.healthStatus),
    healthAvailable: expectBoolean(body.healthAvailable),
    counters: expectCounters(body.counters),
    factsChanged: expectBoolean(body.factsChanged),
    limitations: expectStringArray(body.limitations)
  };
}

function expectObservationReceipt(value) {
  const body = expectObject(value);
  return {
    observedAt: expectNonEmptyString(body.observedAt),
    servicesProcessed: expectNonNegativeInteger(body.servicesProcessed),
    factsUpdated: expectNonNegativeInteger(body.factsUpdated),
    factsUnchanged: expectNonNegativeInteger(body.factsUnchanged),
    services: expectArray(body.services).map(expectServiceObservation),
    limitations: expectStringArray(body.limitations),
    note: expectNullableString(body.note)
  };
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

function jsonPost(body) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
}

export async function triggerSync(tokenOrClient, payload = {}, options = {}) {
  const client = resolveClient(tokenOrClient, options);
  const rawRoot = payload?.repositoryRoot;
  let body = {};
  if (rawRoot !== undefined && rawRoot !== null) {
    if (typeof rawRoot !== 'string' || rawRoot.length > 1024) invalidInput();
    const trimmed = rawRoot.trim();
    if (trimmed.length > 0) {
      body = { repositoryRoot: trimmed };
    }
  }
  return client.request(SYNC, jsonPost(body)).then((response) => expectSyncResult(response));
}

export async function triggerObservation(tokenOrClient, options = {}) {
  const client = resolveClient(tokenOrClient, options);
  return client
    .request(OBSERVATIONS, jsonPost({}))
    .then((response) => expectObservationReceipt(response));
}

export function createOperatorApi(client) {
  return {
    triggerSync: (payload, options) => triggerSync(client, payload, options),
    triggerObservation: (options) => triggerObservation(client, options)
  };
}

export { SYNC, OBSERVATIONS };
