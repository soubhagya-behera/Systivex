import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { triggerObservation, triggerSync, createOperatorApi } from '../api/operator.js';
import { createApiClient } from '../api/client.js';
import { ApiError, ErrorKind } from '../api/errors.js';
import { Operations } from '../views/Operations.jsx';

const SYNC_RESULT = {
  entitiesCreated: 3,
  entitiesUpdated: 1,
  entitiesUnchanged: 11,
  relationshipsCreated: 2,
  relationshipsUnchanged: 16,
  repositoryRoot: 'C:\\repos\\target-services',
  revision: 'abc123',
  completedAt: '2026-10-02T09:00:00Z'
};

const RECEIPT = {
  observedAt: '2026-10-02T09:05:00Z',
  servicesProcessed: 2,
  factsUpdated: 1,
  factsUnchanged: 1,
  services: [
    {
      externalRef: 'order-service',
      healthStatus: 'UP',
      healthAvailable: true,
      counters: { 'checkout.success': 4, 'checkout.failure': 1 },
      factsChanged: true,
      limitations: []
    },
    {
      externalRef: 'payment-service',
      healthStatus: null,
      healthAvailable: false,
      counters: {},
      factsChanged: false,
      limitations: ['health unavailable']
    }
  ],
  limitations: ['collector partially available'],
  note: 'pull-based local observation'
};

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

describe('triggerSync / triggerObservation API', () => {
  it('triggerSync sends {} when root is blank and trimmed root when provided', async () => {
    const bodies = [];
    const fetchImpl = vi.fn(async (url, options) => {
      expect(url).toBe('/api/v1/twin/sync');
      bodies.push(JSON.parse(options.body));
      return okJson(SYNC_RESULT);
    });

    const first = await triggerSync('tok', {}, { fetchImpl });
    await triggerSync('tok', { repositoryRoot: '  C:\\repos\\target-services  ' }, { fetchImpl });
    await triggerSync('tok', { repositoryRoot: '   ' }, { fetchImpl });

    expect(first).toEqual(SYNC_RESULT);
    expect(bodies).toEqual([{}, { repositoryRoot: 'C:\\repos\\target-services' }, {}]);
  });

  it('triggerSync rejects over-long root without fetching and malformed results', async () => {
    const fetchImpl = vi.fn(async () => okJson(SYNC_RESULT));
    await expect(
      triggerSync('tok', { repositoryRoot: 'x'.repeat(1025) }, { fetchImpl })
    ).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    expect(fetchImpl).not.toHaveBeenCalled();

    const badFetch = vi.fn(async () => okJson({ ...SYNC_RESULT, entitiesCreated: 'three' }));
    await expect(triggerSync('tok', {}, { fetchImpl: badFetch })).rejects.toMatchObject({
      kind: ErrorKind.UNEXPECTED
    });
  });

  it('triggerObservation sends {} only and strictly validates the receipt', async () => {
    let seen;
    const fetchImpl = vi.fn(async (url, options) => {
      seen = { url, options };
      return okJson(RECEIPT);
    });
    const result = await triggerObservation('tok', { fetchImpl });
    expect(result).toEqual(RECEIPT);
    expect(seen.url).toBe('/api/v1/twin/observations');
    expect(JSON.parse(seen.options.body)).toEqual({});

    const badFetch = vi.fn(async () =>
      okJson({ ...RECEIPT, services: [{ ...RECEIPT.services[0], counters: { 'checkout.success': 'four' } }] })
    );
    await expect(triggerObservation('tok', { fetchImpl: badFetch })).rejects.toMatchObject({
      kind: ErrorKind.UNEXPECTED
    });
  });

  it('bound operatorApi delegates', async () => {
    const fetchImpl = vi.fn(async () => okJson(SYNC_RESULT));
    const api = createOperatorApi(createApiClient({ getToken: () => 'tok', fetchImpl }));
    const result = await api.triggerSync({ repositoryRoot: 'C:\\repo' });
    expect(result.entitiesCreated).toBe(3);
  });
});

describe('Operations view', () => {
  function renderOperations(overrides = {}) {
    const onSnapshotRefresh = vi.fn();
    const operatorApi = {
      triggerSync: vi.fn(async () => SYNC_RESULT),
      triggerObservation: vi.fn(async () => RECEIPT),
      ...overrides
    };
    render(<Operations operatorApi={operatorApi} onSnapshotRefresh={onSnapshotRefresh} />);
    return { operatorApi, onSnapshotRefresh };
  }

  it('never runs mutations on mount; sync runs only on explicit click and refreshes', async () => {
    const user = userEvent.setup();
    const { operatorApi, onSnapshotRefresh } = renderOperations();

    expect(operatorApi.triggerSync).not.toHaveBeenCalled();
    expect(operatorApi.triggerObservation).not.toHaveBeenCalled();

    await user.type(
      screen.getByLabelText(/repository root override/i),
      '  C:\\repos\\target-services  '
    );
    await user.click(screen.getByRole('button', { name: /run repository sync/i }));

    await waitFor(() => expect(operatorApi.triggerSync).toHaveBeenCalledTimes(1));
    expect(operatorApi.triggerSync).toHaveBeenCalledWith({
      repositoryRoot: 'C:\\repos\\target-services'
    });
    expect(await screen.findByText('Entities created')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText(/abc123/)).toBeInTheDocument();
    expect(onSnapshotRefresh).toHaveBeenCalledTimes(1);
    expectStoragesEmpty();
  });

  it('observation renders summary, per-service metrics, and limitations', async () => {
    const user = userEvent.setup();
    const { operatorApi, onSnapshotRefresh } = renderOperations();

    await user.click(screen.getByRole('button', { name: /collect runtime observations/i }));

    await waitFor(() => expect(operatorApi.triggerObservation).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('order-service')).toBeInTheDocument();
    expect(screen.getByText(/checkout\.success=4/)).toBeInTheDocument();
    expect(screen.getByText(/pull-based local observation/)).toBeInTheDocument();
    expect(screen.getByText(/collector partially available/)).toBeInTheDocument();
    expect(screen.getByText(/health unavailable/)).toBeInTheDocument();
    expect(onSnapshotRefresh).toHaveBeenCalledTimes(1);
    expectStoragesEmpty();
  });

  it('403 shows TWIN_OPERATOR + loopback guidance without echoing bodies', async () => {
    const user = userEvent.setup();
    const { operatorApi } = renderOperations({
      triggerSync: vi.fn(async () => {
        throw new ApiError(ErrorKind.FORBIDDEN);
      })
    });

    await user.click(screen.getByRole('button', { name: /run repository sync/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/TWIN_OPERATOR/);
    expect(alert).toHaveTextContent(/loopback/i);
    expect(alert).toHaveTextContent(/Docker bridge/i);
    expect(operatorApi.triggerObservation).not.toHaveBeenCalled();
    expectStoragesEmpty();
  });
});
