import { useId, useRef, useState } from 'react';
import { EmptyPanel } from '../StatePanels.jsx';
import { RELATIONSHIP_TYPES } from '../../lib/constants.js';
import {
  createOperation,
  OPERATION_TYPES,
  validateOperations,
  wireOperation
} from '../../lib/operations.js';

export function entityLabel(entity) {
  return `${entity.name} · ${entity.type} · ${entity.externalRef ?? entity.id}`;
}

export function resolveEntityValue(ref, entities) {
  if (typeof ref !== 'string' || ref.length === 0) return '';
  const match = entities.find((entity) => entity.id === ref || entity.externalRef === ref);
  return match ? match.id : ref;
}

export function storedToDraftOperations(operations, entities) {
  if (!Array.isArray(operations)) return [];
  return operations.map((operation, index) => ({
    ...createOperation(operation?.type, `stored-${index}`),
    entity: resolveEntityValue(operation?.entity, entities),
    source: resolveEntityValue(operation?.source, entities),
    target: resolveEntityValue(operation?.target, entities),
    relationshipType: operation?.relationshipType ?? 'CALLS'
  }));
}

export function EntityPicker({ id, label, value, entities, disabled, onChange }) {
  return (
    <div className="form-row">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="input"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Select an entity</option>
        {entities.map((entity) => (
          <option key={entity.id} value={entity.id}>
            {entityLabel(entity)}
          </option>
        ))}
      </select>
    </div>
  );
}

export function ProposalDraftForm({
  entities = [],
  initialTitle = '',
  initialDescription = '',
  initialOperations = [],
  submitLabel,
  busy = false,
  onSubmit,
  onCancel
}) {
  const prefix = useId();
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription ?? '');
  const [operations, setOperations] = useState(initialOperations);
  const [newType, setNewType] = useState(OPERATION_TYPES[0]);
  const counterRef = useRef(initialOperations.length);

  const validation = validateOperations(operations, { max: 100 });
  const titleError =
    title.trim().length === 0
      ? 'Title is required.'
      : title.length > 256
        ? 'Title must be at most 256 characters.'
        : null;
  const descriptionError = description.length > 4000 ? 'Description must be at most 4000 characters.' : null;
  const formInvalid =
    Boolean(titleError) ||
    Boolean(descriptionError) ||
    Boolean(validation.form) ||
    Object.keys(validation.operations).length > 0 ||
    operations.length === 0;

  const addOperation = () => {
    counterRef.current += 1;
    setOperations((previous) => [...previous, createOperation(newType, `op-${counterRef.current}`)]);
  };
  const updateOperation = (id, patch) => {
    setOperations((previous) =>
      previous.map((operation) => (operation.id === id ? { ...operation, ...patch } : operation))
    );
  };
  const removeOperation = (id) => {
    setOperations((previous) => previous.filter((operation) => operation.id !== id));
  };

  return (
    <form
      className="analysis-section proposal-draft-form"
      aria-label={submitLabel}
      onSubmit={(event) => {
        event.preventDefault();
        if (!formInvalid && !busy) {
          onSubmit({ title: title.trim(), description: description.trim() || null, operations: operations.map(wireOperation) });
        }
      }}
    >
      <div className="form-row">
        <label className="field-label" htmlFor={`${prefix}-title`}>
          Title
        </label>
        <input
          id={`${prefix}-title`}
          className="input"
          value={title}
          disabled={busy}
          maxLength={256}
          onChange={(event) => setTitle(event.target.value)}
          aria-invalid={titleError ? 'true' : undefined}
        />
        {titleError ? (
          <p className="field-error" role="alert">
            {titleError}
          </p>
        ) : null}
      </div>
      <div className="form-row">
        <label className="field-label" htmlFor={`${prefix}-description`}>
          Description (optional)
        </label>
        <textarea
          id={`${prefix}-description`}
          className="input"
          value={description}
          disabled={busy}
          maxLength={4000}
          rows={3}
          onChange={(event) => setDescription(event.target.value)}
        />
        {descriptionError ? (
          <p className="field-error" role="alert">
            {descriptionError}
          </p>
        ) : null}
      </div>

      <div className="proposal-builder__operations-head">
        <div>
          <h3 className="analysis-subtitle">Operations ({operations.length}/100)</h3>
          <p className="hint">
            Choose 1 to 100 operations against loaded twin entities. The server resolves and
            validates every identifier.
          </p>
        </div>
        <div className="proposal-builder__add">
          <label className="visually-hidden" htmlFor={`${prefix}-new-type`}>
            New operation type
          </label>
          <select
            id={`${prefix}-new-type`}
            className="input"
            value={newType}
            disabled={busy}
            onChange={(event) => setNewType(event.target.value)}
          >
            {OPERATION_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={busy || operations.length >= 100}
            onClick={addOperation}
          >
            Add operation
          </button>
        </div>
      </div>

      {validation.form ? (
        <p className="field-error" role="alert">
          {validation.form}
        </p>
      ) : null}

      {operations.length === 0 ? (
        <EmptyPanel
          title="No operations added"
          body="A proposal needs at least one operation. Add one above."
        />
      ) : (
        <div className="operation-list">
          {operations.map((operation, index) => (
            <div className="operation-row" key={operation.id}>
              <fieldset className="operation-card" disabled={busy}>
                <legend className="operation-card__legend">
                  Operation {index + 1} — {operation.type}
                </legend>
                <div className="form-row">
                  <label className="field-label" htmlFor={`${prefix}-type-${operation.id}`}>
                    Operation type for operation {index + 1}
                  </label>
                  <select
                    id={`${prefix}-type-${operation.id}`}
                    className="input"
                    value={operation.type}
                    disabled={busy}
                    onChange={(event) =>
                      updateOperation(operation.id, {
                        ...createOperation(event.target.value, operation.id),
                        id: operation.id
                      })
                    }
                  >
                    {OPERATION_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </div>
                {operation.type === 'REMOVE_ENTITY' ? (
                  <EntityPicker
                    id={`${prefix}-entity-${operation.id}`}
                    label={`Entity to remove for operation ${index + 1}`}
                    value={operation.entity}
                    entities={entities}
                    disabled={busy}
                    onChange={(value) => updateOperation(operation.id, { entity: value })}
                  />
                ) : (
                  <div className="operation-grid">
                    <EntityPicker
                      id={`${prefix}-source-${operation.id}`}
                      label={`Source entity for operation ${index + 1}`}
                      value={operation.source}
                      entities={entities}
                      disabled={busy}
                      onChange={(value) => updateOperation(operation.id, { source: value })}
                    />
                    <EntityPicker
                      id={`${prefix}-target-${operation.id}`}
                      label={`Target entity for operation ${index + 1}`}
                      value={operation.target}
                      entities={entities}
                      disabled={busy}
                      onChange={(value) => updateOperation(operation.id, { target: value })}
                    />
                    <div className="form-row">
                      <label className="field-label" htmlFor={`${prefix}-rel-${operation.id}`}>
                        Relationship type for operation {index + 1}
                      </label>
                      <select
                        id={`${prefix}-rel-${operation.id}`}
                        className="input"
                        value={operation.relationshipType}
                        disabled={busy}
                        onChange={(event) =>
                          updateOperation(operation.id, { relationshipType: event.target.value })
                        }
                      >
                        {RELATIONSHIP_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
                {validation.operations[operation.id] ? (
                  <p className="field-error" role="alert">
                    {validation.operations[operation.id]}
                  </p>
                ) : null}
              </fieldset>
              <button
                type="button"
                className="btn btn--danger"
                disabled={busy}
                onClick={() => removeOperation(operation.id)}
              >
                Remove operation {index + 1}
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="proposal-actions">
        <button type="submit" className="btn btn--primary" disabled={busy || formInvalid}>
          {busy ? 'Working…' : submitLabel}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
