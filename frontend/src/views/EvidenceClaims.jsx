import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { generateCandidateClaims } from '../api/claims.js';
import { ErrorKind } from '../api/errors.js';
import { createOperation, validateOperations, wireOperation } from '../lib/operations.js';
import { ClaimsRequestForm } from '../components/claims/ClaimsRequestForm.jsx';
import { ClaimsResultPanel } from '../components/claims/ClaimsResultPanel.jsx';
import { MAX_CLAIMS_OPERATIONS } from '../components/claims/ClaimsOperationsEditor.jsx';
import { EmptyPanel, ErrorPanel, LoadingPanel } from '../components/StatePanels.jsx';
import '../styles/claims.css';

const IDLE = { status: 'idle', data: null, error: null, request: null };

/** Fixed safe, action-aware guidance per PR 5A outcome (never echoes bodies). */
export function claimsErrorHint(error) {
  switch (error?.status) {
    case 403:
      return 'Evidence Claims requires TWIN_ANALYZE. TWIN_READ or TWIN_APPROVER alone is insufficient (403); TWIN_ADMIN inherits TWIN_ANALYZE. No execution was attempted.';
    case 422:
      return 'The assembled evidence packet exceeded the local analysis prompt budget or could not be prepared (422). Narrow the root entities, depth, or operations and retry.';
    case 429:
      return 'The local analysis provider is busy (single-flight) or the request rate limit was reached (429). Wait briefly and retry.';
    case 502:
      return 'The local model returned an invalid or oversized response; it was discarded fail-closed (502). Retry with a narrower scope.';
    case 503:
      return 'Local evidence-grounded analysis is disabled in this environment, or the local provider is unavailable or failed model verification (503).';
    case 504:
      return 'Local analysis exceeded the 45-second time budget (504). Narrow the root entities, depth, or operations and retry.';
    default:
      break;
  }
  switch (error?.kind) {
    case ErrorKind.UNAUTHORIZED:
      return 'The request was not authenticated. Provide a fresh bearer token and retry.';
    case ErrorKind.BAD_REQUEST:
      return 'The server rejected the request shape or value. Review the selected roots, mode, and fields; the server remains authoritative.';
    case ErrorKind.RATE_LIMITED:
      return 'Too many requests (429). Wait briefly and retry.';
    case ErrorKind.UNPROCESSABLE:
      return 'The assembled evidence could not be processed (422). Narrow the scope and retry.';
    case ErrorKind.NETWORK:
      return 'The control plane could not be reached. Only generating advisory claims can be retried.';
    case ErrorKind.SERVER:
      return 'The control plane returned a server error. Only generating advisory claims can be retried.';
    default:
      return 'Only generating advisory claims can be retried; no execution occurs.';
  }
}

function parseOptionalInt(value) {
  if (value === '' || value === null || value === undefined) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) ? parsed : Number.NaN;
}

export function EvidenceClaims({ entities = [], relationships = [], token = null, claimsApi = null }) {
  void relationships;
  const [mode, setMode] = useState('BASELINE');
  const [selectedIds, setSelectedIds] = useState([]);
  const [maxDepth, setMaxDepth] = useState('6');
  const [includeTypes, setIncludeTypes] = useState([]);
  const [operations, setOperations] = useState([]);
  const [proposalKey, setProposalKey] = useState('');
  const [revisionNumber, setRevisionNumber] = useState('');
  const [includeAuditEvidence, setIncludeAuditEvidence] = useState(false);
  const [run, setRun] = useState(IDLE);

  const generation = useRef(0);
  const nextOperationId = useRef(1);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      generation.current += 1;
    };
  }, []);

  const invalidate = useCallback(() => {
    generation.current += 1;
    setRun(IDLE);
  }, []);

  const toggleRoot = useCallback((id, checked) => {
    invalidate();
    setSelectedIds((previous) => {
      if (checked) {
        return previous.includes(id) || previous.length >= 10
          ? previous
          : [...previous, id];
      }
      return previous.filter((item) => item !== id);
    });
  }, [invalidate]);

  const toggleType = useCallback((type, checked) => {
    invalidate();
    setIncludeTypes((previous) =>
      checked ? [...previous, type] : previous.filter((item) => item !== type));
  }, [invalidate]);

  const addOperation = useCallback((type) => {
    invalidate();
    const id = `claims-operation-${nextOperationId.current}`;
    nextOperationId.current += 1;
    setOperations((previous) =>
      previous.length >= MAX_CLAIMS_OPERATIONS
        ? previous
        : [...previous, createOperation(type, id)]);
  }, [invalidate]);

  const updateOperation = useCallback((id, patch) => {
    invalidate();
    setOperations((previous) =>
      previous.map((operation) => (operation.id === id ? { ...operation, ...patch } : operation)));
  }, [invalidate]);

  const removeOperation = useCallback((id) => {
    invalidate();
    setOperations((previous) => previous.filter((operation) => operation.id !== id));
  }, [invalidate]);

  const operationValidation = useMemo(
    () => validateOperations(operations, { max: MAX_CLAIMS_OPERATIONS }),
    [operations]);

  const request = useMemo(() => ({
    mode,
    rootEntityIds: selectedIds,
    maxDepth: parseOptionalInt(maxDepth),
    includeTypes: includeTypes.length > 0 ? includeTypes : undefined,
    operations: mode === 'BASELINE' ? [] : operations.map(wireOperation),
    proposalKey: proposalKey.trim() === '' ? undefined : proposalKey.trim(),
    revisionNumber: parseOptionalInt(revisionNumber),
    includeAuditEvidence,
  }), [mode, selectedIds, maxDepth, includeTypes, operations, proposalKey, revisionNumber, includeAuditEvidence]);

  const canGenerate = useMemo(() => {
    if (selectedIds.length < 1 || selectedIds.length > 10) return false;
    const depth = parseOptionalInt(maxDepth);
    if (depth === undefined || !Number.isInteger(depth) || depth < 1 || depth > 10) return false;
    if (mode !== 'BASELINE') {
      if (operations.length < 1) return false;
      if (operationValidation.form
        || Object.keys(operationValidation.operations).length > 0) return false;
    }
    const revision = parseOptionalInt(revisionNumber);
    if (revision !== undefined && (!Number.isInteger(revision) || revision < 1)) return false;
    if (revision !== undefined && request.proposalKey === undefined) return false;
    if (includeAuditEvidence && request.proposalKey === undefined) return false;
    return true;
  }, [selectedIds, maxDepth, mode, operations, operationValidation, revisionNumber, request.proposalKey, includeAuditEvidence]);

  const execute = useCallback((apiRequest) => {
    const gen = generation.current + 1;
    generation.current = gen;
    setRun({ status: 'loading', data: null, error: null, request: apiRequest });
    const promise = claimsApi
      ? claimsApi.generateCandidateClaims(apiRequest)
      : generateCandidateClaims(token, apiRequest);
    promise
      .then((data) => {
        if (alive.current && gen === generation.current) {
          setRun({ status: 'success', data, error: null, request: apiRequest });
        }
      })
      .catch((error) => {
        if (alive.current && gen === generation.current) {
          setRun({ status: 'error', data: null, error, request: apiRequest });
        }
      });
  }, [claimsApi, token]);

  const generate = useCallback(() => {
    if (!canGenerate || run.status === 'loading') return;
    execute(request);
  }, [canGenerate, execute, request, run.status]);

  const retry = useCallback(() => {
    if (run.request) execute(run.request);
  }, [execute, run.request]);

  return (
    <div>
      <div className="view-header">
        <div>
          <h1 className="view-header__title">Evidence Claims</h1>
          <p className="view-header__hint">
            Generate advisory, evidence-grounded candidate claims from the
            loaded twin. Entering this view sends no request; generation runs
            only when you choose Generate Advisory Claims.
          </p>
        </div>
      </div>

      <div className="notice" role="note">
        <strong>TWIN_ANALYZE required.</strong> Candidates are untrusted model
        output checked only by deterministic validation; validation does not
        prove a statement true or supported. This view never accepts, approves,
        applies, or executes anything.
      </div>

      <ClaimsRequestForm
        entities={entities}
        mode={mode}
        onModeChange={(value) => { invalidate(); setMode(value); }}
        selectedIds={selectedIds}
        onToggleRoot={toggleRoot}
        maxDepth={maxDepth}
        onMaxDepthChange={(value) => { invalidate(); setMaxDepth(value); }}
        includeTypes={includeTypes}
        onToggleType={toggleType}
        operations={operations}
        onAddOperation={addOperation}
        onUpdateOperation={updateOperation}
        onRemoveOperation={removeOperation}
        operationErrors={operationValidation.operations}
        proposalKey={proposalKey}
        onProposalKeyChange={(value) => { invalidate(); setProposalKey(value); }}
        revisionNumber={revisionNumber}
        onRevisionNumberChange={(value) => { invalidate(); setRevisionNumber(value); }}
        includeAuditEvidence={includeAuditEvidence}
        onIncludeAuditChange={(value) => { invalidate(); setIncludeAuditEvidence(value); }}
        generating={run.status === 'loading'}
        canGenerate={canGenerate}
        onGenerate={generate}
        formHint={canGenerate ? null : 'Select 1–10 roots (and fix any highlighted fields) to enable generation.'}
      />

      <div className="claims-results">
        {run.status === 'idle' ? (
          <EmptyPanel
            title="No claims generated yet"
            body="Choose Generate Advisory Claims to run one guarded local analysis. Selecting roots or editing fields does not send a request."
          />
        ) : run.status === 'loading' ? (
          <LoadingPanel label="Generating advisory claims (may take up to 45 seconds)" />
        ) : run.status === 'error' ? (
          <ErrorPanel error={run.error} onRetry={retry} hint={claimsErrorHint(run.error)} />
        ) : (
          <ClaimsResultPanel response={run.data} />
        )}
      </div>
    </div>
  );
}
