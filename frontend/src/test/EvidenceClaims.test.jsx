import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, ErrorKind } from '../api/errors.js';
import { EvidenceClaims } from '../views/EvidenceClaims.jsx';
import { TwinConsole } from '../components/TwinConsole.jsx';

const ENTITIES = [
  { id: 'e1', name: 'Orders', type: 'SERVICE', externalRef: 'svc/orders' },
  { id: 'e2', name: 'Payments', type: 'SERVICE', externalRef: 'svc/payments' },
];

const RESPONSE = {
  advisory: true,
  humanReviewRequired: true,
  nonEntailmentNotice: 'Machine validation does not establish truth or approval.',
  packetRef: 'P1',
  mode: 'BASELINE',
  generationStatus: 'SUCCEEDED',
  packetSummary: {
    totalItems: 3,
    omissionCount: 1,
    truncated: false,
    omissions: [{ sourceFamily: 'change.simulation', status: 'OMITTED', reason: 'Not applicable.' }],
  },
  candidates: [
    {
      statement: 'Orders depends on Payments in this packet.',
      category: 'OBSERVED_FACT',
      evidenceReferences: ['E1'],
      qualification: 'CURRENT',
      limitations: ['Observed at packet assembly.'],
    },
  ],
  citedEvidence: [
    {
      ref: 'E1',
      category: 'OBSERVED_FACT',
      sourceFamily: 'twin.relationship',
      scope: 'svc/orders',
      sourceVersion: 'v1',
      timestamps: [{ name: 'observedAt', value: '2026-12-25T00:00:00Z' }],
      qualification: 'CURRENT',
      status: 'AVAILABLE',
      limitations: [],
      includedCount: 1,
      omittedCount: 0,
      content: { relationship: 'DEPENDS_ON', from: 'svc/orders', to: 'svc/payments' },
    },
  ],
  summary: {
    claimsParsed: 3,
    claimsValid: 1,
    claimsInvalid: 2,
    rejectedByFailureClass: { WORDING: 1, QUALIFICATION: 1 },
  },
};

function renderView(claimsApi) {
  return render(
    <EvidenceClaims
      entities={ENTITIES}
      relationships={[]}
      token="test-token"
      claimsApi={claimsApi}
    />,
  );
}

async function selectOrdersRoot(user) {
  await user.click(screen.getByLabelText(/Orders/));
}

function generateButton() {
  return screen.getByRole('button', { name: /Generate Advisory Claims/i });
}

describe('EvidenceClaims live view', () => {
  it('sends no request on mount and renders the idle state', async () => {
    const claimsApi = { generateCandidateClaims: vi.fn() };
    renderView(claimsApi);

    expect(screen.getByText('No claims generated yet')).toBeInTheDocument();
    expect(generateButton()).toBeDisabled();
    expect(claimsApi.generateCandidateClaims).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('generates only on explicit click and renders the full result', async () => {
    const user = userEvent.setup();
    const claimsApi = {
      generateCandidateClaims: vi.fn().mockResolvedValue(RESPONSE),
    };
    renderView(claimsApi);

    await selectOrdersRoot(user);
    expect(generateButton()).toBeEnabled();
    expect(claimsApi.generateCandidateClaims).not.toHaveBeenCalled();

    await user.click(generateButton());

    expect(claimsApi.generateCandidateClaims).toHaveBeenCalledTimes(1);
    const request = claimsApi.generateCandidateClaims.mock.calls[0][0];
    expect(request.mode).toBe('BASELINE');
    expect(request.rootEntityIds).toEqual(['e1']);
    expect(request.maxDepth).toBe(6);

    expect(await screen.findByText('Machine validation does not establish truth or approval.'))
      .toBeInTheDocument();
    expect(screen.getByText('Advisory Only')).toBeInTheDocument();
    expect(screen.getByText(/Human Review Required/)).toBeInTheDocument();
    expect(screen.getByText('Orders depends on Payments in this packet.')).toBeInTheDocument();
    expect(screen.getAllByText('OBSERVED_FACT').length).toBeGreaterThan(0);
    expect(screen.getByText('Observed at packet assembly.')).toBeInTheDocument();
    expect(screen.getByText('WORDING')).toBeInTheDocument();
    expect(screen.getByText('QUALIFICATION')).toBeInTheDocument();
    expect(screen.getByText(/DEPENDS_ON/)).toBeInTheDocument();
    expect(screen.getByText(/change\.simulation/)).toBeInTheDocument();
    expect(screen.getByText(/rejected candidate statements are intentionally withheld/i))
      .toBeInTheDocument();

    const buttons = screen.getAllByRole('button').map((b) => b.textContent);
    expect(buttons.some((text) => /accept|approve|apply|execute/i.test(text))).toBe(false);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('hides the operations editor in BASELINE and requires operations in SIMULATION', async () => {
    const user = userEvent.setup();
    const claimsApi = {
      generateCandidateClaims: vi.fn().mockResolvedValue({ ...RESPONSE, mode: 'SIMULATION' }),
    };
    renderView(claimsApi);

    expect(screen.queryByRole('button', { name: /Add REMOVE_ENTITY/i })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/Analysis mode/i), 'SIMULATION');
    expect(screen.getByRole('button', { name: /Add REMOVE_ENTITY/i })).toBeInTheDocument();

    await selectOrdersRoot(user);
    expect(generateButton()).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Add REMOVE_ENTITY/i }));
    await user.type(
      screen.getByLabelText(/Entity to remove for operation 1/i),
      'e2',
    );
    expect(generateButton()).toBeEnabled();

    await user.click(generateButton());
    await waitFor(() => expect(claimsApi.generateCandidateClaims).toHaveBeenCalledTimes(1));
    const request = claimsApi.generateCandidateClaims.mock.calls[0][0];
    expect(request.mode).toBe('SIMULATION');
    expect(request.operations).toEqual([{ type: 'REMOVE_ENTITY', entity: 'e2' }]);
  });

  it.each([
    [403, ErrorKind.FORBIDDEN, /TWIN_ANALYZE/],
    [422, ErrorKind.UNPROCESSABLE, /prompt budget/],
    [429, ErrorKind.RATE_LIMITED, /busy|rate limit/i],
    [502, ErrorKind.SERVER, /invalid or oversized/],
    [503, ErrorKind.SERVER, /disabled|unavailable|verification/i],
    [504, ErrorKind.SERVER, /45-second/],
  ])('shows fixed safe guidance for HTTP %s without echoing bodies', async (status, kind, pattern) => {
    const user = userEvent.setup();
    const error = new ApiError(kind, { status });
    const claimsApi = {
      generateCandidateClaims: vi.fn().mockRejectedValue(error),
    };
    renderView(claimsApi);

    await selectOrdersRoot(user);
    await user.click(generateButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(pattern);
    expect(document.body.textContent).not.toContain('11434');
    expect(document.body.textContent).not.toContain('sha256:');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('is not rendered in synthetic preview mode', async () => {
    render(
      <TwinConsole
        token=""
        onDisconnect={() => {}}
        preview
        previewData={{
          entities: ENTITIES,
          relationships: [],
          banner: 'preview',
          snapshotLoadedAt: Date.now(),
        }}
      />,
    );
    expect(screen.queryByRole('button', { name: /Evidence Claims/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Evidence Claims')).not.toBeInTheDocument();
  });
});
