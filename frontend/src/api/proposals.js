import { ApiError, ErrorKind } from './errors.js';
import { createApiClient } from './client.js';
import { validateOperations, wireOperation } from '../lib/operations.js';

const PROPOSALS = '/api/v1/twin/proposals';
const PROPOSAL_PAGE_SIZE = 20;
const PROPOSAL_PAGE_SIZE_MAX = 100;
const OPERATIONS_MAX = 100;

function malformed() {
  throw new ApiError(ErrorKind.UNEXPECTED);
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

function expectInteger(value) {
  if (!Number.isFinite(value) || !Number.isInteger(value)) malformed();
  return value;
}

function expectNonNegativeInteger(value) {
  const integer = expectInteger(value);
  if (integer < 0) malformed();
  return integer;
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

function expectTimestamp(value) {
  return expectNonEmptyString(value);
}

function expectNullableTimestamp(value) {
  if (value === null) return value;
  return expectTimestamp(value);
}

function expectJson(value) {
  if (value === null || value === undefined) malformed();
  return value;
}

function expectNullableJson(value) {
  if (value === null) return value;
  if (value === undefined) malformed();
  return value;
}

function expectProposal(value) {
  const body = expectObject(value);
  return {
    proposalKey: expectNonEmptyString(body.proposalKey),
    revisionNumber: expectInteger(body.revisionNumber),
    status: expectNonEmptyString(body.status),
    title: expectString(body.title),
    description: expectNullableString(body.description),
    operations: expectJson(body.operations),
    operationsHash: expectNonEmptyString(body.operationsHash),
    assessment: expectNullableJson(body.assessment),
    assessmentHash: expectNullableString(body.assessmentHash),
    policyDecision: expectNullableString(body.policyDecision),
    policyVersion: expectNullableString(body.policyVersion),
    riskTaxonomy: expectNullableString(body.riskTaxonomy),
    twinFingerprint: expectNullableString(body.twinFingerprint),
    snapshotObservedAt: expectNullableTimestamp(body.snapshotObservedAt),
    proposerIssuer: expectNonEmptyString(body.proposerIssuer),
    proposerSubject: expectNonEmptyString(body.proposerSubject),
    approverIssuer: expectNullableString(body.approverIssuer),
    approverSubject: expectNullableString(body.approverSubject),
    reason: expectNullableString(body.reason),
    expiresAt: expectNullableTimestamp(body.expiresAt),
    createdAt: expectTimestamp(body.createdAt),
    updatedAt: expectTimestamp(body.updatedAt),
  };
}

function expectProposalPage(value) {
  const body = expectObject(value);
  const items = expectArray(body.items).map(expectProposal);
  const page = expectNonNegativeInteger(body.page);
  const size = expectInteger(body.size);
  if (size < 1 || size > PROPOSAL_PAGE_SIZE_MAX) malformed();
  const total = expectNonNegativeInteger(body.total);
  return { items, page, size, total };
}

function expectProposalArray(value) {
  return expectArray(value).map(expectProposal);
}

function expectAuditEvent(value) {
  const body = expectObject(value);
  return {
    id: expectNonEmptyString(body.id),
    seq: expectNonNegativeInteger(body.seq),
    occurredAt: expectTimestamp(body.occurredAt),
    actorIssuer: expectNullableString(body.actorIssuer),
    actorSubject: expectNonEmptyString(body.actorSubject),
    action: expectNonEmptyString(body.action),
    outcome: expectNonEmptyString(body.outcome),
    proposalKey: expectNonEmptyString(body.proposalKey),
    revisionNumber: expectInteger(body.revisionNumber),
    operationsHash: expectNullableString(body.operationsHash),
    assessmentHash: expectNullableString(body.assessmentHash),
    reason: expectNullableString(body.reason),
    correlationId: expectNullableString(body.correlationId),
    prevHash: expectNonEmptyString(body.prevHash),
    eventHash: expectNonEmptyString(body.eventHash),
  };
}

function expectAuditArray(value) {
  return expectArray(value).map(expectAuditEvent);
}

function encodeKey(key) {
  if (typeof key !== 'string' || key.length === 0) malformed();
  return encodeURIComponent(key);
}

function proposalPath(key) {
  return `${PROPOSALS}/${encodeKey(key)}`;
}

function pageQuery({ page = 0, size = PROPOSAL_PAGE_SIZE } = {}) {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('size', String(size));
  return params.toString();
}

// --- Governance mutations (D52, PR 3A) ---
// Standalone token-first signatures per the D52 contract; each accepts
// either a bearer-token string (a client is built around it in memory) or
// an existing api/client.js client. The createProposalsApi object below
// exposes the same operations bound to its client. Every response is
// re-validated with expectProposal; request inputs are validated
// defensively before any request is issued.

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

function requireProposalKey(key) {
  if (typeof key !== 'string' || key.length === 0) {
    invalidInput();
  }
  return encodeURIComponent(key);
}

function requireTitle(value) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 256) {
    invalidInput();
  }
  return value;
}

function optionalDescription(value) {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string' || value.length > 4000) {
    invalidInput();
  }
  return value;
}

function requireReason(value) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 1024) {
    invalidInput();
  }
  return value;
}

function optionalReason(value) {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string' || value.length > 1024) {
    invalidInput();
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function normalizeOperations(operations) {
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > OPERATIONS_MAX) {
    invalidInput();
  }
  const validation = validateOperations(withIds(operations), { max: OPERATIONS_MAX });
  if (validation.form || Object.keys(validation.operations).length > 0) {
    invalidInput();
  }
  return operations.map((operation) => wireOperation(operation));
}

function withIds(operations) {
  return operations.map((operation, index) => ({
    ...operation,
    id: operation?.id ?? `op-${index}`
  }));
}

function normalizeDraft(payload) {
  if (!payload || typeof payload !== 'object') {
    invalidInput();
  }
  return {
    title: requireTitle(payload.title),
    description: optionalDescription(payload.description),
    operations: normalizeOperations(payload.operations)
  };
}

function jsonOptions(body) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
}

export async function createProposal(tokenOrClient, payload, options = {}) {
  const client = resolveClient(tokenOrClient, options);
  return client
    .request(PROPOSALS, jsonOptions(normalizeDraft(payload)))
    .then((body) => expectProposal(body));
}

export async function amendProposal(tokenOrClient, proposalKey, payload, options = {}) {
  const client = resolveClient(tokenOrClient, options);
  const key = requireProposalKey(proposalKey);
  return client
    .request(`${PROPOSALS}/${key}`, {
      ...jsonOptions(normalizeDraft(payload)),
      method: 'PATCH'
    })
    .then((body) => expectProposal(body));
}

export async function assessProposal(tokenOrClient, proposalKey, options = {}) {
  const client = resolveClient(tokenOrClient, options);
  const key = requireProposalKey(proposalKey);
  return client
    .request(`${PROPOSALS}/${key}/assess`, { method: 'POST' })
    .then((body) => expectProposal(body));
}

export async function submitProposal(tokenOrClient, proposalKey, binding, options = {}) {
  const client = resolveClient(tokenOrClient, options);
  const key = requireProposalKey(proposalKey);
  if (
    !binding ||
    !Number.isInteger(binding.revisionNumber) ||
    binding.revisionNumber < 1 ||
    typeof binding.operationsHash !== 'string' ||
    binding.operationsHash.length === 0 ||
    typeof binding.assessmentHash !== 'string' ||
    binding.assessmentHash.length === 0
  ) {
    invalidInput();
  }
  return client
    .request(
      `${PROPOSALS}/${key}/submit`,
      jsonOptions({
        revisionNumber: binding.revisionNumber,
        operationsHash: binding.operationsHash,
        assessmentHash: binding.assessmentHash
      })
    )
    .then((body) => expectProposal(body));
}

export async function withdrawProposal(tokenOrClient, proposalKey, payload = {}, options = {}) {
  const client = resolveClient(tokenOrClient, options);
  const key = requireProposalKey(proposalKey);
  const reason = optionalReason(payload?.reason);
  return client
    .request(
      `${PROPOSALS}/${key}/withdraw`,
      jsonOptions(reason === null ? {} : { reason })
    )
    .then((body) => expectProposal(body));
}

export async function approveProposal(tokenOrClient, proposalKey, payload, options = {}) {
  const client = resolveClient(tokenOrClient, options);
  const key = requireProposalKey(proposalKey);
  return client
    .request(`${PROPOSALS}/${key}/approve`, jsonOptions({ reason: requireReason(payload?.reason) }))
    .then((body) => expectProposal(body));
}

export async function rejectProposal(tokenOrClient, proposalKey, payload, options = {}) {
  const client = resolveClient(tokenOrClient, options);
  const key = requireProposalKey(proposalKey);
  return client
    .request(`${PROPOSALS}/${key}/reject`, jsonOptions({ reason: requireReason(payload?.reason) }))
    .then((body) => expectProposal(body));
}

export function createProposalsApi(client) {
  return {
    listProposals: (options = {}) =>
      client
        .request(`${PROPOSALS}?${pageQuery(options)}`, { method: 'GET' })
        .then((body) => expectProposalPage(body)),
    getLatestProposal: (key) =>
      client
        .request(proposalPath(key), { method: 'GET' })
        .then((body) => expectProposal(body)),
    listProposalRevisions: (key) =>
      client
        .request(`${proposalPath(key)}/revisions`, { method: 'GET' })
        .then((body) => expectProposalArray(body)),
    getProposalRevision: (key, revisionNumber) =>
      client
        .request(
          `${proposalPath(key)}/revisions/${expectInteger(revisionNumber)}`,
          { method: 'GET' },
        )
        .then((body) => expectProposal(body)),
    listProposalAudit: (key) =>
      client
        .request(`${proposalPath(key)}/audit`, { method: 'GET' })
        .then((body) => expectAuditArray(body)),
    createProposal: (payload, options) => createProposal(client, payload, options),
    amendProposal: (key, payload, options) => amendProposal(client, key, payload, options),
    assessProposal: (key, options) => assessProposal(client, key, options),
    submitProposal: (key, binding, options) => submitProposal(client, key, binding, options),
    withdrawProposal: (key, payload, options) => withdrawProposal(client, key, payload, options),
    approveProposal: (key, payload, options) => approveProposal(client, key, payload, options),
    rejectProposal: (key, payload, options) => rejectProposal(client, key, payload, options),
  };
}

export { PROPOSALS, PROPOSAL_PAGE_SIZE, PROPOSAL_PAGE_SIZE_MAX };
