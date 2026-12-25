import { CLAIM_MODES } from '../../api/claims.js';
import { ENTITY_TYPES } from '../../lib/constants.js';
import { ClaimsOperationsEditor } from './ClaimsOperationsEditor.jsx';

/**
 * Request builder for the live Evidence Claims tab (D54 PR 5B). Purely a
 * form: nothing is sent until the caller clicks "Generate Advisory Claims"
 * in the parent view. BASELINE hides the operations editor entirely.
 */
export function ClaimsRequestForm({
  entities = [],
  mode,
  onModeChange,
  selectedIds = [],
  onToggleRoot,
  maxDepth,
  onMaxDepthChange,
  includeTypes = [],
  onToggleType,
  operations = [],
  onAddOperation,
  onUpdateOperation,
  onRemoveOperation,
  operationErrors = {},
  proposalKey,
  onProposalKeyChange,
  revisionNumber,
  onRevisionNumberChange,
  includeAuditEvidence,
  onIncludeAuditChange,
  generating = false,
  canGenerate = false,
  onGenerate,
  formHint = null,
}) {
  const showOperations = mode === 'SIMULATION' || mode === 'POLICY_EVALUATION';

  return (
    <section className="analysis-section claims-form" aria-label="Evidence claims request">
      <div className="analysis-section__head">
        <div>
          <h2 className="analysis-section__title">Analysis parameters</h2>
          <p className="hint">
            Choose 1–10 root entities and a mode. Nothing is sent until you
            choose Generate Advisory Claims.
          </p>
        </div>
        <span className="badge">Live only</span>
      </div>

      <div className="form-row">
        <label className="field-label" htmlFor="claims-mode">
          Analysis mode
        </label>
        <select
          id="claims-mode"
          className="input"
          value={mode}
          onChange={(event) => onModeChange(event.target.value)}
          disabled={generating}
        >
          {CLAIM_MODES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="claims-roots">
        <legend className="field-label">
          Root entities ({selectedIds.length} selected, 1–10 required)
        </legend>
        {entities.length === 0 ? (
          <p className="hint">No entities are loaded in the current snapshot.</p>
        ) : (
          <div className="claims-roots__list">
            {entities.map((entity) => (
              <label key={entity.id} className="claims-root-option">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(entity.id)}
                  onChange={(event) => onToggleRoot(entity.id, event.target.checked)}
                  disabled={generating}
                />
                <span>{entity.name}</span>
                <span className="badge badge--type">{entity.type}</span>
                <span className="mono">{entity.externalRef ?? entity.id}</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <div className="form-row">
        <label className="field-label" htmlFor="claims-max-depth">
          Max depth (1–10)
        </label>
        <input
          id="claims-max-depth"
          className="input"
          type="number"
          min="1"
          max="10"
          value={maxDepth}
          onChange={(event) => onMaxDepthChange(event.target.value)}
          disabled={generating}
        />
      </div>

      <fieldset className="claims-types">
        <legend className="field-label">Include entity types (optional)</legend>
        <div className="claims-types__list">
          {ENTITY_TYPES.map((type) => (
            <label key={type} className="claims-type-option">
              <input
                type="checkbox"
                checked={includeTypes.includes(type)}
                onChange={(event) => onToggleType(type, event.target.checked)}
                disabled={generating}
              />
              <span>{type}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {showOperations ? (
        <ClaimsOperationsEditor
          operations={operations}
          onAddOperation={onAddOperation}
          onUpdateOperation={onUpdateOperation}
          onRemoveOperation={onRemoveOperation}
          validation={operationErrors}
        />
      ) : (
        <p className="hint">
          BASELINE mode sends no operations; evidence is assembled from the
          current twin only.
        </p>
      )}

      <details className="claims-governance">
        <summary>Governance context (optional)</summary>
        <div className="form-row">
          <label className="field-label" htmlFor="claims-proposal-key">
            Proposal key (UUID, optional)
          </label>
          <input
            id="claims-proposal-key"
            className="input"
            value={proposalKey}
            onChange={(event) => onProposalKeyChange(event.target.value)}
            placeholder="proposal UUID"
            disabled={generating}
          />
        </div>
        <div className="form-row">
          <label className="field-label" htmlFor="claims-revision-number">
            Revision number (optional, requires proposal key)
          </label>
          <input
            id="claims-revision-number"
            className="input"
            type="number"
            min="1"
            value={revisionNumber}
            onChange={(event) => onRevisionNumberChange(event.target.value)}
            disabled={generating}
          />
        </div>
        <label className="claims-audit-option">
          <input
            type="checkbox"
            checked={includeAuditEvidence}
            onChange={(event) => onIncludeAuditChange(event.target.checked)}
            disabled={generating}
          />
          <span>Include bounded audit evidence for the proposal (requires proposal key)</span>
        </label>
      </details>

      <div className="claims-form__actions">
        <button
          type="button"
          className="btn btn--primary"
          disabled={!canGenerate || generating}
          onClick={onGenerate}
        >
          {generating ? 'Generating advisory claims…' : 'Generate Advisory Claims'}
        </button>
        {generating ? (
          <span role="status" aria-live="polite" className="hint">
            Local analysis is running and may take up to 45 seconds…
          </span>
        ) : formHint ? (
          <span className="hint">{formHint}</span>
        ) : null}
      </div>
    </section>
  );
}
