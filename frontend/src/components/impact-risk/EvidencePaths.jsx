import { useId, useState } from 'react';
import { titleCaseType } from '../../lib/format.js';
import { DirectionLegend, Fact, text } from './impactBits.jsx';

export function EvidencePaths({ entityName, paths }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className="analysis-disclosure">
      <button
        type="button"
        className="analysis-disclosure__toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? 'Hide' : 'Show'} evidence paths for {entityName} ({paths.length})
      </button>
      {open ? (
        <div className="analysis-disclosure__body" id={panelId}>
          <p className="hint">
            Each path is a complete ordered evidence chain. Direction describes how
            the stored relationship was traversed, not confirmed breakage.
          </p>
          <DirectionLegend />
          {paths.length === 0 ? (
            <p className="hint">No evidence path was included for this entity.</p>
          ) : (
            paths.map((path, pathIndex) => {
              const steps = Array.isArray(path?.steps) ? path.steps : [];
              return (
                <article
                  className="analysis-path"
                  key={`${pathIndex}-${path?.targetId ?? 'path'}`}
                >
                  <h4 className="analysis-path__title">
                    Path {pathIndex + 1} · target{' '}
                    <span className="mono">
                      {text(path?.targetExternalRef ?? path?.targetId)}
                    </span>{' '}
                    · depth {text(path?.depth)}
                  </h4>
                  <p className="analysis-explanation">
                    {text(
                      path?.explanation,
                      'No explanation was provided for this evidence path.',
                    )}
                  </p>
                  {steps.length === 0 ? (
                    <p className="hint">No ordered steps were included for this path.</p>
                  ) : (
                    <ol
                      className="analysis-steps"
                      aria-label={`Ordered steps for evidence path ${pathIndex + 1}`}
                    >
                      {steps.map((step, stepIndex) => (
                        <li
                          className="analysis-step"
                          key={`${stepIndex}-${step?.sourceId ?? ''}-${step?.targetId ?? ''}`}
                        >
                          <div className="analysis-step__route mono">
                            <span>{text(step?.sourceExternalRef ?? step?.sourceId)}</span>
                            <span aria-hidden="true"> → </span>
                            <span>{text(step?.targetExternalRef ?? step?.targetId)}</span>
                          </div>
                          <div className="analysis-step__meta">
                            <span className="badge">
                              {step?.type ? titleCaseType(step.type) : 'Type not reported'}
                            </span>
                            <span className="badge">
                              {step?.direction ? step.direction : 'Direction not reported'}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </article>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
