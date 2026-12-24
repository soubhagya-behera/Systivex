import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, ErrorKind, safeMessage } from '../api/errors.js';
import { ENTITIES, POLICY_RESPONSE, SIMULATION_RESPONSE } from './simulationFixtures.js';
import {
  addOperation, clone, deferred, evaluatePolicyButton, renderView,
  rootSelect, runSimulationButton, selectRoot
} from './fixtures/simulationPolicyHelpers.jsx';

describe('SimulationPolicy workflow', () => {
  it('sends no request on entry, root selection, or operation editing', async () => {
    const user = userEvent.setup();
    const api = renderView();

    expect(screen.getByText('No simulation yet')).toBeInTheDocument();
    expect(screen.getByText('No policy evaluation yet')).toBeInTheDocument();
    expect(api.runSimulation).not.toHaveBeenCalled();
    expect(api.evaluatePolicy).not.toHaveBeenCalled();
    expect(runSimulationButton()).toBeDisabled();
    expect(evaluatePolicyButton()).toBeDisabled();

    await selectRoot(user);
    await addOperation(user, 'REMOVE_ENTITY');
    await user.type(
      screen.getByLabelText(/entity to remove for operation 1/i),
      'e2',
    );

    expect(api.runSimulation).not.toHaveBeenCalled();
    expect(api.evaluatePolicy).not.toHaveBeenCalled();
    expect(runSimulationButton()).toBeEnabled();
    expect(evaluatePolicyButton()).toBeEnabled();
  });

  it('sends an exact baseline-only request only after Run simulation', async () => {
    const user = userEvent.setup();
    const api = renderView();

    await selectRoot(user);
    await user.click(runSimulationButton());

    expect(api.runSimulation).toHaveBeenCalledTimes(1);
    expect(api.runSimulation).toHaveBeenCalledWith({
      from: ['e1'],
      operations: [],
    });
    expect(api.evaluatePolicy).not.toHaveBeenCalled();
    expect(
      await screen.findByRole('region', { name: /simulation result/i }),
    ).toBeInTheDocument();
  });

  it('serializes all three operation types with canonical camelCase fields', async () => {
    const user = userEvent.setup();
    const api = renderView();

    await selectRoot(user);

    await addOperation(user, 'REMOVE_ENTITY');
    await user.type(
      screen.getByLabelText(/entity to remove for operation 1/i),
      'e2',
    );

    await addOperation(user, 'ADD_RELATIONSHIP');
    await user.type(
      screen.getByLabelText(/source entity for operation 2/i),
      'db/ledger',
    );
    await user.type(
      screen.getByLabelText(/target entity for operation 2/i),
      'api/checkout',
    );

    await addOperation(user, 'REMOVE_RELATIONSHIP');
    await user.type(
      screen.getByLabelText(/source entity for operation 3/i),
      'repo/apps/payments',
    );
    await user.type(
      screen.getByLabelText(/target entity for operation 3/i),
      'db/ledger',
    );
    await user.selectOptions(
      screen.getByLabelText(/relationship type for operation 3/i),
      'READS',
    );

    await user.click(runSimulationButton());

    expect(api.runSimulation).toHaveBeenCalledWith({
      from: ['e1'],
      operations: [
        { type: 'REMOVE_ENTITY', entity: 'e2' },
        {
          type: 'ADD_RELATIONSHIP',
          source: 'db/ledger',
          target: 'api/checkout',
          relationshipType: 'CALLS',
        },
        {
          type: 'REMOVE_RELATIONSHIP',
          source: 'repo/apps/payments',
          target: 'db/ledger',
          relationshipType: 'READS',
        },
      ],
    });
  });

  it('blocks removing the selected analysis root with inline validation', async () => {
    const user = userEvent.setup();
    const api = renderView();

    await selectRoot(user);
    await addOperation(user, 'REMOVE_ENTITY');

    await user.type(
      screen.getByLabelText(/entity to remove for operation 1/i),
      'e1',
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      /removes the selected analysis root/i,
    );
    expect(runSimulationButton()).toBeDisabled();
    expect(evaluatePolicyButton()).toBeDisabled();

    await user.clear(screen.getByLabelText(/entity to remove for operation 1/i));
    await user.type(
      screen.getByLabelText(/entity to remove for operation 1/i),
      'e2',
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(runSimulationButton()).toBeEnabled();
    expect(api.runSimulation).not.toHaveBeenCalled();
  });

  it('enforces the ten-operation frontend usability limit and explains it', async () => {
    const user = userEvent.setup();
    renderView();

    await selectRoot(user);
    for (let index = 0; index < 10; index += 1) {
      await addOperation(user, 'REMOVE_ENTITY');
    }

    expect(screen.getByText('Operations (10/10)')).toBeInTheDocument();
    expect(
      screen.getByText(/frontend usability limit only, not a backend validation or security limit/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add operation/i })).toBeDisabled();
  });
});

describe('SimulationResult presentation', () => {
  it('renders the complete simulation response and separate timestamps', async () => {
    const user = userEvent.setup();
    renderView();

    await selectRoot(user);
    await user.click(runSimulationButton());

    const region = await screen.findByRole('region', {
      name: /simulation result/i,
    });
    expect(within(region).getByText('SIMULATED — NOT EXECUTED')).toBeInTheDocument();
    expect(within(region).getByText('Simulated flag: true')).toBeInTheDocument();
    expect(within(region).getByText('Max depth')).toBeInTheDocument();
    expect(within(region).getByText('Root count')).toBeInTheDocument();
    expect(within(region).getByText('SERVICE, API, DATABASE, TABLE')).toBeInTheDocument();

    expect(within(region).getByText('Baseline entity count')).toBeInTheDocument();
    expect(
      within(region).getByText('Hypothetical entity count'),
    ).toBeInTheDocument();
    expect(
      within(region).getByText('Baseline relationship count'),
    ).toBeInTheDocument();
    expect(
      within(region).getByText('Hypothetical relationship count'),
    ).toBeInTheDocument();
    expect(within(region).getByText('Removed entity count')).toBeInTheDocument();
    expect(within(region).getByText('Added relationship count')).toBeInTheDocument();
    expect(within(region).getByText('Removed relationship count')).toBeInTheDocument();
    expect(
      within(region).getByText(/whole baseline\/hypothetical twin working-set counts/i),
    ).toBeInTheDocument();

    expect(within(region).getByText('Before scope')).toBeInTheDocument();
    expect(within(region).getByText('After scope')).toBeInTheDocument();
    expect(
      within(region).getByText('Before impact snapshot observed at'),
    ).toBeInTheDocument();
    expect(
      within(region).getByText('Before risk snapshot observed at'),
    ).toBeInTheDocument();
    expect(
      within(region).getByText('After impact snapshot observed at'),
    ).toBeInTheDocument();
    expect(
      within(region).getByText('After risk snapshot observed at'),
    ).toBeInTheDocument();
    expect(within(region).getByText('2026-11-03 08:00:00 UTC')).toBeInTheDocument();
    expect(within(region).getByText('2026-11-03 08:00:02 UTC')).toBeInTheDocument();
    expect(within(region).getByText('2026-11-03 08:00:01 UTC')).toBeInTheDocument();
    expect(within(region).getByText('2026-11-03 08:00:03 UTC')).toBeInTheDocument();

    expect(within(region).getAllByText('Truncation reason')).toHaveLength(2);
    expect(within(region).getAllByText('Cycle encountered')).toHaveLength(2);
    expect(within(region).getAllByText('Traversal nodes')).toHaveLength(2);
    expect(within(region).getAllByText('Max starts')).toHaveLength(2);
    expect(
      within(region).getAllByText(/Evidence path 1/i).length,
    ).toBeGreaterThan(0);
    expect(within(region).getAllByText('FORWARD').length).toBeGreaterThan(0);
    expect(within(region).getAllByText('REVERSE').length).toBeGreaterThan(0);
    expect(
      within(region).getAllByText(/repo\/apps\/payments writes db\/ledger/i)
        .length,
    ).toBeGreaterThan(0);

    expect(within(region).getByText('Before/after delta')).toBeInTheDocument();
    expect(within(region).getByText('Before impacted count')).toBeInTheDocument();
    expect(within(region).getByText('After impacted count')).toBeInTheDocument();
    expect(within(region).getByText('Impacted added count')).toBeInTheDocument();
    expect(within(region).getByText('Impacted removed count')).toBeInTheDocument();
    expect(within(region).getByText('Risk added count')).toBeInTheDocument();
    expect(within(region).getByText('Risk removed count')).toBeInTheDocument();
    expect(within(region).getByText('Uncertain before count')).toBeInTheDocument();
    expect(within(region).getByText('Uncertain after count')).toBeInTheDocument();
    expect(within(region).getByText('Truncation changed')).toBeInTheDocument();
    expect(within(region).getAllByText('db/ledger').length).toBeGreaterThan(0);
    expect(
      within(region).getByText(/Risk added\/removed counts are reported without reference lists/i),
    ).toBeInTheDocument();

    const changes = within(region).getByRole('list', {
      name: /risk level changes/i,
    });
    const entries = within(changes).getAllByRole('listitem');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveTextContent('db/ledger');
    expect(entries[0]).toHaveTextContent('LOW -> HIGH');
    expect(entries[1]).toHaveTextContent('api/checkout');
    expect(entries[1]).toHaveTextContent('HIGH -> MEDIUM');

    expect(within(region).getAllByText('risk-v1')).toHaveLength(2);
    expect(within(region).getAllByText('Reasons').length).toBeGreaterThan(0);
    expect(within(region).getAllByText('Uncertain').length).toBeGreaterThan(0);
    expect(within(region).getAllByText('Stale').length).toBeGreaterThan(0);
    expect(
      within(region).getByText(/Hypothetical only: the persisted twin/i),
    ).toBeInTheDocument();
  });
});
