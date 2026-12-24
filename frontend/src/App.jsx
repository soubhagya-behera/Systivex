import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TokenProvider, useToken } from './auth/TokenContext.jsx';
import {
  completeOidcCallbackOnce,
  getOidcConfig,
  hasOidcCallbackParams,
  startOidcLogin
} from './auth/oidcPkce.js';
import { TokenGate } from './components/TokenGate.jsx';
import { TwinConsole } from './components/TwinConsole.jsx';
import { canUsePreview } from './preview/localPreview.js';

function Connector() {
  const { token, setToken, clear, hasToken } = useToken();
  const [previewData, setPreviewData] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [candidatePreview, setCandidatePreview] = useState(null);
  const [candidatePreviewLoading, setCandidatePreviewLoading] = useState(false);
  const [candidatePreviewError, setCandidatePreviewError] = useState('');
  const [restoreCandidateFocus, setRestoreCandidateFocus] = useState(false);
  const candidateEntryRef = useRef(null);
  const previewAvailable = canUsePreview(import.meta.env);
  const oidcConfig = useMemo(() => getOidcConfig(import.meta.env), []);
  const [oidcExchanging, setOidcExchanging] = useState(false);
  const [oidcError, setOidcError] = useState('');

  // Capture the callback search on first render, BEFORE any effect runs
  // the exchange (which strips the URL). React 19 StrictMode double-invokes
  // mount effects in development: the first exchange strips the query and
  // removes the ephemeral sessionStorage entry on settle, so a remounted
  // effect reading window.location.search would see neither. The captured
  // search + deduped exchange (completeOidcCallbackOnce) guarantee exactly
  // one token POST and that the remounted effect still receives the token.
  const oidcSearchRef = useRef(null);
  if (oidcSearchRef.current === null && hasOidcCallbackParams(window.location.search)) {
    oidcSearchRef.current = window.location.search;
  }

  // OIDC callback return (D51): exchange the code once on mount, hold the
  // access token in memory only, and surface fixed safe errors on TokenGate.
  useEffect(() => {
    const search = oidcSearchRef.current;
    if (!oidcConfig || !search) {
      return;
    }
    let cancelled = false;
    setOidcExchanging(true);
    completeOidcCallbackOnce(oidcConfig, search)
      .then((accessToken) => {
        if (!cancelled) {
          setToken(accessToken);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setOidcError(error?.message || 'OIDC sign-in failed. Please sign in again.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setOidcExchanging(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [oidcConfig, setToken]);

  const handleOidcLogin = useCallback(async () => {
    if (!oidcConfig) return;
    setOidcError('');
    try {
      await startOidcLogin(oidcConfig);
    } catch (error) {
      setOidcError(error?.message || 'OIDC sign-in failed. Please sign in again.');
    }
  }, [oidcConfig]);

  const openPreview = useCallback(async () => {
    if (!previewAvailable) return;
    setPreviewLoading(true);
    try {
      // Vite removes this development-only branch from production builds.
      if (!import.meta.env.DEV) return;
      const { loadSyntheticPreview } = await import('./preview/syntheticTwin.js');
      setPreviewData(loadSyntheticPreview());
    } finally {
      setPreviewLoading(false);
    }
  }, [previewAvailable]);

  const openCandidatePreview = useCallback(async () => {
    if (!previewAvailable) return;
    setCandidatePreviewError('');
    setCandidatePreviewLoading(true);
    try {
      // Vite removes this development-only branch from production builds.
      if (!import.meta.env.DEV) return;
      const [fixtures, presentation] = await Promise.all([
        import('./preview/syntheticCandidates.js'),
        import('./views/CandidatePresentation.jsx'),
      ]);
      setCandidatePreview({
        fixtureSets: fixtures.loadSyntheticCandidateFixtures(),
        Component: presentation.CandidatePresentation,
      });
    } catch {
      setCandidatePreview(null);
      setCandidatePreviewError(
        'The synthetic candidate presentation could not be loaded. Try again.',
      );
    } finally {
      setCandidatePreviewLoading(false);
    }
  }, [previewAvailable]);

  const closeCandidatePreview = useCallback(() => {
    setCandidatePreview(null);
    setCandidatePreviewError('');
    setRestoreCandidateFocus(true);
  }, []);

  useEffect(() => {
    if (!restoreCandidateFocus) return;
    candidateEntryRef.current?.focus();
    setRestoreCandidateFocus(false);
  }, [restoreCandidateFocus]);

  const CandidateView = candidatePreview?.Component;

  if (CandidateView && candidatePreview?.fixtureSets && previewAvailable) {
    return (
      <CandidateView
        fixtureSets={candidatePreview.fixtureSets}
        onExit={closeCandidatePreview}
      />
    );
  }

  if (previewData && previewAvailable) {
    return (
      <TwinConsole
        preview
        previewData={previewData}
        onDisconnect={() => setPreviewData(null)}
      />
    );
  }

  if (oidcExchanging) {
    return (
      <main className="content" id="main-content">
        <section className="state state--center" aria-labelledby="oidc-callback-title">
          <h1 className="state__title" id="oidc-callback-title">
            Completing sign-in…
          </h1>
          <p className="state__body" role="status">
            Exchanging the authorization code with the identity provider.
          </p>
        </section>
      </main>
    );
  }

  if (!hasToken) {
    return (
      <main className="content" id="main-content">
        <TokenGate
          onSubmit={setToken}
          oidcEnabled={Boolean(oidcConfig)}
          onOidcLogin={handleOidcLogin}
          oidcError={oidcError}
          onPreview={previewAvailable ? openPreview : undefined}
          previewLoading={previewLoading}
          onCandidatePreview={previewAvailable ? openCandidatePreview : undefined}
          candidatePreviewLoading={candidatePreviewLoading}
          candidatePreviewError={candidatePreviewError}
          candidateEntryRef={candidateEntryRef}
        />
      </main>
    );
  }
  return <TwinConsole token={token} onDisconnect={clear} />;
}

export default function App() {
  return (
    <TokenProvider>
      <Connector />
    </TokenProvider>
  );
}
