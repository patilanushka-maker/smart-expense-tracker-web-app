const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

const backendRoot = path.resolve(__dirname, '../../src/backend');
const createApp = require(path.join(backendRoot, 'src/app'));
const { getPrismaClient, disconnectDatabase } = require(
  path.join(backendRoot, 'src/config/db')
);

class TestCookieJar {
  constructor() {
    this.cookies = new Map();
  }

  capture(response) {
    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [];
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
}

describe('Phase 3 Step 4 — Budgets API', () => {
  let server;
  let baseUrl;
  const createdUserIds = [];
  const runId = crypto.randomBytes(6).toString('hex');

  let userA;
  let jarA;
  let csrfA;

  let userB;
  let jarB;
  let csrfB;

  let groceriesCatA;
  let transportCatA;
  let incomeCatA;
  let archivedCatA;
  let groceriesCatB;

  let groceriesBudgetId;
  let overallBudgetId;
  let novBudgetId;

  async function apiRequest(routePath, { method = 'GET', body, jar, csrf, headers = {} } = {}) {
    const reqHeaders = { ...headers };
    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (csrf) {
      reqHeaders['X-CSRF-Token'] = csrf;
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

  async function registerUser(label) {
    const jar = new TestCookieJar();
    const csrfRes = await apiRequest('/api/auth/csrf-token', { jar });
    const csrf = csrfRes.json.data.csrfToken;

    const regRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      jar,
      csrf,
      body: {
        name: `Budget Tester ${label}`,
        email: `budget.${label}.${runId}@example.test`,
        password: 'SyntheticPassword123!',
      },
    });
    assert.equal(regRes.status, 201);
    const user = regRes.json.data.user;
    createdUserIds.push(user.id);
    return { user, jar, csrf };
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

    ({ user: userA, jar: jarA, csrf: csrfA } = await registerUser('userA'));
    ({ user: userB, jar: jarB, csrf: csrfB } = await registerUser('userB'));

    const prisma = getPrismaClient();

    groceriesCatA = await prisma.category.create({
      data: { userId: userA.id, name: 'Groceries', type: 'EXPENSE' },
    });
    transportCatA = await prisma.category.create({
      data: { userId: userA.id, name: 'Transport', type: 'EXPENSE' },
    });
    incomeCatA = await prisma.category.create({
      data: { userId: userA.id, name: 'Salary', type: 'INCOME' },
    });
    archivedCatA = await prisma.category.create({
      data: { userId: userA.id, name: 'Old Dining', type: 'EXPENSE', isArchived: true },
    });
    groceriesCatB = await prisma.category.create({
      data: { userId: userB.id, name: 'Groceries', type: 'EXPENSE' },
    });
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      const prisma = getPrismaClient();
      await prisma.transaction.deleteMany({
        where: { userId: { in: createdUserIds }, parentTransactionId: { not: null } },
      });
      await prisma.transaction.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.budget.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.category.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('Rejects unauthenticated requests on all Budgets endpoints with 401 and enforces CSRF', async () => {
    const fakeId = crypto.randomUUID();
    const jar = new TestCookieJar();
    const csrfRes = await apiRequest('/api/auth/csrf-token', { jar });
    const csrf = csrfRes.json.data.csrfToken;

    for (const res of [
      await apiRequest('/api/budgets'),
      await apiRequest('/api/budgets', {
        method: 'POST',
        jar,
        csrf,
        body: { month: 12, year: 2026, limitAmount: '5000.00' },
      }),
      await apiRequest(`/api/budgets/${fakeId}`),
      await apiRequest(`/api/budgets/${fakeId}`, {
        method: 'PATCH',
        jar,
        csrf,
        body: { limitAmount: '6000.00' },
      }),
      await apiRequest(`/api/budgets/${fakeId}`, {
        method: 'DELETE',
        jar,
        csrf,
      }),
    ]) {
      assert.equal(res.status, 401);
    }

    const noCsrf = await apiRequest('/api/budgets', {
      method: 'POST',
      jar: jarA,
      body: { month: 12, year: 2026, limitAmount: '5000.00' },
    });
    assert.equal(noCsrf.status, 403);
  });

  it('Rejects invalid amounts, thresholds, month/year, spoofed userId, and invalid category rules', async () => {
    const badBodies = [
      { month: 0, year: 2026, limitAmount: '1000.00' },
      { month: 13, year: 2026, limitAmount: '1000.00' },
      { month: 12, year: 1999, limitAmount: '1000.00' },
      { month: 12, year: 2101, limitAmount: '1000.00' },
      { month: 12, year: 2026, limitAmount: '0.00' },
      { month: 12, year: 2026, limitAmount: '-50.00' },
      { month: 12, year: 2026, limitAmount: 500 },
      { month: 12, year: 2026, limitAmount: '1000.00', alertThresholdPercent: 0 },
      { month: 12, year: 2026, limitAmount: '1000.00', alertThresholdPercent: 101 },
      { month: 12, year: 2026, limitAmount: '1000.00', userId: userB.id },
      { month: 12, year: 2026, limitAmount: '1000.00', categoryId: archivedCatA.id },
      { month: 12, year: 2026, limitAmount: '1000.00', categoryId: incomeCatA.id },
    ];

    for (const body of badBodies) {
      const r = await apiRequest('/api/budgets', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body,
      });
      assert.equal(r.status, 400, `Expected 400 for body ${JSON.stringify(body)}`);
    }

    // Cross-user category reference -> 404
    const crossCat = await apiRequest('/api/budgets', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { month: 12, year: 2026, limitAmount: '1000.00', categoryId: groceriesCatB.id },
    });
    assert.equal(crossCat.status, 404);
  });

  it('Creates category-specific and overall uncategorized budgets across months/years and filters properly', async () => {
    const catBudgetRes = await apiRequest('/api/budgets', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        categoryId: groceriesCatA.id,
        month: 12,
        year: 2026,
        limitAmount: '1000.00',
        alertThresholdPercent: 80,
      },
    });
    assert.equal(catBudgetRes.status, 201);
    groceriesBudgetId = catBudgetRes.json.data.budget.id;
    assert.equal(catBudgetRes.json.data.budget.scope, 'category');
    assert.equal(catBudgetRes.json.data.budget.currency, 'INR');
    assert.equal(catBudgetRes.json.data.budget.summary.spentAmount, '0.00');
    assert.equal(catBudgetRes.json.data.budget.summary.remainingAmount, '1000.00');
    assert.equal(catBudgetRes.json.data.budget.summary.percentageUsed, '0.00');
    assert.equal(catBudgetRes.json.data.budget.summary.isAlertThresholdReached, false);

    // Overall monthly budget (categoryId omitted / null)
    const overallRes = await apiRequest('/api/budgets', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        categoryId: null,
        month: 12,
        year: 2026,
        limitAmount: '2500.00',
        alertThresholdPercent: 75,
      },
    });
    assert.equal(overallRes.status, 201);
    overallBudgetId = overallRes.json.data.budget.id;
    assert.equal(overallRes.json.data.budget.scope, 'overall');
    assert.equal(overallRes.json.data.budget.categoryId, null);

    // Second month in same year (November 2026) to verify yearly vs monthly filtering
    const novRes = await apiRequest('/api/budgets', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        categoryId: groceriesCatA.id,
        month: 11,
        year: 2026,
        limitAmount: '1200.00',
      },
    });
    assert.equal(novRes.status, 201);
    novBudgetId = novRes.json.data.budget.id;

    // User B budget for isolation checks
    const bRes = await apiRequest('/api/budgets', {
      method: 'POST',
      jar: jarB,
      csrf: csrfB,
      body: { month: 12, year: 2026, limitAmount: '9000.00' },
    });
    assert.equal(bRes.status, 201);

    // Query filters: year only, month+year, categoryId, scope=overall, scope=category
    const year2026 = await apiRequest('/api/budgets?year=2026', { jar: jarA });
    assert.equal(year2026.status, 200);
    assert.equal(year2026.json.data.budgets.length, 3);

    const dec2026 = await apiRequest('/api/budgets?month=12&year=2026', { jar: jarA });
    assert.equal(dec2026.json.data.budgets.length, 2);

    const overallOnly = await apiRequest('/api/budgets?year=2026&scope=overall', { jar: jarA });
    assert.equal(overallOnly.json.data.budgets.length, 1);
    assert.equal(overallOnly.json.data.budgets[0].id, overallBudgetId);

    const byCat = await apiRequest(
      `/api/budgets?year=2026&categoryId=${groceriesCatA.id}`,
      { jar: jarA }
    );
    assert.equal(byCat.json.data.budgets.length, 2);

    // Invalid combination scope=overall + categoryId -> 400
    const badCombo = await apiRequest(
      `/api/budgets?scope=overall&categoryId=${groceriesCatA.id}`,
      { jar: jarA }
    );
    assert.equal(badCombo.status, 400);
  });

  it('Prevents duplicate categorized and uncategorized budgets sequentially and concurrently', async () => {
    // Sequential duplicate categorized budget -> 409
    const dupCat = await apiRequest('/api/budgets', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        categoryId: groceriesCatA.id,
        month: 12,
        year: 2026,
        limitAmount: '2000.00',
      },
    });
    assert.equal(dupCat.status, 409);

    // Sequential duplicate overall uncategorized budget -> 409
    const dupOverall = await apiRequest('/api/budgets', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        categoryId: null,
        month: 12,
        year: 2026,
        limitAmount: '3000.00',
      },
    });
    assert.equal(dupOverall.status, 409);

    // Concurrent duplicate overall uncategorized budgets (enforced by PostgreSQL partial unique index!)
    const [o1, o2] = await Promise.all([
      apiRequest('/api/budgets', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: { categoryId: null, month: 1, year: 2027, limitAmount: '4000.00' },
      }),
      apiRequest('/api/budgets', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: { categoryId: null, month: 1, year: 2027, limitAmount: '4000.00' },
      }),
    ]);
    assert.deepEqual([o1.status, o2.status].sort((a, b) => a - b), [201, 409]);

    // Concurrent duplicate categorized budgets (enforced by Prisma unique index!)
    const [c1, c2] = await Promise.all([
      apiRequest('/api/budgets', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          categoryId: transportCatA.id,
          month: 1,
          year: 2027,
          limitAmount: '1500.00',
        },
      }),
      apiRequest('/api/budgets', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          categoryId: transportCatA.id,
          month: 1,
          year: 2027,
          limitAmount: '1500.00',
        },
      }),
    ]);
    assert.deepEqual([c1.status, c2.status].sort((a, b) => a - b), [201, 409]);
  });

  it('Computes exact Prisma.Decimal spending summaries across expenses, refunds, adjustments, income, period bounds, and currencies', async () => {
    const createTx = async (jar, csrf, body) => {
      const r = await apiRequest('/api/transactions', {
        method: 'POST',
        jar,
        csrf,
        body,
      });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      return r.json.data.transaction;
    };

    // 1. Groceries expenses in Dec 2026 (start & end of month boundaries):
    //    600.25 + 400.00 - 150.25 (refund) - 50.00 (adjustment) = 800.00 exact (80.00% of 1000.00!)
    const g1 = await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '600.25',
      transactionDate: '2026-12-01',
      description: 'Dec 1 groceries',
      categoryId: groceriesCatA.id,
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '400.00',
      transactionDate: '2026-12-31',
      description: 'Dec 31 groceries',
      categoryId: groceriesCatA.id,
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      kind: 'REFUND',
      originalAmount: '-150.25',
      transactionDate: '2026-12-10',
      description: 'Groceries partial refund',
      categoryId: groceriesCatA.id,
      parentTransactionId: g1.id,
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      kind: 'ADJUSTMENT',
      originalAmount: '-50.00',
      transactionDate: '2026-12-15',
      description: 'Groceries cashback adjustment',
      categoryId: groceriesCatA.id,
    });

    // 2. INCOME in Dec 2026 -> MUST NOT count as expense!
    await createTx(jarA, csrfA, {
      type: 'INCOME',
      originalAmount: '50000.00',
      transactionDate: '2026-12-05',
      description: 'Monthly salary',
      categoryId: incomeCatA.id,
    });

    // 3. Out-of-period Groceries expenses (Nov 30 & Jan 1) -> MUST NOT count in Dec 2026!
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '999.00',
      transactionDate: '2026-11-30',
      description: 'Nov 30 groceries',
      categoryId: groceriesCatA.id,
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '888.00',
      transactionDate: '2027-01-01',
      description: 'Jan 1 groceries',
      categoryId: groceriesCatA.id,
    });

    // 4. Other category (Transport) + uncategorized + FX-converted + unconverted foreign expenses in Dec 2026:
    //    Transport: 500.00 INR
    //    Uncategorized FX converted: 10.00 USD * 84.50 = 845.00 INR
    //    Uncategorized unconverted USD: 20.00 USD (no rate -> excludedUnconvertedCount = 1!)
    //    Overall Dec 2026 total = 800.00 + 500.00 + 845.00 = 2145.00 INR (85.80% of 2500.00!)
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '500.00',
      transactionDate: '2026-12-12',
      description: 'Metro pass',
      categoryId: transportCatA.id,
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '10.00',
      originalCurrency: 'USD',
      exchangeRate: '84.50000000',
      exchangeRateDate: '2026-12-14',
      transactionDate: '2026-12-14',
      description: 'Converted USD tool',
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '20.00',
      originalCurrency: 'USD',
      transactionDate: '2026-12-16',
      description: 'Unconverted USD tool',
    });

    // 5. User B's Dec 2026 expense -> MUST NOT leak into User A's budgets!
    await createTx(jarB, csrfB, {
      type: 'EXPENSE',
      originalAmount: '7777.00',
      transactionDate: '2026-12-12',
      description: 'User B groceries',
      categoryId: groceriesCatB.id,
    });

    // Verify Groceries category budget (limit 1000.00, threshold 80%):
    // spent = 800.00, remaining = 200.00, percentage = 80.00%, alert reached = true, exceeded = false
    const grocRes = await apiRequest(`/api/budgets/${groceriesBudgetId}`, { jar: jarA });
    assert.equal(grocRes.status, 200);
    const grocSum = grocRes.json.data.budget.summary;
    assert.equal(grocSum.limitAmount, '1000.00');
    assert.equal(grocSum.spentAmount, '800.00');
    assert.equal(grocSum.remainingAmount, '200.00');
    assert.equal(grocSum.percentageUsed, '80.00');
    assert.equal(grocSum.isAlertThresholdReached, true);
    assert.equal(grocSum.isExceeded, false);
    assert.equal(grocSum.eligibleTransactionCount, 4);
    assert.equal(grocSum.excludedUnconvertedCount, 0);

    // Verify Overall budget (limit 2500.00, threshold 75%):
    // spent = 2145.00, remaining = 355.00, percentage = 85.80%, alert reached = true, excluded = 1
    const ovRes = await apiRequest(`/api/budgets/${overallBudgetId}`, { jar: jarA });
    assert.equal(ovRes.status, 200);
    const ovSum = ovRes.json.data.budget.summary;
    assert.equal(ovSum.spentAmount, '2145.00');
    assert.equal(ovSum.remainingAmount, '355.00');
    assert.equal(ovSum.percentageUsed, '85.80');
    assert.equal(ovSum.isAlertThresholdReached, true);
    assert.equal(ovSum.isExceeded, false);
    assert.equal(ovSum.eligibleTransactionCount, 6);
    assert.equal(ovSum.excludedUnconvertedCount, 1);

    // Verify Nov 2026 budget caught the Nov 30 expense (999.00 of 1200.00 = 83.25%, alert true)
    const novRes = await apiRequest(`/api/budgets/${novBudgetId}`, { jar: jarA });
    assert.equal(novRes.json.data.budget.summary.spentAmount, '999.00');
    assert.equal(novRes.json.data.budget.summary.remainingAmount, '201.00');
    assert.equal(novRes.json.data.budget.summary.percentageUsed, '83.25');
    assert.equal(novRes.json.data.budget.summary.isAlertThresholdReached, true);
  });

  it('Handles PATCH updates (recalculating alert/exceeded & Decimal precision), cross-user isolation, and DELETE', async () => {
    // Raise alert threshold from 80% -> 81% on Groceries (spent 800/1000 = 80%) -> alert becomes false
    const patchAlert = await apiRequest(`/api/budgets/${groceriesBudgetId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { alertThresholdPercent: 81 },
    });
    assert.equal(patchAlert.status, 200);
    assert.equal(patchAlert.json.data.budget.summary.isAlertThresholdReached, false);

    // Lower limit to 333.33 -> spent 800.00 > 333.33 (remaining -466.67, percentage 240.00%, exceeded true)
    const patchLimit = await apiRequest(`/api/budgets/${groceriesBudgetId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { limitAmount: '333.33' },
    });
    assert.equal(patchLimit.status, 200);
    assert.equal(patchLimit.json.data.budget.summary.limitAmount, '333.33');
    assert.equal(patchLimit.json.data.budget.summary.remainingAmount, '-466.67');
    assert.equal(patchLimit.json.data.budget.summary.percentageUsed, '240.00');
    assert.equal(patchLimit.json.data.budget.summary.isExceeded, true);
    assert.equal(patchLimit.json.data.budget.summary.isAlertThresholdReached, true);

    // PATCH colliding with existing Nov 2026 Groceries budget -> 409
    const patchDup = await apiRequest(`/api/budgets/${groceriesBudgetId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { month: 11, year: 2026 },
    });
    assert.equal(patchDup.status, 409);

    // Cross-user isolation: User B gets 404 on GET, PATCH, DELETE of User A's budget
    assert.equal((await apiRequest(`/api/budgets/${groceriesBudgetId}`, { jar: jarB })).status, 404);
    assert.equal(
      (
        await apiRequest(`/api/budgets/${groceriesBudgetId}`, {
          method: 'PATCH',
          jar: jarB,
          csrf: csrfB,
          body: { limitAmount: '9999.00' },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await apiRequest(`/api/budgets/${groceriesBudgetId}`, {
          method: 'DELETE',
          jar: jarB,
          csrf: csrfB,
        })
      ).status,
      404
    );

    // DELETE own budget -> 200, then GET -> 404
    const delRes = await apiRequest(`/api/budgets/${novBudgetId}`, {
      method: 'DELETE',
      jar: jarA,
      csrf: csrfA,
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json.data.budget.id, novBudgetId);

    const afterDel = await apiRequest(`/api/budgets/${novBudgetId}`, { jar: jarA });
    assert.equal(afterDel.status, 404);
  });
});
