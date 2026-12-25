import { createApiClient } from './client.js';
import { ApiError, ErrorKind } from './errors.js';
import { ENTITY_TYPES, RELATIONSHIP_TYPES } from '../lib/constants.js';
import { OPERATION_TYPES, validateOperations, wireOperation } from '../lib/operations.js';

// D54 guarded evidence-grounded claims endpoint (PR 5A contract, PR 5B client).
// Pre-flight validation mirrors the backend DTO/domain rules so invalid
// combinations fail locally with BAD_REQUEST before any fetch; the server
// remains authoritative and re-validates everything.

export const CLAIMS = '/api/v1/twin/analysis/claims';

export const CLAIM_MODES = ['BASELINE', 'SIMULATION', 'POLICY_EVALUATION'];

const GENERATION_STATUSES = [
  'SUCCEEDED', 'NO_OUTPUT', 'PARSE_FAILED', 'PROVIDER_UNAVAILABLE',
  'DEADLINE_EXCEEDED', 'RESPONSE_TOO_LARGE', 'BUSY', 'PROMPT_TOO_LARGE',
  'INVALID_PACKET',
];
const CLAIM_CATEGORIES = [
  'OBSERVED_FACT', 'DETERMINISTIC_FINDING', 'HYPOTHETICAL_RESULT',
  'GOVERNANCE_RECORD', 'AUDIT_EVIDENCE',
];
const QUALIFICATIONS = [
  'CURRENT', 'STALE', 'UNCERTAIN', 'TRUNCATED', 'MISSING',
  'HYPOTHETICAL', 'HISTORICAL', 'ADVISORY',
];
const SOURCE_STATUSES = ['AVAILABLE', 'UNAVAILABLE', 'OMITTED', 'TRUNCATED'];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function badRequest() {
  throw new ApiError(ErrorKind.BAD_REQUEST);
}

function malformed() {
  throw new ApiError(ErrorKind.UNEXPECTED);
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function expectObject(value) {
  if (!isObject(value)) malformed();
  return value;
}

function expectString(value) {
  if (typeof value !== 'string') malformed();
  return value;
}

function expectNullableString(value) {
  if (value !== null && typeof value !== 'string') malformed();
  return value;
}

function expectNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) malformed();
  return value;
}

function expectBoolean(value) {
  if (typeof value !== 'boolean') malformed();
  return value;
}

function expectEnum(value, allowed) {
  expectString(value);
  if (!allowed.includes(value)) malformed();
  return value;
}

function expectStringArray(value) {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    malformed();
  }
  return value;
}

function validateRootIds(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 10) badRequest();
  const roots = value.map((item) => {
    if (typeof item !== 'string' || item.trim() === '') badRequest();
    return item.trim();
  });
  if (new Set(roots).size !== roots.length) badRequest();
  return roots;
}

function validateMaxDepth(value) {
  if (value === undefined || value === null) return 6;
  if (!Number.isInteger(value) || value < 1 || value > 10) badRequest();
  return value;
}

function validateIncludeTypes(value) {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) badRequest();
  for (const item of value) {
    if (!ENTITY_TYPES.includes(item)) badRequest();
  }
  return value.length > 0 ? [...new Set(value)] : undefined;
}

function validateWireOperations(operations) {
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > 100) {
    badRequest();
  }
  const drafts = operations.map((operation, index) => {
    if (!isObject(operation) || !OPERATION_TYPES.includes(operation.type)) badRequest();
    return { id: `operation-${index + 1}`, ...operation };
  });
  const validation = validateOperations(drafts, { max: 100 });
  if (validation.form || Object.keys(validation.operations).length > 0) badRequest();
  return drafts.map((draft) => {
    const wire = wireOperation(draft);
    if (wire.relationshipType !== undefined
      && !RELATIONSHIP_TYPES.includes(wire.relationshipType)) {
      badRequest();
    }
    return wire;
  });
}

function validateProposalKey(value) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') badRequest();
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if (!UUID_PATTERN.test(trimmed)) badRequest();
  return trimmed;
}

function validateRevisionNumber(value, proposalKey) {
  if (value === undefined || value === null) return undefined;
  if (!Number.isInteger(value) || value < 1) badRequest();
  if (!proposalKey) badRequest();
  return value;
}

/** Validates a claims request locally and returns its exact wire shape. */
export function validateClaimsRequest(request) {
  if (!isObject(request)) badRequest();
  if (!CLAIM_MODES.includes(request.mode)) badRequest();

  const wire = {
    mode: request.mode,
    rootEntityIds: validateRootIds(request.rootEntityIds),
    maxDepth: validateMaxDepth(request.maxDepth),
  };

  const includeTypes = validateIncludeTypes(request.includeTypes);
  if (includeTypes !== undefined) wire.includeTypes = includeTypes;

  const hasOperations = Array.isArray(request.operations) && request.operations.length > 0;
  if (request.mode === 'BASELINE') {
    if (hasOperations) badRequest();
  } else {
    wire.operations = validateWireOperations(request.operations);
  }

  const proposalKey = validateProposalKey(request.proposalKey);
  if (proposalKey !== undefined) wire.proposalKey = proposalKey;

  const revisionNumber = validateRevisionNumber(request.revisionNumber, proposalKey);
  if (revisionNumber !== undefined) wire.revisionNumber = revisionNumber;

  if (request.includeAuditEvidence !== undefined
    && typeof request.includeAuditEvidence !== 'boolean') {
    badRequest();
  }
  if (request.includeAuditEvidence === true && !proposalKey) badRequest();
  wire.includeAuditEvidence = request.includeAuditEvidence === true;

  return wire;
}

function validateCandidate(value) {
  const candidate = expectObject(value);
  expectString(candidate.statement);
  expectEnum(candidate.category, CLAIM_CATEGORIES);
  expectStringArray(candidate.evidenceReferences);
  expectEnum(candidate.qualification, QUALIFICATIONS);
  expectStringArray(candidate.limitations);
  return candidate;
}

function validateCitedEvidence(value) {
  const item = expectObject(value);
  expectString(item.ref);
  expectEnum(item.category, CLAIM_CATEGORIES);
  expectString(item.sourceFamily);
  expectString(item.scope);
  expectNullableString(item.sourceVersion);
  if (!Array.isArray(item.timestamps)) malformed();
  item.timestamps.forEach((timestamp) => {
    const entry = expectObject(timestamp);
    expectString(entry.name);
    expectString(entry.value);
  });
  expectEnum(item.qualification, QUALIFICATIONS);
  expectEnum(item.status, SOURCE_STATUSES);
  expectStringArray(item.limitations);
  expectNumber(item.includedCount);
  expectNumber(item.omittedCount);
  // content is the item's already-allowlisted adapter payload; any JSON value
  // (including null) is accepted and rendered as inert text by the view.
  return item;
}

/** Strictly validates a PR 5A CandidateClaimResponse body. */
export function expectCandidateClaimResponse(value) {
  const response = expectObject(value);
  expectBoolean(response.advisory);
  expectBoolean(response.humanReviewRequired);
  expectString(response.nonEntailmentNotice);
  expectString(response.packetRef);
  expectEnum(response.mode, CLAIM_MODES);
  expectEnum(response.generationStatus, GENERATION_STATUSES);

  const summary = expectObject(response.packetSummary);
  expectNumber(summary.totalItems);
  expectNumber(summary.omissionCount);
  expectBoolean(summary.truncated);
  if (!Array.isArray(summary.omissions)) malformed();
  summary.omissions.forEach((omission) => {
    const entry = expectObject(omission);
    expectString(entry.sourceFamily);
    expectEnum(entry.status, SOURCE_STATUSES);
    expectString(entry.reason);
  });

  if (!Array.isArray(response.candidates)) malformed();
  response.candidates.forEach(validateCandidate);
  if (!Array.isArray(response.citedEvidence)) malformed();
  response.citedEvidence.forEach(validateCitedEvidence);

  const counts = expectObject(response.summary);
  expectNumber(counts.claimsParsed);
  expectNumber(counts.claimsValid);
  expectNumber(counts.claimsInvalid);
  const rejected = expectObject(counts.rejectedByFailureClass);
  Object.values(rejected).forEach(expectNumber);

  return response;
}

export function createClaimsApi(client) {
  return {
    // Async so pre-flight BAD_REQUEST failures surface as rejections (never
    // synchronous throws past callers' .catch handlers).
    generateCandidateClaims: async (request) => {
      const wire = validateClaimsRequest(request);
      const body = await client.request(CLAIMS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(wire),
      });
      return expectCandidateClaimResponse(body);
    },
  };
}

export function generateCandidateClaims(token, request, options = {}) {
  const client = createApiClient({
    getToken: () => token,
    fetchImpl: options.fetchImpl,
  });
  return createClaimsApi(client).generateCandidateClaims(request);
}
