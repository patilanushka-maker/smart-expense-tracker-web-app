const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

// Resolve backend modules cleanly from tests/backend/
const backendRoot = path.resolve(__dirname, '../../src/backend');
const jwt = require(path.join(backendRoot, 'node_modules/jsonwebtoken'));
const createApp = require(path.join(backendRoot, 'src/app'));
const env = require(path.join(backendRoot, 'src/config/env'));
const { getPrismaClient, disconnectDatabase } = require(
  path.join(backendRoot, 'src/config/db')
);

/**
 * Lightweight Cookie Jar helper to faithfully simulate browser cookie storage
 * (including cookie clearing via Max-Age=0 / Expires in the past).
 */
class TestCookieJar {
  constructor() {
    this.cookies = new Map();
    this.rawSetCookies = [];
  }

  capture(response) {
    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [];
    this.rawSetCookies = setCookies;

    for (const raw of setCookies) {
      const [pair, ...attrs] = raw.split(';').map((s) => s.trim());
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) continue;
      const name = pair.slice(0, eqIdx);
      const value = pair.slice(eqIdx + 1);

      const lowerAttrs = attrs.map((a) => a.toLowerCase());
      const isCleared =
        value === '' ||
        lowerAttrs.some((a) => a === 'max-age=0') ||
        lowerAttrs.some(
          (a) => a.startsWith('expires=') && Date.parse(a.slice(8)) <= Date.now()
        );

      if (isCleared) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  header() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  get(name) {
    return this.cookies.get(name);
  }

  getRawCookieHeader(name) {
    return this.rawSetCookies.find((c) => c.startsWith(`${name}=`)) || null;
  }
}

describe('Phase 3 — Backend Foundation & Authentication API', () => {
  let server;
  let baseUrl;
  const createdUserIds = [];
  const testRunId = crypto.randomBytes(6).toString('hex');
  const testEmail = `phase3.user.${testRunId}@example.test`;
  const testPassword = 'SyntheticPassword123!';
  const testName = 'Phase 3 Synthetic User';

  async function apiRequest(routePath, { method = 'GET', body, jar, headers = {} } = {}) {
    const reqHeaders = { ...headers };
    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (jar) {
      const cookieHeader = jar.header();
      if (cookieHeader) {
        reqHeaders.Cookie = cookieHeader;
      }
    }

    const res = await fetch(`${baseUrl}${routePath}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (jar) {
      jar.capture(res);
    }

    const json = await res.json();
    return { status: res.status, headers: res.headers, json };
  }

  async function initCsrf(jar) {
    const res = await apiRequest('/api/auth/csrf-token', { jar });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.ok(res.json.data.csrfToken.length >= 64);
    return res.json.data.csrfToken;
  }

  before(async () => {
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      const prisma = getPrismaClient();
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('GET /api/health returns healthy status with live DB check and no credentials', async () => {
    const res = await apiRequest('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.data.status, 'ok');
    assert.equal(res.json.data.database, 'connected');
    assert.ok(res.json.data.timestamp);
    assert.equal(JSON.stringify(res.json).includes('postgresql://'), false);
  });

  it('GET /api/auth/csrf-token issues JS-readable csrf_token cookie without HttpOnly', async () => {
    const jar = new TestCookieJar();
    const csrfToken = await initCsrf(jar);
    const rawCsrfCookie = jar.getRawCookieHeader(env.csrfCookieName);

    assert.ok(rawCsrfCookie, 'csrf_token cookie must be set');
    assert.equal(jar.get(env.csrfCookieName), csrfToken);
    assert.equal(/HttpOnly/i.test(rawCsrfCookie), false, 'csrf_token must be readable by frontend JS');
    assert.match(rawCsrfCookie, /SameSite=Lax/i);
    assert.match(rawCsrfCookie, /Path=\//i);
  });

  it('CSRF protection rejects missing, unequal-length, and mismatched tokens plus untrusted Origin/Referer', async () => {
    const missingRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { name: testName, email: testEmail, password: testPassword },
    });
    assert.equal(missingRes.status, 403);
    assert.equal(missingRes.json.success, false);
    assert.match(missingRes.json.message, /csrf/i);

    const jar = new TestCookieJar();
    const csrfToken = await initCsrf(jar);

    const unequalLenRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      jar,
      headers: { 'X-CSRF-Token': 'short' },
      body: { name: testName, email: testEmail, password: testPassword },
    });
    assert.equal(unequalLenRes.status, 403);

    const badTokenRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      jar,
      headers: { 'X-CSRF-Token': '0'.repeat(64) },
      body: { name: testName, email: testEmail, password: testPassword },
    });
    assert.equal(badTokenRes.status, 403);

    const badOriginRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      jar,
      headers: {
        'X-CSRF-Token': csrfToken,
        Origin: 'https://evil.example.com',
      },
      body: { name: testName, email: testEmail, password: testPassword },
    });
    assert.equal(badOriginRes.status, 403);

    const nullOriginRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      jar,
      headers: {
        'X-CSRF-Token': csrfToken,
        Origin: 'null',
      },
      body: { name: testName, email: testEmail, password: testPassword },
    });
    assert.equal(nullOriginRes.status, 403);

    const badRefererRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      jar,
      headers: {
        'X-CSRF-Token': csrfToken,
        Referer: 'https://evil.example.com/phish',
      },
      body: { name: testName, email: testEmail, password: testPassword },
    });
    assert.equal(badRefererRes.status, 403);
  });

  it('POST /api/auth/register rejects invalid registration input with 400 validation errors', async () => {
    const jar = new TestCookieJar();
    const csrfToken = await initCsrf(jar);

    const res = await apiRequest('/api/auth/register', {
      method: 'POST',
      jar,
      headers: { 'X-CSRF-Token': csrfToken },
      body: {
        name: 'A',
        email: 'not-an-email',
        password: 'short',
        unexpectedField: 'should-fail-strict',
      },
    });

    assert.equal(res.status, 400);
    assert.equal(res.json.success, false);
    assert.equal(res.json.message, 'Validation failed');
    assert.ok(Array.isArray(res.json.errors));
    assert.ok(res.json.errors.length >= 3);
  });

  it('Rejects multibyte UTF-8 passwords exceeding 72 bytes on register and login', async () => {
    const jar = new TestCookieJar();
    const csrfToken = await initCsrf(jar);

    // 26 characters, but '₹' is 3 UTF-8 bytes -> 2 + (24 * 3) = 74 UTF-8 bytes (> 72)
    const over72BytesPassword = 'A1' + '₹'.repeat(24);
    assert.equal(over72BytesPassword.length, 26);
    assert.equal(Buffer.byteLength(over72BytesPassword, 'utf8'), 74);

    const regRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      jar,
      headers: { 'X-CSRF-Token': csrfToken },
      body: {
        name: 'UTF8 Test User',
        email: `utf8.${testRunId}@example.test`,
        password: over72BytesPassword,
      },
    });
    assert.equal(regRes.status, 400);
    assert.ok(regRes.json.errors.some((e) => e.field === 'password' && /72 bytes/i.test(e.message)));

    const loginRes = await apiRequest('/api/auth/login', {
      method: 'POST',
      jar,
      headers: { 'X-CSRF-Token': csrfToken },
      body: {
        email: `utf8.${testRunId}@example.test`,
        password: over72BytesPassword,
      },
    });
    assert.equal(loginRes.status, 400);
    assert.ok(loginRes.json.errors.some((e) => e.field === 'password' && /72 bytes/i.test(e.message)));
  });

  it('POST /api/auth/register creates user with bcrypt hash, sets HttpOnly cookie, and hides passwordHash', async () => {
    const jar = new TestCookieJar();
    const csrfToken = await initCsrf(jar);

    const res = await apiRequest('/api/auth/register', {
      method: 'POST',
      jar,
      headers: {
        'X-CSRF-Token': csrfToken,
        Origin: env.clientUrl,
      },
      body: {
        name: testName,
        email: testEmail,
        password: testPassword,
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.json.success, true);
    assert.ok(res.json.data.user.id);
    createdUserIds.push(res.json.data.user.id);

    // Safe user payload checks
    assert.equal(res.json.data.user.email, testEmail);
    assert.equal(res.json.data.user.baseCurrency, 'INR');
    assert.equal('passwordHash' in res.json.data.user, false);
    assert.equal('password' in res.json.data.user, false);
    assert.equal('token' in res.json.data, false);

    // HttpOnly + SameSite cookie verification
    const rawAuthCookie = jar.getRawCookieHeader(env.authCookieName);
    assert.ok(rawAuthCookie, 'access_token cookie must be set');
    assert.match(rawAuthCookie, /HttpOnly/i);
    assert.match(rawAuthCookie, /SameSite=Lax/i);

    // Verify stored password is a bcrypt hash, never plain text
    const prisma = getPrismaClient();
    const dbUser = await prisma.user.findUnique({
      where: { id: res.json.data.user.id },
      select: { passwordHash: true },
    });
    assert.ok(dbUser.passwordHash.startsWith('$2'));
    assert.notEqual(dbUser.passwordHash, testPassword);
  });

  it('POST /api/auth/register rejects duplicate email safely with 409 Conflict', async () => {
    const jar = new TestCookieJar();
    const csrfToken = await initCsrf(jar);

    const res = await apiRequest('/api/auth/register', {
      method: 'POST',
      jar,
      headers: { 'X-CSRF-Token': csrfToken },
      body: {
        name: 'Duplicate User',
        email: testEmail.toUpperCase(),
        password: testPassword,
      },
    });

    assert.equal(res.status, 409);
    assert.equal(res.json.success, false);
  });

  it('GET /api/auth/me rejects unauthenticated access (no cookie or Bearer header alone)', async () => {
    const noCookieRes = await apiRequest('/api/auth/me');
    assert.equal(noCookieRes.status, 401);
    assert.equal(noCookieRes.json.success, false);

    const bearerOnlyRes = await apiRequest('/api/auth/me', {
      headers: { Authorization: 'Bearer fake.jwt.token' },
    });
    assert.equal(bearerOnlyRes.status, 401);
  });

  it('GET /api/auth/me rejects expired JWT and JWT without exp claim', async () => {
    const userId = createdUserIds[0];
    assert.ok(userId, 'Registered test user ID must exist');

    const expiredToken = jwt.sign({ sub: userId }, env.getJwtSecret(), {
      expiresIn: -10,
      algorithm: 'HS256',
    });
    const expiredRes = await apiRequest('/api/auth/me', {
      headers: { Cookie: `${env.authCookieName}=${expiredToken}` },
    });
    assert.equal(expiredRes.status, 401);
    assert.match(expiredRes.json.message, /expired/i);

    const noExpToken = jwt.sign({ sub: userId }, env.getJwtSecret(), {
      noTimestamp: true,
      algorithm: 'HS256',
    });
    const noExpRes = await apiRequest('/api/auth/me', {
      headers: { Cookie: `${env.authCookieName}=${noExpToken}` },
    });
    assert.equal(noExpRes.status, 401);
  });

  it('POST /api/auth/login rejects incorrect password with generic 401 message', async () => {
    const jar = new TestCookieJar();
    const csrfToken = await initCsrf(jar);

    const wrongPassRes = await apiRequest('/api/auth/login', {
      method: 'POST',
      jar,
      headers: { 'X-CSRF-Token': csrfToken },
      body: { email: testEmail, password: 'WrongPassword999!' },
    });
    assert.equal(wrongPassRes.status, 401);
    assert.equal(wrongPassRes.json.message, 'Invalid email or password');
    assert.equal(jar.get(env.authCookieName), undefined);
  });

  it('POST /api/auth/login -> GET /api/auth/me -> POST /api/auth/logout full authenticated flow', async () => {
    const jar = new TestCookieJar();
    const csrfToken = await initCsrf(jar);

    // 1. Login
    const loginRes = await apiRequest('/api/auth/login', {
      method: 'POST',
      jar,
      headers: { 'X-CSRF-Token': csrfToken },
      body: { email: testEmail, password: testPassword },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.json.success, true);
    assert.equal(loginRes.json.data.user.email, testEmail);
    assert.equal('passwordHash' in loginRes.json.data.user, false);
    assert.equal('token' in loginRes.json.data, false);
    assert.match(jar.getRawCookieHeader(env.authCookieName), /HttpOnly/i);

    // 2. Access protected /api/auth/me
    const meRes = await apiRequest('/api/auth/me', { jar });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.success, true);
    assert.equal(meRes.json.data.user.email, testEmail);
    assert.equal('passwordHash' in meRes.json.data.user, false);

    // 3. Logout without CSRF fails with 403
    const logoutNoCsrf = await apiRequest('/api/auth/logout', {
      method: 'POST',
      jar,
    });
    assert.equal(logoutNoCsrf.status, 403);

    // 4. Logout with valid CSRF clears HttpOnly cookie with matching attributes
    const logoutRes = await apiRequest('/api/auth/logout', {
      method: 'POST',
      jar,
      headers: { 'X-CSRF-Token': csrfToken },
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.json.success, true);
    assert.equal(logoutRes.json.data.loggedOut, true);
    assert.equal(jar.get(env.authCookieName), undefined);

    const clearedCookie = jar.getRawCookieHeader(env.authCookieName);
    assert.ok(clearedCookie, 'Logout must send Set-Cookie to clear access_token');
    assert.match(clearedCookie, /HttpOnly/i);
    assert.match(clearedCookie, /SameSite=Lax/i);
    assert.match(clearedCookie, /Path=\//i);
    assert.match(clearedCookie, /Expires=Thu, 01 Jan 1970/i);

    // 5. Subsequent /api/auth/me is rejected with 401
    const meAfterLogout = await apiRequest('/api/auth/me', { jar });
    assert.equal(meAfterLogout.status, 401);
  });
});
