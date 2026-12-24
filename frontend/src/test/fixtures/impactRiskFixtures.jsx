import { act, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { ImpactRisk } from '../../views/ImpactRisk.jsx';
import { createAnalysisApi } from '../../api/analysis.js';
import { createApiClient } from '../../api/client.js';

export const ENTITIES = [
  {
    id: 'e1',
    type: 'SERVICE',
    name: 'payments-api',
    externalRef: 'repo/apps/payments',
    environment: 'production',
  },
  {
    id: 'e2',
    type: 'DATABASE',
    name: 'ledger-db',
    externalRef: 'db/ledger',
    environment: 'production',
  },
  {
    id: 'e3',
    type: 'API',
    name: 'checkout-api',
    externalRef: 'api/checkout',
    environment: 'staging',
  },
];

export const ENTITY_TYPES = ['SERVICE', 'DATABASE', 'API'];

export const IMPACT = {
  startedFrom: [
    {
      id: 'e1',
      type: 'SERVICE',
      name: 'payments-api',
      externalRef: 'repo/apps/payments',
      environment: 'production',
    },
  ],
  impacted: [
    {
      id: 'e2',
      type: 'DATABASE',
      name: 'ledger-db',
      externalRef: 'db/ledger',
      depth: 1,
      viaStart: 'repo/apps/payments',
    },
    {
      id: 'e3',
      type: 'API',
      name: 'checkout-api',
      externalRef: 'api/checkout',
      depth: 2,
      viaStart: 'repo/apps/payments',
    },
  ],
  paths: [
    {
      targetId: 'e2',
      targetExternalRef: 'db/ledger',
      depth: 1,
      steps: [
        {
          sourceId: 'e1',
          sourceExternalRef: 'repo/apps/payments',
          targetId: 'e2',
          targetExternalRef: 'db/ledger',
          type: 'WRITES',
          direction: 'FORWARD',
        },
      ],
      explanation:
        'repo/apps/payments writes db/ledger: db/ledger is written by repo/apps/payments.',
    },
    {
      targetId: 'e3',
      targetExternalRef: 'api/checkout',
      depth: 2,
      steps: [
        {
          sourceId: 'e1',
          sourceExternalRef: 'repo/apps/payments',
          targetId: 'e3',
          targetExternalRef: 'api/checkout',
          type: 'CALLS',
          direction: 'REVERSE',
        },
      ],
      explanation:
        'repo/apps/payments calls api/checkout: a change in repo/apps/payments may affect api/checkout.',
    },
  ],
  maxDepth: 6,
  nodeCount: 3,
  pathCount: 2,
  truncated: false,
  truncationReason: null,
  cycleEncountered: false,
  snapshotObservedAt: '2026-10-28T12:00:00Z',
  entityCount: 10,
  relationshipCount: 12,
  limits: { maxStarts: 10, maxDepthAllowed: 10, maxNodes: 500, maxPaths: 2000 },
  note:
    'Potentially affected components derived from stored twin relationships; downstream dependencies are structural reachability, not confirmed breakage.',
};

export const RISK = {
  startedFrom: IMPACT.startedFrom,
  risks: [
    {
      id: 'e2',
      type: 'DATABASE',
      name: 'ledger-db',
      externalRef: 'db/ledger',
      depth: 1,
      viaStart: 'repo/apps/payments',
      level: 'HIGH',
      reasons: [
        'directly connected to the change (depth 1)',
        '5 independent evidence paths reach this component',
      ],
      uncertain: false,
      stale: false,
    },
    {
      id: 'e3',
      type: 'API',
      name: 'checkout-api',
      externalRef: 'api/checkout',
      depth: 2,
      viaStart: 'repo/apps/payments',
      level: 'UNKNOWN',
      reasons: [
        'transitively reachable (depth 2)',
        'runtime evidence stale (older than 30m); severe signals retained',
      ],
      uncertain: true,
      stale: true,
    },
  ],
  maxDepth: 6,
  taxonomyVersion: 'risk-v1',
  snapshotObservedAt: '2026-10-28T12:00:05Z',
  entityCount: 10,
  relationshipCount: 12,
  note:
    'Advisory risk classification (taxonomy risk-v1): potentially affected does not mean confirmed breakage.',
};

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
  const analysisApi = {
    getImpact: vi.fn().mockResolvedValue(IMPACT),
    getRisk: vi.fn().mockResolvedValue(RISK),
    ...overrides,
  };
  render(
    <ImpactRisk
      entities={ENTITIES}
      entityTypes={ENTITY_TYPES}
      analysisApi={analysisApi}
    />,
  );
  return analysisApi;
}

export function rootList() {
  return screen.getByRole('list', { name: /root entity candidates/i });
}

export async function selectRoot(user, name) {
  await user.click(within(rootList()).getByRole('button', { name: new RegExp(name, 'i') }));
}

export function analyzeButton() {
  return screen.getByRole('button', { name: /analyze impact and risk/i });
}

export async function analyze(user) {
  await user.click(analyzeButton());
}
