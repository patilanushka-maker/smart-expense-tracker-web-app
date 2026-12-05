import { apiClient, ensureCsrfToken } from './apiClient.js';

/**
 * Fetches or refreshes the double-submit CSRF token in module memory.
 */
export async function getCsrfToken() {
  return ensureCsrfToken({ forceRefresh: true });
}

/**
 * Retrieves the currently authenticated user profile from GET /api/auth/me.
 * Throws ApiError(401) if no valid HttpOnly session cookie exists.
 */
export async function getCurrentUser(options = {}) {
  const data = await apiClient.get('/auth/me', options);
  return data.user;
}

/**
 * Registers a new user sending ONLY fields accepted by the strict backend Zod schema.
 */
export async function registerUser({ name, email, password, baseCurrency }) {
  const payload = {
    name,
    email,
    password,
    baseCurrency,
  };
  const data = await apiClient.post('/auth/register', payload);
  return data.user;
}

/**
 * Authenticates an existing user and receives the HttpOnly access_token cookie.
 */
export async function loginUser({ email, password }) {
  const payload = {
    email,
    password,
  };
  const data = await apiClient.post('/auth/login', payload);
  return data.user;
}

/**
 * Clears the server-side HttpOnly authentication cookie via POST /api/auth/logout.
 */
export async function logoutUser() {
  return apiClient.post('/auth/logout');
}
