import { describe, expect, it, vi } from 'vitest';
import {
  CLAIMS,
  createClaimsApi,
  expectCandidateClaimResponse,
  generateCandidateClaims,
  validateClaimsRequest,
} from '../api/claims.js';
import { ApiError, ErrorKind } from '../api/errors.js';

const ROOT = '11111111-1111-1111-1111-111111111111';

function validResponse() {
  return {
    advisory: true,
    humanReviewRequired: true,
    nonEntailmentNotice: 'Candidates are untrusted; validation is not entailment.',
    packetRef: 'P1',
    mode: 'BASELINE',
    generationStatus: 'SUCCEEDED',
    packetSummary: {
      totalItems: 2,
      omissionCount: 1,
      truncated: false,
      omissions: [{ sourceFamily: 'change.simulation', status: 'OMITTED', reason: 'n/a' }],
    },
    candidates: [
      {
        statement: 'Orders depends on payments in this packet.',
        category: 'OBSERVED_FACT',
        evidenceReferences: ['E1'],
        qualification: 'CURRENT',
        limitations: ['lim-1'],
      },
    ],
    citedEvidence: [
      {
        ref: 'E1',
        category: 'OBSERVED_FACT',
        sourceFamily: 'twin.entity',
        scope: 'orders',
        sourceVersion: 'v1',
        timestamps: [{ name: 'observedAt', value: '2026-12-25T00:00:00Z' }],
        qualification: 'CURRENT',
        status: 'AVAILABLE',
        limitations: [],
        includedCount: 1,
        omittedCount: 0,
        content: { name: 'Orders' },
      },
    ],
    summary: {
      claimsParsed: 2,
      claimsValid: 1,
      claimsInvalid: 1,
      rejectedByFailureClass: { WORDING: 1 },
    },
  };
}

describe('validateClaimsRequest pre-flight', () => {
  it('accepts a minimal BASELINE request and defaults maxDepth to 6', () => {
    expect(validateClaimsRequest({ mode: 'BASELINE', rootEntityIds: [ROOT] })).toEqual({
      mode: 'BASELINE',
      rootEntityIds: [ROOT],
      maxDepth: 6,
      includeAuditEvidence: false,
    });
  });

  it('rejects missing/invalid mode', () => {
    expect(() => validateClaimsRequest({ rootEntityIds: [ROOT] }))
      .toThrowError(ApiError);
    expect(() => validateClaimsRequest({ mode: 'WHATEVER', rootEntityIds: [ROOT] }))
      .toThrowError(ApiError);
  });

  it('rejects empty, oversized, blank, and duplicate roots', () => {
    const bad = [
      [],
      Array.from({ length: 11 }, (_, i) => `e${i}`),
      ['  '],
      [ROOT, ROOT],
      'not-an-array',
    ];
    for (const rootEntityIds of bad) {
      expect(() => validateClaimsRequest({ mode: 'BASELINE', rootEntityIds }))
        .toThrowError(ApiError);
    }
  });

  it('rejects depth outside 1-10 integers', () => {
    for (const maxDepth of [0, 11, 2.5, '6']) {
      expect(() => validateClaimsRequest({ mode: 'BASELINE', rootEntityIds: [ROOT], maxDepth }))
        .toThrowError(ApiError);
    }
  });

  it('rejects unknown includeTypes and de-duplicates valid ones', () => {
    expect(() => validateClaimsRequest({
      mode: 'BASELINE', rootEntityIds: [ROOT], includeTypes: ['NOPE'],
    })).toThrowError(ApiError);
    expect(validateClaimsRequest({
      mode: 'BASELINE', rootEntityIds: [ROOT], includeTypes: ['SERVICE', 'SERVICE', 'API'],
    }).includeTypes).toEqual(['SERVICE', 'API']);
  });

  it('forbids operations in BASELINE and requires them in SIMULATION/POLICY', () => {
    const op = { type: 'REMOVE_ENTITY', entity: 'e2' };
    expect(() => validateClaimsRequest({
      mode: 'BASELINE', rootEntityIds: [ROOT], operations: [op],
    })).toThrowError(ApiError);
    expect(() => validateClaimsRequest({
      mode: 'SIMULATION', rootEntityIds: [ROOT], operations: [],
    })).toThrowError(ApiError);
    expect(() => validateClaimsRequest({
      mode: 'POLICY_EVALUATION', rootEntityIds: [ROOT],
    })).toThrowError(ApiError);
    expect(validateClaimsRequest({
      mode: 'SIMULATION', rootEntityIds: [ROOT],
      operations: [{ type: 'REMOVE_ENTITY', entity: '  e2  ' }],
    }).operations).toEqual([{ type: 'REMOVE_ENTITY', entity: 'e2' }]);
  });

  it('rejects malformed relationship operations', () => {
    expect(() => validateClaimsRequest({
      mode: 'SIMULATION', rootEntityIds: [ROOT],
      operations: [{ type: 'ADD_RELATIONSHIP', source: 'e1', target: '', relationshipType: 'CALLS' }],
    })).toThrowError(ApiError);
    expect(() => validateClaimsRequest({
      mode: 'SIMULATION', rootEntityIds: [ROOT],
      operations: [{ type: 'ADD_RELATIONSHIP', source: 'e1', target: 'e2', relationshipType: 'NOPE' }],
    })).toThrowError(ApiError);
  });

  it('handles proposal context rules', () => {
    expect(() => validateClaimsRequest({
      mode: 'BASELINE', rootEntityIds: [ROOT], revisionNumber: 1,
    })).toThrowError(ApiError);
    expect(() => validateClaimsRequest({
      mode: 'BASELINE', rootEntityIds: [ROOT], includeAuditEvidence: true,
    })).toThrowError(ApiError);
    expect(() => validateClaimsRequest({
      mode: 'BASELINE', rootEntityIds: [ROOT], proposalKey: 'not-a-uuid',
    })).toThrowError(ApiError);
    const wire = validateClaimsRequest({
      mode: 'BASELINE', rootEntityIds: [ROOT],
      proposalKey: `  ${ROOT}  `, revisionNumber: 2, includeAuditEvidence: true,
    });
    expect(wire.proposalKey).toBe(ROOT);
    expect(wire.revisionNumber).toBe(2);
    expect(wire.includeAuditEvidence).toBe(true);
  });

  it('omits a blank proposalKey', () => {
    const wire = validateClaimsRequest({
      mode: 'BASELINE', rootEntityIds: [ROOT], proposalKey: '   ',
    });
    expect(wire).not.toHaveProperty('proposalKey');
  });
});

describe('claims API transport', () => {
  it('posts the exact wire payload through the bound client', async () => {
    const client = { request: vi.fn().mockResolvedValue(validResponse()) };
    const api = createClaimsApi(client);

    const result = await api.generateCandidateClaims({
      mode: 'SIMULATION',
      rootEntityIds: [ROOT],
      operations: [{ type: 'REMOVE_ENTITY', entity: 'e2' }],
    });

    expect(client.request).toHaveBeenCalledTimes(1);
    const [path, options] = client.request.mock.calls[0];
    expect(path).toBe(CLAIMS);
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({
      mode: 'SIMULATION',
      rootEntityIds: [ROOT],
      maxDepth: 6,
      operations: [{ type: 'REMOVE_ENTITY', entity: 'e2' }],
      includeAuditEvidence: false,
    });
    expect(result.generationStatus).toBe('SUCCEEDED');
  });

  it('does not call the client when pre-flight validation fails', async () => {
    const client = { request: vi.fn() };
    const api = createClaimsApi(client);
    await expect(api.generateCandidateClaims({ mode: 'BASELINE', rootEntityIds: [] }))
      .rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    expect(client.request).not.toHaveBeenCalled();
  });

  it('standalone generateCandidateClaims sends the bearer token and validates', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => validResponse(),
    });
    const result = await generateCandidateClaims(
      'test-token',
      { mode: 'BASELINE', rootEntityIds: [ROOT] },
      { fetchImpl },
    );
    expect(result.candidates).toHaveLength(1);
    const [, options] = fetchImpl.mock.calls[0];
    expect(options.headers.Authorization).toBe('Bearer test-token');
  });

  it('standalone call without a token fails before fetch', async () => {
    const fetchImpl = vi.fn();
    await expect(generateCandidateClaims(
      '',
      { mode: 'BASELINE', rootEntityIds: [ROOT] },
      { fetchImpl },
    )).rejects.toMatchObject({ kind: ErrorKind.NO_TOKEN });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('expectCandidateClaimResponse strict validation', () => {
  it('accepts the exact PR 5A DTO shape', () => {
    const response = validResponse();
    expect(expectCandidateClaimResponse(response)).toBe(response);
  });

  it('rejects malformed shapes with UNEXPECTED', () => {
    const cases = [];
    const add = (label, mutate) => {
      const response = validResponse();
      mutate(response);
      cases.push([label, response]);
    };
    add('missing advisory', (r) => { delete r.advisory; });
    add('bad mode', (r) => { r.mode = 'NOPE'; });
    add('bad generationStatus', (r) => { r.generationStatus = 'DONE'; });
    add('candidates not array', (r) => { r.candidates = {}; });
    add('candidate missing statement', (r) => { delete r.candidates[0].statement; });
    add('references not array', (r) => { r.candidates[0].evidenceReferences = 'E1'; });
    add('bad timestamp value', (r) => {
      r.citedEvidence[0].timestamps = [{ name: 'observedAt', value: 42 }];
    });
    add('bad cited status', (r) => { r.citedEvidence[0].status = 'READY'; });
    add('bad rejected count', (r) => { r.summary.rejectedByFailureClass = { WORDING: 'one' }; });
    add('bad omission reason', (r) => { r.packetSummary.omissions[0].reason = null; });
    cases.push(['null body', null]);
    cases.push(['array body', []]);

    for (const [label, candidate] of cases) {
      let thrown = null;
      try {
        expectCandidateClaimResponse(candidate);
      } catch (error) {
        thrown = error;
      }
      expect(thrown, label).toMatchObject({ kind: ErrorKind.UNEXPECTED });
    }
  });
});
