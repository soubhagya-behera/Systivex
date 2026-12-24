import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, ErrorKind, safeMessage } from '../api/errors.js';
import {
  AUDIT_ONE, AUDIT_TWO, createApi, EVENT_ID, KEY, KEY_THREE, KEY_TWO, PAGE,
  PROPOSAL, renderView, REVISION_ONE, selectProposal
} from './fixtures/proposalGovernanceFixtures.jsx';

describe('ProposalGovernance explicit history and audit', () => {
  it('loads history only after the explicit action and a revision only after selection', async () => {
    const user = userEvent.setup();
    const api = renderView();

    await selectProposal(user);
    expect(api.listProposalRevisions).not.toHaveBeenCalled();
    expect(api.listProposalAudit).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /show revision history/i }));

    expect(
      await screen.findByRole('heading', { name: 'Revision history' }),
    ).toBeInTheDocument();
    expect(api.listProposalRevisions).toHaveBeenCalledTimes(1);
    expect(api.listProposalRevisions).toHaveBeenCalledWith(KEY);
    expect(api.getProposalRevision).not.toHaveBeenCalled();
    expect(api.listProposalAudit).not.toHaveBeenCalled();
    expect(api.getLatestProposal).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Revision 1/i }));

    expect(
      await screen.findByRole('heading', { name: 'Revision 1' }),
    ).toBeInTheDocument();
    expect(api.getProposalRevision).toHaveBeenCalledTimes(1);
    expect(api.getProposalRevision).toHaveBeenCalledWith(KEY, 1);
    expect(api.listProposalRevisions).toHaveBeenCalledTimes(1);
    expect(api.listProposalAudit).not.toHaveBeenCalled();
    expect(api.getLatestProposal).toHaveBeenCalledTimes(1);
  });

  it('loads audit evidence only after the explicit action, in server order', async () => {
    const user = userEvent.setup();
    const api = renderView(createApi({ listProposalAudit: vi.fn().mockResolvedValue([AUDIT_TWO, AUDIT_ONE]) }));

    await selectProposal(user);
    await user.click(screen.getByRole('button', { name: /show audit trail/i }));

    expect(
      await screen.findByRole('heading', { name: 'Audit trail' }),
    ).toBeInTheDocument();
    expect(api.listProposalAudit).toHaveBeenCalledTimes(1);
    expect(api.listProposalAudit).toHaveBeenCalledWith(KEY);
    expect(api.listProposalRevisions).not.toHaveBeenCalled();
    expect(api.getProposalRevision).not.toHaveBeenCalled();

    const list = screen.getByRole('list', { name: 'Proposal audit events' });
    const events = within(list).getAllByRole('listitem');
    expect(events[0]).toHaveTextContent('Sequence 2');
    expect(events[0]).toHaveTextContent('FUTURE_ACTION');
    expect(events[0]).toHaveTextContent('FUTURE_OUTCOME');
    expect(events[1]).toHaveTextContent('Sequence 1');
    expect(events[1]).toHaveTextContent('CREATED');
    expect(events[0]).toHaveTextContent('sha256:assessment');
    expect(events[1]).toHaveTextContent('Not reported');
    expect(events[0]).toHaveTextContent('correlation-1');
    expect(events[1]).toHaveTextContent('sha256:previous');
    expect(events[1]).toHaveTextContent('sha256:event');
    expect(screen.getByText(/not a chain verification result/i)).toBeInTheDocument();
  });

  it('shows empty history and audit responses explicitly', async () => {
    const user = userEvent.setup();
    renderView(
      createApi({
        listProposalRevisions: vi.fn().mockResolvedValue([]),
        listProposalAudit: vi.fn().mockResolvedValue([]),
      }),
    );

    await selectProposal(user);
    await user.click(screen.getByRole('button', { name: /show revision history/i }));
    expect(await screen.findByText('No revisions')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /show audit trail/i }));
    expect(await screen.findByText('No audit events')).toBeInTheDocument();
  });

  it('shows history, audit, and revision errors without replacing the latest revision', async () => {
    const user = userEvent.setup();
    const api = renderView(
      createApi({
        listProposalRevisions: vi
          .fn()
          .mockRejectedValueOnce(new ApiError(ErrorKind.SERVER))
          .mockResolvedValueOnce([REVISION_ONE]),
        getProposalRevision: vi.fn().mockRejectedValue(new ApiError(ErrorKind.BAD_REQUEST)),
        listProposalAudit: vi.fn().mockRejectedValue(new ApiError(ErrorKind.NETWORK)),
      }),
    );

    await selectProposal(user);

    await user.click(screen.getByRole('button', { name: /show revision history/i }));
    let alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(safeMessage(ErrorKind.SERVER));
    expect(screen.getByRole('heading', { name: 'Latest revision' })).toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: /retry/i }));
    await user.click(await screen.findByRole('button', { name: /Revision 1/i }));
    alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(safeMessage(ErrorKind.BAD_REQUEST));

    await user.click(screen.getByRole('button', { name: /show audit trail/i }));
    alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(safeMessage(ErrorKind.NETWORK));
    expect(screen.getByRole('heading', { name: 'Latest revision' })).toBeInTheDocument();
  });
});

describe('ProposalGovernance pagination and list states', () => {
  it('pages with the returned page, size, and total only', async () => {
    const user = userEvent.setup();
    const pageZero = {
      items: [PROPOSAL, { ...PROPOSAL, proposalKey: KEY_TWO, title: 'Second proposal' }],
      page: 0,
      size: 20,
      total: 45,
    };
    const pageOne = {
      items: [{ ...PROPOSAL, proposalKey: KEY_THREE, title: 'Third proposal' }],
      page: 1,
      size: 20,
      total: 45,
    };
    const listProposals = vi
      .fn()
      .mockResolvedValueOnce(pageZero)
      .mockResolvedValueOnce(pageOne)
      .mockResolvedValueOnce(pageZero);
    const api = renderView(createApi({ listProposals }));

    expect(await screen.findByText('Page 1 of 3 · 45 proposals')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Next page' }));

    expect(await screen.findByText('Page 2 of 3 · 45 proposals')).toBeInTheDocument();
    expect(screen.getByText('Third proposal')).toBeInTheDocument();
    expect(listProposals).toHaveBeenLastCalledWith({ page: 1, size: 20 });
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Previous page' }));

    expect(await screen.findByText('Page 1 of 3 · 45 proposals')).toBeInTheDocument();
    expect(listProposals).toHaveBeenLastCalledWith({ page: 0, size: 20 });
    expect(api.getLatestProposal).not.toHaveBeenCalled();
  });

  it('clears the selected detail when changing pages', async () => {
    const user = userEvent.setup();
    const pageZero = { ...PAGE, items: [PROPOSAL], total: 40 };
    const pageOne = { ...PAGE, items: [], page: 1, total: 40 };
    const listProposals = vi
      .fn()
      .mockResolvedValueOnce(pageZero)
      .mockResolvedValueOnce(pageOne);
    renderView(createApi({ listProposals }));

    await selectProposal(user);
    expect(screen.getByRole('heading', { name: 'Latest revision' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next page' }));

    expect(await screen.findByText('No proposals on this page')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Latest revision' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('No proposal selected')).toBeInTheDocument();
  });

  it('shows an out-of-range empty page with previous-page navigation', async () => {
    const user = userEvent.setup();
    const listProposals = vi
      .fn()
      .mockResolvedValueOnce({ ...PAGE, total: 40 })
      .mockResolvedValueOnce({ items: [], page: 1, size: 20, total: 5 });
    renderView(createApi({ listProposals }));

    await screen.findByText('Page 1 of 2 · 40 proposals');
    await user.click(screen.getByRole('button', { name: 'Next page' }));

    expect(
      await screen.findByText('Page 2 is beyond the available range · 5 proposals'),
    ).toBeInTheDocument();
    expect(screen.getByText('No proposals on this page')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  it('shows an explicit empty state when no proposals exist', async () => {
    renderView(
      createApi({
        listProposals: vi
          .fn()
          .mockResolvedValue({ items: [], page: 0, size: 20, total: 0 }),
      }),
    );

    expect(await screen.findByText('No proposals')).toBeInTheDocument();
    expect(
      screen.getByText('The control plane returned no governed proposals.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 1 · 0 proposals')).toBeInTheDocument();
  });

  it('shows a list error with safe text and retries only the list', async () => {
    const user = userEvent.setup();
    const listProposals = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(ErrorKind.FORBIDDEN))
      .mockResolvedValueOnce(PAGE);
    const api = renderView(createApi({ listProposals }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(safeMessage(ErrorKind.FORBIDDEN));
    expect(alert).toHaveTextContent(/TWIN_READ/i);
    expect(api.getLatestProposal).not.toHaveBeenCalled();

    await user.click(within(alert).getByRole('button', { name: /retry/i }));

    expect(await screen.findByText('Change payment routing')).toBeInTheDocument();
    expect(listProposals).toHaveBeenCalledTimes(2);
    expect(api.getLatestProposal).not.toHaveBeenCalled();
  });
});
