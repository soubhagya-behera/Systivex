import { CitedEvidenceList } from './CitedEvidenceList.jsx';

function CandidateCard({ candidate }) {
  return (
    <article className="claims-candidate">
      <p className="claims-candidate__statement">{candidate.statement}</p>
      <div className="claims-candidate__meta">
        <span className="badge badge--type">{candidate.category}</span>
        <span className="badge">{candidate.qualification}</span>
        {candidate.evidenceReferences.map((ref) => (
          <span key={ref} className="badge badge--ref mono">
            {ref}
          </span>
        ))}
      </div>
      {candidate.limitations?.length > 0 ? (
        <ul className="claims-limitations">
          {candidate.limitations.map((limitation, index) => (
            <li key={index}>{limitation}</li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

/**
 * Renders one PR 5A CandidateClaimResponse. Advisory-only by construction:
 * there is deliberately no accept/approve/apply/execute control anywhere in
 * this panel, and rejected claim text is absent by server contract (only
 * failure-class counts are shown).
 */
export function ClaimsResultPanel({ response }) {
  const rejectedEntries = Object.entries(response.summary.rejectedByFailureClass ?? {});

  return (
    <div className="claims-result">
      <section className="notice claims-notice" role="note" aria-label="Advisory and non-entailment notice">
        <strong>Advisory &amp; Non-Entailment Notice.</strong>{' '}
        <span>{response.nonEntailmentNotice}</span>
        <div className="claims-notice__badges">
          <span className="badge">Advisory Only</span>
          <span className="badge">Human Review Required — No Execution</span>
        </div>
      </section>

      <section className="analysis-section" aria-label="Packet summary">
        <h3 className="analysis-subtitle">Packet summary</h3>
        <dl className="claims-summary-grid">
          <div>
            <dt>Packet</dt>
            <dd className="mono">{response.packetRef}</dd>
          </div>
          <div>
            <dt>Mode</dt>
            <dd>{response.mode}</dd>
          </div>
          <div>
            <dt>Generation status</dt>
            <dd>{response.generationStatus}</dd>
          </div>
          <div>
            <dt>Total evidence items</dt>
            <dd>{response.packetSummary.totalItems}</dd>
          </div>
          <div>
            <dt>Omissions</dt>
            <dd>{response.packetSummary.omissionCount}</dd>
          </div>
          <div>
            <dt>Truncated</dt>
            <dd>{response.packetSummary.truncated ? 'Yes' : 'No'}</dd>
          </div>
        </dl>
        {response.packetSummary.omissions?.length > 0 ? (
          <ul className="claims-omissions">
            {response.packetSummary.omissions.map((omission, index) => (
              <li key={index}>
                <span className="badge">{omission.sourceFamily}</span>{' '}
                <span className="badge">{omission.status}</span> {omission.reason}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="analysis-section" aria-label="Validated candidate claims">
        <h3 className="analysis-subtitle">
          Validated candidate claims ({response.candidates.length})
        </h3>
        {response.candidates.length === 0 ? (
          <p className="hint" role="status">
            No candidate passed deterministic validation in this run. This is
            not evidence that the twin is correct or incorrect.
          </p>
        ) : (
          <div className="claims-candidates">
            {response.candidates.map((candidate, index) => (
              <CandidateCard key={index} candidate={candidate} />
            ))}
          </div>
        )}
      </section>

      <section className="analysis-section" aria-label="Rejected summary">
        <h3 className="analysis-subtitle">Validation summary</h3>
        <dl className="claims-summary-grid">
          <div>
            <dt>Claims parsed</dt>
            <dd>{response.summary.claimsParsed}</dd>
          </div>
          <div>
            <dt>Claims valid</dt>
            <dd>{response.summary.claimsValid}</dd>
          </div>
          <div>
            <dt>Claims invalid</dt>
            <dd>{response.summary.claimsInvalid}</dd>
          </div>
        </dl>
        {rejectedEntries.length > 0 ? (
          <ul className="claims-rejected">
            {rejectedEntries.map(([failureClass, count]) => (
              <li key={failureClass}>
                <span className="badge">{failureClass}</span> {count}
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">No candidates were rejected in this run.</p>
        )}
        <p className="hint">
          Rejected candidate statements are intentionally withheld by the
          server; only these failure-class counts are returned.
        </p>
      </section>

      <section className="analysis-section" aria-label="Cited evidence">
        <h3 className="analysis-subtitle">Cited evidence ({response.citedEvidence.length})</h3>
        <CitedEvidenceList items={response.citedEvidence} />
      </section>
    </div>
  );
}
