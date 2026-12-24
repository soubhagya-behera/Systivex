import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  amendProposal,
  approveProposal,
  assessProposal,
  createProposal,
  createProposalsApi,
  rejectProposal,
  submitProposal,
  withdrawProposal
} from '../api/proposals.js';
import { createApiClient } from '../api/client.js';
import { ApiError, ErrorKind } from '../api/errors.js';
import { ProposalGovernance } from '../views/ProposalGovernance.jsx';

const KEY = '11111111-1111-1111-1111-111111111111';

const ENTITIES = [
  { id: 'e1', type: 'SERVICE', name: 'payments-api', externalRef: 'repo/payments' },
  { id: 'e2', type: 'DATABASE', name: 'payments-db', externalRef: 'db/payments' }
];

function proposal(status, overrides = {}) {
  return {
    proposalKey: KEY,
    revisionNumber: 2,
    status,
    title: 'Change payment routing',
    description: 'Route checkout traffic through the new payment service.',
    operations: [{ type: 'REMOVE_ENTITY', entity: 'e2' }],
    operationsHash: 'sha256:operations',
    assessment: status === 'DRAFT' ? null : { decision: 'ALLOW' },
    assessmentHash: status === 'DRAFT' ? null : 'sha256:assessment',
    policyDecision: status === 'DRAFT' ? null : 'ALLOW',
    policyVersion: 'policy-v1',
    riskTaxonomy: 'risk-v1',
    twinFingerprint: 'sha256:twin',
    snapshotObservedAt: '2026-10-01T09:55:00Z',
    proposerIssuer: 'https://issuer.example',
    proposerSubject: 'user-1',
    approverIssuer: null,
    approverSubject: null,
    reason: null,
    expiresAt: '2026-10-08T09:55:00Z',
    createdAt: '2026-10-01T09:00:00Z',
    updatedAt: '2026-10-01T10:00:00Z',
    ...overrides
  };
}

const okJson = (body) => ({ ok: true, status: 200, json: async () => body });

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

function expectStoragesEmpty() {
  expect(window.localStorage.length).toBe(0);
  expect(window.sessionStorage.length).toBe(0);
}

describe('proposal mutation API functions (token-first)', () => {
  it('createProposal POSTs validated payload and returns validated proposal', async () => {
    let seen;
    const fetchImpl = vi.fn(async (url, options) => {
      seen = { url, options };
      return { ok: true, status: 201, json: async () => proposal('DRAFT') };
    });

    const result = await createProposal(
      'tok-1',
      {
        title: 'Change payment routing',
        description: 'Route checkout.',
        operations: [{ type: 'REMOVE_ENTITY', entity: ' e2 ' }]
      },
      { fetchImpl }
    );

    expect(result.status).toBe('DRAFT');
    expect(seen.url).toBe('/api/v1/twin/proposals');
    expect(seen.options.method).toBe('POST');
    expect(seen.options.headers.Authorization).toBe('Bearer tok-1');
    expect(JSON.parse(seen.options.body)).toEqual({
      title: 'Change payment routing',
      description: 'Route checkout.',
      operations: [{ type: 'REMOVE_ENTITY', entity: 'e2' }]
    });
  });

  it('amendProposal PATCHes encoded key', async () => {
    let seen;
    const fetchImpl = vi.fn(async (url, options) => {
      seen = { url, options };
      return okJson(proposal('DRAFT', { revisionNumber: 3 }));
    });
    await amendProposal(
      'tok',
      'key/withslash',
      { title: 'T', operations: [{ type: 'REMOVE_ENTITY', entity: 'e2' }] },
      { fetchImpl }
    );
    expect(seen.url).toBe('/api/v1/twin/proposals/key%2Fwithslash');
    expect(seen.options.method).toBe('PATCH');
  });

  it('assessProposal POSTs with no body', async () => {
    let seen;
    const fetchImpl = vi.fn(async (url, options) => {
      seen = { url, options };
      return okJson(proposal('ASSESSED'));
    });
    await assessProposal('tok', KEY, { fetchImpl });
    expect(seen.url).toBe(`/api/v1/twin/proposals/${KEY}/assess`);
    expect(seen.options.method).toBe('POST');
    expect(seen.options.body).toBeUndefined();
  });

  it('submitProposal sends the exact hash binding', async () => {
    let seen;
    const fetchImpl = vi.fn(async (url, options) => {
      seen = { url, options };
      return okJson(proposal('AWAITING_APPROVAL'));
    });
    await submitProposal(
      'tok',
      KEY,
      { revisionNumber: 2, operationsHash: 'sha256:operations', assessmentHash: 'sha256:assessment' },
      { fetchImpl }
    );
    expect(seen.url).toBe(`/api/v1/twin/proposals/${KEY}/submit`);
    expect(JSON.parse(seen.options.body)).toEqual({
      revisionNumber: 2,
      operationsHash: 'sha256:operations',
      assessmentHash: 'sha256:assessment'
    });
  });

  it('withdrawProposal trims reason and omits blank reason', async () => {
    const bodies = [];
    const fetchImpl = vi.fn(async (url, options) => {
      bodies.push(JSON.parse(options.body));
      return okJson(proposal('WITHDRAWN'));
    });
    await withdrawProposal('tok', KEY, { reason: '  changed my mind  ' }, { fetchImpl });
    await withdrawProposal('tok', KEY, { reason: '   ' }, { fetchImpl });
    expect(bodies).toEqual([{ reason: 'changed my mind' }, {}]);
  });

  it('approve/reject require a non-blank reason and do not fetch when invalid', async () => {
    const fetchImpl = vi.fn(async () => okJson(proposal('APPROVED')));
    await expect(approveProposal('tok', KEY, { reason: '  ' }, { fetchImpl })).rejects.toMatchObject({
      kind: ErrorKind.BAD_REQUEST
    });
    await expect(rejectProposal('tok', KEY, {}, { fetchImpl })).rejects.toMatchObject({
      kind: ErrorKind.BAD_REQUEST
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('approveProposal sends reason to the approve path', async () => {
    let seen;
    const fetchImpl = vi.fn(async (url, options) => {
      seen = { url, options };
      return okJson(proposal('APPROVED'));
    });
    await approveProposal('tok', KEY, { reason: 'ship it' }, { fetchImpl });
    expect(seen.url).toBe(`/api/v1/twin/proposals/${KEY}/approve`);
    expect(JSON.parse(seen.options.body)).toEqual({ reason: 'ship it' });
  });

  it('validates inputs defensively before fetching', async () => {
    const fetchImpl = vi.fn(async () => okJson(proposal('DRAFT')));
    await expect(
      createProposal('tok', { title: '', operations: [{ type: 'REMOVE_ENTITY', entity: 'e2' }] }, { fetchImpl })
    ).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    await expect(
      createProposal('tok', { title: 'T', operations: [] }, { fetchImpl })
    ).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    await expect(
      createProposal('tok', { title: 'T', operations: [{ type: 'REMOVE_ENTITY' }] }, { fetchImpl })
    ).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    await expect(
      submitProposal('tok', KEY, { revisionNumber: 2, operationsHash: '', assessmentHash: 'x' }, { fetchImpl })
    ).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    await expect(assessProposal('tok', '', { fetchImpl })).rejects.toMatchObject({
      kind: ErrorKind.BAD_REQUEST
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects malformed mutation responses', async () => {
    const fetchImpl = vi.fn(async () => okJson({ nope: true }));
    await expect(assessProposal('tok', KEY, { fetchImpl })).rejects.toMatchObject({
      kind: ErrorKind.UNEXPECTED
    });
  });

  it('bound createProposalsApi methods delegate with validation', async () => {
    const fetchImpl = vi.fn(async () => okJson(proposal('ASSESSED')));
    const client = createApiClient({ getToken: () => 'tok-bound', fetchImpl });
    const api = createProposalsApi(client);
    const result = await api.assessProposal(KEY);
    expect(result.status).toBe('ASSESSED');
    expect(fetchImpl).toHaveBeenCalledWith(
      `/api/v1/twin/proposals/${KEY}/assess`,
      expect.objectContaining({ method: 'POST' })
    );
  });
});

function createLifecycleApi(initialStatus = 'DRAFT') {
  let current = proposal(initialStatus);
  const api = {
    listProposals: vi.fn(async () => ({
      items: [current],
      page: 0,
      size: 20,
      total: 1
    })),
    getLatestProposal: vi.fn(async () => current),
    listProposalRevisions: vi.fn(async () => [current]),
    getProposalRevision: vi.fn(async () => current),
    listProposalAudit: vi.fn(async () => []),
    createProposal: vi.fn(async (payload) => {
      current = proposal('DRAFT', {
        proposalKey: '99999999-9999-9999-9999-999999999999',
        title: payload.title,
        operations: payload.operations
      });
      return current;
    }),
    amendProposal: vi.fn(async (key, payload) => {
      current = proposal('DRAFT', {
        revisionNumber: current.revisionNumber + 1,
        title: payload.title,
        operations: payload.operations,
        assessment: null,
        assessmentHash: null
      });
      return current;
    }),
    assessProposal: vi.fn(async () => {
      current = proposal('ASSESSED', { revisionNumber: current.revisionNumber });
      return current;
    }),
    submitProposal: vi.fn(async (key, binding) => {
      current = proposal('AWAITING_APPROVAL', { revisionNumber: binding.revisionNumber });
      return current;
    }),
    withdrawProposal: vi.fn(async () => {
      current = proposal('WITHDRAWN', { revisionNumber: current.revisionNumber });
      return current;
    }),
    approveProposal: vi.fn(async () => {
      current = proposal('APPROVED', { revisionNumber: current.revisionNumber });
      return current;
    }),
    rejectProposal: vi.fn(async () => {
      current = proposal('REJECTED', { revisionNumber: current.revisionNumber });
      return current;
    })
  };
  return api;
}

function renderGovernance(api) {
  render(<ProposalGovernance proposalApi={api} entities={ENTITIES} relationships={[]} />);
  return api;
}

async function selectCurrent(user) {
  await user.click(
    await screen.findByRole('button', { name: /Change payment routing|My new change/i })
  );
  return screen.findByRole('heading', { name: 'Latest revision' });
}

describe('ProposalGovernance lifecycle UI status gating', () => {
  const cases = [
    { status: 'DRAFT', present: ['Assess', 'Amend', 'Withdraw'], absent: ['Submit for Approval', 'Approve', 'Reject'] },
    { status: 'ASSESSED', present: ['Submit for Approval', 'Amend'], absent: ['Assess', 'Withdraw', 'Approve', 'Reject'] },
    { status: 'AWAITING_APPROVAL', present: ['Approve', 'Reject', 'Amend'], absent: ['Assess', 'Withdraw', 'Submit for Approval'] }
  ];

  for (const { status, present, absent } of cases) {
    it(`shows exactly the ${status} actions`, async () => {
      const user = userEvent.setup();
      renderGovernance(createLifecycleApi(status));
      await selectCurrent(user);
      for (const label of present) {
        expect(screen.getByRole('button', { name: new RegExp(`^${label}$`, 'i') })).toBeInTheDocument();
      }
      for (const label of absent) {
        expect(screen.queryByRole('button', { name: new RegExp(`^${label}$`, 'i') })).toBeNull();
      }
      expectStoragesEmpty();
    });
  }

  for (const status of ['APPROVED', 'REJECTED', 'WITHDRAWN', 'EXPIRED']) {
    it(`shows no mutation controls for terminal ${status}`, async () => {
      const user = userEvent.setup();
      renderGovernance(createLifecycleApi(status));
      await selectCurrent(user);
      for (const label of ['Assess', 'Amend', 'Withdraw', 'Submit for Approval', 'Approve', 'Reject']) {
        expect(screen.queryByRole('button', { name: new RegExp(`^${label}$`, 'i') })).toBeNull();
      }
      expect(screen.getByText(new RegExp(`Terminal status \\(${status}\\)`, 'i'))).toBeInTheDocument();
    });
  }
});

describe('ProposalGovernance lifecycle flows', () => {
  it('creates a proposal and auto-selects it', async () => {
    const user = userEvent.setup();
    const api = renderGovernance(createLifecycleApi('DRAFT'));

    await user.click(await screen.findByRole('button', { name: /new proposal/i }));
    await user.type(screen.getByLabelText(/^Title$/i), 'My new change');
    await user.click(screen.getByRole('button', { name: /add operation/i }));
    await user.selectOptions(
      screen.getByLabelText(/entity to remove for operation 1/i),
      'e2'
    );
    await user.click(screen.getByRole('button', { name: /create proposal/i }));

    await waitFor(() => expect(api.createProposal).toHaveBeenCalledTimes(1));
    expect(api.createProposal).toHaveBeenCalledWith({
      title: 'My new change',
      description: null,
      operations: [{ type: 'REMOVE_ENTITY', entity: 'e2' }]
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /create proposal/i })).toBeNull();
    });
    expect(api.getLatestProposal).toHaveBeenCalledWith('99999999-9999-9999-9999-999999999999');
    expectStoragesEmpty();
  });

  it('assess -> submit sends exact hash binding -> approve with reason', async () => {
    const user = userEvent.setup();
    const api = renderGovernance(createLifecycleApi('DRAFT'));
    await selectCurrent(user);

    await user.click(screen.getByRole('button', { name: /^assess$/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /submit for approval/i })).toBeInTheDocument()
    );
    expect(api.assessProposal).toHaveBeenCalledWith(KEY);

    await user.click(screen.getByRole('button', { name: /submit for approval/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^approve$/i })).toBeInTheDocument()
    );
    expect(api.submitProposal).toHaveBeenCalledWith(KEY, {
      revisionNumber: 2,
      operationsHash: 'sha256:operations',
      assessmentHash: 'sha256:assessment'
    });

    await user.click(screen.getByRole('button', { name: /^approve$/i }));
    const confirm = await screen.findByRole('button', { name: /confirm approve/i });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText(/approval reason/i), 'Reviewed and safe to proceed');
    await user.click(confirm);

    await waitFor(() => expect(api.approveProposal).toHaveBeenCalledWith(KEY, { reason: 'Reviewed and safe to proceed' }));
    expect(await screen.findByText(/terminal status \(APPROVED\)/i)).toBeInTheDocument();
    expect(screen.getAllByText(/executes nothing/i).length).toBeGreaterThan(0);
    expectStoragesEmpty();
  });

  it('reject requires a reason and refreshes to terminal', async () => {
    const user = userEvent.setup();
    const api = renderGovernance(createLifecycleApi('AWAITING_APPROVAL'));
    await selectCurrent(user);

    await user.click(screen.getByRole('button', { name: /^reject$/i }));
    await user.type(screen.getByLabelText(/rejection reason/i), 'Too risky');
    await user.click(screen.getByRole('button', { name: /confirm reject/i }));

    await waitFor(() => expect(api.rejectProposal).toHaveBeenCalledWith(KEY, { reason: 'Too risky' }));
    expect(await screen.findByText(/terminal status \(REJECTED\)/i)).toBeInTheDocument();
    expectStoragesEmpty();
  });

  it('withdraw with optional reason reaches terminal WITHDRAWN', async () => {
    const user = userEvent.setup();
    const api = renderGovernance(createLifecycleApi('DRAFT'));
    await selectCurrent(user);

    await user.click(screen.getByRole('button', { name: /^withdraw$/i }));
    await user.type(screen.getByLabelText(/withdrawal reason/i), 'No longer needed');
    await user.click(screen.getByRole('button', { name: /confirm withdraw/i }));

    await waitFor(() =>
      expect(api.withdrawProposal).toHaveBeenCalledWith(KEY, { reason: 'No longer needed' })
    );
    expect(await screen.findByText(/terminal status \(WITHDRAWN\)/i)).toBeInTheDocument();
    expectStoragesEmpty();
  });

  it('amend prefills the form and creates a new revision', async () => {
    const user = userEvent.setup();
    const api = renderGovernance(createLifecycleApi('DRAFT'));
    await selectCurrent(user);

    await user.click(screen.getByRole('button', { name: /^amend$/i }));
    const titleInput = await screen.findByLabelText(/^Title$/i);
    expect(titleInput).toHaveValue('Change payment routing');
    await user.clear(titleInput);
    await user.type(titleInput, 'Amended routing');
    await user.click(screen.getByRole('button', { name: /amend proposal/i }));

    await waitFor(() =>
      expect(api.amendProposal).toHaveBeenCalledWith(
        KEY,
        expect.objectContaining({ title: 'Amended routing' })
      )
    );
    expectStoragesEmpty();
  });

  it('amend prefill preserves a stored ref missing from loaded entities', async () => {
    const user = userEvent.setup();
    const api = renderGovernance(createLifecycleApi('DRAFT'));
    api.getLatestProposal.mockResolvedValue(
      proposal('DRAFT', { operations: [{ type: 'REMOVE_ENTITY', entity: 'ghost-ref-1' }] })
    );
    await selectCurrent(user);

    await user.click(screen.getByRole('button', { name: /^amend$/i }));
    await screen.findByLabelText(/^Title$/i);
    await user.click(screen.getByRole('button', { name: /amend proposal/i }));

    await waitFor(() =>
      expect(api.amendProposal).toHaveBeenCalledWith(
        KEY,
        expect.objectContaining({
          operations: [{ type: 'REMOVE_ENTITY', entity: 'ghost-ref-1' }]
        })
      )
    );
  });

  it('403 on approve shows TWIN_APPROVER / Separation of Duties guidance without echoing bodies', async () => {
    const user = userEvent.setup();
    const api = renderGovernance(createLifecycleApi('AWAITING_APPROVAL'));
    api.approveProposal.mockRejectedValueOnce(new ApiError(ErrorKind.FORBIDDEN));
    await selectCurrent(user);

    await user.click(screen.getByRole('button', { name: /^approve$/i }));
    await user.type(screen.getByLabelText(/approval reason/i), 'Please');
    await user.click(screen.getByRole('button', { name: /confirm approve/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/TWIN_APPROVER/i);
    expect(alert).toHaveTextContent(/Separation of Duties/i);
    expectStoragesEmpty();
  });

  it('409 on assess shows conflict/refetch guidance', async () => {
    const user = userEvent.setup();
    const api = renderGovernance(createLifecycleApi('DRAFT'));
    api.assessProposal.mockRejectedValueOnce(new ApiError(ErrorKind.CONFLICT));
    await selectCurrent(user);

    await user.click(screen.getByRole('button', { name: /^assess$/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/conflicts with the current state/i);
    expect(alert).toHaveTextContent(/refetch/i);
    expectStoragesEmpty();
  });
});
