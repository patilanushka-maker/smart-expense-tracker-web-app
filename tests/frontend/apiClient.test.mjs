import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  apiClient,
  ApiError,
  clearCsrfToken,
  ensureCsrfToken,
} from '../../src/frontend/src/services/apiClient.js';
import {
  getCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
} from '../../src/frontend/src/services/authService.js';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Phase 4 Step 1 — Frontend API Client & Auth Service', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearCsrfToken();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearCsrfToken();
  });

  it('Sends credentials: include and Accept: application/json on GET without fetching CSRF', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url, init });
      return jsonResponse(200, {
        success: true,
        message: 'Authenticated user retrieved',
        data: { user: { id: 'u1', email: 'test@example.test', baseCurrency: 'INR' } },
      });
    };

    const user = await getCurrentUser();
    assert.equal(user.id, 'u1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.credentials, 'include');
    assert.equal(calls[0].init.headers.Accept, 'application/json');
    assert.equal(calls[0].init.headers['X-CSRF-Token'], undefined);
  });

  it('Deduplicates concurrent CSRF token requests (initial and forceRefresh)', async () => {
    let csrfRequests = 0;
    globalThis.fetch = async (url) => {
      assert.ok(String(url).endsWith('/auth/csrf-token'));
      csrfRequests += 1;
      await new Promise((r) => setTimeout(r, 15));
      return jsonResponse(200, {
        success: true,
        message: 'CSRF token issued',
        data: { csrfToken: `token_${csrfRequests}_${'a'.repeat(32)}` },
      });
    };

    const [a, b, c] = await Promise.all([
      ensureCsrfToken(),
      ensureCsrfToken(),
      ensureCsrfToken(),
    ]);
    assert.equal(a, b);
    assert.equal(b, c);
    assert.equal(csrfRequests, 1);

    // Concurrent forceRefresh calls must also share a single network request
    const [r1, r2] = await Promise.all([
      ensureCsrfToken({ forceRefresh: true }),
      ensureCsrfToken({ forceRefresh: true }),
    ]);
    assert.equal(r1, r2);
    assert.equal(csrfRequests, 2);
  });

  it('Retries at most once on explicit CSRF 403 and never retries unrelated 403', async () => {
    let csrfIssued = 0;
    let mutationCalls = 0;

    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        csrfIssued += 1;
        return jsonResponse(200, {
          success: true,
          data: { csrfToken: `csrf_tok_${csrfIssued}_${'b'.repeat(32)}` },
        });
      }

      mutationCalls += 1;
      // First mutation fails with explicit CSRF validation 403
      if (mutationCalls === 1) {
        return jsonResponse(403, {
          success: false,
          message: 'Invalid or missing CSRF token',
        });
      }
      // Second attempt (with refreshed token) succeeds
      assert.ok(init.headers['X-CSRF-Token'].startsWith('csrf_tok_2_'));
      return jsonResponse(200, {
        success: true,
        data: { loggedOut: true },
      });
    };

    const result = await logoutUser();
    assert.equal(result.loggedOut, true);
    assert.equal(csrfIssued, 2);
    assert.equal(mutationCalls, 2);

    // If retry ALSO fails with CSRF 403, stop after 1 retry (no infinite loop)
    mutationCalls = 0;
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        csrfIssued += 1;
        return jsonResponse(200, {
          success: true,
          data: { csrfToken: `csrf_tok_${csrfIssued}_${'c'.repeat(32)}` },
        });
      }
      mutationCalls += 1;
      return jsonResponse(403, {
        success: false,
        message: 'Invalid or missing CSRF token',
      });
    };

    await assert.rejects(
      () => apiClient.post('/auth/logout'),
      (err) => err instanceof ApiError && err.status === 403
    );
    assert.equal(mutationCalls, 2);

    // Unrelated 403 (untrusted Origin / forbidden resource) MUST NOT refresh CSRF or retry
    const csrfBeforeUnrelated = csrfIssued;
    mutationCalls = 0;
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        csrfIssued += 1;
        return jsonResponse(200, {
          success: true,
          data: { csrfToken: `csrf_tok_${csrfIssued}_${'d'.repeat(32)}` },
        });
      }
      mutationCalls += 1;
      return jsonResponse(403, {
        success: false,
        message: 'Forbidden: untrusted request origin',
      });
    };

    await assert.rejects(
      () => apiClient.post('/auth/logout'),
      (err) =>
        err instanceof ApiError &&
        err.status === 403 &&
        err.message === 'Forbidden: untrusted request origin'
    );
    assert.equal(csrfIssued, csrfBeforeUnrelated);
    assert.equal(mutationCalls, 1);
  });

  it('Handles network failures, non-JSON responses, and AbortError safely', async () => {
    // Network failure -> ApiError with isNetworkError: true
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    await assert.rejects(
      () => apiClient.get('/auth/me'),
      (err) => err instanceof ApiError && err.status === 0 && err.isNetworkError === true
    );

    // Non-JSON 502 response -> safe ApiError without JSON parse crash
    globalThis.fetch = async () =>
      new Response('Bad Gateway', {
        status: 502,
        headers: { 'Content-Type': 'text/plain' },
      });
    await assert.rejects(
      () => apiClient.get('/auth/me'),
      (err) => err instanceof ApiError && err.status === 502
    );

    // AbortError is rethrown as AbortError (for StrictMode/unmount handling)
    globalThis.fetch = async () => {
      const abortErr = new Error('The operation was aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    };
    await assert.rejects(
      () => apiClient.get('/auth/me'),
      (err) => err.name === 'AbortError'
    );
  });

  it('authService sends only strict backend Zod fields on register and login', async () => {
    const sentBodies = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, {
          success: true,
          data: { csrfToken: 'e'.repeat(64) },
        });
      }
      sentBodies.push({ url: String(url), body: JSON.parse(init.body) });
      return jsonResponse(201, {
        success: true,
        data: { user: { id: 'u2', name: 'Asha', email: 'asha@example.test', baseCurrency: 'USD' } },
      });
    };

    await registerUser({
      name: 'Asha',
      email: 'asha@example.test',
      password: 'Password123',
      baseCurrency: 'USD',
      confirmPassword: 'Password123',
      userId: 'spoofed-id',
    });

    await loginUser({
      email: 'asha@example.test',
      password: 'Password123',
      rememberMe: true,
    });

    assert.deepEqual(Object.keys(sentBodies[0].body).sort(), [
      'baseCurrency',
      'email',
      'name',
      'password',
    ]);
    assert.deepEqual(Object.keys(sentBodies[1].body).sort(), [
      'email',
      'password',
    ]);
  });
});
