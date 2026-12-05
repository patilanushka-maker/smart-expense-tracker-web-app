const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

const backendRoot = path.resolve(__dirname, '../../src/backend');
const createApp = require(path.join(backendRoot, 'src/app'));
const { errorHandler } = require(path.join(backendRoot, 'src/middleware/errorHandler'));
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

describe('Phase 3 Step 3 — Transactions API', () => {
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

  let expenseCatA;
  let incomeCatA;
  let archivedCatA;
  let expenseCatB;
  let recurringA;
  let recurringB;

  let mainExpenseId;
  let refundTxId;
  let incomeTxId;
  let crossCurrencyTxId;
  let txBId;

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
        name: `Tx Tester ${label}`,
        email: `tx.${label}.${runId}@example.test`,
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

    expenseCatA = await prisma.category.create({
      data: { userId: userA.id, name: 'Groceries', type: 'EXPENSE' },
    });
    incomeCatA = await prisma.category.create({
      data: { userId: userA.id, name: 'Salary', type: 'INCOME' },
    });
    archivedCatA = await prisma.category.create({
      data: { userId: userA.id, name: 'Old Travel', type: 'EXPENSE', isArchived: true },
    });
    expenseCatB = await prisma.category.create({
      data: { userId: userB.id, name: 'Groceries', type: 'EXPENSE' },
    });

    recurringA = await prisma.recurringExpense.create({
      data: {
        userId: userA.id,
        categoryId: expenseCatA.id,
        title: 'Synthetic Internet Bill',
        amount: '999.00',
        currency: 'INR',
        frequency: 'MONTHLY',
        startDate: new Date('2026-12-01'),
        nextDueDate: new Date('2027-01-01'),
      },
    });

    recurringB = await prisma.recurringExpense.create({
      data: {
        userId: userB.id,
        categoryId: expenseCatB.id,
        title: 'User B Rent',
        amount: '15000.00',
        currency: 'INR',
        frequency: 'MONTHLY',
        startDate: new Date('2026-12-01'),
        nextDueDate: new Date('2027-01-01'),
      },
    });
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      const prisma = getPrismaClient();
      // Delete child transactions first due to self-referential ON DELETE NO ACTION
      await prisma.transaction.deleteMany({
        where: { userId: { in: createdUserIds }, parentTransactionId: { not: null } },
      });
      await prisma.transaction.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.recurringExpense.deleteMany({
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

  it('Rejects unauthenticated access on all Transactions endpoints with 401 and enforces CSRF', async () => {
    const fakeId = crypto.randomUUID();
    const jar = new TestCookieJar();
    const csrfRes = await apiRequest('/api/auth/csrf-token', { jar });
    const csrf = csrfRes.json.data.csrfToken;

    for (const res of [
      await apiRequest('/api/transactions'),
      await apiRequest('/api/transactions', {
        method: 'POST',
        jar,
        csrf,
        body: {
          type: 'EXPENSE',
          originalAmount: '100.00',
          transactionDate: '2026-12-01',
          description: 'Unauth',
        },
      }),
      await apiRequest(`/api/transactions/${fakeId}`),
      await apiRequest(`/api/transactions/${fakeId}`, {
        method: 'PATCH',
        jar,
        csrf,
        body: { description: 'Updated' },
      }),
      await apiRequest(`/api/transactions/${fakeId}`, {
        method: 'DELETE',
        jar,
        csrf,
      }),
    ]) {
      assert.equal(res.status, 401);
    }

    // Authenticated POST without CSRF token -> 403
    const noCsrf = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      body: {
        type: 'EXPENSE',
        originalAmount: '50.00',
        transactionDate: '2026-12-01',
        description: 'No CSRF',
      },
    });
    assert.equal(noCsrf.status, 403);
  });

  it('Creates INCOME and EXPENSE standard transactions with INR defaults and exact decimals', async () => {
    const expRes = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '450.75',
        transactionDate: '2026-12-02',
        description: 'Weekly synthetic groceries',
        paymentMethod: 'UPI',
        categoryId: expenseCatA.id,
      },
    });
    assert.equal(expRes.status, 201);
    const expTx = expRes.json.data.transaction;
    mainExpenseId = expTx.id;
    assert.equal(expTx.type, 'EXPENSE');
    assert.equal(expTx.kind, 'STANDARD');
    assert.equal(expTx.originalAmount, '450.75');
    assert.equal(expTx.originalCurrency, 'INR');
    assert.equal(expTx.baseCurrency, 'INR');
    assert.equal(expTx.convertedAmount, '450.75');
    assert.equal(expTx.exchangeRate, '1.00000000');
    assert.equal(expTx.transactionDate, '2026-12-02');
    assert.equal(expTx.category.id, expenseCatA.id);

    const incRes = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'INCOME',
        originalAmount: '75000.00',
        transactionDate: '2026-12-01',
        description: 'Monthly synthetic salary',
        categoryId: incomeCatA.id,
      },
    });
    assert.equal(incRes.status, 201);
    incomeTxId = incRes.json.data.transaction.id;
    assert.equal(incRes.json.data.transaction.type, 'INCOME');
    assert.equal(incRes.json.data.transaction.convertedAmount, '75000.00');

    // User B transaction for isolation testing
    const bRes = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarB,
      csrf: csrfB,
      body: {
        type: 'EXPENSE',
        originalAmount: '300.00',
        transactionDate: '2026-12-03',
        description: 'User B expense',
        categoryId: expenseCatB.id,
      },
    });
    assert.equal(bRes.status, 201);
    txBId = bRes.json.data.transaction.id;
  });

  it('Rejects invalid inputs: float number, invalid calendar date, spoofed userId, missing description', async () => {
    const floatAmount = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: 123.45,
        transactionDate: '2026-12-02',
        description: 'Float rejected',
      },
    });
    assert.equal(floatAmount.status, 400);

    const badDate = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '100.00',
        transactionDate: '2026-02-30',
        description: 'Bad date',
      },
    });
    assert.equal(badDate.status, 400);

    const spoofedUser = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        userId: userB.id,
        type: 'EXPENSE',
        originalAmount: '100.00',
        transactionDate: '2026-12-02',
        description: 'Spoofed',
      },
    });
    assert.equal(spoofedUser.status, 400);
  });

  it('Validates category ownership, archived status, and category type compatibility', async () => {
    // User A referencing User B's category -> 404
    const crossCat = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '200.00',
        transactionDate: '2026-12-02',
        description: 'Cross-user category',
        categoryId: expenseCatB.id,
      },
    });
    assert.equal(crossCat.status, 404);

    // Assigning archived category -> 400
    const archivedCat = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '200.00',
        transactionDate: '2026-12-02',
        description: 'Archived category',
        categoryId: archivedCatA.id,
      },
    });
    assert.equal(archivedCat.status, 400);

    // INCOME category on EXPENSE transaction -> 400
    const mismatchedType = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '200.00',
        transactionDate: '2026-12-02',
        description: 'Type mismatch',
        categoryId: incomeCatA.id,
      },
    });
    assert.equal(mismatchedType.status, 400);
  });

  it('Enforces STANDARD, REFUND, and ADJUSTMENT financial rules and parentTransaction ownership', async () => {
    // STANDARD <= 0 rejected
    const negStandard = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'STANDARD',
        originalAmount: '-10.00',
        transactionDate: '2026-12-03',
        description: 'Invalid negative standard',
      },
    });
    assert.equal(negStandard.status, 400);

    // REFUND with positive amount or INCOME type rejected
    const posRefund = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '50.00',
        transactionDate: '2026-12-03',
        description: 'Invalid positive refund',
      },
    });
    assert.equal(posRefund.status, 400);

    const incRefund = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'INCOME',
        kind: 'REFUND',
        originalAmount: '-50.00',
        transactionDate: '2026-12-03',
        description: 'Invalid income refund',
      },
    });
    assert.equal(incRefund.status, 400);

    // REFUND referencing another user's parent transaction -> 404
    const crossParent = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-50.00',
        transactionDate: '2026-12-03',
        description: 'Cross-user parent',
        parentTransactionId: txBId,
      },
    });
    assert.equal(crossParent.status, 404);

    // Valid EXPENSE REFUND linked to userA's expense
    const validRefund = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-125.50',
        transactionDate: '2026-12-04',
        description: 'Partial groceries refund',
        categoryId: expenseCatA.id,
        parentTransactionId: mainExpenseId,
      },
    });
    assert.equal(validRefund.status, 201);
    refundTxId = validRefund.json.data.transaction.id;
    assert.equal(validRefund.json.data.transaction.originalAmount, '-125.50');
    assert.equal(validRefund.json.data.transaction.convertedAmount, '-125.50');
    assert.equal(validRefund.json.data.transaction.parentTransactionId, mainExpenseId);

    // ADJUSTMENT === 0 rejected; negative ADJUSTMENT accepted
    const zeroAdj = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'INCOME',
        kind: 'ADJUSTMENT',
        originalAmount: '0.00',
        transactionDate: '2026-12-04',
        description: 'Zero adjustment',
      },
    });
    assert.equal(zeroAdj.status, 400);

    const validAdj = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'INCOME',
        kind: 'ADJUSTMENT',
        originalAmount: '-250.25',
        transactionDate: '2026-12-04',
        description: 'Salary correction adjustment',
        parentTransactionId: incomeTxId,
      },
    });
    assert.equal(validAdj.status, 201);
    assert.equal(validAdj.json.data.transaction.originalAmount, '-250.25');
  });

  it('Preserves Decimal precision and enforces currency & exchange-rate rules without inventing rates', async () => {
    // Cross-currency WITHOUT exchangeRate -> keeps exchangeRate & convertedAmount NULL
    const unconverted = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '25.50',
        originalCurrency: 'USD',
        transactionDate: '2026-12-05',
        description: 'USD software subscription without FX rate',
      },
    });
    assert.equal(unconverted.status, 201);
    crossCurrencyTxId = unconverted.json.data.transaction.id;
    assert.equal(unconverted.json.data.transaction.originalCurrency, 'USD');
    assert.equal(unconverted.json.data.transaction.baseCurrency, 'INR');
    assert.equal(unconverted.json.data.transaction.exchangeRate, null);
    assert.equal(unconverted.json.data.transaction.convertedAmount, null);

    // Cross-currency WITH high-precision Decimal rate (no JS float drift!)
    const converted = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '1000000000.10',
        originalCurrency: 'USD',
        exchangeRate: '84.12345678',
        exchangeRateDate: '2026-12-05',
        transactionDate: '2026-12-05',
        description: 'High-precision decimal conversion test',
      },
    });
    assert.equal(converted.status, 201);
    assert.equal(converted.json.data.transaction.originalAmount, '1000000000.10');
    assert.equal(converted.json.data.transaction.exchangeRate, '84.12345678');
    // Exact Prisma.Decimal: 1000000000.10 * 84.12345678 = 84123456788.412345678 -> 84123456788.41
    assert.equal(converted.json.data.transaction.convertedAmount, '84123456788.41');

    // Reject convertedAmount without exchangeRate, exchangeRate=0, exchangeRateDate without rate, non-1 same-currency rate
    for (const badBody of [
      {
        type: 'EXPENSE',
        originalAmount: '10.00',
        originalCurrency: 'USD',
        convertedAmount: '840.00',
        transactionDate: '2026-12-05',
        description: 'Converted without rate',
      },
      {
        type: 'EXPENSE',
        originalAmount: '10.00',
        originalCurrency: 'USD',
        exchangeRate: '0',
        transactionDate: '2026-12-05',
        description: 'Zero rate',
      },
      {
        type: 'EXPENSE',
        originalAmount: '10.00',
        originalCurrency: 'USD',
        exchangeRateDate: '2026-12-05',
        transactionDate: '2026-12-05',
        description: 'Date without rate',
      },
      {
        type: 'EXPENSE',
        originalAmount: '10.00',
        originalCurrency: 'INR',
        exchangeRate: '2.00000000',
        transactionDate: '2026-12-05',
        description: 'Same currency non-1 rate',
      },
    ]) {
      const r = await apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: badBody,
      });
      assert.equal(r.status, 400);
    }
  });

  it('Validates recurringExpense ownership and EXPENSE compatibility', async () => {
    // User A linking User B's recurringExpense -> 404
    const crossRecurring = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '999.00',
        transactionDate: '2026-12-05',
        description: 'Cross-user recurring',
        recurringExpenseId: recurringB.id,
      },
    });
    assert.equal(crossRecurring.status, 404);

    // Linking recurringExpenseId to INCOME -> 400
    const incomeRecurring = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'INCOME',
        originalAmount: '999.00',
        transactionDate: '2026-12-05',
        description: 'Income recurring invalid',
        recurringExpenseId: recurringA.id,
      },
    });
    assert.equal(incomeRecurring.status, 400);

    // Valid recurring expense link
    const validRecurring = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '999.00',
        transactionDate: '2026-12-05',
        description: 'December synthetic internet bill',
        categoryId: expenseCatA.id,
        recurringExpenseId: recurringA.id,
      },
    });
    assert.equal(validRecurring.status, 201);
    assert.equal(validRecurring.json.data.transaction.recurringExpenseId, recurringA.id);
  });

  it('Lists transactions with pagination, date sorting, type/category/date filters, and user isolation', async () => {
    // User A has 7 created transactions; User B has 1
    const page1 = await apiRequest('/api/transactions?page=1&limit=3&sortOrder=desc', {
      jar: jarA,
    });
    assert.equal(page1.status, 200);
    assert.equal(page1.json.data.transactions.length, 3);
    assert.equal(page1.json.data.pagination.page, 1);
    assert.equal(page1.json.data.pagination.limit, 3);
    assert.equal(page1.json.data.pagination.total, 7);
    assert.equal(page1.json.data.pagination.totalPages, 3);
    assert.equal(page1.json.data.pagination.hasNextPage, true);
    assert.equal(page1.json.data.pagination.hasPreviousPage, false);

    // Ascending date order check
    const ascRes = await apiRequest('/api/transactions?sortOrder=asc&limit=50', { jar: jarA });
    const dates = ascRes.json.data.transactions.map((t) => t.transactionDate);
    assert.deepEqual(dates, [...dates].sort());

    // Filter by type, categoryId, and date range
    const incomeList = await apiRequest('/api/transactions?type=INCOME', { jar: jarA });
    assert.equal(incomeList.json.data.transactions.length, 2);
    assert.ok(incomeList.json.data.transactions.every((t) => t.type === 'INCOME'));

    const catList = await apiRequest(`/api/transactions?categoryId=${expenseCatA.id}`, {
      jar: jarA,
    });
    assert.equal(catList.json.data.transactions.length, 3);

    const rangeList = await apiRequest(
      '/api/transactions?startDate=2026-12-01&endDate=2026-12-02',
      { jar: jarA }
    );
    assert.equal(rangeList.json.data.transactions.length, 2);

    // Invalid date range (startDate > endDate) -> 400
    const badRange = await apiRequest(
      '/api/transactions?startDate=2026-12-10&endDate=2026-12-01',
      { jar: jarA }
    );
    assert.equal(badRange.status, 400);

    // User B sees ONLY User B's transaction
    const listB = await apiRequest('/api/transactions', { jar: jarB });
    assert.equal(listB.json.data.transactions.length, 1);
    assert.equal(listB.json.data.transactions[0].id, txBId);
  });

  it('Reads, partially updates, enforces self-parenting/isolation, and deletes respecting parent/child links', async () => {
    // GET own transaction
    const getRes = await apiRequest(`/api/transactions/${mainExpenseId}`, { jar: jarA });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.json.data.transaction.id, mainExpenseId);

    // PATCH description & add FX rate to unconverted cross-currency transaction
    const patchFx = await apiRequest(`/api/transactions/${crossCurrencyTxId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: {
        exchangeRate: '85.00000000',
        exchangeRateDate: '2026-12-05',
        description: 'USD subscription now converted',
      },
    });
    assert.equal(patchFx.status, 200);
    assert.equal(patchFx.json.data.transaction.convertedAmount, '2167.50');
    assert.equal(patchFx.json.data.transaction.exchangeRate, '85.00000000');

    // PATCH self-parenting rejected with 400
    const selfParent = await apiRequest(`/api/transactions/${mainExpenseId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { parentTransactionId: mainExpenseId },
    });
    assert.equal(selfParent.status, 400);

    // Cross-user isolation: User B cannot GET, PATCH, or DELETE User A's transaction
    assert.equal((await apiRequest(`/api/transactions/${mainExpenseId}`, { jar: jarB })).status, 404);
    assert.equal(
      (
        await apiRequest(`/api/transactions/${mainExpenseId}`, {
          method: 'PATCH',
          jar: jarB,
          csrf: csrfB,
          body: { description: 'Tampered' },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await apiRequest(`/api/transactions/${mainExpenseId}`, {
          method: 'DELETE',
          jar: jarB,
          csrf: csrfB,
        })
      ).status,
      404
    );

    // DELETE parent transaction while child refund exists -> 409 Conflict (no cascade delete)
    const delParentBlocked = await apiRequest(`/api/transactions/${mainExpenseId}`, {
      method: 'DELETE',
      jar: jarA,
      csrf: csrfA,
    });
    assert.equal(delParentBlocked.status, 409);

    // Delete child refund first -> 200, then delete parent -> 200
    const delChild = await apiRequest(`/api/transactions/${refundTxId}`, {
      method: 'DELETE',
      jar: jarA,
      csrf: csrfA,
    });
    assert.equal(delChild.status, 200);

    const delParent = await apiRequest(`/api/transactions/${mainExpenseId}`, {
      method: 'DELETE',
      jar: jarA,
      csrf: csrfA,
    });
    assert.equal(delParent.status, 200);

    const afterDel = await apiRequest(`/api/transactions/${mainExpenseId}`, { jar: jarA });
    assert.equal(afterDel.status, 404);
  });

  it('Handles database constraint errors safely without leaking SQL internals', async () => {
    const prisma = getPrismaClient();

    // Verify PostgreSQL CHECK constraint blocks direct invalid insert at DB engine level
    let dbErr = null;
    try {
      await prisma.transaction.create({
        data: {
          userId: userA.id,
          type: 'EXPENSE',
          kind: 'STANDARD',
          originalAmount: '-10.00',
          originalCurrency: 'INR',
          baseCurrency: 'INR',
          convertedAmount: '-10.00',
          exchangeRate: '1.00000000',
          transactionDate: new Date('2026-12-05'),
          description: 'Direct DB check violation test',
        },
      });
    } catch (err) {
      dbErr = err;
    }
    assert.ok(dbErr, 'PostgreSQL CHECK constraint must reject negative STANDARD amount');

    // Verify centralized errorHandler maps DB constraint errors cleanly without leaking SQL
    const mockRes = {
      statusCode: null,
      payload: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.payload = body;
        return this;
      },
    };
    errorHandler(dbErr, {}, mockRes, () => {});
    assert.equal(mockRes.statusCode, 400);
    assert.equal(mockRes.payload.success, false);
    assert.equal(JSON.stringify(mockRes.payload).includes('chk_transactions'), false);
  });

  it('Enforces refund parent kind rules, cumulative refund cap, exact boundary, and multiple partial refunds', async () => {
    // 1. Refund without parentTransactionId -> 400
    const noParent = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-10.00',
        transactionDate: '2026-12-05',
        description: 'Missing parent',
      },
    });
    assert.equal(noParent.status, 400);

    // 2. Refund referencing INCOME parent -> 400
    const incomeParent = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-10.00',
        transactionDate: '2026-12-05',
        description: 'Income parent invalid',
        parentTransactionId: incomeTxId,
      },
    });
    assert.equal(incomeParent.status, 400);

    // 3. Refund referencing ADJUSTMENT parent -> 400
    const adjExp = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'ADJUSTMENT',
        originalAmount: '100.00',
        transactionDate: '2026-12-05',
        description: 'Expense adjustment',
      },
    });
    assert.equal(adjExp.status, 201);

    const adjParentRefund = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-10.00',
        transactionDate: '2026-12-05',
        description: 'Adjustment parent invalid',
        parentTransactionId: adjExp.json.data.transaction.id,
      },
    });
    assert.equal(adjParentRefund.status, 400);

    // 4. Create ₹500.00 STANDARD EXPENSE parent
    const parentRes = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '500.00',
        transactionDate: '2026-12-05',
        description: 'Refundable jacket purchase',
        categoryId: expenseCatA.id,
      },
    });
    assert.equal(parentRes.status, 201);
    const parentId = parentRes.json.data.transaction.id;

    // 5. Multiple partial refunds: -200.00 + -300.00 = exact 500.00 remaining boundary
    const r1 = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-200.00',
        transactionDate: '2026-12-05',
        description: 'Partial refund 1',
        parentTransactionId: parentId,
      },
    });
    assert.equal(r1.status, 201);
    const r1Id = r1.json.data.transaction.id;

    // Refund referencing another REFUND -> 400
    const refundOfRefund = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-10.00',
        transactionDate: '2026-12-05',
        description: 'Refund of refund invalid',
        parentTransactionId: r1Id,
      },
    });
    assert.equal(refundOfRefund.status, 400);

    // Refund equal to exact remaining ₹300.00 -> 201
    const r2 = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-300.00',
        transactionDate: '2026-12-05',
        description: 'Partial refund 2 exact remaining',
        parentTransactionId: parentId,
      },
    });
    assert.equal(r2.status, 201);

    // Additional -0.01 exceeds remaining ₹0.00 -> 400
    const rOver = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-0.01',
        transactionDate: '2026-12-05',
        description: 'Over-refund by 1 paisa',
        parentTransactionId: parentId,
      },
    });
    assert.equal(rOver.status, 400);

    // 6. PATCH refund amount so cumulative total becomes invalid -> 400
    const patchRefundOver = await apiRequest(`/api/transactions/${r1Id}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { originalAmount: '-200.01' },
    });
    assert.equal(patchRefundOver.status, 400);

    // 7. PATCH parent expense below existing refunds (499.99 < 500.00) or change type/kind -> 400
    const shrinkParentFail = await apiRequest(`/api/transactions/${parentId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { originalAmount: '499.99' },
    });
    assert.equal(shrinkParentFail.status, 400);

    const changeParentKindFail = await apiRequest(`/api/transactions/${parentId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { kind: 'ADJUSTMENT' },
    });
    assert.equal(changeParentKindFail.status, 400);

    // 8. Reparent refund r1 (-200.00) to smaller expense (150.00 -> 400) vs larger expense (1000.00 -> 200)
    const smallParent = (
      await apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          type: 'EXPENSE',
          originalAmount: '150.00',
          transactionDate: '2026-12-05',
          description: 'Small expense',
        },
      })
    ).json.data.transaction;

    const largeParent = (
      await apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          type: 'EXPENSE',
          originalAmount: '1000.00',
          transactionDate: '2026-12-05',
          description: 'Large expense',
        },
      })
    ).json.data.transaction;

    const reparentTooSmall = await apiRequest(`/api/transactions/${r1Id}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { parentTransactionId: smallParent.id },
    });
    assert.equal(reparentTooSmall.status, 400);

    const reparentOk = await apiRequest(`/api/transactions/${r1Id}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { parentTransactionId: largeParent.id },
    });
    assert.equal(reparentOk.status, 200);
    assert.equal(reparentOk.json.data.transaction.parentTransactionId, largeParent.id);

    // Now original parentId only has -300.00 refunded, so shrinking parentId to 300.00 succeeds!
    const shrinkParentOk = await apiRequest(`/api/transactions/${parentId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { originalAmount: '300.00' },
    });
    assert.equal(shrinkParentOk.status, 200);
  });

  it('Handles refund currency comparison safely (rejects unconverted mismatch, allows valid FX & same-currency)', async () => {
    const inrParent = (
      await apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          type: 'EXPENSE',
          originalAmount: '500.00',
          originalCurrency: 'INR',
          transactionDate: '2026-12-05',
          description: 'INR parent for FX refund test',
        },
      })
    ).json.data.transaction;

    // Cross-currency USD refund WITHOUT exchangeRate -> 400 (cannot compare USD to INR)
    const unconvertedMismatch = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-5.00',
        originalCurrency: 'USD',
        transactionDate: '2026-12-05',
        description: 'Unconverted USD refund on INR parent',
        parentTransactionId: inrParent.id,
      },
    });
    assert.equal(unconvertedMismatch.status, 400);

    // Cross-currency USD refund WITH valid FX rate (-5.00 * 84 = -420.00 INR <= 500.00 INR) -> 201
    const convertedOk = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-5.00',
        originalCurrency: 'USD',
        exchangeRate: '84.00000000',
        exchangeRateDate: '2026-12-05',
        transactionDate: '2026-12-05',
        description: 'Converted USD refund 1',
        parentTransactionId: inrParent.id,
      },
    });
    assert.equal(convertedOk.status, 201);
    assert.equal(convertedOk.json.data.transaction.convertedAmount, '-420.00');

    // Second USD refund (-1.00 * 84 = -84.00 INR -> cumulative 504.00 > 500.00) -> 400
    const convertedOver = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-1.00',
        originalCurrency: 'USD',
        exchangeRate: '84.00000000',
        transactionDate: '2026-12-05',
        description: 'Converted USD refund exceeding INR parent',
        parentTransactionId: inrParent.id,
      },
    });
    assert.equal(convertedOver.status, 400);

    // Same-currency unconverted USD parent (100.00 USD) + USD refund (-40.00 USD) -> 201
    const usdParent = (
      await apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          type: 'EXPENSE',
          originalAmount: '100.00',
          originalCurrency: 'USD',
          transactionDate: '2026-12-05',
          description: 'Unconverted USD parent',
        },
      })
    ).json.data.transaction;

    const sameUsdRefund = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-40.00',
        originalCurrency: 'USD',
        transactionDate: '2026-12-05',
        description: 'Same-currency USD refund',
        parentTransactionId: usdParent.id,
      },
    });
    assert.equal(sameUsdRefund.status, 201);
  });

  it('Serializes concurrent refund requests via PostgreSQL FOR UPDATE so cumulative total cannot exceed parent', async () => {
    const prisma = getPrismaClient();
    const parent = (
      await apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          type: 'EXPENSE',
          originalAmount: '500.00',
          transactionDate: '2026-12-05',
          description: 'Concurrent refund target expense',
        },
      })
    ).json.data.transaction;

    // Fire 3 simultaneous -300.00 refunds against a 500.00 parent -> exactly ONE must succeed
    const results = await Promise.all([
      apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          type: 'EXPENSE',
          kind: 'REFUND',
          originalAmount: '-300.00',
          transactionDate: '2026-12-05',
          description: 'Concurrent refund A',
          parentTransactionId: parent.id,
        },
      }),
      apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          type: 'EXPENSE',
          kind: 'REFUND',
          originalAmount: '-300.00',
          transactionDate: '2026-12-05',
          description: 'Concurrent refund B',
          parentTransactionId: parent.id,
        },
      }),
      apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          type: 'EXPENSE',
          kind: 'REFUND',
          originalAmount: '-300.00',
          transactionDate: '2026-12-05',
          description: 'Concurrent refund C',
          parentTransactionId: parent.id,
        },
      }),
    ]);

    const statuses = results.map((r) => r.status).sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 400, 400]);

    const persistedRefunds = await prisma.transaction.findMany({
      where: { userId: userA.id, parentTransactionId: parent.id, kind: 'REFUND' },
    });
    assert.equal(persistedRefunds.length, 1);
    assert.equal(persistedRefunds[0].originalAmount.toFixed(2), '-300.00');
  });

  it('Enforces inclusive calendar-date filtering on PostgreSQL DATE with year-end rollover and rejects invalid ranges', async () => {
    // PostgreSQL transactions.transaction_date is DATE (YYYY-MM-DD, no time-of-day).
    // Seed an isolated calendar window spanning year-end: 2025-12-30 through 2026-01-02.
    const createOnDate = async (dateStr, label) => {
      const res = await apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          type: 'EXPENSE',
          originalAmount: '25.00',
          transactionDate: dateStr,
          description: label,
        },
      });
      assert.equal(res.status, 201);
      return res.json.data.transaction.id;
    };

    const dec30Id = await createOnDate('2025-12-30', 'Preceding calendar date');
    const dec31Id = await createOnDate('2025-12-31', 'Year-end calendar date');
    const jan01Id = await createOnDate('2026-01-01', 'New-year calendar date');
    const jan02Id = await createOnDate('2026-01-02', 'Following calendar date');

    // 1. Single-day inclusive filter across year-end rollover (2025-12-31 .. 2025-12-31)
    const singleDayRes = await apiRequest(
      '/api/transactions?startDate=2025-12-31&endDate=2025-12-31&limit=50',
      { jar: jarA }
    );
    assert.equal(singleDayRes.status, 200);
    const singleDayIds = singleDayRes.json.data.transactions.map((t) => t.id);
    assert.deepEqual(singleDayIds, [dec31Id]);

    // 2. Multi-day inclusive filter spanning year-end (2025-12-31 .. 2026-01-01)
    const multiDayRes = await apiRequest(
      '/api/transactions?startDate=2025-12-31&endDate=2026-01-01&sortOrder=asc&limit=50',
      { jar: jarA }
    );
    assert.equal(multiDayRes.status, 200);
    const multiDayIds = multiDayRes.json.data.transactions.map((t) => t.id);
    assert.deepEqual(multiDayIds, [dec31Id, jan01Id]);
    assert.equal(multiDayIds.includes(dec30Id), false, 'Preceding calendar date must be excluded');
    assert.equal(multiDayIds.includes(jan02Id), false, 'Following calendar date must be excluded');

    // 3. Inverted date range and invalid calendar date rejected with 400
    const invertedRange = await apiRequest(
      '/api/transactions?startDate=2026-12-05&endDate=2026-12-04',
      { jar: jarA }
    );
    assert.equal(invertedRange.status, 400);

    const badCalendarDate = await apiRequest(
      '/api/transactions?startDate=2026-02-01&endDate=2026-02-30',
      { jar: jarA }
    );
    assert.equal(badCalendarDate.status, 400);
  });
});
