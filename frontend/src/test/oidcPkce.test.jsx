import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  PKCE_STORAGE_KEY,
  completeOidcCallback,
  completeOidcCallbackOnce,
  generatePkcePair,
  getOidcConfig,
  hasOidcCallbackParams,
  startOidcLogin
} from '../auth/oidcPkce.js';
import { TokenGate } from '../components/TokenGate.jsx';
import App from '../App.jsx';

const ISSUER = 'http://127.0.0.1:8180/realms/systivex-dev';
const AUTH_ENDPOINT = `${ISSUER}/protocol/openid-connect/auth`;
const TOKEN_ENDPOINT = `${ISSUER}/protocol/openid-connect/token`;
const CONFIG = { issuer: ISSUER, clientId: 'systivex-console', redirectUri: 'http://localhost:3000/' };

const okJson = (body) => ({ ok: true, status: 200, json: async () => body });

function seedPending(overrides = {}) {
  const pending = {
    state: 'test-state-123',
    codeVerifier: 'test-code-verifier-0123456789abcdef',
    redirectUri: CONFIG.redirectUri,
    tokenEndpoint: TOKEN_ENDPOINT,
    ...overrides
  };
  window.sessionStorage.setItem(PKCE_STORAGE_KEY, JSON.stringify(pending));
  return pending;
}

function setUrl(path) {
  window.history.pushState({}, document.title, path);
}

function expectStoragesEmpty() {
  expect(window.localStorage.length).toBe(0);
  expect(window.sessionStorage.length).toBe(0);
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  setUrl('/');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  window.sessionStorage.clear();
  window.localStorage.clear();
  setUrl('/');
});

describe('getOidcConfig', () => {
  it('returns normalized config when issuer and client id are present', () => {
    expect(
      getOidcConfig({ VITE_OIDC_ISSUER: `${ISSUER}/`, VITE_OIDC_CLIENT_ID: ' systivex-console ' })
    ).toEqual({ issuer: ISSUER, clientId: 'systivex-console', redirectUri: `${window.location.origin}/` });
  });

  it('returns null when issuer or client id is blank or non-http', () => {
    expect(getOidcConfig({ VITE_OIDC_CLIENT_ID: 'x' })).toBeNull();
    expect(getOidcConfig({ VITE_OIDC_ISSUER: ISSUER })).toBeNull();
    expect(getOidcConfig({ VITE_OIDC_ISSUER: '  ', VITE_OIDC_CLIENT_ID: 'x' })).toBeNull();
    expect(getOidcConfig({ VITE_OIDC_ISSUER: 'ftp://example.com', VITE_OIDC_CLIENT_ID: 'x' })).toBeNull();
    expect(getOidcConfig({})).toBeNull();
    expect(getOidcConfig(undefined)).toBeNull();
  });

  it('rejects a cross-origin configured redirect URI', () => {
    expect(
      getOidcConfig({
        VITE_OIDC_ISSUER: ISSUER,
        VITE_OIDC_CLIENT_ID: 'systivex-console',
        VITE_OIDC_REDIRECT_URI: 'http://127.0.0.1:9999/callback'
      })
    ).toBeNull();
  });
});

describe('generatePkcePair', () => {
  it('matches the RFC 7636 S256 test vector exactly', async () => {
    const pair = await generatePkcePair('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(pair.codeVerifier).toBe('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(pair.codeChallenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(pair.codeChallengeMethod).toBe('S256');
  });

  it('generates a high-entropy 43-character verifier by default', async () => {
    const pair = await generatePkcePair();
    expect(pair.codeVerifier).toHaveLength(43);
    expect(pair.codeChallenge).toHaveLength(43);
  });
});

describe('startOidcLogin', () => {
  it('fetches discovery, stores only ephemeral params, and navigates with PKCE params', async () => {
    const fetchImpl = vi.fn(async () => okJson({
      authorization_endpoint: AUTH_ENDPOINT,
      token_endpoint: TOKEN_ENDPOINT
    }));
    const navigate = vi.fn();

    const url = await startOidcLogin(CONFIG, { fetchImpl, navigate });

    expect(fetchImpl).toHaveBeenCalledWith(`${ISSUER}/.well-known/openid-configuration`, expect.anything());
    expect(navigate).toHaveBeenCalledWith(url);
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(AUTH_ENDPOINT);
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('client_id')).toBe('systivex-console');
    expect(parsed.searchParams.get('redirect_uri')).toBe(CONFIG.redirectUri);
    expect(parsed.searchParams.get('scope')).toBe('openid');
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');

    const stored = JSON.parse(window.sessionStorage.getItem(PKCE_STORAGE_KEY));
    expect(Object.keys(stored).sort()).toEqual(['codeVerifier', 'redirectUri', 'state', 'tokenEndpoint']);
    expect(parsed.searchParams.get('state')).toBe(stored.state);
    expect(stored.redirectUri).toBe(CONFIG.redirectUri);
    expect(stored.tokenEndpoint).toBe(TOKEN_ENDPOINT);
    const recomputed = await generatePkcePair(stored.codeVerifier);
    expect(parsed.searchParams.get('code_challenge')).toBe(recomputed.codeChallenge);
    expect(window.localStorage.length).toBe(0);
  });

  it('rejects invalid discovery endpoints without storing anything', async () => {
    const fetchImpl = vi.fn(async () => okJson({
      authorization_endpoint: 'javascript:alert(1)',
      token_endpoint: TOKEN_ENDPOINT
    }));
    await expect(startOidcLogin(CONFIG, { fetchImpl, navigate: vi.fn() })).rejects.toThrow(
      /invalid discovery document/i
    );
    expectStoragesEmpty();
  });
});

describe('hasOidcCallbackParams', () => {
  it('detects code and error params only', () => {
    expect(hasOidcCallbackParams('?code=abc')).toBe(true);
    expect(hasOidcCallbackParams('?error=access_denied')).toBe(true);
    expect(hasOidcCallbackParams('?foo=bar')).toBe(false);
    expect(hasOidcCallbackParams('')).toBe(false);
  });
});

describe('completeOidcCallback success', () => {
  it('strips URL params, returns the token to memory, and empties both storages', async () => {
    const pending = seedPending();
    setUrl('/?code=auth-code-1&state=test-state-123');
    let sentBody;
    const fetchImpl = vi.fn(async (url, options) => {
      expect(url).toBe(TOKEN_ENDPOINT);
      sentBody = new URLSearchParams(options.body);
      expect(options.headers['Content-Type']).toContain('application/x-www-form-urlencoded');
      return okJson({ access_token: 'access-token-xyz', token_type: 'Bearer' });
    });

    const token = await completeOidcCallback(CONFIG, window.location.search, { fetchImpl });

    expect(token).toBe('access-token-xyz');
    expect(sentBody.get('grant_type')).toBe('authorization_code');
    expect(sentBody.get('client_id')).toBe('systivex-console');
    expect(sentBody.get('code')).toBe('auth-code-1');
    expect(sentBody.get('redirect_uri')).toBe(pending.redirectUri);
    expect(sentBody.get('code_verifier')).toBe(pending.codeVerifier);
    expect(window.location.search).toBe('');
    expectStoragesEmpty();
  });
});

describe('completeOidcCallback failure paths', () => {
  const failures = [
    {
      name: 'state mismatch',
      arrange: () => seedPending(),
      search: '/?code=auth-code-1&state=WRONG-state',
      fetchImpl: vi.fn(async () => okJson({ access_token: 'should-not-return' })),
      message: /state mismatch/i
    },
    {
      name: 'missing PKCE state',
      arrange: () => {},
      search: '/?code=auth-code-1&state=test-state-123',
      fetchImpl: vi.fn(async () => okJson({ access_token: 'should-not-return' })),
      message: /no pending oidc/i
    },
    {
      name: 'OIDC error param',
      arrange: () => seedPending(),
      search: '/?error=access_denied&state=test-state-123',
      fetchImpl: vi.fn(async () => okJson({ access_token: 'should-not-return' })),
      message: /cancelled or denied/i
    },
    {
      name: 'token endpoint 400',
      arrange: () => seedPending(),
      search: '/?code=auth-code-1&state=test-state-123',
      fetchImpl: vi.fn(async () => ({
        ok: false,
        status: 400,
        json: async () => ({ error: 'secret-detail-should-not-leak' })
      })),
      message: /token exchange failed/i,
      leak: 'secret-detail-should-not-leak'
    },
    {
      name: 'token endpoint 500',
      arrange: () => seedPending(),
      search: '/?code=auth-code-1&state=test-state-123',
      fetchImpl: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
      message: /token exchange failed/i
    },
    {
      name: 'non-JSON token response',
      arrange: () => seedPending(),
      search: '/?code=auth-code-1&state=test-state-123',
      fetchImpl: vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('not json');
        }
      })),
      message: /token exchange failed/i
    },
    {
      name: 'missing access_token',
      arrange: () => seedPending(),
      search: '/?code=auth-code-1&state=test-state-123',
      fetchImpl: vi.fn(async () => okJson({ token_type: 'Bearer', leak_field: 'should-not-leak' })),
      message: /token exchange failed/i,
      leak: 'should-not-leak'
    }
  ];

  for (const scenario of failures) {
    it(`strips URL, returns safe message, empties storages: ${scenario.name}`, async () => {
      scenario.arrange();
      setUrl(scenario.search);

      let caught;
      try {
        await completeOidcCallback(CONFIG, window.location.search, {
          fetchImpl: scenario.fetchImpl
        });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeTruthy();
      expect(caught.message).toMatch(scenario.message);
      if (scenario.leak) {
        expect(caught.message).not.toContain(scenario.leak);
      }
      expect(caught.message).not.toContain('should-not-return');
      expect(window.location.search).toBe('');
      expectStoragesEmpty();
    });
  }
});

describe('TokenGate / App OIDC integration', () => {
  it('renders the OIDC button when configured and keeps manual paste as fallback', async () => {
    const user = userEvent.setup();
    const onOidcLogin = vi.fn();
    render(<TokenGate onSubmit={vi.fn()} oidcEnabled onOidcLogin={onOidcLogin} />);

    const button = screen.getByRole('button', { name: /sign in with oidc/i });
    expect(screen.getByLabelText(/bearer token/i)).toBeInTheDocument();
    await user.click(button);
    expect(onOidcLogin).toHaveBeenCalledTimes(1);
  });

  it('shows the unavailable notice and no OIDC button when unconfigured', () => {
    render(<TokenGate onSubmit={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /sign in with oidc/i })).toBeNull();
    expect(screen.getByText(/live oidc sign-in is unavailable/i)).toBeInTheDocument();
  });

  it('App exchanges the callback into memory without leaking to storage', async () => {
    vi.stubEnv('VITE_OIDC_ISSUER', ISSUER);
    vi.stubEnv('VITE_OIDC_CLIENT_ID', 'systivex-console');
    seedPending({ redirectUri: `${window.location.origin}/` });
    setUrl('/?code=auth-code-1&state=test-state-123');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (String(url).includes('/protocol/openid-connect/token')) {
          return okJson({ access_token: 'app-access-token' });
        }
        return okJson([]);
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: /connect to the control plane/i })).toBeNull();
    });
    expect(window.location.search).toBe('');
    expectStoragesEmpty();
  });

  it('App shows the safe error on TokenGate when callback state mismatches', async () => {
    vi.stubEnv('VITE_OIDC_ISSUER', ISSUER);
    vi.stubEnv('VITE_OIDC_CLIENT_ID', 'systivex-console');
    seedPending({ redirectUri: `${window.location.origin}/` });
    setUrl('/?code=auth-code-1&state=WRONG');
    vi.stubGlobal('fetch', vi.fn(async () => okJson({ access_token: 'should-not-use' })));

    render(<App />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/state mismatch/i);
    expect(
      screen.getByRole('heading', { name: /connect to the control plane/i })
    ).toBeInTheDocument();
    expect(window.location.search).toBe('');
    expectStoragesEmpty();
  });

  it('App under StrictMode exchanges the code exactly once and keeps the token', async () => {
    vi.stubEnv('VITE_OIDC_ISSUER', ISSUER);
    vi.stubEnv('VITE_OIDC_CLIENT_ID', 'systivex-console');
    seedPending({ redirectUri: `${window.location.origin}/` });
    setUrl('/?code=auth-code-strict&state=test-state-123');
    let tokenCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (String(url).includes('/protocol/openid-connect/token')) {
          tokenCalls += 1;
          return okJson({ access_token: 'strictmode-token' });
        }
        return okJson([]);
      })
    );

    render(
      <StrictMode>
        <App />
      </StrictMode>
    );

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: /connect to the control plane/i })).toBeNull();
    });
    expect(tokenCalls).toBe(1);
    expect(window.location.search).toBe('');
    expectStoragesEmpty();
  });
});

describe('StrictMode dedupe and issuer trailing slash', () => {
  it('completeOidcCallbackOnce dedupes concurrent calls for the same search', async () => {
    seedPending();
    const search = '?code=auth-code-dedupe&state=test-state-123';
    setUrl(`/${search}`);
    let tokenCalls = 0;
    const fetchImpl = vi.fn(async () => {
      tokenCalls += 1;
      return okJson({ access_token: 'deduped-token' });
    });

    const [first, second] = await Promise.all([
      completeOidcCallbackOnce(CONFIG, search, { fetchImpl }),
      completeOidcCallbackOnce(CONFIG, search, { fetchImpl })
    ]);

    expect(first).toBe('deduped-token');
    expect(second).toBe('deduped-token');
    expect(tokenCalls).toBe(1);
    expect(window.location.search).toBe('');
    expectStoragesEmpty();
  });

  it('startOidcLogin strips trailing slashes from issuer before discovery', async () => {
    let requestedUrl;
    const fetchImpl = vi.fn(async (url) => {
      requestedUrl = url;
      return okJson({ authorization_endpoint: AUTH_ENDPOINT, token_endpoint: TOKEN_ENDPOINT });
    });

    await startOidcLogin({ ...CONFIG, issuer: `${ISSUER}///` }, { fetchImpl, navigate: vi.fn() });

    expect(requestedUrl).toBe(`${ISSUER}/.well-known/openid-configuration`);
    window.sessionStorage.clear();
  });
});
