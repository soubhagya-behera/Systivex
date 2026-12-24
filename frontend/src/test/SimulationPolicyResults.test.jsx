import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, ErrorKind, safeMessage } from '../api/errors.js';
import { ENTITIES, POLICY_RESPONSE, SIMULATION_RESPONSE } from './simulationFixtures.js';
import {
  addOperation, clone, deferred, evaluatePolicyButton, renderView,
  rootSelect, runSimulationButton, selectRoot
} from './fixtures/simulationPolicyHelpers.jsx';

describe('PolicyResult presentation', () => {
  it('renders decision, ordered rules, summary, and the bounded-summary limitation', async () => {
    const user = userEvent.setup();
    renderView();

    await selectRoot(user);
    await user.click(evaluatePolicyButton());

    const region = await screen.findByRole('region', {
      name: /policy evaluation result/i,
    });
    expect(
      within(region).getByText(
        'ADVISORY POLICY EVALUATION — NOT AN AUTHORIZATION; NOT EXECUTED',
      ),
    ).toBeInTheDocument();
    expect(within(region).getByText('Decision')).toBeInTheDocument();
    expect(region.querySelector('.policy-decision')).toHaveTextContent('REVIEW');
    expect(within(region).getByText('policy-v1')).toBeInTheDocument();

    const rules = within(region).getByRole('list', {
      name: /policy rules in server order/i,
    });
    const fired = within(rules).getAllByRole('listitem');
    expect(fired).toHaveLength(2);
    expect(fired[0]).toHaveTextContent('RISK_INCREASED');
    expect(fired[1]).toHaveTextContent('UNKNOWN_RISK_PRESENT');
    expect(fired[0]).toHaveTextContent(/Hypothetical risk rises/i);

    expect(within(region).getByText('Twin working-set summary')).toBeInTheDocument();
    expect(within(region).getByText('Before/after delta')).toBeInTheDocument();
    expect(within(region).getByText('Limitations')).toBeInTheDocument();
    expect(
      within(region).getByText(/Advisory policy-v1 decision over a server-computed simulation/i),
    ).toBeInTheDocument();
    expect(
      within(region).getByText(/does not include before\/after scopes or server timestamps/i),
    ).toBeInTheDocument();
    expect(within(region).queryByText('Before scope')).not.toBeInTheDocument();
    expect(
      within(region).queryByText(/snapshot observed at/i),
    ).not.toBeInTheDocument();
  });

  it('shows an explicit empty rules state', async () => {
    const user = userEvent.setup();
    const response = clone(POLICY_RESPONSE);
    response.rulesFired = [];
    renderView({ evaluatePolicy: vi.fn().mockResolvedValue(response) });

    await selectRoot(user);
    await user.click(evaluatePolicyButton());

    const region = await screen.findByRole('region', {
      name: /policy evaluation result/i,
    });
    expect(within(region).getByText('No rules fired')).toBeInTheDocument();
  });

  it('retains simulation and policy results independently', async () => {
    const user = userEvent.setup();
    const api = renderView();

    await selectRoot(user);
    await user.click(runSimulationButton());
    await screen.findByRole('region', { name: /simulation result/i });

    await user.click(evaluatePolicyButton());

    expect(
      await screen.findByRole('region', { name: /policy evaluation result/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: /simulation result/i }),
    ).toBeInTheDocument();
    expect(api.runSimulation).toHaveBeenCalledTimes(1);
    expect(api.evaluatePolicy).toHaveBeenCalledTimes(1);
    expect(api.evaluatePolicy).toHaveBeenCalledWith({
      from: ['e1'],
      operations: [],
    });
  });

  it('preserves unknown forward-compatible values and displays them exactly', async () => {
    const user = userEvent.setup();
    const response = clone(POLICY_RESPONSE);
    response.decision = 'ESCALATE';
    response.rulesFired[0].outcome = 'FUTURE_OUTCOME';
    renderView({ evaluatePolicy: vi.fn().mockResolvedValue(response) });

    await selectRoot(user);
    await user.click(evaluatePolicyButton());

    const region = await screen.findByRole('region', {
      name: /policy evaluation result/i,
    });
    expect(within(region).getByText('ESCALATE')).toBeInTheDocument();
    expect(within(region).getByText('FUTURE_OUTCOME')).toBeInTheDocument();
  });
});

describe('SimulationPolicy invalidation and stale responses', () => {
  it('invalidates results when the root or operations change', async () => {
    const user = userEvent.setup();
    renderView();

    await selectRoot(user);
    await user.click(runSimulationButton());
    await screen.findByRole('region', { name: /simulation result/i });

    await selectRoot(user, 'e2');
    expect(
      screen.queryByRole('region', { name: /simulation result/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('No simulation yet')).toBeInTheDocument();

    await addOperation(user, 'REMOVE_ENTITY');
    await user.type(
      screen.getByLabelText(/entity to remove for operation 1/i),
      'e3',
    );
    await user.click(evaluatePolicyButton());
    await screen.findByRole('region', { name: /policy evaluation result/i });

    await user.type(
      screen.getByLabelText(/entity to remove for operation 1/i),
      '4',
    );
    expect(
      screen.queryByRole('region', { name: /policy evaluation result/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('No policy evaluation yet')).toBeInTheDocument();
  });

  it('does not let an old response overwrite a newer action or invalidation', async () => {
    const user = userEvent.setup();
    const first = deferred();
    const second = deferred();
    const runSimulation = vi
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    renderView({ runSimulation });

    await selectRoot(user, 'e1');
    await user.click(runSimulationButton());
    await waitFor(() => expect(runSimulation).toHaveBeenCalledTimes(1));

    await selectRoot(user, 'e2');
    await user.click(runSimulationButton());
    await waitFor(() => expect(runSimulation).toHaveBeenCalledTimes(2));

    const stale = clone(SIMULATION_RESPONSE);
    stale.advisory = 'SIMULATED — STALE';
    await act(async () => {
      first.resolve(stale);
    });

    expect(screen.queryByText('SIMULATED — STALE')).not.toBeInTheDocument();
    expect(
      screen.getByRole('status', { name: /running hypothetical simulation/i }),
    ).toBeInTheDocument();

    await act(async () => {
      second.resolve(SIMULATION_RESPONSE);
    });

    expect(
      await screen.findByRole('region', { name: /simulation result/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText('SIMULATED — STALE')).not.toBeInTheDocument();
  });
});

describe('SimulationPolicy errors and retries', () => {
  it('retries only the failed action', async () => {
    const user = userEvent.setup();
    const runSimulation = vi
      .fn()
      .mockRejectedValue(new ApiError(ErrorKind.SERVER));
    const evaluatePolicy = vi.fn().mockResolvedValue(POLICY_RESPONSE);
    renderView({ runSimulation, evaluatePolicy });

    await selectRoot(user);
    await user.click(runSimulationButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/server error/i);
    expect(runSimulation).toHaveBeenCalledTimes(1);
    expect(evaluatePolicy).not.toHaveBeenCalled();

    await user.click(within(alert).getByRole('button', { name: /retry/i }));

    await waitFor(() => expect(runSimulation).toHaveBeenCalledTimes(2));
    expect(evaluatePolicy).not.toHaveBeenCalled();
  });

  it.each([
    ['400', ErrorKind.BAD_REQUEST, /invalid \(400\)/i, /server rejected the request shape/i],
    ['401', ErrorKind.UNAUTHORIZED, /authentication required/i, /not authenticated/i],
    ['403', ErrorKind.FORBIDDEN, /access denied/i, /TWIN_ANALYZE/],
    ['404', ErrorKind.NOT_FOUND, /not found \(404\)/i, /no longer resolves/i],
    ['409', ErrorKind.CONFLICT, /conflicts with the current twin state \(409\)/i, /authoritative/i],
    ['503', ErrorKind.SERVER, /server error/i, /Only the failed action/i],
    ['network', ErrorKind.NETWORK, /could not reach/i, /Only the failed action/i],
    ['malformed', ErrorKind.UNEXPECTED, /failed unexpectedly/i, /malformed/i],
    ['no token', ErrorKind.NO_TOKEN, /Enter a bearer token/i, /No authenticated/i],
  ])('handles %s safely with fixed text', async (_label, kind, message, hint) => {
    const user = userEvent.setup();
    const error = new ApiError(kind);
    renderView({ runSimulation: vi.fn().mockRejectedValue(error) });

    await selectRoot(user);
    await user.click(runSimulationButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent(hint);
    expect(alert).toHaveTextContent(safeMessage(kind));
  });
});
