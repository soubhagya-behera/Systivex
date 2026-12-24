import { useId, useState } from 'react';
import { ErrorPanel } from '../components/StatePanels.jsx';
import { formatInstant } from '../lib/format.js';

const OPERATOR_FORBIDDEN_HINT =
  'Sync and observation require both the TWIN_OPERATOR role and a direct loopback connection (127.0.0.1/::1) to the backend. Requests proxied across a Docker bridge network are intentionally rejected by the server loopback guard.';

function Fact({ label, children }) {
  return (
    <div className="analysis-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function FactText({ value }) {
  if (value === null || value === undefined || value === '') return <>Not reported</>;
  return <>{String(value)}</>;
}

function InstantFact({ value }) {
  if (!value) return <>Not reported</>;
  return <time dateTime={value}>{formatInstant(value)}</time>;
}

export function Operations({ operatorApi, onSnapshotRefresh }) {
  const prefix = useId();
  const [repositoryRoot, setRepositoryRoot] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncResult, setSyncResult] = useState(null);
  const [syncError, setSyncError] = useState(null);
  const [observeBusy, setObserveBusy] = useState(false);
  const [observation, setObservation] = useState(null);
  const [observationError, setObservationError] = useState(null);

  const runSync = async () => {
    setSyncBusy(true);
    setSyncError(null);
    try {
      const result = await operatorApi.triggerSync({
        repositoryRoot: repositoryRoot.trim() || undefined
      });
      setSyncResult(result);
      onSnapshotRefresh?.();
    } catch (error) {
      setSyncError(error);
    } finally {
      setSyncBusy(false);
    }
  };

  const runObservation = async () => {
    setObserveBusy(true);
    setObservationError(null);
    try {
      const receipt = await operatorApi.triggerObservation();
      setObservation(receipt);
      onSnapshotRefresh?.();
    } catch (error) {
      setObservationError(error);
    } finally {
      setObserveBusy(false);
    }
  };

  return (
    <div>
      <div className="view-header">
        <div>
          <h1 className="view-header__title">Operations</h1>
          <p className="view-header__hint">
            Explicit operator triggers only. Nothing runs when this view opens; each
            action sends exactly one request when you choose it.
          </p>
        </div>
      </div>

      <section className="analysis-section" aria-label="Repository sync">
        <div className="analysis-section__head">
          <div>
            <h2 className="analysis-section__title">Repository Sync</h2>
            <p className="hint">
              Re-scans the configured target repository (read-only) into the twin.
              Leave the override blank to use the backend-configured root.
            </p>
          </div>
          <span className="badge">POST /sync</span>
        </div>

        <div className="form-row">
          <label className="field-label" htmlFor={`${prefix}-root`}>
            Repository root override (optional)
          </label>
          <input
            id={`${prefix}-root`}
            className="input"
            value={repositoryRoot}
            disabled={syncBusy}
            maxLength={1024}
            onChange={(event) => setRepositoryRoot(event.target.value)}
          />
        </div>
        <div className="proposal-actions">
          <button
            type="button"
            className="btn btn--primary"
            disabled={syncBusy}
            onClick={() => void runSync()}
          >
            {syncBusy ? 'Running sync…' : 'Run Repository Sync'}
          </button>
        </div>

        {syncError ? (
          <ErrorPanel error={syncError} forbiddenHint={OPERATOR_FORBIDDEN_HINT} />
        ) : null}

        {syncResult ? (
          <dl className="analysis-facts">
            <Fact label="Entities created">{syncResult.entitiesCreated}</Fact>
            <Fact label="Entities updated">{syncResult.entitiesUpdated}</Fact>
            <Fact label="Entities unchanged">{syncResult.entitiesUnchanged}</Fact>
            <Fact label="Relationships created">{syncResult.relationshipsCreated}</Fact>
            <Fact label="Relationships unchanged">
              {syncResult.relationshipsUnchanged}
            </Fact>
            <Fact label="Repository root">
              <span className="mono">{syncResult.repositoryRoot}</span>
            </Fact>
            <Fact label="Revision">
              <FactText value={syncResult.revision} />
            </Fact>
            <Fact label="Completed at">
              <InstantFact value={syncResult.completedAt} />
            </Fact>
          </dl>
        ) : null}
      </section>

      <section className="analysis-section" aria-label="Runtime observation">
        <div className="analysis-section__head">
          <div>
            <h2 className="analysis-section__title">Runtime Observation</h2>
            <p className="hint">
              Pulls allowlisted health and business counters from the managed local
              services into twin runtime facts. No URLs are accepted here.
            </p>
          </div>
          <span className="badge">POST /observations</span>
        </div>

        <div className="proposal-actions">
          <button
            type="button"
            className="btn btn--primary"
            disabled={observeBusy}
            onClick={() => void runObservation()}
          >
            {observeBusy ? 'Collecting…' : 'Collect Runtime Observations'}
          </button>
        </div>

        {observationError ? (
          <ErrorPanel error={observationError} forbiddenHint={OPERATOR_FORBIDDEN_HINT} />
        ) : null}

        {observation ? (
          <>
            <dl className="analysis-facts">
              <Fact label="Observed at">
                <InstantFact value={observation.observedAt} />
              </Fact>
              <Fact label="Services processed">{observation.servicesProcessed}</Fact>
              <Fact label="Facts updated">{observation.factsUpdated}</Fact>
              <Fact label="Facts unchanged">{observation.factsUnchanged}</Fact>
              <Fact label="Note">
                <FactText value={observation.note} />
              </Fact>
            </dl>
            {observation.limitations.length > 0 ? (
              <ul className="proposal-list" aria-label="Observation limitations">
                {observation.limitations.map((limitation, index) => (
                  <li key={index}>{limitation}</li>
                ))}
              </ul>
            ) : null}
            <div className="table-wrap">
              <table className="data">
                <caption className="visually-hidden">Per-service runtime observations</caption>
                <thead>
                  <tr>
                    <th scope="col">Service</th>
                    <th scope="col">Health</th>
                    <th scope="col">Available</th>
                    <th scope="col">Facts changed</th>
                    <th scope="col">Counters</th>
                    <th scope="col">Limitations</th>
                  </tr>
                </thead>
                <tbody>
                  {observation.services.map((service) => (
                    <tr key={service.externalRef}>
                      <td className="mono">{service.externalRef}</td>
                      <td>{service.healthStatus ?? 'Not reported'}</td>
                      <td>{service.healthAvailable ? 'Yes' : 'No'}</td>
                      <td>{service.factsChanged ? 'Yes' : 'No'}</td>
                      <td className="mono">
                        {Object.entries(service.counters ?? {})
                          .map(([name, value]) => `${name}=${value}`)
                          .join(' · ') || '—'}
                      </td>
                      <td>{service.limitations.join('; ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}
