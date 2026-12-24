import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, ErrorKind, safeMessage } from '../api/errors.js';
import { ProposalGovernance } from '../views/ProposalGovernance.jsx';
import {
  AUDIT_ONE, AUDIT_TWO, createApi, EVENT_ID, KEY, KEY_THREE, KEY_TWO, PAGE,
  PROPOSAL, renderView, REVISION_ONE, selectProposal
} from './fixtures/proposalGovernanceFixtures.jsx';

describe('ProposalGovernance initial loading', () => {
  it('loads only the first proposal page on entry', async () => {
    const api = renderView();

    expect(api.listProposals).toHaveBeenCalledTimes(1);
    expect(api.listProposals).toHaveBeenCalledWith({ page: 0, size: 20 });
    expect(api.getLatestProposal).not.toHaveBeenCalled();
    expect(api.listProposalRevisions).not.toHaveBeenCalled();
    expect(api.getProposalRevision).not.toHaveBeenCalled();
    expect(api.listProposalAudit).not.toHaveBeenCalled();

    expect(await screen.findByText('Change payment routing')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 1 · 1 proposal')).toBeInTheDocument();
    expect(screen.getByText('No proposal selected')).toBeInTheDocument();
    expect(api.listProposals).toHaveBeenCalledTimes(1);
  });

  it('shows a loading state for the first page', async () => {
    let resolvePage;
    const listProposals = vi.fn(
      () =>
        new Promise((resolve) => {
          resolvePage = resolve;
        }),
    );
    renderView(createApi({ listProposals }));

    expect(
      screen.getByRole('status', { name: 'Loading proposal page' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('No proposal selected')).not.toBeInTheDocument();

    resolvePage(PAGE);

    expect(await screen.findByText('Change payment routing')).toBeInTheDocument();
  });
});

describe('ProposalGovernance selection and latest revision', () => {
  it('loads only the selected proposal latest revision', async () => {
    const user = userEvent.setup();
    const api = renderView();

    const heading = await selectProposal(user);

    expect(api.getLatestProposal).toHaveBeenCalledTimes(1);
    expect(api.getLatestProposal).toHaveBeenCalledWith(KEY);
    expect(api.listProposalRevisions).not.toHaveBeenCalled();
    expect(api.getProposalRevision).not.toHaveBeenCalled();
    expect(api.listProposalAudit).not.toHaveBeenCalled();
    expect(api.listProposals).toHaveBeenCalledTimes(1);
    expect(heading).toBeInTheDocument();
  });

  it('renders every proposal field and explicit nullable values', async () => {
    const user = userEvent.setup();
    renderView();

    const heading = await selectProposal(user);
    const section = within(heading.closest('section'));

    expect(section.getByText(KEY)).toBeInTheDocument();
    expect(section.getByText('Revision number').closest('.analysis-fact')).toHaveTextContent(
      '2',
    );
    expect(section.getByText('Change payment routing')).toBeInTheDocument();
    expect(
      section.getByText('Route checkout traffic through the new payment service.'),
    ).toBeInTheDocument();
    expect(section.getByText('sha256:operations')).toBeInTheDocument();
    expect(section.getByText('sha256:assessment')).toBeInTheDocument();
    expect(section.getByText('Policy decision').closest('.analysis-fact')).toHaveTextContent(
      'ALLOW',
    );
    expect(section.getByText('Policy version').closest('.analysis-fact')).toHaveTextContent(
      '2026-01',
    );
    expect(section.getByText('Risk taxonomy').closest('.analysis-fact')).toHaveTextContent(
      '2026-01',
    );
    expect(section.getByText('sha256:twin')).toBeInTheDocument();
    expect(
      section.getByText('Snapshot observed at').closest('.analysis-fact'),
    ).toHaveTextContent('2026-10-01 09:55:00 UTC');
    expect(section.getByText('Proposer issuer').closest('.analysis-fact')).toHaveTextContent(
      'https://issuer.example',
    );
    expect(section.getByText('Proposer subject').closest('.analysis-fact')).toHaveTextContent(
      'user-1',
    );
    expect(section.getByText('Approver issuer').closest('.analysis-fact')).toHaveTextContent(
      'Not reported',
    );
    expect(section.getByText('Approver subject').closest('.analysis-fact')).toHaveTextContent(
      'Not reported',
    );
    expect(section.getByText('Reason').closest('.analysis-fact')).toHaveTextContent(
      'Not reported',
    );
    expect(section.getByText('Expires at').closest('.analysis-fact')).toHaveTextContent(
      'Not reported',
    );
    expect(section.getByText('Created at').closest('.analysis-fact')).toHaveTextContent(
      '2026-10-01 09:00:00 UTC',
    );
    expect(section.getByText('Updated at').closest('.analysis-fact')).toHaveTextContent(
      '2026-10-01 10:00:00 UTC',
    );
    expect(section.getAllByText('AWAITING_APPROVAL').length).toBeGreaterThan(0);
  });

  it('renders operations and assessment as bounded inert disclosures', async () => {
    const user = userEvent.setup();
    const api = createApi({
      getLatestProposal: vi.fn().mockResolvedValue({
        ...PROPOSAL,
        title: '<script>alert("title")</script>',
        description: '<img src=x onerror=alert(1)>',
      }),
    });
    const { container } = render(<ProposalGovernance proposalApi={api} />);

    const heading = await selectProposal(user);
    const section = within(heading.closest('section'));

    expect(section.getByText('<script>alert("title")</script>')).toBeInTheDocument();
    expect(section.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelectorAll('script')).toHaveLength(0);
    expect(container.querySelectorAll('img')).toHaveLength(0);

    const operations = section.getByText('Proposal operations (JSON)');
    expect(operations.closest('details')).not.toHaveAttribute('open');
    await user.click(operations);
    expect(operations.closest('details')).toHaveAttribute('open');
    expect(section.getByLabelText('Proposal operations (JSON)')).toHaveTextContent(
      'payments-api',
    );
    expect(section.getByLabelText('Proposal operations (JSON)')).toHaveTextContent(
      '<b>skip</b>',
    );

    const assessment = section.getByText('Proposal assessment (JSON)');
    await user.click(assessment);
    expect(section.getByLabelText('Proposal assessment (JSON)')).toHaveTextContent(
      'No blocked dependency.',
    );
  });

  it('shows a latest revision error with a retry that loads only the detail', async () => {
    const user = userEvent.setup();
    const getLatestProposal = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(ErrorKind.NOT_FOUND))
      .mockResolvedValueOnce(PROPOSAL);
    renderView(createApi({ getLatestProposal }));

    await user.click(
      await screen.findByRole('button', { name: /Change payment routing/i }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(safeMessage(ErrorKind.NOT_FOUND));
    expect(alert).toHaveTextContent(/may have been removed/i);
    expect(getLatestProposal).toHaveBeenCalledTimes(1);

    await user.click(within(alert).getByRole('button', { name: /retry/i }));

    expect(
      await screen.findByRole('heading', { name: 'Latest revision' }),
    ).toBeInTheDocument();
    expect(getLatestProposal).toHaveBeenCalledTimes(2);
  });
});
