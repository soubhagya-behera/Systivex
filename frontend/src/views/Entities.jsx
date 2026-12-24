import { useId, useMemo, useState } from 'react';
import { SearchBar, TypeFilter } from '../components/SearchBar.jsx';
import { EntityDetail } from '../components/EntityDetail.jsx';
import { EmptyPanel, ErrorPanel } from '../components/StatePanels.jsx';
import { filterEntities } from '../lib/filter.js';
import { titleCaseType } from '../lib/format.js';
import { ENTITY_TYPES } from '../lib/constants.js';
import { createEntity } from '../api/twin.js';
import { ErrorKind } from '../api/errors.js';

export function Entities({
  entities,
  relationships,
  selectedId,
  onSelectEntity,
  entityTypes,
  focusDetail = false,
  onDetailFocused,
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
  const [newType, setNewType] = useState(ENTITY_TYPES[0]);
  const [newName, setNewName] = useState('');
  const [newExternalRef, setNewExternalRef] = useState('');
  const [newEnvironment, setNewEnvironment] = useState('');
  const [newMetadata, setNewMetadata] = useState('');

  const metadataError = useMemo(() => {
    const text = newMetadata.trim();
    if (!text) return null;
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return 'Metadata must be a JSON object.';
      }
      return null;
    } catch {
      return 'Metadata must be valid JSON (an object).';
    }
  }, [newMetadata]);

  const submitCreate = async (event) => {
    event.preventDefault();
    if (busy || metadataError || !newName.trim()) return;
    setBusy(true);
    setCreateError(null);
    try {
      const created = await createEntity(token, {
        type: newType,
        name: newName.trim(),
        externalRef: newExternalRef.trim() || null,
        environment: newEnvironment.trim() || null,
        metadata: newMetadata.trim() ? JSON.parse(newMetadata) : null
      });
      setShowForm(false);
      setConfirmation(`Created entity ${created.name} (${created.id}).`);
      onSnapshotRefresh?.();
      onSelectEntity?.(created.id);
    } catch (error) {
      setCreateError(error);
    } finally {
      setBusy(false);
    }
  };

  const visible = useMemo(
    () => filterEntities(entities, { query, types }),
    [entities, query, types],
  );

  const toggleType = (type) =>
    setTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type],
    );

  const selected = entities.find((entity) => entity.id === selectedId) ?? null;

  return (
    <div>
      <div className="view-header">
        <div>
          <h1 className="view-header__title">Entities</h1>
          <p className="view-header__hint">
            {preview
              ? 'Synthetic sample entities for local UI inspection. Filtering happens entirely in the browser over the sample set.'
              : 'Source, deploy, data, and configuration entities in the twin. Filtering happens entirely in the browser over the fetched set.'}
          </p>
        </div>
        {canMutate ? (
          <button
            type="button"
            className="btn btn--primary"
            aria-expanded={showForm}
            onClick={() => setShowForm((current) => !current)}
          >
            New Entity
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
              ? 'An entity with that external ref already exists (409). Choose a different external ref or refetch the twin.'
              : null
          }
          forbiddenHint="Creating entities requires the TWIN_ADMIN role. The server enforces this; no entity was created."
        />
      ) : null}

      {canMutate && showForm ? (
        <form className="analysis-section" aria-label="New entity" onSubmit={submitCreate}>
          <div className="form-row">
            <label className="field-label" htmlFor={`${formPrefix}-type`}>
              Type
            </label>
            <select
              id={`${formPrefix}-type`}
              className="input"
              value={newType}
              disabled={busy}
              onChange={(event) => setNewType(event.target.value)}
            >
              {ENTITY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <label className="field-label" htmlFor={`${formPrefix}-name`}>
              Name
            </label>
            <input
              id={`${formPrefix}-name`}
              className="input"
              value={newName}
              disabled={busy}
              maxLength={256}
              onChange={(event) => setNewName(event.target.value)}
            />
          </div>
          <div className="form-row">
            <label className="field-label" htmlFor={`${formPrefix}-external-ref`}>
              External Ref
            </label>
            <input
              id={`${formPrefix}-external-ref`}
              className="input"
              value={newExternalRef}
              disabled={busy}
              maxLength={512}
              onChange={(event) => setNewExternalRef(event.target.value)}
            />
          </div>
          <div className="form-row">
            <label className="field-label" htmlFor={`${formPrefix}-environment`}>
              Environment
            </label>
            <input
              id={`${formPrefix}-environment`}
              className="input"
              value={newEnvironment}
              disabled={busy}
              maxLength={64}
              onChange={(event) => setNewEnvironment(event.target.value)}
            />
          </div>
          <div className="form-row">
            <label className="field-label" htmlFor={`${formPrefix}-metadata`}>
              Metadata (JSON object, optional)
            </label>
            <textarea
              id={`${formPrefix}-metadata`}
              className="input"
              value={newMetadata}
              disabled={busy}
              rows={3}
              onChange={(event) => setNewMetadata(event.target.value)}
              aria-invalid={metadataError ? 'true' : undefined}
            />
            {metadataError ? (
              <p className="field-error" role="alert">
                {metadataError}
              </p>
            ) : null}
          </div>
          <div className="proposal-actions">
            <button
              type="submit"
              className="btn btn--primary"
              disabled={busy || !newName.trim() || Boolean(metadataError)}
            >
              {busy ? 'Creating…' : 'Create entity'}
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
          label="Search entities"
          placeholder="Search name, external ref, environment…"
        />
        <span className="hint">
          {visible.length} of {entities.length}
        </span>
      </div>
      <TypeFilter
        options={entityTypes}
        selected={types}
        onToggle={toggleType}
        label="Filter entities by type"
      />

      {entities.length === 0 ? (
        <EmptyPanel title="No entities" body="The twin reported no entities." />
      ) : visible.length === 0 ? (
        <EmptyPanel
          title="No matches"
          body="No entity matches the current search and type filters."
        />
      ) : (
        <div className="explorer">
          <ul className="list" aria-label="Entity list">
            {visible.map((entity) => (
              <li key={entity.id}>
                <button
                  type="button"
                  className="list__item"
                  aria-pressed={entity.id === selectedId}
                  onClick={() => onSelectEntity(entity.id)}
                >
                  <span className="list__name">{entity.name}</span>
                  <div className="list__meta">
                    <span className="badge badge--type">{titleCaseType(entity.type)}</span>{' '}
                    {entity.externalRef ?? 'no external ref'}
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <EntityDetail
            entity={selected}
            relationships={relationships}
            onSelectEntity={onSelectEntity}
            focusOnRender={focusDetail}
            onFocused={onDetailFocused}
            preview={preview}
          />
        </div>
      )}
    </div>
  );
}
