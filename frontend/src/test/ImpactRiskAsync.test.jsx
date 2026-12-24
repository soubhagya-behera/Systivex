import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createAnalysisApi } from '../api/analysis.js';
import { createApiClient } from '../api/client.js';
import { ApiError, ErrorKind, safeMessage } from '../api/errors.js';
import { ImpactRisk } from '../views/ImpactRisk.jsx';
import {
  ENTITIES, ENTITY_TYPES, IMPACT, RISK, deferred, renderView, rootList,
  selectRoot, analyzeButton, analyze
} from './fixtures/impactRiskFixtures.jsx';

describe('ImpactRisk async states', () => {
  it('shows no partial result while either analysis is still loading', async () => {
    const user = userEvent.setup();
    const impact = deferred();
    const risk = deferred();
    renderView({
      getImpact: vi.fn(() => impact.promise),
      getRisk: vi.fn(() => risk.promise),
    });

    await selectRoot(user, 'payments-api');
    await analyze(user);

    expect(
      await screen.findByRole('status', {
        name: /running impact and risk analysis/i,
      }),
    ).toBeInTheDocument();

    await act(async () => {
      impact.resolve(IMPACT);
    });

    expect(
      screen.getByRole('status', { name: /running impact and risk analysis/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: /impact findings/i }),
    ).not.toBeInTheDocument();

    await act(async () => {
      risk.resolve(RISK);
    });

    const impactRegion = await screen.findByRole('region', {
      name: /impact findings/i,
    });
    expect(within(impactRegion).getByText('ledger-db')).toBeInTheDocument();
  });

  it('presents an all-or-nothing error and repeats both requests on retry', async () => {
    const user = userEvent.setup();
    const getImpact = vi.fn().mockResolvedValue(IMPACT);
    const getRisk = vi.fn().mockRejectedValue(new ApiError(ErrorKind.SERVER));
    renderView({ getImpact, getRisk });

    await selectRoot(user, 'payments-api');
    await analyze(user);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/server error/i);
    expect(alert).toHaveTextContent(/both analyses must succeed/i);
    expect(
      screen.queryByRole('region', { name: /impact findings/i }),
    ).not.toBeInTheDocument();
    expect(getImpact).toHaveBeenCalledTimes(1);
    expect(getRisk).toHaveBeenCalledTimes(1);

    await user.click(within(alert).getByRole('button', { name: /retry/i }));

    await waitFor(() => expect(getImpact).toHaveBeenCalledTimes(2));
    expect(getRisk).toHaveBeenCalledTimes(2);
  });

  it('ignores an older result after the selected root changes', async () => {
    const user = userEvent.setup();
    const impacts = [];
    const risks = [];
    renderView({
      getImpact: vi.fn(() => {
        const request = deferred();
        impacts.push(request);
        return request.promise;
      }),
      getRisk: vi.fn(() => {
        const request = deferred();
        risks.push(request);
        return request.promise;
      }),
    });

    await selectRoot(user, 'payments-api');
    await analyze(user);
    await waitFor(() => expect(impacts).toHaveLength(1));

    await selectRoot(user, 'ledger-db');
    await analyze(user);
    await waitFor(() => expect(impacts).toHaveLength(2));

    await act(async () => {
      impacts[0].resolve({
        ...IMPACT,
        impacted: [{ ...IMPACT.impacted[0], name: 'stale-impact' }],
        paths: [],
      });
      risks[0].resolve(RISK);
    });

    expect(screen.queryByText('stale-impact')).not.toBeInTheDocument();
    expect(
      screen.getByRole('status', { name: /running impact and risk analysis/i }),
    ).toBeInTheDocument();

    await act(async () => {
      impacts[1].resolve({
        ...IMPACT,
        impacted: [{ ...IMPACT.impacted[0], name: 'fresh-impact' }],
        paths: [],
      });
      risks[1].resolve(RISK);
    });

    expect(await screen.findByText('fresh-impact')).toBeInTheDocument();
    expect(screen.queryByText('stale-impact')).not.toBeInTheDocument();
  });
});

describe('ImpactRisk error handling', () => {
  const failure = (status) => ({
    ok: false,
    status,
    json: async () => ({ detail: 'test-token sensitive-response-body' }),
  });
  const malformed = { ok: true, status: 200, json: async () => ({}) };

  it.each([
    ['HTTP 400', () => failure(400), /invalid \(400\)/i, /selected root uuid/i],
    ['HTTP 401', () => failure(401), /authentication required/i, /both analyses/i],
    ['HTTP 403', () => failure(403), /access denied/i, /both analyses/i],
    ['HTTP 404', () => failure(404), /not found \(404\)/i, /may no longer exist/i],
    ['HTTP 503', () => failure(503), /server error/i, /both analyses/i],
    [
      'network failure',
      () => Promise.reject(new Error('offline')),
      /could not reach/i,
      /both analyses/i,
    ],
    ['malformed response', () => malformed, /failed unexpectedly/i, /malformed/i],
  ])('handles %s safely', async (_label, responder, message, hint) => {
    const user = userEvent.setup();
    const fetchImpl = vi.fn(responder);
    const analysisApi = createAnalysisApi(
      createApiClient({ getToken: () => 'test-token', fetchImpl }),
    );
    render(
      <ImpactRisk
        entities={ENTITIES}
        entityTypes={ENTITY_TYPES}
        analysisApi={analysisApi}
      />,
    );

    await selectRoot(user, 'payments-api');
    await analyze(user);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent(hint);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(document.body.textContent).not.toContain('test-token');
    expect(document.body.textContent).not.toContain('sensitive-response-body');
  });

  it('sends no request without a token and reports the safe no-token error', async () => {
    const user = userEvent.setup();
    const fetchImpl = vi.fn();
    const analysisApi = createAnalysisApi(
      createApiClient({ getToken: () => null, fetchImpl }),
    );
    render(
      <ImpactRisk
        entities={ENTITIES}
        entityTypes={ENTITY_TYPES}
        analysisApi={analysisApi}
      />,
    );

    await selectRoot(user, 'payments-api');
    await analyze(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      safeMessage(ErrorKind.NO_TOKEN),
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
