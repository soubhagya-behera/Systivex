import { useId } from 'react';
import { Fact, Hash, Instant, JsonBlock, StatusBadge, text } from './proposalBits.jsx';

export function ProposalDetail({ heading, proposal }) {
  const headingId = useId();

  return (
    <section className="analysis-section proposal-detail" aria-labelledby={headingId}>
      <div className="analysis-section__head">
        <div>
          <h2 className="analysis-section__title" id={headingId}>
            {heading}
          </h2>
          <p className="hint">
            One stored proposal revision, displayed without change. This view does not
            advance, approve, reject, or execute a proposal.
          </p>
        </div>
        <StatusBadge status={proposal.status} />
      </div>

      <dl className="analysis-facts">
        <Fact label="Proposal key">
          <span className="mono proposal-hash">{proposal.proposalKey}</span>
        </Fact>
        <Fact label="Revision number">{proposal.revisionNumber}</Fact>
        <Fact label="Status">{proposal.status}</Fact>
        <Fact label="Title">
          <span className="proposal-text">{proposal.title}</span>
        </Fact>
        <Fact label="Description">
          <span className="proposal-text">{text(proposal.description)}</span>
        </Fact>
        <Fact label="Operations hash">
          <Hash value={proposal.operationsHash} />
        </Fact>
        <Fact label="Assessment hash">
          <Hash value={proposal.assessmentHash} />
        </Fact>
        <Fact label="Policy decision">{text(proposal.policyDecision)}</Fact>
        <Fact label="Policy version">{text(proposal.policyVersion)}</Fact>
        <Fact label="Risk taxonomy">{text(proposal.riskTaxonomy)}</Fact>
        <Fact label="Twin fingerprint">
          <Hash value={proposal.twinFingerprint} />
        </Fact>
        <Fact label="Snapshot observed at">
          <Instant value={proposal.snapshotObservedAt} />
        </Fact>
        <Fact label="Proposer issuer">{text(proposal.proposerIssuer)}</Fact>
        <Fact label="Proposer subject">
          <span className="mono">{text(proposal.proposerSubject)}</span>
        </Fact>
        <Fact label="Approver issuer">{text(proposal.approverIssuer)}</Fact>
        <Fact label="Approver subject">
          <span className="mono">{text(proposal.approverSubject)}</span>
        </Fact>
        <Fact label="Reason">
          <span className="proposal-text">{text(proposal.reason)}</span>
        </Fact>
        <Fact label="Expires at">
          <Instant value={proposal.expiresAt} />
        </Fact>
        <Fact label="Created at">
          <Instant value={proposal.createdAt} />
        </Fact>
        <Fact label="Updated at">
          <Instant value={proposal.updatedAt} />
        </Fact>
      </dl>

      <h3 className="analysis-subtitle">Operations document</h3>
      <JsonBlock
        label="Proposal operations (JSON)"
        value={proposal.operations}
        description="Operations document"
      />

      <h3 className="analysis-subtitle">Assessment document</h3>
      <JsonBlock
        label="Proposal assessment (JSON)"
        value={proposal.assessment}
        description="Assessment document"
      />

      <p className="hint">
        Json documents and all text are rendered inertly as plain text. Hashes are
        shown as stored and are not recomputed here.
      </p>
    </section>
  );
}
