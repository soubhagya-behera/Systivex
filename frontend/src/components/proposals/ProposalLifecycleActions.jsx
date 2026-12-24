const MUTATION_FORBIDDEN_HINT_ANALYZE =
  'This action requires TWIN_ANALYZE. Amending or withdrawing also requires being the original proposer or a TWIN_ADMIN. The server enforces this; no change was made.';
const MUTATION_FORBIDDEN_HINT_APPROVER =
  'This action requires the explicit TWIN_APPROVER role (never inherited from TWIN_ADMIN), and Separation of Duties forbids deciding your own proposal. No decision was recorded.';
export const MUTATION_CONFLICT_HINT =
  'The proposal conflicts with the current state — stale revision or hashes, expired assessment, twin changed since assessment, policy DENY, or a concurrent modification. Refetch the proposal and retry.';
export const TERMINAL_STATUSES = new Set(['APPROVED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'SUPERSEDED']);

export function mutationForbiddenHint(action) {
  return action === 'approve' || action === 'reject'
    ? MUTATION_FORBIDDEN_HINT_APPROVER
    : MUTATION_FORBIDDEN_HINT_ANALYZE;
}

export function ProposalLifecycleActions({
  latestData,
  selectedKey,
  proposalApi,
  mutating,
  runMutation,
  showAmend,
  setShowAmend,
  reasonAction,
  reasonText,
  setReasonAction, setReasonText
}) {
  return (
    <>
              {TERMINAL_STATUSES.has(latestData.status) ? (
                <p className="notice" role="note">
                  Terminal status ({latestData.status}): no further actions are
                  available.
                  {latestData.status === 'APPROVED'
                    ? ' An APPROVED record is terminal and executes nothing.'
                    : null}
                </p>
              ) : (
                <div className="proposal-actions" aria-label="Proposal lifecycle actions">
                  {latestData.status === 'DRAFT' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn--primary"
                        disabled={mutating !== null}
                        onClick={() =>
                          void runMutation('assess', () =>
                            proposalApi.assessProposal(selectedKey)
                          )
                        }
                      >
                        Assess
                      </button>
                      <button
                        type="button"
                        className="btn"
                        aria-expanded={showAmend}
                        disabled={mutating !== null}
                        onClick={() => setShowAmend((current) => !current)}
                      >
                        Amend
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={mutating !== null}
                        onClick={() => {
                          setReasonAction('withdraw');
                          setReasonText('');
                        }}
                      >
                        Withdraw
                      </button>
                    </>
                  ) : null}
                  {latestData.status === 'ASSESSED' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn--primary"
                        disabled={mutating !== null}
                        onClick={() =>
                          void runMutation('submit', () =>
                            proposalApi.submitProposal(selectedKey, {
                              revisionNumber: latestData.revisionNumber,
                              operationsHash: latestData.operationsHash,
                              assessmentHash: latestData.assessmentHash
                            })
                          )
                        }
                      >
                        Submit for Approval
                      </button>
                      <button
                        type="button"
                        className="btn"
                        aria-expanded={showAmend}
                        disabled={mutating !== null}
                        onClick={() => setShowAmend((current) => !current)}
                      >
                        Amend
                      </button>
                    </>
                  ) : null}
                  {latestData.status === 'AWAITING_APPROVAL' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn--primary"
                        disabled={mutating !== null}
                        onClick={() => {
                          setReasonAction('approve');
                          setReasonText('');
                        }}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={mutating !== null}
                        onClick={() => {
                          setReasonAction('reject');
                          setReasonText('');
                        }}
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        className="btn"
                        aria-expanded={showAmend}
                        disabled={mutating !== null}
                        onClick={() => setShowAmend((current) => !current)}
                      >
                        Amend
                      </button>
                    </>
                  ) : null}
                </div>
              )}

              {reasonAction ? (
                <form
                  className="analysis-section proposal-draft-form"
                  aria-label={`${reasonAction} proposal`}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const action = reasonAction;
                    const reason = reasonText.trim();
                    if (action === 'withdraw') {
                      void runMutation('withdraw', () =>
                        proposalApi.withdrawProposal(selectedKey, {
                          reason: reason || undefined
                        })
                      );
                    } else if (action === 'approve') {
                      void runMutation('approve', () =>
                        proposalApi.approveProposal(selectedKey, { reason })
                      );
                    } else if (action === 'reject') {
                      void runMutation('reject', () =>
                        proposalApi.rejectProposal(selectedKey, { reason })
                      );
                    }
                  }}
                >
                  <div className="form-row">
                    <label className="field-label" htmlFor="proposal-action-reason">
                      {reasonAction === 'withdraw'
                        ? 'Withdrawal reason (optional)'
                        : reasonAction === 'approve'
                          ? 'Approval reason (required)'
                          : 'Rejection reason (required)'}
                    </label>
                    <input
                      id="proposal-action-reason"
                      className="input"
                      value={reasonText}
                      maxLength={1024}
                      disabled={mutating !== null}
                      onChange={(event) => setReasonText(event.target.value)}
                    />
                  </div>
                  {reasonAction === 'approve' ? (
                    <p className="hint">
                      Approval is terminal and executes nothing.
                    </p>
                  ) : null}
                  <div className="proposal-actions">
                    <button
                      type="submit"
                      className="btn btn--primary"
                      disabled={
                        mutating !== null ||
                        (reasonAction !== 'withdraw' && reasonText.trim().length === 0)
                      }
                    >
                      {reasonAction === 'withdraw'
                        ? 'Confirm withdraw'
                        : reasonAction === 'approve'
                          ? 'Confirm approve'
                          : 'Confirm reject'}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={mutating !== null}
                      onClick={() => {
                        setReasonAction(null);
                        setReasonText('');
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : null}
    </>
  );
}
