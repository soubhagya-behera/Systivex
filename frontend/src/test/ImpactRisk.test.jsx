import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createAnalysisApi } from '../api/analysis.js';
import { createApiClient } from '../api/client.js';
import { ApiError, ErrorKind, safeMessage } from '../api/errors.js';
import {
  ENTITIES, ENTITY_TYPES, IMPACT, RISK, deferred, renderView, rootList,
  selectRoot, analyzeButton, analyze
} from './fixtures/impactRiskFixtures.jsx';

describe('ImpactRisk root picker', () => {
  it('filters roots and enables Analyze without issuing requests', async () => {
    const user = userEvent.setup();
    const api = renderView();

    expect(analyzeButton()).toBeDisabled();
    expect(screen.getByText('No analysis yet')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/search root entities/i), 'ledger');
    expect(
      within(rootList()).queryByRole('button', { name: /payments-api/i }),
    ).not.toBeInTheDocument();
    expect(
      within(rootList()).getByRole('button', { name: /ledger-db/i }),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/search root entities/i));
    const filter = screen.getByRole('group', {
      name: /filter root entities by type/i,
    });
    await user.click(within(filter).getByRole('button', { name: 'DATABASE' }));
    expect(
      within(rootList()).queryByRole('button', { name: /payments-api/i }),
    ).not.toBeInTheDocument();

    await selectRoot(user, 'ledger-db');

    expect(analyzeButton()).toBeEnabled();
    expect(screen.getByText('Selected root')).toBeInTheDocument();
    expect(api.getImpact).not.toHaveBeenCalled();
    expect(api.getRisk).not.toHaveBeenCalled();
  });

  it('clears results and selection when the root changes', async () => {
    const user = userEvent.setup();
    const api = renderView();

    await selectRoot(user, 'payments-api');
    await analyze(user);
    expect(
      await screen.findByRole('region', { name: /impact findings/i }),
    ).toBeInTheDocument();
    expect(api.getImpact).toHaveBeenCalledTimes(1);
    expect(api.getRisk).toHaveBeenCalledTimes(1);

    await selectRoot(user, 'ledger-db');

    expect(
      screen.queryByRole('region', { name: /impact findings/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('No analysis yet')).toBeInTheDocument();
    expect(analyzeButton()).toBeEnabled();
    expect(api.getImpact).toHaveBeenCalledTimes(1);
    expect(api.getRisk).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /clear selection/i }));

    expect(analyzeButton()).toBeDisabled();
    expect(screen.queryByText('Selected root')).not.toBeInTheDocument();
  });
});

describe('ImpactRisk results', () => {
  it('renders impact entities, evidence paths, directions, and separate summary metadata', async () => {
    const user = userEvent.setup();
    renderView();

    await selectRoot(user, 'payments-api');
    await analyze(user);

    const impact = await screen.findByRole('region', { name: /impact findings/i });
    expect(within(impact).getByText('ledger-db')).toBeInTheDocument();
    expect(within(impact).getByText('checkout-api')).toBeInTheDocument();
    expect(within(impact).getByText('db/ledger')).toBeInTheDocument();
    expect(within(impact).getByText('api/checkout')).toBeInTheDocument();
    expect(within(impact).getAllByText('repo/apps/payments').length).toBeGreaterThan(0);
    expect(within(impact).getByText('Impact computed at')).toBeInTheDocument();
    expect(within(impact).getByText('2026-10-28 12:00:00 UTC')).toBeInTheDocument();
    expect(within(impact).getByText('Twin entities read')).toBeInTheDocument();
    expect(within(impact).getByText('Twin relationships read')).toBeInTheDocument();
    expect(within(impact).getByText('No truncation reported')).toBeInTheDocument();
    expect(
      within(impact).getByText(/no completeness is implied/i),
    ).toBeInTheDocument();
    expect(within(impact).getByText('No cycle reported')).toBeInTheDocument();
    expect(within(impact).getByText(/nodes 500/i)).toBeInTheDocument();
    expect(within(impact).getByText(/paths 2000/i)).toBeInTheDocument();
    expect(
      within(impact).getByText(/not confirmed breakage/i),
    ).toBeInTheDocument();
    expect(within(impact).getByText('Analysis starts (1)')).toBeInTheDocument();

    const ledgerEvidence = within(impact).getByRole('button', {
      name: /show evidence paths for ledger-db/i,
    });
    expect(ledgerEvidence).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(impact).queryByText(/repo\/apps\/payments writes db\/ledger/i),
    ).not.toBeInTheDocument();

    await user.click(ledgerEvidence);
    expect(ledgerEvidence).toHaveAttribute('aria-expanded', 'true');
    expect(
      within(impact).getByText(/repo\/apps\/payments writes db\/ledger/i),
    ).toBeInTheDocument();
    const firstSteps = within(impact).getByRole('list', {
      name: /ordered steps for evidence path 1/i,
    });
    expect(within(firstSteps).getAllByRole('listitem')).toHaveLength(1);
    expect(within(firstSteps).getByText('Writes')).toBeInTheDocument();
    expect(within(firstSteps).getByText('FORWARD')).toBeInTheDocument();
    expect(
      within(impact).getByText(/follows the stored source to target direction/i),
    ).toBeInTheDocument();

    const checkoutEvidence = within(impact).getByRole('button', {
      name: /show evidence paths for checkout-api/i,
    });
    checkoutEvidence.focus();
    await user.keyboard('{Enter}');
    expect(checkoutEvidence).toHaveAttribute('aria-expanded', 'true');
    const checkoutDisclosure = checkoutEvidence.closest('.analysis-disclosure');
    const checkoutStep = checkoutDisclosure.querySelector('.analysis-step__meta');
    expect(within(checkoutStep).getByText('REVERSE')).toBeInTheDocument();
    expect(
      within(checkoutDisclosure).getByText(/walks against the stored direction/i),
    ).toBeInTheDocument();
    expect(
      within(checkoutDisclosure).getByText(/repo\/apps\/payments calls api\/checkout/i),
    ).toBeInTheDocument();

    const risk = screen.getByRole('region', { name: /risk findings/i });
    expect(within(risk).getByText('Risk computed at')).toBeInTheDocument();
    expect(within(risk).getByText('2026-10-28 12:00:05 UTC')).toBeInTheDocument();
    expect(within(risk).getByText('risk-v1')).toBeInTheDocument();
    expect(within(risk).getByText(/no truncation or cycle fields/i)).toBeInTheDocument();
    expect(
      within(risk).getByText(/older than 30 minutes, or absent for a service/i),
    ).toBeInTheDocument();

    const risks = within(risk).getByRole('list', {
      name: /risk entries in backend severity order/i,
    });
    const entries = [...risks.children];
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveTextContent('ledger-db');
    expect(entries[0]).toHaveTextContent('HIGH');
    expect(entries[1]).toHaveTextContent('checkout-api');
    expect(entries[1]).toHaveTextContent('UNKNOWN');
    expect(
      within(entries[0]).getByText('directly connected to the change (depth 1)'),
    ).toBeInTheDocument();
    expect(
      within(entries[1]).getByText(/runtime evidence stale/i),
    ).toBeInTheDocument();
    expect(
      within(entries[0]).getByText('Uncertain').closest('.analysis-fact'),
    ).toHaveTextContent('No');
    expect(
      within(entries[0]).getByText('Stale').closest('.analysis-fact'),
    ).toHaveTextContent('No');
    expect(
      within(entries[1]).getByText('Uncertain').closest('.analysis-fact'),
    ).toHaveTextContent('Yes');
    expect(
      within(entries[1]).getByText('Stale').closest('.analysis-fact'),
    ).toHaveTextContent('Yes');
    expect(within(entries[1]).getAllByRole('listitem')).toHaveLength(2);
  });

  it('shows truncation, cycle, limits, and empty result states', async () => {
    const user = userEvent.setup();
    const emptyImpact = {
      ...IMPACT,
      startedFrom: [],
      impacted: [],
      paths: [],
      nodeCount: 1,
      pathCount: 0,
      truncated: true,
      truncationReason: 'path-cap',
      cycleEncountered: true,
    };
    const emptyRisk = {
      ...RISK,
      startedFrom: [],
      risks: [],
    };
    renderView({
      getImpact: vi.fn().mockResolvedValue(emptyImpact),
      getRisk: vi.fn().mockResolvedValue(emptyRisk),
    });

    await selectRoot(user, 'payments-api');
    await analyze(user);

    const impact = await screen.findByRole('region', { name: /impact findings/i });
    expect(within(impact).getByText('Truncated')).toBeInTheDocument();
    expect(
      within(impact).getByText(/evidence path cap reached/i),
    ).toBeInTheDocument();
    expect(within(impact).getByText('Cycle encountered')).toBeInTheDocument();
    expect(within(impact).getByText('No impacted entities')).toBeInTheDocument();
    expect(within(impact).getByText(/no analysis starts/i)).toBeInTheDocument();

    const risk = screen.getByRole('region', { name: /risk findings/i });
    expect(within(risk).getByText('No risk entries')).toBeInTheDocument();
  });
});
