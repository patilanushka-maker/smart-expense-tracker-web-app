const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

// Explicit Prisma select object ensuring passwordHash is never returned.
const SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  baseCurrency: true,
  createdAt: true,
  updatedAt: true,
};

/**
 * Converts a user record into a safe API payload without sensitive fields.
 * @param {Record<string, any>} user
 */
function toSafeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    baseCurrency: user.baseCurrency,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/**
 * Converts a duration string like "7d", "12h", "30m", or "3600s" to milliseconds
 * for cookie maxAge. Defaults to 7 days if unrecognized.
 * @param {string} duration
 * @returns {number}
 */
function parseDurationToMs(duration) {
  const fallbackMs = 7 * 24 * 60 * 60 * 1000;
  if (typeof duration !== 'string') {
    return fallbackMs;
  }

  const match = duration.trim().match(/^(\d+)([smhd])$/i);
  if (!match) {
    return fallbackMs;
  }

  const value = Number.parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  const multipliers = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };

  return value * multipliers[unit];
}

/**
 * Hashes a plain-text password using bcrypt with configured salt rounds.
 * @param {string} plainPassword
 * @returns {Promise<string>}
 */
async function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, env.bcryptSaltRounds);
}

/**
 * Compares a plain-text password against a stored bcrypt hash.
 * @param {string} plainPassword
 * @param {string} passwordHash
 * @returns {Promise<boolean>}
 */
async function verifyPassword(plainPassword, passwordHash) {
  return bcrypt.compare(plainPassword, passwordHash);
}

/**
 * Signs a JWT containing only the user's subject ID (sub).
 * @param {string} userId
 * @returns {string}
 */
function signAuthToken(userId) {
  return jwt.sign({ sub: userId }, env.getJwtSecret(), {
    expiresIn: env.jwtExpiresIn,
    algorithm: 'HS256',
  });
}

/**
 * Verifies and decodes an incoming JWT from the HttpOnly cookie.
 * @param {string} token
 * @returns {{ sub: string, iat: number, exp: number }}
 */
function verifyAuthToken(token) {
  return jwt.verify(token, env.getJwtSecret(), {
    algorithms: ['HS256'],
  });
}

/**
 * Generates a cryptographically strong random CSRF token.
 * @returns {string}
 */
function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Cookie attributes for the HttpOnly JWT authentication cookie.
 */
function getAuthCookieOptions() {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/',
    maxAge: parseDurationToMs(env.jwtExpiresIn),
  };
}

/**
 * Matching cookie attributes used when clearing the JWT cookie on logout.
 */
function getClearAuthCookieOptions() {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/',
  };
}

/**
 * Cookie attributes for the double-submit CSRF cookie (readable by same-origin
 * frontend JavaScript so it can be echoed in the X-CSRF-Token request header).
 */
function getCsrfCookieOptions() {
  return {
    httpOnly: false,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/',
  };
}

module.exports = {
  SAFE_USER_SELECT,
  toSafeUser,
  hashPassword,
  verifyPassword,
  signAuthToken,
  verifyAuthToken,
  generateCsrfToken,
  getAuthCookieOptions,
  getClearAuthCookieOptions,
  getCsrfCookieOptions,
};
