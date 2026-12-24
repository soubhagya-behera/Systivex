import { useState } from 'react';

/**
 * Reads the connection token and stores it in memory only.
 *
 * When OIDC is configured (D51), a primary "Sign in with OIDC" button starts
 * the Authorization Code + PKCE flow (see auth/oidcPkce.js); the manual
 * bearer-token paste below remains as a secondary local-dev fallback. When
 * OIDC is not configured, only the manual paste is offered. Nothing is
 * written to persistent storage and no fake IdP is used.
 */
export function TokenGate({
  onSubmit,
  onPreview,
  previewLoading = false,
  onCandidatePreview,
  candidatePreviewLoading = false,
  candidatePreviewError = '',
  candidateEntryRef,
  oidcEnabled = false,
  onOidcLogin,
  oidcBusy = false,
  oidcError = '',
}) {
  const [value, setValue] = useState('');

  function handleSubmit(event) {
    event.preventDefault();
    if (value.trim()) {
      onSubmit(value);
      setValue('');
    }
  }

  return (
    <section className="state state--center" aria-labelledby="token-gate-title">
      <span className="state__icon" aria-hidden="true">
        ⚿
      </span>
      <h1 className="state__title" id="token-gate-title">
        Connect to the control plane
      </h1>
      <p className="state__body">
        Paste a bearer token to open the read-only System Twin. The token is held
        in memory for this tab only and is never stored, logged, or placed in the
        URL.
      </p>
      {oidcEnabled ? (
        <div className="preview-entry">
          <button
            type="button"
            className="btn btn--primary"
            onClick={onOidcLogin}
            disabled={oidcBusy}
          >
            {oidcBusy ? 'Redirecting…' : 'Sign in with OIDC'}
          </button>
          {oidcError ? (
            <p className="field-error" role="alert">
              {oidcError}
            </p>
          ) : null}
          <p className="hint">
            Or paste a bearer token you already hold (local-dev fallback) below.
          </p>
        </div>
      ) : null}
      <form className="token-form" onSubmit={handleSubmit} aria-label="Connection token">
        <label htmlFor="token-input">Bearer token</label>
        <div className="row">
          <input
            id="token-input"
            className="input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Paste token"
          />
          <button type="submit" className="btn btn--primary" disabled={!value.trim()}>
            Connect
          </button>
        </div>
        {!oidcEnabled ? (
          <p className="hint">
            Live OIDC sign-in is unavailable in this environment, so no redirect is
            attempted.
          </p>
        ) : null}
      </form>
      {onPreview ? (
        <div className="preview-entry">
          <button
            type="button"
            className="btn"
            onClick={onPreview}
            disabled={previewLoading}
          >
            {previewLoading ? 'Loading preview…' : 'Open local preview (synthetic data)'}
          </button>
          <p className="hint">
            Development-only UI preview. Uses fictional sample records, makes no
            backend requests, and needs no bearer token.
          </p>
        </div>
      ) : null}
      {onCandidatePreview ? (
        <div className="preview-entry">
          <button
            type="button"
            className="btn"
            onClick={onCandidatePreview}
            disabled={candidatePreviewLoading}
            ref={candidateEntryRef}
          >
            {candidatePreviewLoading
              ? 'Loading candidate presentation…'
              : 'Open candidate presentation (synthetic data)'}
          </button>
          <p className="hint" role="status" aria-live="polite">
            {candidatePreviewLoading ? 'Loading synthetic candidate presentation.' : ''}
          </p>
          <p className="hint">
            Development-only presentation rehearsal with synthetic fixtures. No
            backend request or bearer token is needed.
          </p>
          {candidatePreviewError ? (
            <p className="field-error" role="alert">
              {candidatePreviewError}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
