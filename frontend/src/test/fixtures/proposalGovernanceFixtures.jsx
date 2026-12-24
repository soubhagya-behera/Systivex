import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { ProposalGovernance } from '../../views/ProposalGovernance.jsx';

export const KEY = '11111111-1111-1111-1111-111111111111';
export const KEY_TWO = '33333333-3333-3333-3333-333333333333';
export const KEY_THREE = '44444444-4444-4444-4444-444444444444';
export const EVENT_ID = '22222222-2222-2222-2222-222222222222';

export const PROPOSAL = {
  proposalKey: KEY,
  revisionNumber: 2,
  status: 'AWAITING_APPROVAL',
  title: 'Change payment routing',
  description: 'Route checkout traffic through the new payment service.',
  operations: [{ action: 'UPDATE', target: 'payments-api', note: '<b>skip</b>' }],
  operationsHash: 'sha256:operations',
  assessment: { decision: 'ALLOW', rationale: 'No blocked dependency.' },
  assessmentHash: 'sha256:assessment',
  policyDecision: 'ALLOW',
  policyVersion: '2026-01',
  riskTaxonomy: '2026-01',
  twinFingerprint: 'sha256:twin',
  snapshotObservedAt: '2026-10-01T09:55:00Z',
  proposerIssuer: 'https://issuer.example',
  proposerSubject: 'user-1',
  approverIssuer: null,
  approverSubject: null,
  reason: null,
  expiresAt: null,
  createdAt: '2026-10-01T09:00:00Z',
  updatedAt: '2026-10-01T10:00:00Z',
};

export const PAGE = {
  items: [PROPOSAL],
  page: 0,
  size: 20,
  total: 1,
};

export const REVISION_ONE = {
  ...PROPOSAL,
  revisionNumber: 1,
  status: 'DRAFT',
  title: 'Initial payment routing',
  description: 'Initial draft.',
  assessment: null,
  assessmentHash: null,
  policyDecision: null,
  policyVersion: null,
  riskTaxonomy: null,
  twinFingerprint: null,
  snapshotObservedAt: null,
  approverIssuer: null,
  approverSubject: null,
  reason: null,
  createdAt: '2026-10-01T08:00:00Z',
  updatedAt: '2026-10-01T08:30:00Z',
};

export const AUDIT_ONE = {
  id: EVENT_ID,
  seq: 1,
  occurredAt: '2026-10-01T09:01:00Z',
  actorIssuer: 'https://issuer.example',
  actorSubject: 'user-1',
  action: 'CREATED',
  outcome: 'SUCCESS',
  proposalKey: KEY,
  revisionNumber: 1,
  operationsHash: 'sha256:operations',
  assessmentHash: null,
  reason: null,
  correlationId: 'correlation-1',
  prevHash: 'sha256:previous',
  eventHash: 'sha256:event',
};

export const AUDIT_TWO = {
  ...AUDIT_ONE,
  id: '55555555-5555-5555-5555-555555555555',
  seq: 2,
  action: 'FUTURE_ACTION',
  outcome: 'FUTURE_OUTCOME',
  assessmentHash: 'sha256:assessment',
  reason: 'Forward-compatible audit reason.',
};

export function createApi(overrides = {}) {
  return {
    listProposals: vi.fn().mockResolvedValue(PAGE),
    getLatestProposal: vi.fn().mockResolvedValue(PROPOSAL),
    listProposalRevisions: vi.fn().mockResolvedValue([REVISION_ONE, PROPOSAL]),
    getProposalRevision: vi.fn().mockResolvedValue(REVISION_ONE),
    listProposalAudit: vi.fn().mockResolvedValue([AUDIT_ONE, AUDIT_TWO]),
    ...overrides,
  };
}

export function renderView(api = createApi()) {
  render(<ProposalGovernance proposalApi={api} />);
  return api;
}

export async function selectProposal(user) {
  await user.click(
    await screen.findByRole('button', { name: /Change payment routing/i }),
  );
  return screen.findByRole('heading', { name: 'Latest revision' });
}
