import { EmptyPanel, ErrorPanel, LoadingPanel } from '../StatePanels.jsx';
import { formatInstant } from '../../lib/format.js';
import { Fact, Hash, Instant, StatusBadge, text } from './proposalBits.jsx';
import { ProposalDetail } from './ProposalDetail.jsx';

export function ProposalPanels({
  panel, history, historyData, historyHint, audit, auditData, auditHint,
  revision, revisionData, revisionHint, revisionNumber, setRevisionNumber
}) {
  return (
    <>
          {panel === 'history' ? (
            <section
              className="analysis-section proposal-panel"
              aria-label="Revision history"
            >
              <div className="analysis-section__head">
                <div>
                  <h2 className="analysis-section__title">Revision history</h2>
                  <p className="hint">
                    The server&apos;s unpaginated revision list, displayed in returned
                    order. Choose a revision to load its stored detail.
                  </p>
                </div>
                <span className="badge">GET /revisions</span>
              </div>

              {history.error ? (
                <ErrorPanel
                  error={history.error}
                  onRetry={history.reload}
                  hint={historyHint}
                />
              ) : historyData === null ? (
                <LoadingPanel label="Loading proposal revision history" />
              ) : historyData.length === 0 ? (
                <EmptyPanel
                  title="No revisions"
                  body="The server returned an empty revision history for this proposal."
                />
              ) : (
                <ul className="list proposal-history" aria-label="Proposal revisions">
                  {historyData.map((item) => (
                    <li key={`${item.proposalKey}:${item.revisionNumber}`}>
                      <button
                        type="button"
                        className="list__item proposal-history__item"
                        aria-pressed={item.revisionNumber === revisionNumber}
                        onClick={() => setRevisionNumber(item.revisionNumber)}
                      >
                        <span className="proposal-list__head">
                          <span className="list__name">
                            Revision {item.revisionNumber}
                          </span>
                          <StatusBadge status={item.status} />
                        </span>
                        <span className="list__meta proposal-list__meta">
                          <span>Created {formatInstant(item.createdAt)}</span>
                          <span>Updated {formatInstant(item.updatedAt)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          {panel === 'history' && revisionNumber !== null ? (
            revision.error ? (
              <ErrorPanel
                error={revision.error}
                onRetry={revision.reload}
                hint={revisionHint}
              />
            ) : revisionData ? (
              <ProposalDetail
                heading={`Revision ${revisionData.revisionNumber}`}
                proposal={revisionData}
              />
            ) : (
              <LoadingPanel label={`Loading proposal revision ${revisionNumber}`} />
            )
          ) : null}

          {panel === 'audit' ? (
            <section className="analysis-section proposal-panel" aria-label="Audit trail">
              <div className="analysis-section__head">
                <div>
                  <h2 className="analysis-section__title">Audit trail</h2>
                  <p className="hint">
                    Server-ordered audit evidence for this proposal. This is not a
                    chain verification result; use Audit Integrity for that check.
                  </p>
                </div>
                <span className="badge">GET /audit</span>
              </div>

              {audit.error ? (
                <ErrorPanel error={audit.error} onRetry={audit.reload} hint={auditHint} />
              ) : auditData === null ? (
                <LoadingPanel label="Loading proposal audit trail" />
              ) : auditData.length === 0 ? (
                <EmptyPanel
                  title="No audit events"
                  body="The server returned an empty audit trail for this proposal."
                />
              ) : (
                <ol className="proposal-audit" aria-label="Proposal audit events">
                  {auditData.map((event) => (
                    <li className="proposal-audit__item" key={event.id}>
                      <div className="proposal-audit__head">
                        <span className="mono">Sequence {event.seq}</span>
                        <span className="badge">{event.action}</span>
                        <span
                          className="badge"
                          data-outcome={String(event.outcome).toLowerCase()}
                        >
                          {event.outcome}
                        </span>
                        <Instant value={event.occurredAt} />
                      </div>
                      <dl className="analysis-facts analysis-facts--compact">
                        <Fact label="Event ID">
                          <span className="mono proposal-hash">{event.id}</span>
                        </Fact>
                        <Fact label="Sequence">{event.seq}</Fact>
                        <Fact label="Occurred at">
                          <Instant value={event.occurredAt} />
                        </Fact>
                        <Fact label="Actor issuer">{text(event.actorIssuer)}</Fact>
                        <Fact label="Actor subject">
                          <span className="mono">{event.actorSubject}</span>
                        </Fact>
                        <Fact label="Action">{event.action}</Fact>
                        <Fact label="Outcome">{event.outcome}</Fact>
                        <Fact label="Proposal key">
                          <span className="mono proposal-hash">{event.proposalKey}</span>
                        </Fact>
                        <Fact label="Revision number">{event.revisionNumber}</Fact>
                        <Fact label="Operations hash">
                          <Hash value={event.operationsHash} />
                        </Fact>
                        <Fact label="Assessment hash">
                          <Hash value={event.assessmentHash} />
                        </Fact>
                        <Fact label="Reason">
                          <span className="proposal-text">{text(event.reason)}</span>
                        </Fact>
                        <Fact label="Correlation ID">
                          <span className="mono">{text(event.correlationId)}</span>
                        </Fact>
                        <Fact label="Previous hash">
                          <Hash value={event.prevHash} />
                        </Fact>
                        <Fact label="Event hash">
                          <Hash value={event.eventHash} />
                        </Fact>
                      </dl>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          ) : null}
    </>
  );
}
