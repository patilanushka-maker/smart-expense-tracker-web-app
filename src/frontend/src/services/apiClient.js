import { API_BASE_URL } from '../config/env.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Kept strictly in JS module memory — never persisted to localStorage or sessionStorage.
let csrfTokenMemory = null;
let inFlightCsrfPromise = null;

/**
 * Normalized API error representing failed backend responses or network failures.
 */
export class ApiError extends Error {
  constructor(status, message, errors = [], { isNetworkError = false } = {}) {
    super(message || 'An unexpected error occurred');
    this.name = 'ApiError';
    this.status = status;
    this.errors = Array.isArray(errors) ? errors : [];
    this.isNetworkError = isNetworkError;
  }
}

/**
 * Checks whether a 403 error explicitly indicates a backend CSRF validation
 * failure (e.g., "Invalid or missing CSRF token") as opposed to unrelated
 * 403 authorization or origin errors.
 */
function isCsrfValidationFailure(status, message) {
  if (status !== 403 || typeof message !== 'string') {
    return false;
  }
  return message.toLowerCase().includes('csrf');
}

function buildUrl(endpoint) {
  const normalizedPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

async function parseJsonSafely(response) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return null;
  }
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Clears the cached in-memory CSRF token.
 */
export function clearCsrfToken() {
  csrfTokenMemory = null;
}

/**
 * Retrieves and caches a CSRF token from GET /api/auth/csrf-token in module memory.
 * Concurrent callers share the same in-flight request so duplicate network calls are avoided.
 * @param {{ forceRefresh?: boolean }} [options]
 * @returns {Promise<string>}
 */
export async function ensureCsrfToken({ forceRefresh = false } = {}) {
  if (csrfTokenMemory && !forceRefresh) {
    return csrfTokenMemory;
  }

  // Deduplicate both initial and concurrent forceRefresh CSRF fetches
  if (inFlightCsrfPromise) {
    return inFlightCsrfPromise;
  }

  const requestPromise = (async () => {
    let response;
    try {
      response = await fetch(buildUrl('/auth/csrf-token'), {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
        },
      });
    } catch {
      throw new ApiError(
        0,
        'Unable to reach the server. Please verify the backend is running.',
        [],
        { isNetworkError: true }
      );
    }

    const payload = await parseJsonSafely(response);
    if (!response.ok || !payload?.success || typeof payload?.data?.csrfToken !== 'string') {
      throw new ApiError(
        response.status,
        payload?.message || 'Failed to obtain CSRF protection token',
        payload?.errors || []
      );
    }

    csrfTokenMemory = payload.data.csrfToken;
    return csrfTokenMemory;
  })();

  inFlightCsrfPromise = requestPromise;
  try {
    return await requestPromise;
  } finally {
    if (inFlightCsrfPromise === requestPromise) {
      inFlightCsrfPromise = null;
    }
  }
}

/**
 * Core fetch wrapper for all backend API requests.
 * - Always sends credentials: 'include' for HttpOnly cookie authentication.
 * - Always requests JSON responses and parses the standard backend envelope.
 * - Automatically attaches X-CSRF-Token on POST, PUT, PATCH, and DELETE requests.
 * - Retries at most once if the backend explicitly rejects with a CSRF validation 403.
 */
export async function apiRequest(
  endpoint,
  { method = 'GET', body, headers = {}, signal, _hasRetriedCsrf = false } = {}
) {
  const upperMethod = method.toUpperCase();
  const isMutation = MUTATING_METHODS.has(upperMethod);

  const requestHeaders = {
    Accept: 'application/json',
    ...headers,
  };

  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
  }

  if (isMutation) {
    const token = await ensureCsrfToken();
    requestHeaders['X-CSRF-Token'] = token;
  }

  let response;
  try {
    response = await fetch(buildUrl(endpoint), {
      method: upperMethod,
      credentials: 'include',
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiError(
      0,
      'Unable to reach the server. Please verify the backend is running.',
      [],
      { isNetworkError: true }
    );
  }

  const payload = await parseJsonSafely(response);

  if (!response.ok) {
    const errorMessage =
      payload?.message || `Request failed with status ${response.status}`;

    // Retry at most once after refreshing the CSRF token, ONLY on explicit CSRF 403 errors
    if (
      isMutation &&
      !_hasRetriedCsrf &&
      isCsrfValidationFailure(response.status, errorMessage)
    ) {
      clearCsrfToken();
      await ensureCsrfToken({ forceRefresh: true });
      return apiRequest(endpoint, {
        method: upperMethod,
        body,
        headers,
        signal,
        _hasRetriedCsrf: true,
      });
    }

    throw new ApiError(response.status, errorMessage, payload?.errors || []);
  }

  if (!payload || payload.success !== true) {
    throw new ApiError(
      response.status,
      payload?.message || 'Unexpected response format from server',
      payload?.errors || []
    );
  }

  return payload.data;
}

export const apiClient = {
  get: (endpoint, options) => apiRequest(endpoint, { ...options, method: 'GET' }),
  post: (endpoint, body, options) =>
    apiRequest(endpoint, { ...options, method: 'POST', body }),
  put: (endpoint, body, options) =>
    apiRequest(endpoint, { ...options, method: 'PUT', body }),
  patch: (endpoint, body, options) =>
    apiRequest(endpoint, { ...options, method: 'PATCH', body }),
  delete: (endpoint, options) =>
    apiRequest(endpoint, { ...options, method: 'DELETE' }),
};
