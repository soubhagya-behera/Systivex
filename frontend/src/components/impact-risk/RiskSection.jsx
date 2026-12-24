import { useId } from 'react';
import { formatInstant, titleCaseType } from '../../lib/format.js';
import { Fact, text } from './impactBits.jsx';
import { EmptyPanel } from '../StatePanels.jsx';

export function RiskSection({ risk }) {
  const headingId = useId();
  const risks = Array.isArray(risk?.risks) ? risk.risks : [];

  return (
    <section className="analysis-section" aria-labelledby={headingId}>
      <div className="analysis-section__head">
        <div>
          <h2 className="analysis-section__title" id={headingId}>
            Risk findings
          </h2>
          <p className="hint">
            Advisory classification in the backend&apos;s severity order. This view
            does not re-sort risk entries.
          </p>
        </div>
        <span className="badge">GET /api/v1/twin/risk</span>
      </div>

      <dl className="analysis-facts">
        <Fact label="Risk computed at">
          <time dateTime={risk?.snapshotObservedAt || undefined}>
            {formatInstant(risk?.snapshotObservedAt)}
          </time>
        </Fact>
        <Fact label="Taxonomy">{text(risk?.taxonomyVersion)}</Fact>
        <Fact label="Twin entities read">{text(risk?.entityCount)}</Fact>
        <Fact label="Twin relationships read">{text(risk?.relationshipCount)}</Fact>
        <Fact label="Max depth requested">{text(risk?.maxDepth)}</Fact>
      </dl>

      <div className="notice" role="note">
        <strong>Risk completeness caveat.</strong> The risk response has no truncation
        or cycle fields. This view cannot verify risk completeness or whether risk
        traversal was truncated.
      </div>

      <p className="hint">
        <strong>Uncertain</strong> means the evidence needed to judge is missing or
        stale. <strong>Stale</strong> means runtime evidence is older than 30 minutes,
        or absent for a service. They are separate flags; stale evidence is also
        treated as uncertain.
      </p>

      <p className="analysis-note">
        {text(risk?.note, 'No risk advisory note was provided.')}
      </p>

      <h3 className="analysis-subtitle">Risk entries ({risks.length})</h3>
      {risks.length === 0 ? (
        <EmptyPanel
          title="No risk entries"
          body="The risk assessment reported no entries outside the analysis starts."
        />
      ) : (
        <ol
          className="risk-list"
          aria-label="Risk entries in backend severity order"
        >
          {risks.map((entry, index) => {
            const level = text(entry?.level, 'NOT REPORTED');
            const reasons = Array.isArray(entry?.reasons) ? entry.reasons : [];
            return (
              <li className="risk-entry" key={entry?.id ?? index}>
                <div className="risk-entry__head">
                  <div>
                    <h4 className="risk-entry__name">
                      {text(entry?.name, 'Unnamed entity')}
                    </h4>
                    <span className="mono">
                      {text(entry?.externalRef, 'No external reference')}
                    </span>
                  </div>
                  <span
                    className="badge risk-level"
                    data-level={text(entry?.level, 'unknown').toLowerCase()}
                  >
                    {level}
                  </span>
                </div>

                <dl className="analysis-facts analysis-facts--compact">
                  <Fact label="Type">{titleCaseType(entry?.type)}</Fact>
                  <Fact label="Depth">{text(entry?.depth)}</Fact>
                  <Fact label="Via start">
                    <span className="mono">{text(entry?.viaStart)}</span>
                  </Fact>
                  <Fact label="Uncertain">{entry?.uncertain === true ? 'Yes' : 'No'}</Fact>
                  <Fact label="Stale">{entry?.stale === true ? 'Yes' : 'No'}</Fact>
                </dl>

                <h5 className="analysis-reasons__title">Reasons</h5>
                {reasons.length === 0 ? (
                  <p className="hint">No reasons were reported.</p>
                ) : (
                  <ul className="analysis-reasons">
                    {reasons.map((reason, reasonIndex) => (
                      <li key={`${reasonIndex}-${String(reason)}`}>{String(reason)}</li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
