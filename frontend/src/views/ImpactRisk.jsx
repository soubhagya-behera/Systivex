import { useCallback, useId, useMemo, useState } from 'react';
import { SearchBar, TypeFilter } from '../components/SearchBar.jsx';
import { EmptyPanel, ErrorPanel, LoadingPanel } from '../components/StatePanels.jsx';
import { useAsyncResource } from '../hooks/useAsyncResource.js';
import { ErrorKind } from '../api/errors.js';
import { filterEntities } from '../lib/filter.js';
import { formatInstant, titleCaseType } from '../lib/format.js';
import { Fact, text } from '../components/impact-risk/impactBits.jsx';
import { ImpactSection } from '../components/impact-risk/ImpactSection.jsx';
import { RiskSection } from '../components/impact-risk/RiskSection.jsx';

const ERROR_HINT = {
  [ErrorKind.BAD_REQUEST]:
    'The analysis request was invalid. This view sends only the selected root UUID and no optional parameters.',
  [ErrorKind.NOT_FOUND]:
    'The selected root may no longer exist in the twin. Refresh the snapshot or choose another entity.',
  [ErrorKind.NO_TOKEN]: 'No authenticated analysis request was made.',
  [ErrorKind.UNEXPECTED]:
    'One or both analysis responses were malformed, so no partial result is shown.',
};

function RootPicker({
  entities,
  entityTypes,
  rootId,
  onSelect,
  query,
  onQuery,
  types,
  onToggleType,
}) {
  const visible = useMemo(
    () => filterEntities(entities, { query, types }),
    [entities, query, types],
  );

  return (
    <section className="analysis-picker" aria-label="Root entity selection">
      <div className="controls">
        <SearchBar
          value={query}
          onChange={onQuery}
          label="Search root entities"
          placeholder="Search name, external ref, environment…"
        />
        <span className="hint">
          {visible.length} of {entities.length}
        </span>
      </div>
      <TypeFilter
        options={entityTypes}
        selected={types}
        onToggle={onToggleType}
        label="Filter root entities by type"
      />
      {entities.length === 0 ? (
        <EmptyPanel
          title="No entities available"
          body="Load a twin snapshot before selecting an analysis root."
        />
      ) : visible.length === 0 ? (
        <EmptyPanel
          title="No root matches"
          body="No entity matches the current search and type filters."
        />
      ) : (
        <ul className="list analysis-root-list" aria-label="Root entity candidates">
          {visible.map((entity) => (
            <li key={entity.id}>
              <button
                type="button"
                className="list__item"
                aria-pressed={entity.id === rootId}
                onClick={() => onSelect(entity.id)}
              >
                <span className="list__name">{entity.name}</span>{' '}
                <span className="badge badge--type">{titleCaseType(entity.type)}</span>
                <div className="list__meta">
                  {entity.externalRef ?? 'no external ref'} ·{' '}
                  {entity.environment ?? 'no environment'}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ImpactRisk({ entities = [], entityTypes = [], analysisApi }) {
  const [rootId, setRootId] = useState(null);
  const [query, setQuery] = useState('');
  const [types, setTypes] = useState([]);
  const [request, setRequest] = useState(null);

  const root = entities.find((entity) => entity.id === rootId) ?? null;

  const { data, error, reload, reset } = useAsyncResource(async () => {
    if (!request) return null;
    const [impact, risk] = await Promise.all([
      analysisApi.getImpact({ from: request.from }),
      analysisApi.getRisk({ from: request.from }),
    ]);
    return { impact, risk, from: request.from, nonce: request.nonce };
  }, [analysisApi, request]);

  const current = request && data?.nonce === request.nonce ? data : null;
  const loading = Boolean(request) && !error && !current;

  const toggleType = useCallback((type) => {
    setTypes((previous) =>
      previous.includes(type)
        ? previous.filter((value) => value !== type)
        : [...previous, type],
    );
  }, []);

  const selectRoot = useCallback(
    (id) => {
      if (id === rootId) return;
      reset();
      setRootId(id);
      setRequest(null);
    },
    [reset, rootId],
  );

  const clearSelection = useCallback(() => {
    reset();
    setRootId(null);
    setRequest(null);
  }, [reset]);

  const analyze = useCallback(() => {
    if (!root) return;
    reset();
    setRequest((previous) => ({
      from: root.id,
      nonce: (previous?.nonce ?? 0) + 1,
    }));
  }, [reset, root]);

  const retry = useCallback(() => {
    reload();
  }, [reload]);

  const hint =
    ERROR_HINT[error?.kind] ??
    (error ? 'Both analyses must succeed before results are shown.' : null);

  return (
    <div>
      <div className="view-header">
        <div>
          <h1 className="view-header__title">Impact &amp; Risk</h1>
          <p className="view-header__hint">
            Run one read-only impact traversal and risk assessment from a single
            loaded entity. Nothing is requested until you choose Analyze.
          </p>
        </div>
      </div>

      <RootPicker
        entities={entities}
        entityTypes={entityTypes}
        rootId={rootId}
        onSelect={selectRoot}
        query={query}
        onQuery={setQuery}
        types={types}
        onToggleType={toggleType}
      />

      <div className="analysis-action">
        <div className="analysis-selection" aria-live="polite">
          {root ? (
            <>
              <span className="analysis-selection__label">Selected root</span>
              <span className="analysis-selection__name">{root.name}</span>
              <span className="badge badge--type">{titleCaseType(root.type)}</span>
              <span className="mono">{root.externalRef ?? root.id}</span>
              <button type="button" className="btn" onClick={clearSelection}>
                Clear selection
              </button>
            </>
          ) : (
            <span className="hint">Select one root entity to enable analysis.</span>
          )}
        </div>
        <button
          type="button"
          className="btn btn--primary"
          disabled={!root || loading}
          onClick={analyze}
        >
          Analyze impact and risk
        </button>
      </div>

      <p className="hint">
        One root only. Backend defaults apply: max depth 6 and reported types
        SERVICE, API, DATABASE, and TABLE. Type filtering affects reported impacts,
        not traversal through other entity types.
      </p>

      {!request ? (
        <EmptyPanel
          title="No analysis yet"
          body="Select one root entity, then choose Analyze to request both analyses together."
        />
      ) : error ? (
        <ErrorPanel error={error} onRetry={retry} hint={hint} />
      ) : loading ? (
        <LoadingPanel label="Running impact and risk analysis" />
      ) : current ? (
        <div className="analysis-results" aria-busy={loading}>
          <ImpactSection impact={current.impact} />
          <RiskSection risk={current.risk} />
        </div>
      ) : null}
    </div>
  );
}
