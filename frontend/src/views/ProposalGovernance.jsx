import { useCallback, useRef, useState } from 'react';
import { EmptyPanel, ErrorPanel, LoadingPanel } from '../components/StatePanels.jsx';
import { useAsyncResource } from '../hooks/useAsyncResource.js';
import { ErrorKind } from '../api/errors.js';
import { ProposalDetail } from '../components/proposals/ProposalDetail.jsx';
import { ProposalDraftForm, storedToDraftOperations } from '../components/proposals/ProposalDraftForm.jsx';
import { ProposalList, Pagination } from '../components/proposals/ProposalListPanel.jsx';
import {
  MUTATION_CONFLICT_HINT,
  mutationForbiddenHint,
  ProposalLifecycleActions,
  TERMINAL_STATUSES
} from '../components/proposals/ProposalLifecycleActions.jsx';
import { ProposalPanels } from '../components/proposals/ProposalPanels.jsx';

const PAGE_SIZE = 20;

const ERROR_HINT = {
  [ErrorKind.BAD_REQUEST]:
    'The proposal request was invalid. This view sends only the approved read paths and list page parameters.',
  [ErrorKind.UNAUTHORIZED]:
    'The proposal read was rejected. Provide a fresh bearer token and retry.',
  [ErrorKind.FORBIDDEN]:
    'Proposal reads require the TWIN_READ role. No write or approval request was attempted.',
  [ErrorKind.NOT_FOUND]:
    'The selected proposal or revision was not found. It may have been removed from the control plane.',
  [ErrorKind.UNEXPECTED]:
    'The proposal response was malformed, so no partial record is shown.',
};

export function ProposalGovernance({ proposalApi, entities = [], relationships = [] }) {
  const [pageNumber, setPageNumber] = useState(0);
  const [selectedKey, setSelectedKey] = useState(null);
  const [panel, setPanel] = useState('none');
  const [revisionNumber, setRevisionNumber] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showAmend, setShowAmend] = useState(false);
  const [mutating, setMutating] = useState(null);
  const [mutationError, setMutationError] = useState(null);
  const [override, setOverride] = useState(null);
  const [reasonAction, setReasonAction] = useState(null);
  const [reasonText, setReasonText] = useState('');

  const list = useAsyncResource(
    () => proposalApi.listProposals({ page: pageNumber, size: PAGE_SIZE }),
    [proposalApi, pageNumber],
  );

  const latest = useAsyncResource(
    () => (selectedKey ? proposalApi.getLatestProposal(selectedKey) : null),
    [proposalApi, selectedKey],
  );

  const history = useAsyncResource(
    () =>
      selectedKey && panel === 'history'
        ? proposalApi.listProposalRevisions(selectedKey)
        : null,
    [proposalApi, selectedKey, panel],
  );

  const audit = useAsyncResource(
    () =>
      selectedKey && panel === 'audit'
        ? proposalApi.listProposalAudit(selectedKey)
        : null,
    [proposalApi, selectedKey, panel],
  );

  const revision = useAsyncResource(
    () =>
      selectedKey && revisionNumber !== null
        ? proposalApi.getProposalRevision(selectedKey, revisionNumber)
        : null,
    [proposalApi, selectedKey, revisionNumber],
  );

  const fetchedLatest =
    latest.data && latest.data.proposalKey === selectedKey ? latest.data : null;
  const latestData =
    override && override.proposalKey === selectedKey ? override : fetchedLatest;
  const latestLoading = Boolean(selectedKey) && !latest.error && !latestData;

  const historyData =
    panel === 'history' && Array.isArray(history.data) ? history.data : null;
  const auditData = panel === 'audit' && Array.isArray(audit.data) ? audit.data : null;

  const revisionData =
    revision.data &&
    revision.data.proposalKey === selectedKey &&
    revision.data.revisionNumber === revisionNumber
      ? revision.data
      : null;

  const page = list.status === 'success' ? list.data : null;
  const listLoading = !list.error && !page;

  const selectProposal = useCallback((key) => {
    setSelectedKey(key);
    setPanel('none');
    setRevisionNumber(null);
    setOverride(null);
    setShowAmend(false);
    setReasonAction(null);
    setReasonText('');
    setMutationError(null);
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedKey(null);
    setPanel('none');
    setRevisionNumber(null);
    setOverride(null);
    setShowAmend(false);
    setReasonAction(null);
    setReasonText('');
  }, []);

  const changePage = useCallback((next) => {
    setSelectedKey(null);
    setPanel('none');
    setRevisionNumber(null);
    setOverride(null);
    setShowAmend(false);
    setReasonAction(null);
    setReasonText('');
    setPageNumber(next);
  }, []);

  const runMutation = useCallback(
    async (action, request) => {
      setMutating(action);
      setMutationError(null);
      try {
        const result = await request();
        setOverride(result);
        list.reload();
        if (panel === 'history') history.reload();
        if (panel === 'audit') audit.reload();
        setReasonAction(null);
        setReasonText('');
        setShowAmend(false);
        return result;
      } catch (error) {
        setMutationError({ action, error });
        return null;
      } finally {
        setMutating(null);
      }
    },
    [list, history, audit, panel]
  );

  const togglePanel = useCallback((next) => {
    setPanel((current) => (current === next ? 'none' : next));
  }, []);

  const latestHint = ERROR_HINT[latest.error?.kind] ?? null;
  const listHint = ERROR_HINT[list.error?.kind] ?? null;
  const historyHint = ERROR_HINT[history.error?.kind] ?? null;
  const auditHint = ERROR_HINT[audit.error?.kind] ?? null;
  const revisionHint = ERROR_HINT[revision.error?.kind] ?? null;

  return (
    <div>
      <div className="view-header">
        <div>
          <h1 className="view-header__title">Proposal Governance</h1>
          <p className="view-header__hint">
            Governed proposal records and lifecycle actions. Entering this view loads
            only the first proposal page; proposal details, revisions, and audit
            evidence load only after you select them.
          </p>
        </div>
        <button
          type="button"
          className="btn btn--primary"
          aria-expanded={showCreate}
          onClick={() => setShowCreate((current) => !current)}
        >
          New Proposal
        </button>
      </div>

      <div className="notice" role="note">
        <strong>Governed actions.</strong> Create, amend, assess, submit, withdraw,
        approve, and reject are available by proposal status and server-enforced
        role (TWIN_ANALYZE / TWIN_APPROVER, Separation of Duties). An APPROVED
        record is terminal and executes nothing.
      </div>

      {mutationError ? (
        <ErrorPanel
          error={mutationError.error}
          hint={
            mutationError.error?.kind === ErrorKind.CONFLICT
              ? MUTATION_CONFLICT_HINT
              : null
          }
          forbiddenHint={mutationForbiddenHint(mutationError.action)}
        />
      ) : null}

      {showCreate ? (
        <ProposalDraftForm
          entities={entities}
          submitLabel="Create proposal"
          busy={mutating === 'create'}
          onCancel={() => setShowCreate(false)}
          onSubmit={async (payload) => {
            const created = await runMutation('create', () =>
              proposalApi.createProposal(payload)
            );
            if (created) {
              setShowCreate(false);
              setSelectedKey(created.proposalKey);
              setPanel('none');
              setRevisionNumber(null);
              setOverride(created);
            }
          }}
        />
      ) : null}

      {list.error ? (
        <ErrorPanel error={list.error} onRetry={list.reload} hint={listHint} />
      ) : listLoading || !page ? (
        <LoadingPanel label="Loading proposal page" />
      ) : (
        <>
          {page.items.length === 0 ? (
            <EmptyPanel
              title={page.total === 0 ? 'No proposals' : 'No proposals on this page'}
              body={
                page.total === 0
                  ? 'The control plane returned no governed proposals.'
                  : 'The server returned an empty page. Use Previous page to return to an available page.'
              }
            />
          ) : (
            <ProposalList
              page={page}
              selectedKey={selectedKey}
              onSelect={selectProposal}
            />
          )}
          <Pagination
            page={page}
            onPrevious={() => changePage(page.page - 1)}
            onNext={() => changePage(page.page + 1)}
            busy={listLoading}
          />
        </>
      )}

      {selectedKey ? (
        <section className="proposal-selection" aria-label="Selected proposal">
          <div className="analysis-action proposal-selection__head">
            <div className="analysis-selection">
              <span className="analysis-selection__label">Selected proposal</span>
              <span className="mono proposal-hash">{selectedKey}</span>
              <button type="button" className="btn" onClick={clearSelection}>
                Clear selection
              </button>
            </div>
            <div className="proposal-actions">
              <button
                type="button"
                className="btn"
                aria-expanded={panel === 'history'}
                onClick={() => togglePanel('history')}
              >
                {panel === 'history' ? 'Hide revision history' : 'Show revision history'}
              </button>
              <button
                type="button"
                className="btn"
                aria-expanded={panel === 'audit'}
                onClick={() => togglePanel('audit')}
              >
                {panel === 'audit' ? 'Hide audit trail' : 'Show audit trail'}
              </button>
            </div>
          </div>

          {latest.error ? (
            <ErrorPanel error={latest.error} onRetry={latest.reload} hint={latestHint} />
          ) : latestLoading ? (
            <LoadingPanel label="Loading latest proposal revision" />
          ) : latestData ? (
            <>
              <ProposalDetail heading="Latest revision" proposal={latestData} />

              <ProposalLifecycleActions
                latestData={latestData}
                selectedKey={selectedKey}
                proposalApi={proposalApi}
                mutating={mutating}
                runMutation={runMutation}
                showAmend={showAmend}
                setShowAmend={setShowAmend}
                reasonAction={reasonAction}
                reasonText={reasonText}
                setReasonAction={setReasonAction}
                setReasonText={setReasonText}
              />

              {showAmend && !TERMINAL_STATUSES.has(latestData.status) ? (
                <ProposalDraftForm
                  entities={entities}
                  initialTitle={latestData.title}
                  initialDescription={latestData.description ?? ''}
                  initialOperations={storedToDraftOperations(
                    latestData.operations,
                    entities
                  )}
                  submitLabel="Amend proposal"
                  busy={mutating === 'amend'}
                  onCancel={() => setShowAmend(false)}
                  onSubmit={async (payload) => {
                    await runMutation('amend', () =>
                      proposalApi.amendProposal(selectedKey, payload)
                    );
                  }}
                />
              ) : null}

              <ProposalPanels
                panel={panel}
                history={history}
                historyData={historyData}
                historyHint={historyHint}
                audit={audit}
                auditData={auditData}
                auditHint={auditHint}
                revision={revision}
                revisionData={revisionData}
                revisionHint={revisionHint}
                revisionNumber={revisionNumber}
                setRevisionNumber={setRevisionNumber}
              />
            </>
          ) : null}

        </section>
      ) : page ? (
        <EmptyPanel
          title="No proposal selected"
          body="Select a proposal from the list to load its latest revision. Revision history and audit data remain unrequested until you choose them."
        />
      ) : null}
    </div>
  );
}
