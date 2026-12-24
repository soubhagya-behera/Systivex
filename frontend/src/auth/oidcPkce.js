// OIDC Authorization Code + PKCE (S256) login (DECISIONS.md D51).
//
// Pure Web Crypto, zero new dependencies. Access tokens are returned to
// React memory state only — never written to localStorage, sessionStorage,
// cookies, URLs, or logs. The single sessionStorage entry holds only the
// ephemeral single-use handshake parameters (state, code_verifier,
// redirectUri, tokenEndpoint) between the top-level redirect out and the
// callback return, and is unconditionally removed on callback (success or
// error) before the token exchange result is used.

export const PKCE_STORAGE_KEY = 'systivex.oidc.pkce';

const SAFE_MESSAGES = {
  unavailable: 'OIDC sign-in is unavailable right now. You can paste a bearer token instead.',
  discovery: 'OIDC sign-in is unavailable (invalid discovery document).',
  denied: 'OIDC sign-in was cancelled or denied by the provider.',
  missingCode: 'OIDC callback is missing the authorization code.',
  noPending: 'No pending OIDC sign-in found. Please sign in again.',
  stateMismatch: 'OIDC sign-in state mismatch. Please sign in again.',
  network: 'OIDC token exchange could not reach the provider. Please try again.',
  tokenFailed: 'OIDC token exchange failed. Please sign in again.'
};

class OidcError extends Error {
  constructor(message) {
    super(message);
    this.name = 'OidcError';
  }
}

function base64UrlEncode(bytes) {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomBase64Url(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Normalizes OIDC configuration from Vite env values. Returns null unless
 * both issuer (valid http/https URL) and clientId are non-blank. The
 * redirect URI defaults to the app origin root and, when explicitly
 * configured, must be same-origin.
 */
export function getOidcConfig(env) {
  const issuerRaw = typeof env?.VITE_OIDC_ISSUER === 'string' ? env.VITE_OIDC_ISSUER.trim() : '';
  const clientId =
    typeof env?.VITE_OIDC_CLIENT_ID === 'string' ? env.VITE_OIDC_CLIENT_ID.trim() : '';
  if (!issuerRaw || !clientId || !isHttpUrl(issuerRaw)) {
    return null;
  }
  const issuer = issuerRaw.replace(/\/+$/, '');
  let redirectUri;
  const configured =
    typeof env?.VITE_OIDC_REDIRECT_URI === 'string' ? env.VITE_OIDC_REDIRECT_URI.trim() : '';
  if (configured) {
    if (!isHttpUrl(configured)) {
      return null;
    }
    if (typeof window !== 'undefined' && new URL(configured).origin !== window.location.origin) {
      return null;
    }
    redirectUri = configured;
  } else if (typeof window !== 'undefined') {
    redirectUri = `${window.location.origin}/`;
  } else {
    return null;
  }
  return { issuer, clientId, redirectUri };
}

/**
 * Generates a PKCE pair: high-entropy base64url codeVerifier (43 chars from
 * 32 random bytes) and its SHA-256 base64url codeChallenge (S256). A fixed
 * verifier may be supplied (used by the RFC 7636 test vector).
 */
export async function generatePkcePair(codeVerifier) {
  const verifier =
    typeof codeVerifier === 'string' && codeVerifier ? codeVerifier : randomBase64Url(32);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return {
    codeVerifier: verifier,
    codeChallenge: base64UrlEncode(new Uint8Array(digest)),
    codeChallengeMethod: 'S256'
  };
}

function storageOrThrow(storage) {
  if (!storage) {
    throw new OidcError(SAFE_MESSAGES.unavailable);
  }
  return storage;
}

/**
 * Runs OIDC discovery, stores the ephemeral handshake parameters, and
 * navigates to the authorization endpoint. Returns the authorization URL
 * (navigation itself is the side effect in browser use).
 */
export async function startOidcLogin(config, deps = {}) {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const storage = storageOrThrow(deps.storage ?? window.sessionStorage);
  const navigate =
    deps.navigate ??
    ((url) => {
      window.location.href = url;
    });

  let discovery;
  try {
    const issuer = String(config.issuer).replace(/\/+$/, '');
    const response = await fetchImpl(`${issuer}/.well-known/openid-configuration`, {
      headers: { Accept: 'application/json' }
    });
    if (!response || response.ok !== true) {
      throw new OidcError(SAFE_MESSAGES.discovery);
    }
    discovery = await response.json();
  } catch (error) {
    if (error instanceof OidcError) throw error;
    throw new OidcError(SAFE_MESSAGES.discovery);
  }

  const { authorization_endpoint: authorizationEndpoint, token_endpoint: tokenEndpoint } =
    discovery ?? {};
  if (!isHttpUrl(authorizationEndpoint) || !isHttpUrl(tokenEndpoint)) {
    throw new OidcError(SAFE_MESSAGES.discovery);
  }

  const state = randomBase64Url(32);
  const { codeVerifier, codeChallenge, codeChallengeMethod } = await generatePkcePair();

  storage.setItem(
    PKCE_STORAGE_KEY,
    JSON.stringify({ state, codeVerifier, redirectUri: config.redirectUri, tokenEndpoint })
  );

  const url = new URL(authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('scope', 'openid');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', codeChallengeMethod);

  const authorizationUrl = url.toString();
  navigate(authorizationUrl);
  return authorizationUrl;
}

export function hasOidcCallbackParams(search) {
  const params = new URLSearchParams(typeof search === 'string' ? search : '');
  return params.has('code') || params.has('error');
}

/**
 * Completes the callback: strips query params from the URL immediately,
 * unconditionally removes the ephemeral handshake entry (finally, on every
 * path), validates state, exchanges the code, and returns only the
 * access_token string for in-memory React state. All failures throw
 * OidcError with fixed safe messages (no bodies/tokens echoed).
 */
export async function completeOidcCallback(config, search, deps = {}) {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const storage = deps.storage ?? window.sessionStorage;
  const history = deps.history ?? window.history;
  const location = deps.location ?? window.location;

  try {
    history.replaceState({}, document.title, location.pathname);

    const params = new URLSearchParams(typeof search === 'string' ? search : '');
    if (params.has('error')) {
      throw new OidcError(SAFE_MESSAGES.denied);
    }
    const code = params.get('code');
    if (!code) {
      throw new OidcError(SAFE_MESSAGES.missingCode);
    }

    let stored = null;
    try {
      const raw = storage?.getItem(PKCE_STORAGE_KEY);
      stored = raw ? JSON.parse(raw) : null;
    } catch {
      stored = null;
    }
    if (!stored?.state || !stored?.codeVerifier || !stored?.redirectUri || !stored?.tokenEndpoint) {
      throw new OidcError(SAFE_MESSAGES.noPending);
    }
    if (params.get('state') !== stored.state) {
      throw new OidcError(SAFE_MESSAGES.stateMismatch);
    }

    let response;
    try {
      response = await fetchImpl(stored.tokenEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json'
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: config.clientId,
          code,
          redirect_uri: stored.redirectUri,
          code_verifier: stored.codeVerifier
        }).toString()
      });
    } catch {
      throw new OidcError(SAFE_MESSAGES.network);
    }
    if (!response || response.ok !== true) {
      throw new OidcError(SAFE_MESSAGES.tokenFailed);
    }

    let body;
    try {
      body = await response.json();
    } catch {
      throw new OidcError(SAFE_MESSAGES.tokenFailed);
    }
    if (typeof body?.access_token !== 'string' || !body.access_token) {
      throw new OidcError(SAFE_MESSAGES.tokenFailed);
    }
    return body.access_token;
  } finally {
    try {
      storage?.removeItem(PKCE_STORAGE_KEY);
    } catch {
      // Storage unavailable: nothing further can be removed.
    }
  }
}

// In-flight callback exchanges, keyed by issuer+client+search. React 19
// StrictMode double-invokes mount effects in development: the first effect
// starts the exchange (which strips the URL and, on settle, removes the
// ephemeral sessionStorage entry), its cleanup runs, and the second effect
// must observe the SAME exchange rather than a stripped URL / missing
// entry. Returning the cached promise guarantees exactly one token POST.
const inflightCallbacks = new Map();

export function completeOidcCallbackOnce(config, search, deps = {}) {
  const key = `${config?.issuer ?? ''}|${config?.clientId ?? ''}|${search}`;
  const existing = inflightCallbacks.get(key);
  if (existing) {
    return existing;
  }
  const promise = completeOidcCallback(config, search, deps);
  inflightCallbacks.set(key, promise);
  const cleanup = () => {
    if (inflightCallbacks.get(key) === promise) {
      inflightCallbacks.delete(key);
    }
  };
  promise.then(cleanup, cleanup);
  return promise;
}

export { OidcError, SAFE_MESSAGES };
