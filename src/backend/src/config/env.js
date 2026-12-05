const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const SUPPORTED_CURRENCIES = [
  'INR',
  'USD',
  'EUR',
  'GBP',
  'AED',
  'SGD',
  'CAD',
  'AUD',
  'JPY',
];

const VALID_SAME_SITE = ['lax', 'strict', 'none'];
const PLACEHOLDER_JWT_SECRETS = [
  'replace_with_a_long_random_secret_key',
  'changeme',
  'secret',
];

// Load environment variables from project root .env (or backend .env fallback)
// without overriding variables already provided by the host environment.
const envCandidates = [
  path.resolve(__dirname, '../../../../.env'),
  path.resolve(__dirname, '../../.env'),
];

for (const envPath of envCandidates) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

/**
 * Redacts credentials inside a PostgreSQL connection URI so passwords are
 * never printed in logs or error messages.
 * @param {string | undefined} rawUrl
 * @returns {string}
 */
function maskDatabaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return '(not set)';
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.password) {
      parsed.password = '****';
    }
    return parsed.toString();
  } catch {
    return '(invalid URL format)';
  }
}

/**
 * Validates that DATABASE_URL is present and points to PostgreSQL.
 * Throws a safe, password-free error if invalid.
 * @param {string | undefined} rawUrl
 * @returns {string}
 */
function validateDatabaseUrl(rawUrl = process.env.DATABASE_URL) {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.trim() === '') {
    throw new Error(
      'DATABASE_URL is not set. Copy .env.example to .env and configure a valid PostgreSQL connection string.'
    );
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(
      'DATABASE_URL is not a valid URL. Expected format: postgresql://<USER>:<PASSWORD>@<HOST>:<PORT>/<DATABASE>?schema=public'
    );
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(
      `Unsupported DATABASE_URL protocol "${parsed.protocol}". This project requires PostgreSQL ("postgresql://").`
    );
  }

  if (!parsed.hostname || !parsed.pathname || parsed.pathname === '/') {
    throw new Error(
      'DATABASE_URL must specify both a PostgreSQL host and database name.'
    );
  }

  return rawUrl;
}

/**
 * Validates JWT_SECRET without ever printing or exposing its value.
 * @param {string | undefined} rawSecret
 * @returns {string}
 */
function validateJwtSecret(rawSecret = process.env.JWT_SECRET) {
  if (!rawSecret || typeof rawSecret !== 'string' || rawSecret.trim() === '') {
    throw new Error(
      'JWT_SECRET is not set. Configure a strong random JWT_SECRET (at least 32 characters) in src/backend/.env.'
    );
  }

  const trimmed = rawSecret.trim();
  if (PLACEHOLDER_JWT_SECRETS.includes(trimmed.toLowerCase())) {
    throw new Error(
      'JWT_SECRET is still set to a placeholder value. Replace it with a cryptographically secure random secret in src/backend/.env.'
    );
  }

  if (trimmed.length < 32) {
    throw new Error(
      'JWT_SECRET must be at least 32 characters long for secure token signing.'
    );
  }

  return trimmed;
}

const rawDefaultCurrency = (process.env.DEFAULT_CURRENCY || 'INR').toUpperCase();
const defaultCurrency = SUPPORTED_CURRENCIES.includes(rawDefaultCurrency)
  ? rawDefaultCurrency
  : 'INR';

const rawSameSite = (process.env.COOKIE_SAME_SITE || 'lax').toLowerCase();
const cookieSameSite = VALID_SAME_SITE.includes(rawSameSite)
  ? rawSameSite
  : 'lax';

const parsedSaltRounds = Number.parseInt(
  process.env.BCRYPT_SALT_ROUNDS || '10',
  10
);
const bcryptSaltRounds =
  Number.isInteger(parsedSaltRounds) && parsedSaltRounds >= 10
    ? parsedSaltRounds
    : 10;

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

const env = {
  nodeEnv,
  isProduction,
  port: Number.parseInt(process.env.PORT || '5000', 10),
  clientUrl: (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  defaultCurrency,
  supportedCurrencies: SUPPORTED_CURRENCIES,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  bcryptSaltRounds,
  cookieSameSite,
  cookieSecure: isProduction || cookieSameSite === 'none',
  authCookieName: 'access_token',
  csrfCookieName: 'csrf_token',
  getDatabaseUrl: () => validateDatabaseUrl(process.env.DATABASE_URL),
  validateDatabaseUrl,
  getJwtSecret: () => validateJwtSecret(process.env.JWT_SECRET),
  validateJwtSecret,
  maskDatabaseUrl,
  getSafeSummary: () => ({
    nodeEnv,
    port: Number.parseInt(process.env.PORT || '5000', 10),
    defaultCurrency,
    cookieSameSite,
    cookieSecure: isProduction || cookieSameSite === 'none',
    databaseUrlConfigured: Boolean(process.env.DATABASE_URL),
    jwtSecretConfigured: Boolean(process.env.JWT_SECRET),
    databaseUrlMasked: maskDatabaseUrl(process.env.DATABASE_URL),
  }),
};

module.exports = env;
