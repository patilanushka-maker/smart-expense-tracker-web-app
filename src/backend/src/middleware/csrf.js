const crypto = require('crypto');
const env = require('../config/env');
const AppError = require('../utils/AppError');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Constant-time string comparison to prevent timing side-channels.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function tokensMatch(a, b) {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Extracts and normalizes the origin (scheme + host + port) from an Origin or
 * Referer header, returning null if malformed.
 * @param {string} headerValue
 * @returns {string | null}
 */
function parseOrigin(headerValue) {
  try {
    const parsed = new URL(headerValue);
    return parsed.origin === 'null' ? null : parsed.origin;
  } catch {
    return null;
  }
}

/**
 * CSRF protection middleware for cookie-based state-changing requests
 * (POST, PUT, PATCH, DELETE):
 * 1. If a browser Origin header is present, verifies it matches CLIENT_URL.
 *    If Origin is absent but Referer is present, verifies Referer origin matches CLIENT_URL.
 * 2. Requires a double-submit CSRF cookie (csrf_token) matching the
 *    X-CSRF-Token request header using constant-time comparison.
 */
function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    return next();
  }

  const origin = req.get('origin');
  if (origin !== undefined) {
    const normalizedOrigin = parseOrigin(origin);
    if (!normalizedOrigin || normalizedOrigin !== env.clientUrl) {
      return next(new AppError(403, 'Forbidden: untrusted request origin'));
    }
  } else {
    const referer = req.get('referer');
    if (referer !== undefined) {
      const refererOrigin = parseOrigin(referer);
      if (!refererOrigin || refererOrigin !== env.clientUrl) {
        return next(new AppError(403, 'Forbidden: untrusted request referer'));
      }
    }
  }

  const cookieToken = req.cookies && req.cookies[env.csrfCookieName];
  const headerToken = req.get('x-csrf-token');

  if (
    typeof cookieToken !== 'string' ||
    typeof headerToken !== 'string' ||
    cookieToken.length < 32 ||
    !tokensMatch(cookieToken, headerToken)
  ) {
    return next(new AppError(403, 'Invalid or missing CSRF token'));
  }

  return next();
}

module.exports = {
  csrfProtection,
};
