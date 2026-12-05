const env = require('../config/env');
const authService = require('../services/auth.service');
const { sendSuccess } = require('../utils/response');
const {
  generateCsrfToken,
  getAuthCookieOptions,
  getClearAuthCookieOptions,
  getCsrfCookieOptions,
} = require('../utils/auth');

/**
 * GET /api/auth/csrf-token
 * Issues a double-submit CSRF cookie and returns the matching token so the
 * frontend can send it in the X-CSRF-Token header on state-changing requests.
 */
function getCsrfToken(req, res) {
  const existingToken = req.cookies && req.cookies[env.csrfCookieName];
  const csrfToken =
    typeof existingToken === 'string' && existingToken.length >= 32
      ? existingToken
      : generateCsrfToken();

  res.cookie(env.csrfCookieName, csrfToken, getCsrfCookieOptions());
  return sendSuccess(res, 200, 'CSRF token issued', { csrfToken });
}

/**
 * POST /api/auth/register
 * Registers a user and stores the signed JWT exclusively in an HttpOnly cookie.
 */
async function register(req, res, next) {
  try {
    const { user, token } = await authService.registerUser(req.body);
    res.cookie(env.authCookieName, token, getAuthCookieOptions());
    return sendSuccess(res, 201, 'Registration successful', { user });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/auth/login
 * Verifies user credentials and sets the HttpOnly JWT cookie.
 */
async function login(req, res, next) {
  try {
    const { user, token } = await authService.loginUser(req.body);
    res.cookie(env.authCookieName, token, getAuthCookieOptions());
    return sendSuccess(res, 200, 'Login successful', { user });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/auth/logout
 * Clears the HttpOnly JWT authentication cookie on the server.
 */
function logout(req, res) {
  res.clearCookie(env.authCookieName, getClearAuthCookieOptions());
  return sendSuccess(res, 200, 'Logout successful', { loggedOut: true });
}

/**
 * GET /api/auth/me
 * Returns the currently authenticated user's safe profile (populated by requireAuth).
 */
async function me(req, res, next) {
  try {
    const user = await authService.getCurrentUser(req.user.id);
    return sendSuccess(res, 200, 'Authenticated user retrieved', { user });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getCsrfToken,
  register,
  login,
  logout,
  me,
};
