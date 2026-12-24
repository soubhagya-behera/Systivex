import { useId, useMemo } from 'react';
import { formatInstant, titleCaseType } from '../../lib/format.js';
import { Fact, text, truncationReason, DirectionLegend } from './impactBits.jsx';
import { EvidencePaths } from './EvidencePaths.jsx';
import { EmptyPanel } from '../StatePanels.jsx';

export function ImpactSection({ impact }) {
  const headingId = useId();
  const impacted = Array.isArray(impact?.impacted) ? impact.impacted : [];
  const startedFrom = Array.isArray(impact?.startedFrom) ? impact.startedFrom : [];
  const limits =
    impact?.limits && typeof impact.limits === 'object' ? impact.limits : null;

  const pathsByTarget = useMemo(() => {
    const grouped = new Map();
    const paths = Array.isArray(impact?.paths) ? impact.paths : [];
    paths.forEach((path, index) => {
      const key = path?.targetId ?? `unknown-${index}`;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(path);
    });
    return grouped;
  }, [impact]);

  const truncated = impact?.truncated === true;
  const cycle = impact?.cycleEncountered === true;

  return (
    <section className="analysis-section" aria-labelledby={headingId}>
      <div className="analysis-section__head">
        <div>
          <h2 className="analysis-section__title" id={headingId}>
            Impact findings
          </h2>
          <p className="hint">
            Potentially affected components from one read-only traversal. Starts are
            listed separately and are not counted as impacted.
          </p>
        </div>
        <span className="badge">GET /api/v1/twin/impact</span>
      </div>

      <dl className="analysis-facts">
        <Fact label="Impact computed at">
          <time dateTime={impact?.snapshotObservedAt || undefined}>
            {formatInstant(impact?.snapshotObservedAt)}
          </time>
        </Fact>
        <Fact label="Twin entities read">{text(impact?.entityCount)}</Fact>
        <Fact label="Twin relationships read">{text(impact?.relationshipCount)}</Fact>
        <Fact label="Traversal nodes">{text(impact?.nodeCount)}</Fact>
        <Fact label="Evidence paths">{text(impact?.pathCount)}</Fact>
        <Fact label="Max depth requested">{text(impact?.maxDepth)}</Fact>
      </dl>

      <div className="analysis-flags">
        <div className="analysis-flag" data-tone={truncated ? 'warn' : 'ok'}>
          <strong>{truncated ? 'Truncated' : 'No truncation reported'}</strong>
          <span>
            {truncated
              ? `Reason: ${truncationReason(impact?.truncationReason)}.`
              : 'No completeness is implied when truncation is not reported.'}
          </span>
        </div>
        <div className="analysis-flag" data-tone={cycle ? 'warn' : 'neutral'}>
          <strong>{cycle ? 'Cycle encountered' : 'No cycle reported'}</strong>
          <span>
            {cycle
              ? 'A directed cycle was detected and that path expansion was stopped.'
              : 'No directed cycle was reported for this traversal.'}
          </span>
        </div>
      </div>

      <div className="analysis-limits">
        <span className="analysis-limits__label">Traversal limits</span>
        {limits ? (
          <span>
            Starts {text(limits.maxStarts)} · allowed depth{' '}
            {text(limits.maxDepthAllowed)} · nodes {text(limits.maxNodes)} · paths{' '}
            {text(limits.maxPaths)}
          </span>
        ) : (
          <span>Limits not reported.</span>
        )}
      </div>

      <p className="analysis-note">
        {text(impact?.note, 'No impact advisory note was provided.')}
      </p>

      <h3 className="analysis-subtitle">Analysis starts ({startedFrom.length})</h3>
      {startedFrom.length === 0 ? (
        <p className="hint">No analysis starts were reported.</p>
      ) : (
        <ul className="analysis-starts">
          {startedFrom.map((start, index) => (
            <li key={start?.id ?? index}>
              <span className="analysis-starts__name">{text(start?.name)}</span>{' '}
              <span className="badge">{titleCaseType(start?.type)}</span>{' '}
              <span className="mono">{text(start?.externalRef ?? start?.id)}</span>
            </li>
          ))}
        </ul>
      )}

      <h3 className="analysis-subtitle">Impacted entities ({impacted.length})</h3>
      {impacted.length === 0 ? (
        <EmptyPanel
          title="No impacted entities"
          body="The impact analysis reported no affected entities outside the analysis starts."
        />
      ) : (
        <ul className="analysis-entity-list" aria-label="Impacted entities">
          {impacted.map((entity, index) => {
            const name = text(entity?.name, 'Unnamed entity');
            return (
              <li className="analysis-entity" key={entity?.id ?? index}>
                <div className="analysis-entity__head">
                  <h4 className="analysis-entity__name">{name}</h4>
                  <span className="badge badge--type">{titleCaseType(entity?.type)}</span>
                </div>
                <dl className="analysis-facts analysis-facts--compact">
                  <Fact label="Type">{titleCaseType(entity?.type)}</Fact>
                  <Fact label="External ref">
                    <span className="mono">
                      {text(entity?.externalRef, 'No external reference')}
                    </span>
                  </Fact>
                  <Fact label="Depth">{text(entity?.depth)}</Fact>
                  <Fact label="Via start">
                    <span className="mono">{text(entity?.viaStart)}</span>
                  </Fact>
                </dl>
                <EvidencePaths
                  entityName={name}
                  paths={pathsByTarget.get(entity?.id) ?? []}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
