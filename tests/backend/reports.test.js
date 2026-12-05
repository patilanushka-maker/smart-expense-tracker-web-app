const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

const backendRoot = path.resolve(__dirname, '../../src/backend');
const { Prisma } = require(path.join(backendRoot, 'node_modules/@prisma/client'));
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

describe('Phase 3 Step 6 — Reports & Analytics API', () => {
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
  let travelCatA; // will be archived after linking transactions
  let salaryCatA;
  let groceriesCatB;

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
        name: `Report Tester ${label}`,
        email: `rep.${label}.${runId}@example.test`,
        password: 'SyntheticPassword123!',
      },
    });
    assert.equal(regRes.status, 201);
    const user = regRes.json.data.user;
    createdUserIds.push(user.id);
    return { user, jar, csrf };
  }

  async function createTx(jar, csrf, body) {
    const res = await apiRequest('/api/transactions', {
      method: 'POST',
      jar,
      csrf,
      body,
    });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    return res.json.data.transaction;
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

    const createCat = async (jar, csrf, body) => {
      const r = await apiRequest('/api/categories', {
        method: 'POST',
        jar,
        csrf,
        body,
      });
      assert.equal(r.status, 201);
      return r.json.data.category;
    };

    groceriesCatA = await createCat(jarA, csrfA, {
      name: 'Groceries',
      type: 'EXPENSE',
      color: '#10B981',
      icon: 'cart',
    });
    travelCatA = await createCat(jarA, csrfA, {
      name: 'Legacy Travel',
      type: 'EXPENSE',
      color: '#3B82F6',
      icon: 'plane',
    });
    salaryCatA = await createCat(jarA, csrfA, {
      name: 'Salary',
      type: 'INCOME',
    });
    groceriesCatB = await createCat(jarB, csrfB, {
      name: 'Groceries',
      type: 'EXPENSE',
    });

    // Seed isolated synthetic transactions across 2025-12-30 .. 2026-03-31 for User A:
    // --- Year-end boundary window ---
    // 2025-12-30: 100.00 INR (before year-end window)
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '100.00',
      transactionDate: '2025-12-30',
      description: 'Dec 30 travel ticket',
      categoryId: travelCatA.id,
    });

    // 2025-12-31: 300.00 INR travel purchase (will be refunded in Jan 2026 to produce negative category total in Q1 2026!)
    const dec31Travel = await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '300.00',
      transactionDate: '2025-12-31',
      description: 'Dec 31 refundable flight',
      categoryId: travelCatA.id,
    });

    // --- Q1 2026 (2026-01-01 .. 2026-03-31) ---
    // Jan 2026:
    //   INCOME: +10000.00 (Salary) + -250.50 (ADJUSTMENT) = 9749.50 INR
    //   EXPENSE (Groceries): +1200.75 (STANDARD) - 200.75 (REFUND) + 50.00 (positive ADJUSTMENT) = 1050.00 INR
    //   EXPENSE (Legacy Travel, archived): -75.00 (cross-month REFUND on Dec 31 purchase) => NET NEGATIVE category (-75.00)!
    //   EXPENSE (Uncategorized): +400.00 INR + converted USD (10.00 * 84.50 = 845.00 INR) = 1245.00 INR
    //   EXCLUDED (unconverted): 25.00 USD EXPENSE + 10.00 EUR EXPENSE + 50.00 USD INCOME
    await createTx(jarA, csrfA, {
      type: 'INCOME',
      originalAmount: '10000.00',
      transactionDate: '2026-01-01',
      description: 'Jan salary',
      categoryId: salaryCatA.id,
    });
    await createTx(jarA, csrfA, {
      type: 'INCOME',
      kind: 'ADJUSTMENT',
      originalAmount: '-250.50',
      transactionDate: '2026-01-10',
      description: 'Jan payroll tax adjustment',
      categoryId: salaryCatA.id,
    });
    const janGroc = await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '1200.75',
      transactionDate: '2026-01-05',
      description: 'Jan groceries',
      categoryId: groceriesCatA.id,
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      kind: 'REFUND',
      originalAmount: '-200.75',
      transactionDate: '2026-01-08',
      description: 'Jan groceries refund',
      categoryId: groceriesCatA.id,
      parentTransactionId: janGroc.id,
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      kind: 'ADJUSTMENT',
      originalAmount: '50.00',
      transactionDate: '2026-01-12',
      description: 'Jan delivery fee adjustment',
      categoryId: groceriesCatA.id,
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      kind: 'REFUND',
      originalAmount: '-75.00',
      transactionDate: '2026-01-15',
      description: 'Cross-month flight refund',
      categoryId: travelCatA.id,
      parentTransactionId: dec31Travel.id,
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '400.00',
      transactionDate: '2026-01-20',
      description: 'Uncategorized cash purchase',
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '10.00',
      originalCurrency: 'USD',
      exchangeRate: '84.50000000',
      exchangeRateDate: '2026-01-22',
      transactionDate: '2026-01-22',
      description: 'Converted USD SaaS tool',
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '25.00',
      originalCurrency: 'USD',
      transactionDate: '2026-01-25',
      description: 'Unconverted USD expense',
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '10.00',
      originalCurrency: 'EUR',
      transactionDate: '2026-01-26',
      description: 'Unconverted EUR expense',
    });
    await createTx(jarA, csrfA, {
      type: 'INCOME',
      originalAmount: '50.00',
      originalCurrency: 'USD',
      transactionDate: '2026-01-27',
      description: 'Unconverted USD freelance income',
    });

    // Feb 2026 intentionally has ZERO transactions (tests zero-filled month bucket!)

    // Mar 2026:
    //   EXPENSE (Groceries): +333.33 - 33.33 (negative ADJUSTMENT) = 300.00 INR
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      originalAmount: '333.33',
      transactionDate: '2026-03-15',
      description: 'Mar groceries',
      categoryId: groceriesCatA.id,
    });
    await createTx(jarA, csrfA, {
      type: 'EXPENSE',
      kind: 'ADJUSTMENT',
      originalAmount: '-33.33',
      transactionDate: '2026-03-20',
      description: 'Mar loyalty discount adjustment',
      categoryId: groceriesCatA.id,
    });

    // Archive travelCatA now (it is referenced, so DELETE archives it cleanly!)
    const archiveRes = await apiRequest(`/api/categories/${travelCatA.id}`, {
      method: 'DELETE',
      jar: jarA,
      csrf: csrfA,
    });
    assert.equal(archiveRes.status, 200);
    assert.equal(archiveRes.json.data.action, 'archived');

    // Seed huge transactions for User B in Jan 2026 to verify strict user isolation
    await createTx(jarB, csrfB, {
      type: 'INCOME',
      originalAmount: '999999.00',
      transactionDate: '2026-01-15',
      description: 'User B salary',
    });
    await createTx(jarB, csrfB, {
      type: 'EXPENSE',
      originalAmount: '888888.00',
      transactionDate: '2026-01-15',
      description: 'User B groceries',
      categoryId: groceriesCatB.id,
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

  it('Rejects unauthenticated requests on all Reports endpoints with 401', async () => {
    for (const url of [
      '/api/reports/summary',
      '/api/reports/by-category',
      '/api/reports/monthly-trend',
    ]) {
      const res = await apiRequest(url);
      assert.equal(res.status, 401);
      assert.equal(res.json.success, false);
    }
  });

  it('Enforces strict Zod query validation (unknown params, userId, invalid dates, inverted ranges, >24 months)', async () => {
    const badQueries = [
      '/api/reports/summary?userId=' + userB.id,
      '/api/reports/summary?unknownParam=1',
      '/api/reports/summary?startDate=2026-01-01',
      '/api/reports/summary?endDate=2026-01-31',
      '/api/reports/summary?startDate=2026-02-01&endDate=2026-02-30',
      '/api/reports/summary?startDate=2026-03-01&endDate=2026-01-01',
      '/api/reports/summary?currency=BTC',
      '/api/reports/by-category?type=REFUND',
      '/api/reports/by-category?userId=' + userB.id,
      '/api/reports/monthly-trend?year=2026&startDate=2026-01-01&endDate=2026-03-31',
      '/api/reports/monthly-trend?startDate=2026-01-01',
      '/api/reports/monthly-trend?startDate=2024-01-01&endDate=2026-01-31', // 25 calendar months (>24)
      '/api/reports/monthly-trend?year=1999',
    ];

    for (const url of badQueries) {
      const res = await apiRequest(url, { jar: jarA });
      assert.equal(res.status, 400, `Expected 400 for ${url}`);
    }

    // Exact 24 calendar months (2024-01-01..2025-12-31) MUST succeed
    const ok24 = await apiRequest(
      '/api/reports/monthly-trend?startDate=2024-01-01&endDate=2025-12-31',
      { jar: jarA }
    );
    assert.equal(ok24.status, 200);
    assert.equal(ok24.json.data.months.length, 24);
  });

  it('Defaults summary/by-category to current UTC month, monthly-trend to current UTC year, and handles empty periods cleanly', async () => {
    const now = new Date();
    const expectedYear = now.getUTCFullYear();
    const expectedMonthStart = `${expectedYear}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;

    const defSum = await apiRequest('/api/reports/summary', { jar: jarA });
    assert.equal(defSum.status, 200);
    assert.equal(defSum.json.data.period.startDate, expectedMonthStart);
    assert.equal(defSum.json.data.currency, 'INR');

    const defTrend = await apiRequest('/api/reports/monthly-trend', { jar: jarA });
    assert.equal(defTrend.status, 200);
    assert.equal(defTrend.json.data.period.startDate, `${expectedYear}-01-01`);
    assert.equal(defTrend.json.data.period.endDate, `${expectedYear}-12-31`);
    assert.equal(defTrend.json.data.months.length, 12);

    // Explicitly empty period (year 2022)
    const emptySum = await apiRequest(
      '/api/reports/summary?startDate=2022-01-01&endDate=2022-01-31',
      { jar: jarA }
    );
    assert.equal(emptySum.status, 200);
    assert.equal(emptySum.json.data.totals.totalIncome, '0.00');
    assert.equal(emptySum.json.data.totals.totalExpense, '0.00');
    assert.equal(emptySum.json.data.totals.netCashflow, '0.00');
    assert.equal(emptySum.json.data.totals.savingsRatePercent, null);
    assert.equal(emptySum.json.data.counts.totalEligibleTransactions, 0);
    assert.deepEqual(emptySum.json.data.excludedByCurrency, []);

    const emptyCat = await apiRequest(
      '/api/reports/by-category?startDate=2022-01-01&endDate=2022-01-31',
      { jar: jarA }
    );
    assert.equal(emptyCat.status, 200);
    assert.equal(emptyCat.json.data.totalAmount, '0.00');
    assert.deepEqual(emptyCat.json.data.categories, []);

    const emptyTrend = await apiRequest('/api/reports/monthly-trend?year=2022', {
      jar: jarA,
    });
    assert.equal(emptyTrend.status, 200);
    assert.equal(emptyTrend.json.data.months.length, 12);
    assert.ok(
      emptyTrend.json.data.months.every(
        (m) => m.totalIncome === '0.00' && m.totalExpense === '0.00' && m.netCashflow === '0.00'
      )
    );
  });

  it('Computes exact Decimal totals across summary, by-category (archived/uncategorized/negative), and monthly-trend with full cross-endpoint reconciliation and user isolation', async () => {
    const range = 'startDate=2026-01-01&endDate=2026-03-31&currency=INR';

    const [sumRes, expCatRes, incCatRes, trendRes] = await Promise.all([
      apiRequest(`/api/reports/summary?${range}`, { jar: jarA }),
      apiRequest(`/api/reports/by-category?${range}&type=EXPENSE`, { jar: jarA }),
      apiRequest(`/api/reports/by-category?${range}&type=INCOME`, { jar: jarA }),
      apiRequest(`/api/reports/monthly-trend?${range}`, { jar: jarA }),
    ]);

    assert.equal(sumRes.status, 200);
    assert.equal(expCatRes.status, 200);
    assert.equal(incCatRes.status, 200);
    assert.equal(trendRes.status, 200);

    const sum = sumRes.json.data;
    const expCat = expCatRes.json.data;
    const incCat = incCatRes.json.data;
    const trend = trendRes.json.data;

    // Expected exact Q1 2026 INR totals for User A (User B's 999999 / 888888 completely isolated!):
    // Income: 10000.00 - 250.50 = 9749.50 (2 tx)
    // Expense: Groceries(1050.00 + 300.00 = 1350.00) + Uncategorized(400.00 + 845.00 = 1245.00) + Legacy Travel(-75.00) = 2520.00 (8 tx)
    // Net cashflow: 9749.50 - 2520.00 = 7229.50
    // Savings rate: 7229.50 * 100 / 9749.50 = 74.15252064... -> "74.15"
    assert.equal(sum.totals.totalIncome, '9749.50');
    assert.equal(sum.totals.totalExpense, '2520.00');
    assert.equal(sum.totals.netCashflow, '7229.50');
    assert.equal(sum.totals.savingsRatePercent, '74.15');
    assert.equal(sum.counts.incomeTransactions, 2);
    assert.equal(sum.counts.expenseTransactions, 8);
    assert.equal(sum.counts.totalEligibleTransactions, 10);
    assert.equal(sum.counts.excludedUnconvertedCount, 3);

    // Excluded by currency kept strictly separate (EUR vs USD, never combined!)
    assert.deepEqual(sum.excludedByCurrency, [
      {
        currency: 'EUR',
        incomeCount: 0,
        expenseCount: 1,
        totalIncomeOriginal: '0.00',
        totalExpenseOriginal: '10.00',
      },
      {
        currency: 'USD',
        incomeCount: 1,
        expenseCount: 1,
        totalIncomeOriginal: '50.00',
        totalExpenseOriginal: '25.00',
      },
    ]);

    // By-Category EXPENSE checks: Groceries (1350.00), Uncategorized (1245.00), archived Legacy Travel (-75.00, percentageOfTotal: null)
    assert.equal(expCat.totalAmount, '2520.00');
    assert.equal(expCat.totalTransactionCount, 8);
    assert.equal(expCat.excludedUnconvertedCount, 2);
    assert.equal(expCat.categories.length, 3);

    assert.equal(expCat.categories[0].name, 'Groceries');
    assert.equal(expCat.categories[0].totalAmount, '1350.00');
    assert.equal(expCat.categories[0].percentageOfTotal, '53.57'); // 1350 * 100 / 2520 = 53.5714 -> 53.57
    assert.equal(expCat.categories[0].isArchived, false);

    assert.equal(expCat.categories[1].categoryId, null);
    assert.equal(expCat.categories[1].name, 'Uncategorized');
    assert.equal(expCat.categories[1].totalAmount, '1245.00');
    assert.equal(expCat.categories[1].percentageOfTotal, '49.40'); // 1245 * 100 / 2520 = 49.4047 -> 49.40

    assert.equal(expCat.categories[2].name, 'Legacy Travel');
    assert.equal(expCat.categories[2].isArchived, true);
    assert.equal(expCat.categories[2].totalAmount, '-75.00');
    assert.equal(expCat.categories[2].percentageOfTotal, null);

    // Monthly Trend checks (3 months: 2026-01, zero-filled 2026-02, 2026-03)
    assert.equal(trend.months.length, 3);
    assert.equal(trend.months[0].label, '2026-01');
    assert.equal(trend.months[0].totalIncome, '9749.50');
    assert.equal(trend.months[0].totalExpense, '2220.00'); // 1050 - 75 + 1245
    assert.equal(trend.months[0].excludedUnconvertedCount, 3);

    assert.equal(trend.months[1].label, '2026-02');
    assert.equal(trend.months[1].totalIncome, '0.00');
    assert.equal(trend.months[1].totalExpense, '0.00');
    assert.equal(trend.months[1].netCashflow, '0.00');
    assert.equal(trend.months[1].transactionCount, 0);

    assert.equal(trend.months[2].label, '2026-03');
    assert.equal(trend.months[2].totalIncome, '0.00');
    assert.equal(trend.months[2].totalExpense, '300.00');
    assert.equal(trend.months[2].netCashflow, '-300.00');

    // Cross-endpoint mathematical reconciliation using Prisma.Decimal
    const sumExpCats = expCat.categories.reduce(
      (acc, c) => acc.plus(new Prisma.Decimal(c.totalAmount)),
      new Prisma.Decimal(0)
    );
    const sumIncCats = incCat.categories.reduce(
      (acc, c) => acc.plus(new Prisma.Decimal(c.totalAmount)),
      new Prisma.Decimal(0)
    );
    const sumTrendExp = trend.months.reduce(
      (acc, m) => acc.plus(new Prisma.Decimal(m.totalExpense)),
      new Prisma.Decimal(0)
    );
    const sumTrendInc = trend.months.reduce(
      (acc, m) => acc.plus(new Prisma.Decimal(m.totalIncome)),
      new Prisma.Decimal(0)
    );

    assert.equal(sumExpCats.toFixed(2), sum.totals.totalExpense);
    assert.equal(sumTrendExp.toFixed(2), sum.totals.totalExpense);
    assert.equal(trend.totals.totalExpense, sum.totals.totalExpense);
    assert.equal(sumIncCats.toFixed(2), sum.totals.totalIncome);
    assert.equal(sumTrendInc.toFixed(2), sum.totals.totalIncome);
    assert.equal(trend.totals.totalIncome, sum.totals.totalIncome);
    assert.equal(trend.excludedUnconvertedCount, sum.counts.excludedUnconvertedCount);
  });

  it('Supports multi-currency selection (?currency=USD) and inclusive year-end calendar boundaries', async () => {
    // Explicit USD summary for Jan 2026: includes 10.00 USD (converted) + 25.00 USD (unconverted) = 35.00 USD expense, 50.00 USD income; excludes INR & EUR!
    const usdSum = await apiRequest(
      '/api/reports/summary?startDate=2026-01-01&endDate=2026-01-31&currency=USD',
      { jar: jarA }
    );
    assert.equal(usdSum.status, 200);
    assert.equal(usdSum.json.data.currency, 'USD');
    assert.equal(usdSum.json.data.totals.totalIncome, '50.00');
    assert.equal(usdSum.json.data.totals.totalExpense, '35.00');
    assert.equal(usdSum.json.data.totals.netCashflow, '15.00');
    assert.equal(usdSum.json.data.totals.savingsRatePercent, '30.00');
    assert.ok(
      usdSum.json.data.excludedByCurrency.some((e) => e.currency === 'INR') &&
        usdSum.json.data.excludedByCurrency.some((e) => e.currency === 'EUR')
    );

    // Inclusive year-end rollover: 2025-12-31 .. 2026-01-01 includes Dec 31 (300.00) & Jan 1 (10000.00 income), excludes Dec 30 (100.00) & Jan 5!
    const yearEnd = await apiRequest(
      '/api/reports/summary?startDate=2025-12-31&endDate=2026-01-01&currency=INR',
      { jar: jarA }
    );
    assert.equal(yearEnd.status, 200);
    assert.equal(yearEnd.json.data.totals.totalIncome, '10000.00');
    assert.equal(yearEnd.json.data.totals.totalExpense, '300.00');
    assert.equal(yearEnd.json.data.totals.netCashflow, '9700.00');

    // Monthly trend across year-end rollover (2025-12-31 .. 2026-01-01) returns exactly 2 month buckets (2025-12 and 2026-01)
    const yearEndTrend = await apiRequest(
      '/api/reports/monthly-trend?startDate=2025-12-31&endDate=2026-01-01&currency=INR',
      { jar: jarA }
    );
    assert.equal(yearEndTrend.status, 200);
    assert.deepEqual(
      yearEndTrend.json.data.months.map((m) => m.label),
      ['2025-12', '2026-01']
    );
    assert.equal(yearEndTrend.json.data.months[0].totalExpense, '300.00');
    assert.equal(yearEndTrend.json.data.months[1].totalIncome, '10000.00');
  });

  it('Verifies negative overall/income denominators, partial first/last month trends, by-category UTC default, and calendar-month bucket cap', async () => {
    // 1. Default UTC calendar month on /by-category
    const now = new Date();
    const expectedYear = now.getUTCFullYear();
    const expectedMonthStart = `${expectedYear}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
    const expectedMonthEnd = new Date(
      Date.UTC(expectedYear, now.getUTCMonth() + 1, 0)
    )
      .toISOString()
      .slice(0, 10);

    const defCat = await apiRequest('/api/reports/by-category', { jar: jarA });
    assert.equal(defCat.status, 200);
    assert.equal(defCat.json.data.period.startDate, expectedMonthStart);
    assert.equal(defCat.json.data.period.endDate, expectedMonthEnd);

    // 2. Negative income denominator (/summary) & non-positive overall expense total (/by-category)
    // Window 2026-01-10..2026-01-15: INCOME -250.50; EXPENSE Groceries +50.00, archived Legacy Travel -75.00 => totalExpense -25.00
    const negRange = 'startDate=2026-01-10&endDate=2026-01-15&currency=INR';
    const [negSumRes, negCatRes] = await Promise.all([
      apiRequest(`/api/reports/summary?${negRange}`, { jar: jarA }),
      apiRequest(`/api/reports/by-category?${negRange}&type=EXPENSE`, { jar: jarA }),
    ]);
    assert.equal(negSumRes.status, 200);
    assert.equal(negSumRes.json.data.totals.totalIncome, '-250.50');
    assert.equal(negSumRes.json.data.totals.totalExpense, '-25.00');
    assert.equal(negSumRes.json.data.totals.netCashflow, '-225.50');
    assert.equal(negSumRes.json.data.totals.savingsRatePercent, null);

    assert.equal(negCatRes.status, 200);
    assert.equal(negCatRes.json.data.totalAmount, '-25.00');
    assert.equal(negCatRes.json.data.categories.length, 2);
    // Even the positive Groceries (+50.00) category must have percentageOfTotal: null when overall total <= 0
    assert.equal(negCatRes.json.data.categories[0].name, 'Groceries');
    assert.equal(negCatRes.json.data.categories[0].totalAmount, '50.00');
    assert.equal(negCatRes.json.data.categories[0].percentageOfTotal, null);
    assert.equal(negCatRes.json.data.categories[1].name, 'Legacy Travel');
    assert.equal(negCatRes.json.data.categories[1].isArchived, true);
    assert.equal(negCatRes.json.data.categories[1].totalAmount, '-75.00');
    assert.equal(negCatRes.json.data.categories[1].percentageOfTotal, null);

    // 3. Partial first and last months in custom monthly-trend (2026-01-10..2026-03-16)
    // Excludes Jan 1/5/8 and Mar 20; keeps 3 excluded unconverted tx in Jan; zero-fills Feb
    const partialRange = 'startDate=2026-01-10&endDate=2026-03-16&currency=INR';
    const [partialSumRes, partialTrendRes] = await Promise.all([
      apiRequest(`/api/reports/summary?${partialRange}`, { jar: jarA }),
      apiRequest(`/api/reports/monthly-trend?${partialRange}`, { jar: jarA }),
    ]);
    assert.equal(partialSumRes.status, 200);
    assert.equal(partialTrendRes.status, 200);

    const pt = partialTrendRes.json.data;
    const ps = partialSumRes.json.data;
    assert.deepEqual(
      pt.months.map((m) => m.label),
      ['2026-01', '2026-02', '2026-03']
    );
    assert.equal(pt.months[0].totalIncome, '-250.50');
    assert.equal(pt.months[0].totalExpense, '1220.00');
    assert.equal(pt.months[0].netCashflow, '-1470.50');
    assert.equal(pt.months[0].transactionCount, 5);
    assert.equal(pt.months[0].excludedUnconvertedCount, 3);

    assert.equal(pt.months[1].totalIncome, '0.00');
    assert.equal(pt.months[1].totalExpense, '0.00');
    assert.equal(pt.months[1].excludedUnconvertedCount, 0);

    assert.equal(pt.months[2].totalIncome, '0.00');
    assert.equal(pt.months[2].totalExpense, '333.33');
    assert.equal(pt.months[2].netCashflow, '-333.33');
    assert.equal(pt.months[2].transactionCount, 1);
    assert.equal(pt.months[2].excludedUnconvertedCount, 0);

    assert.equal(pt.totals.totalIncome, ps.totals.totalIncome);
    assert.equal(pt.totals.totalExpense, ps.totals.totalExpense);
    assert.equal(pt.totals.netCashflow, ps.totals.netCashflow);
    assert.equal(pt.excludedUnconvertedCount, ps.counts.excludedUnconvertedCount);
    assert.deepEqual(pt.excludedByCurrency, ps.excludedByCurrency);

    // 4. Calendar-month bucket cap: 2024-01-31..2026-01-01 spans <24 months of days but 25 calendar-month buckets -> 400
    const bucketCapRes = await apiRequest(
      '/api/reports/monthly-trend?startDate=2024-01-31&endDate=2026-01-01',
      { jar: jarA }
    );
    assert.equal(bucketCapRes.status, 400);
  });
});
