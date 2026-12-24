import { useId, useMemo, useState } from 'react';
import { SearchBar, TypeFilter } from '../components/SearchBar.jsx';
import { EmptyPanel, ErrorPanel } from '../components/StatePanels.jsx';
import { filterRelationships } from '../lib/filter.js';
import { titleCaseType } from '../lib/format.js';
import { RELATIONSHIP_TYPES } from '../lib/constants.js';
import { createRelationship } from '../api/twin.js';
import { ErrorKind } from '../api/errors.js';

export function Relationships({
  entities,
  relationships,
  entitiesById,
  relTypes,
  onSelectEntity,
  preview = false,
  token,
  canMutate = false,
  onSnapshotRefresh,
}) {
  const [query, setQuery] = useState('');
  const [types, setTypes] = useState([]);
  const formPrefix = useId();
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [sourceId, setSourceId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [relType, setRelType] = useState(RELATIONSHIP_TYPES[0]);

  const selfReference = sourceId.length > 0 && sourceId === targetId;
  const formInvalid = !sourceId || !targetId || selfReference;

  const submitCreate = async (event) => {
    event.preventDefault();
    if (busy || formInvalid) return;
    setBusy(true);
    setCreateError(null);
    try {
      const created = await createRelationship(token, {
        sourceId,
        targetId,
        type: relType
      });
      const sourceName = entitiesById.get(created.sourceId)?.name ?? created.sourceId;
      const targetName = entitiesById.get(created.targetId)?.name ?? created.targetId;
      setShowForm(false);
      setConfirmation(
        `Created relationship ${created.type} from ${sourceName} to ${targetName}.`
      );
      onSnapshotRefresh?.();
    } catch (error) {
      setCreateError(error);
    } finally {
      setBusy(false);
    }
  };

  const visible = useMemo(
    () => filterRelationships(relationships, entitiesById, { query, types }),
    [relationships, entitiesById, query, types],
  );

  const toggleType = (type) =>
    setTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type],
    );

  const nameOf = (id) => entitiesById.get(id)?.name ?? id;

  return (
    <div>
      <div className="view-header">
        <div>
          <h1 className="view-header__title">Relationships</h1>
          <p className="view-header__hint">
            {preview
              ? 'Synthetic sample relationships for local UI inspection. Endpoints are resolved against the sample entity set.'
              : 'Directed edges between entities. Endpoints are resolved against the loaded entity set.'}
          </p>
        </div>
        {canMutate ? (
          <button
            type="button"
            className="btn btn--primary"
            aria-expanded={showForm}
            onClick={() => setShowForm((current) => !current)}
          >
            New Relationship
          </button>
        ) : null}
      </div>

      {confirmation ? (
        <p className="notice" role="status">
          {confirmation}
        </p>
      ) : null}

      {createError ? (
        <ErrorPanel
          error={createError}
          hint={
            createError.kind === ErrorKind.CONFLICT
              ? 'That relationship already exists (409). Choose a different source, target, or type, or refetch the twin.'
              : null
          }
          forbiddenHint="Creating relationships requires the TWIN_ADMIN role. The server enforces this; no relationship was created."
        />
      ) : null}

      {canMutate && showForm ? (
        <form className="analysis-section" aria-label="New relationship" onSubmit={submitCreate}>
          <div className="form-row">
            <label className="field-label" htmlFor={`${formPrefix}-source`}>
              Source entity
            </label>
            <select
              id={`${formPrefix}-source`}
              className="input"
              value={sourceId}
              disabled={busy}
              onChange={(event) => setSourceId(event.target.value)}
            >
              <option value="">Select source entity</option>
              {entities.map((entity) => (
                <option key={entity.id} value={entity.id}>
                  {entity.name} · {entity.type} · {entity.externalRef ?? entity.id}
                </option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <label className="field-label" htmlFor={`${formPrefix}-type`}>
              Relationship type
            </label>
            <select
              id={`${formPrefix}-type`}
              className="input"
              value={relType}
              disabled={busy}
              onChange={(event) => setRelType(event.target.value)}
            >
              {RELATIONSHIP_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <label className="field-label" htmlFor={`${formPrefix}-target`}>
              Target entity
            </label>
            <select
              id={`${formPrefix}-target`}
              className="input"
              value={targetId}
              disabled={busy}
              onChange={(event) => setTargetId(event.target.value)}
            >
              <option value="">Select target entity</option>
              {entities.map((entity) => (
                <option key={entity.id} value={entity.id}>
                  {entity.name} · {entity.type} · {entity.externalRef ?? entity.id}
                </option>
              ))}
            </select>
          </div>
          {selfReference ? (
            <p className="field-error" role="alert">
              Source and target must be different entities.
            </p>
          ) : null}
          <div className="proposal-actions">
            <button type="submit" className="btn btn--primary" disabled={busy || formInvalid}>
              {busy ? 'Creating…' : 'Create relationship'}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => setShowForm(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      <div className="controls">
        <SearchBar
          value={query}
          onChange={setQuery}
          label="Search relationships"
          placeholder="Search endpoint names or type…"
        />
        <span className="hint">
          {visible.length} of {relationships.length}
        </span>
      </div>
      <TypeFilter
        options={relTypes}
        selected={types}
        onToggle={toggleType}
        label="Filter relationships by type"
      />

      {relationships.length === 0 ? (
        <EmptyPanel
          title="No relationships"
          body="The twin reported no relationships between entities."
        />
      ) : visible.length === 0 ? (
        <EmptyPanel
          title="No matches"
          body="No relationship matches the current search and type filters."
        />
      ) : (
        <div className="table-wrap">
          <table className="data">
            <caption className="visually-hidden">System Twin relationships</caption>
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Source</th>
                <th scope="col">Target</th>
                <th scope="col">Id</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((rel) => (
                <tr key={rel.id}>
                  <td>
                    <span className="badge">{titleCaseType(rel.type)}</span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="nav-item"
                      style={{ padding: '2px 6px' }}
                      onClick={() => onSelectEntity?.(rel.sourceId)}
                    >
                      {nameOf(rel.sourceId)}
                    </button>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="nav-item"
                      style={{ padding: '2px 6px' }}
                      onClick={() => onSelectEntity?.(rel.targetId)}
                    >
                      {nameOf(rel.targetId)}
                    </button>
                  </td>
                  <td className="mono">{rel.id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint" style={{ marginTop: 10 }}>
        {entities.length} entities loaded as endpoint context.
      </p>
    </div>
  );
}
