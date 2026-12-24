import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { SimulationPolicy } from '../../views/SimulationPolicy.jsx';
import { ENTITIES, POLICY_RESPONSE, SIMULATION_RESPONSE } from '../simulationFixtures.js';

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function renderView(overrides = {}) {
  const simulationApi = {
    runSimulation: vi.fn().mockResolvedValue(SIMULATION_RESPONSE),
    evaluatePolicy: vi.fn().mockResolvedValue(POLICY_RESPONSE),
    ...overrides,
  };
  render(<SimulationPolicy entities={ENTITIES} simulationApi={simulationApi} />);
  return simulationApi;
}

export function rootSelect() {
  return screen.getByLabelText(/analysis root/i);
}

export async function selectRoot(user, id = 'e1') {
  await user.selectOptions(rootSelect(), id);
}

export async function addOperation(user, type) {
  await user.selectOptions(screen.getByLabelText(/new operation type/i), type);
  await user.click(screen.getByRole('button', { name: /add operation/i }));
}

export function runSimulationButton() {
  return screen.getByRole('button', { name: /^run simulation$/i });
}

export function evaluatePolicyButton() {
  return screen.getByRole('button', { name: /^evaluate policy$/i });
}
