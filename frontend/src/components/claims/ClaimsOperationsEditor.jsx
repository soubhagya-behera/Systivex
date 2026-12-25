import { OPERATION_TYPES, blankOperation } from '../../lib/operations.js';
import { RELATIONSHIP_TYPES } from '../../lib/constants.js';

export const MAX_CLAIMS_OPERATIONS = 10;

function OperationFields({ operation, index, error, onChange }) {
  const number = index + 1;
  const update = (patch) => onChange(operation.id, patch);

  return (
    <fieldset className="operation-card claims-op">
      <legend className="operation-card__legend">
        Operation {number} · {operation.type}
      </legend>
      <div className="form-row">
        <label className="field-label" htmlFor={`claims-op-type-${operation.id}`}>
          Operation type for operation {number}
        </label>
        <select
          id={`claims-op-type-${operation.id}`}
          className="input"
          value={operation.type}
          onChange={(event) =>
            update({ ...blankOperation(event.target.value), id: operation.id })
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
        <div className="form-row">
          <label className="field-label" htmlFor={`claims-op-entity-${operation.id}`}>
            Entity to remove for operation {number} (UUID or external reference)
          </label>
          <input
            id={`claims-op-entity-${operation.id}`}
            className="input"
            value={operation.entity}
            onChange={(event) => update({ entity: event.target.value })}
            placeholder="entity UUID or external reference"
            aria-invalid={error ? 'true' : undefined}
          />
        </div>
      ) : (
        <div className="operation-grid">
          <div className="form-row">
            <label className="field-label" htmlFor={`claims-op-source-${operation.id}`}>
              Source entity for operation {number}
            </label>
            <input
              id={`claims-op-source-${operation.id}`}
              className="input"
              value={operation.source}
              onChange={(event) => update({ source: event.target.value })}
              placeholder="entity UUID or external reference"
              aria-invalid={error ? 'true' : undefined}
            />
          </div>
          <div className="form-row">
            <label className="field-label" htmlFor={`claims-op-target-${operation.id}`}>
              Target entity for operation {number}
            </label>
            <input
              id={`claims-op-target-${operation.id}`}
              className="input"
              value={operation.target}
              onChange={(event) => update({ target: event.target.value })}
              placeholder="entity UUID or external reference"
              aria-invalid={error ? 'true' : undefined}
            />
          </div>
          <div className="form-row">
            <label className="field-label" htmlFor={`claims-op-rel-${operation.id}`}>
              Relationship type for operation {number}
            </label>
            <select
              id={`claims-op-rel-${operation.id}`}
              className="input"
              value={operation.relationshipType}
              onChange={(event) => update({ relationshipType: event.target.value })}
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
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/**
 * Hypothetical-operations editor for SIMULATION / POLICY_EVALUATION claims
 * requests. Reuses the shared lib/operations.js draft model and wire mapping
 * (via api/claims.js at submit time); the server remains authoritative.
 */
export function ClaimsOperationsEditor({
  operations = [],
  onAddOperation,
  onUpdateOperation,
  onRemoveOperation,
  validation = {},
}) {
  const atLimit = operations.length >= MAX_CLAIMS_OPERATIONS;

  return (
    <section aria-label="Hypothetical operations">
      <div className="proposal-builder__operations-head">
        <div>
          <h3 className="analysis-subtitle">
            Operations ({operations.length}/{MAX_CLAIMS_OPERATIONS})
          </h3>
          <p className="hint">
            Required in SIMULATION and POLICY_EVALUATION modes. This editor cap
            is a frontend usability limit; the server accepts at most 100.
          </p>
        </div>
        <div className="proposal-builder__add">
          {OPERATION_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              className="btn"
              disabled={atLimit}
              onClick={() => onAddOperation(type)}
            >
              Add {type}
            </button>
          ))}
        </div>
      </div>
      {operations.length === 0 ? (
        <p className="hint">
          No operations yet. Add at least one hypothetical operation, or switch
          to BASELINE mode.
        </p>
      ) : (
        <div className="operation-list">
          {operations.map((operation, index) => (
            <div className="operation-row" key={operation.id}>
              <OperationFields
                operation={operation}
                index={index}
                error={validation[operation.id] ?? null}
                onChange={onUpdateOperation}
              />
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => onRemoveOperation(operation.id)}
              >
                Remove operation {index + 1}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
