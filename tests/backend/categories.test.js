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

describe('Phase 3 Step 2 — Categories API', () => {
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

  let groceriesId;
  let salaryId;
  let budgetCategoryId;
  let unusedCategoryId;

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

  async function registerTestUser(label) {
    const jar = new TestCookieJar();
    const csrfRes = await apiRequest('/api/auth/csrf-token', { jar });
    assert.equal(csrfRes.status, 200);
    const csrf = csrfRes.json.data.csrfToken;

    const regRes = await apiRequest('/api/auth/register', {
      method: 'POST',
      jar,
      csrf,
      body: {
        name: `Category Tester ${label}`,
        email: `cat.${label}.${runId}@example.test`,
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

    ({ user: userA, jar: jarA, csrf: csrfA } = await registerTestUser('userA'));
    ({ user: userB, jar: jarB, csrf: csrfB } = await registerTestUser('userB'));
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      const prisma = getPrismaClient();
      // Delete only test-created records in child-to-parent order
      await prisma.transaction.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.budget.deleteMany({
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

  it('Rejects unauthenticated access on all Categories endpoints with 401', async () => {
    const fakeId = crypto.randomUUID();
    const jar = new TestCookieJar();
    const csrfRes = await apiRequest('/api/auth/csrf-token', { jar });
    const csrf = csrfRes.json.data.csrfToken;

    const checks = [
      await apiRequest('/api/categories'),
      await apiRequest('/api/categories', {
        method: 'POST',
        jar,
        csrf,
        body: { name: 'Unauth', type: 'EXPENSE' },
      }),
      await apiRequest(`/api/categories/${fakeId}`),
      await apiRequest(`/api/categories/${fakeId}`, {
        method: 'PATCH',
        jar,
        csrf,
        body: { name: 'Updated' },
      }),
      await apiRequest(`/api/categories/${fakeId}`, {
        method: 'DELETE',
        jar,
        csrf,
      }),
      await apiRequest(`/api/categories/${fakeId}/restore`, {
        method: 'PATCH',
        jar,
        csrf,
      }),
    ];

    for (const res of checks) {
      assert.equal(res.status, 401);
      assert.equal(res.json.success, false);
    }
  });

  it('POST /api/categories creates EXPENSE and INCOME categories for the authenticated user', async () => {
    const res1 = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'Groceries', type: 'EXPENSE', color: '#10B981', icon: 'cart' },
    });
    assert.equal(res1.status, 201);
    assert.equal(res1.json.success, true);
    assert.equal(res1.json.data.category.name, 'Groceries');
    assert.equal(res1.json.data.category.type, 'EXPENSE');
    assert.equal(res1.json.data.category.isArchived, false);
    groceriesId = res1.json.data.category.id;

    const res2 = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'Salary', type: 'INCOME' },
    });
    assert.equal(res2.status, 201);
    salaryId = res2.json.data.category.id;

    const res3 = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'Dining Out', type: 'EXPENSE' },
    });
    assert.equal(res3.status, 201);
    budgetCategoryId = res3.json.data.category.id;

    const res4 = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'Temporary Unused', type: 'EXPENSE' },
    });
    assert.equal(res4.status, 201);
    unusedCategoryId = res4.json.data.category.id;

    // Different user (userB) CAN create a category with the same name and type
    const resB = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarB,
      csrf: csrfB,
      body: { name: 'Groceries', type: 'EXPENSE' },
    });
    assert.equal(resB.status, 201);
  });

  it('POST /api/categories rejects invalid input and spoofed userId with 400', async () => {
    const badInputRes = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { name: '   ', type: 'INVALID_TYPE' },
    });
    assert.equal(badInputRes.status, 400);
    assert.equal(badInputRes.json.success, false);
    assert.ok(Array.isArray(badInputRes.json.errors));

    const spoofedUserRes = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'Spoofed', type: 'EXPENSE', userId: userB.id },
    });
    assert.equal(spoofedUserRes.status, 400);
  });

  it('POST /api/categories rejects duplicate category name for same user and type (case-insensitive) with 409', async () => {
    const dupRes = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'groceries', type: 'EXPENSE' },
    });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.json.success, false);

    // Same name with DIFFERENT type (INCOME vs EXPENSE) is allowed
    const diffTypeRes = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'Groceries', type: 'INCOME' },
    });
    assert.equal(diffTypeRes.status, 201);
  });

  it('GET /api/categories lists only authenticated user categories and filters by INCOME/EXPENSE', async () => {
    const allA = await apiRequest('/api/categories', { jar: jarA });
    assert.equal(allA.status, 200);
    assert.equal(allA.json.data.categories.length, 5);

    const allB = await apiRequest('/api/categories', { jar: jarB });
    assert.equal(allB.status, 200);
    assert.equal(allB.json.data.categories.length, 1);
    assert.equal(allB.json.data.categories[0].name, 'Groceries');

    const incomeOnly = await apiRequest('/api/categories?type=INCOME', { jar: jarA });
    assert.equal(incomeOnly.status, 200);
    assert.equal(incomeOnly.json.data.categories.length, 2);
    assert.ok(incomeOnly.json.data.categories.every((c) => c.type === 'INCOME'));

    const expenseOnly = await apiRequest('/api/categories?type=EXPENSE', { jar: jarA });
    assert.equal(expenseOnly.status, 200);
    assert.equal(expenseOnly.json.data.categories.length, 3);
    assert.ok(expenseOnly.json.data.categories.every((c) => c.type === 'EXPENSE'));

    const badFilter = await apiRequest('/api/categories?type=OTHER', { jar: jarA });
    assert.equal(badFilter.status, 400);
  });

  it('GET and PATCH /api/categories/:id read, update, and reject duplicate names or invalid IDs', async () => {
    const getRes = await apiRequest(`/api/categories/${groceriesId}`, { jar: jarA });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.json.data.category.name, 'Groceries');

    const badUuidRes = await apiRequest('/api/categories/not-a-uuid', { jar: jarA });
    assert.equal(badUuidRes.status, 400);

    const patchRes = await apiRequest(`/api/categories/${groceriesId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'Supermarket Groceries' },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json.data.category.name, 'Supermarket Groceries');

    // Attempt rename to an existing EXPENSE category name -> 409
    const dupPatchRes = await apiRequest(`/api/categories/${groceriesId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'Dining Out' },
    });
    assert.equal(dupPatchRes.status, 409);

    // Empty PATCH body -> 400
    const emptyPatchRes = await apiRequest(`/api/categories/${groceriesId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: {},
    });
    assert.equal(emptyPatchRes.status, 400);
  });

  it('DELETE /api/categories/:id physically deletes an unused category', async () => {
    const delRes = await apiRequest(`/api/categories/${unusedCategoryId}`, {
      method: 'DELETE',
      jar: jarA,
      csrf: csrfA,
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json.data.action, 'deleted');
    assert.equal(delRes.json.data.category.id, unusedCategoryId);

    const afterGet = await apiRequest(`/api/categories/${unusedCategoryId}`, {
      jar: jarA,
    });
    assert.equal(afterGet.status, 404);
  });

  it('DELETE archives categories referenced by transactions or budgets without altering linked records, hides by default, and supports restore', async () => {
    const prisma = getPrismaClient();

    // Link a synthetic transaction to groceriesId
    const tx = await prisma.transaction.create({
      data: {
        userId: userA.id,
        categoryId: groceriesId,
        type: 'EXPENSE',
        kind: 'STANDARD',
        originalAmount: '450.00',
        originalCurrency: 'INR',
        baseCurrency: 'INR',
        convertedAmount: '450.00',
        exchangeRate: '1.00000000',
        transactionDate: new Date('2026-12-05'),
        description: 'Synthetic weekly groceries',
      },
    });

    // Link a synthetic budget to budgetCategoryId
    const budget = await prisma.budget.create({
      data: {
        userId: userA.id,
        categoryId: budgetCategoryId,
        month: 12,
        year: 2026,
        limitAmount: '5000.00',
        currency: 'INR',
      },
    });

    // 1. Delete transaction-referenced category -> must ARCHIVE
    const archiveTxCat = await apiRequest(`/api/categories/${groceriesId}`, {
      method: 'DELETE',
      jar: jarA,
      csrf: csrfA,
    });
    assert.equal(archiveTxCat.status, 200);
    assert.equal(archiveTxCat.json.data.action, 'archived');
    assert.equal(archiveTxCat.json.data.category.isArchived, true);

    // Transaction's categoryId must remain intact
    const txAfter = await prisma.transaction.findUnique({ where: { id: tx.id } });
    assert.equal(txAfter.categoryId, groceriesId);

    // 2. Delete budget-referenced category -> must ARCHIVE
    const archiveBudgetCat = await apiRequest(`/api/categories/${budgetCategoryId}`, {
      method: 'DELETE',
      jar: jarA,
      csrf: csrfA,
    });
    assert.equal(archiveBudgetCat.status, 200);
    assert.equal(archiveBudgetCat.json.data.action, 'archived');
    assert.equal(archiveBudgetCat.json.data.category.isArchived, true);

    // Budget's categoryId must remain intact
    const budgetAfter = await prisma.budget.findUnique({ where: { id: budget.id } });
    assert.equal(budgetAfter.categoryId, budgetCategoryId);

    // 3. Archived categories excluded by default, included when ?includeArchived=true
    const defaultList = await apiRequest('/api/categories', { jar: jarA });
    assert.equal(defaultList.status, 200);
    assert.equal(defaultList.json.data.categories.some((c) => c.id === groceriesId), false);
    assert.equal(defaultList.json.data.categories.some((c) => c.id === budgetCategoryId), false);

    const withArchived = await apiRequest('/api/categories?includeArchived=true', {
      jar: jarA,
    });
    assert.equal(withArchived.status, 200);
    assert.equal(withArchived.json.data.categories.some((c) => c.id === groceriesId), true);
    assert.equal(withArchived.json.data.categories.some((c) => c.id === budgetCategoryId), true);

    // 4. Attempting to re-create archived category name -> 409 prompting restore
    const recreateArchived = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'Supermarket Groceries', type: 'EXPENSE' },
    });
    assert.equal(recreateArchived.status, 409);

    // 5. Restore archived category -> isArchived = false and reappears in default list
    const restoreRes = await apiRequest(`/api/categories/${groceriesId}/restore`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.json.data.category.isArchived, false);

    const listAfterRestore = await apiRequest('/api/categories', { jar: jarA });
    assert.equal(listAfterRestore.json.data.categories.some((c) => c.id === groceriesId), true);
  });

  it('Enforces strict cross-user isolation (userB cannot read, update, delete, or restore userA categories)', async () => {
    const crossGet = await apiRequest(`/api/categories/${salaryId}`, { jar: jarB });
    assert.equal(crossGet.status, 404);

    const crossPatch = await apiRequest(`/api/categories/${salaryId}`, {
      method: 'PATCH',
      jar: jarB,
      csrf: csrfB,
      body: { name: 'Hacked Salary' },
    });
    assert.equal(crossPatch.status, 404);

    const crossDelete = await apiRequest(`/api/categories/${salaryId}`, {
      method: 'DELETE',
      jar: jarB,
      csrf: csrfB,
    });
    assert.equal(crossDelete.status, 404);

    const crossRestore = await apiRequest(`/api/categories/${budgetCategoryId}/restore`, {
      method: 'PATCH',
      jar: jarB,
      csrf: csrfB,
    });
    assert.equal(crossRestore.status, 404);

    // Confirm userA's category is completely unchanged
    const verifyA = await apiRequest(`/api/categories/${salaryId}`, { jar: jarA });
    assert.equal(verifyA.status, 200);
    assert.equal(verifyA.json.data.category.name, 'Salary');
  });

  it('DELETE archives a category referenced only by a RecurringExpense and leaves the recurring expense unchanged', async () => {
    const prisma = getPrismaClient();

    const createRes = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'Subscriptions', type: 'EXPENSE' },
    });
    assert.equal(createRes.status, 201);
    const recurringCatId = createRes.json.data.category.id;

    const recurring = await prisma.recurringExpense.create({
      data: {
        userId: userA.id,
        categoryId: recurringCatId,
        title: 'Synthetic Cloud Storage',
        amount: '199.00',
        currency: 'INR',
        frequency: 'MONTHLY',
        startDate: new Date('2026-12-01'),
        nextDueDate: new Date('2027-01-01'),
        isActive: true,
      },
    });

    const delRes = await apiRequest(`/api/categories/${recurringCatId}`, {
      method: 'DELETE',
      jar: jarA,
      csrf: csrfA,
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json.data.action, 'archived');
    assert.equal(delRes.json.data.category.isArchived, true);

    const recurringAfter = await prisma.recurringExpense.findUnique({
      where: { id: recurring.id },
    });
    assert.equal(recurringAfter.categoryId, recurringCatId);
    assert.equal(recurringAfter.title, 'Synthetic Cloud Storage');
    assert.equal(recurringAfter.amount.toFixed(2), '199.00');
    assert.equal(recurringAfter.isActive, true);
  });

  it('Simultaneous identical-case POST /api/categories creates only one category and rejects the duplicate with 409', async () => {
    const [r1, r2] = await Promise.all([
      apiRequest('/api/categories', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: { name: 'ConcurrentExact', type: 'EXPENSE' },
      }),
      apiRequest('/api/categories', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: { name: 'ConcurrentExact', type: 'EXPENSE' },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);
  });

  it('Simultaneous case-variant POST /api/categories ("Utilities" vs "utilities") is enforced at DB level via LOWER(name) index', async () => {
    const prisma = getPrismaClient();

    const [r1, r2] = await Promise.all([
      apiRequest('/api/categories', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: { name: 'Utilities', type: 'EXPENSE' },
      }),
      apiRequest('/api/categories', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: { name: 'utilities', type: 'EXPENSE' },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const matchingRows = await prisma.category.findMany({
      where: {
        userId: userA.id,
        type: 'EXPENSE',
        name: { equals: 'utilities', mode: 'insensitive' },
      },
    });
    assert.equal(matchingRows.length, 1);

    // Directly prove PostgreSQL functional index throws Prisma P2002 even if app pre-check is bypassed
    await assert.rejects(
      () =>
        prisma.category.create({
          data: {
            userId: userA.id,
            name: 'UTILITIES',
            type: 'EXPENSE',
          },
        }),
      (err) => err && err.code === 'P2002'
    );

    // Different user CAN create "utilities" (EXPENSE)
    const userBRes = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarB,
      csrf: csrfB,
      body: { name: 'utilities', type: 'EXPENSE' },
    });
    assert.equal(userBRes.status, 201);

    // Same user CAN create "utilities" with a different type (INCOME)
    const diffTypeRes = await apiRequest('/api/categories', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: { name: 'utilities', type: 'INCOME' },
    });
    assert.equal(diffTypeRes.status, 201);
  });
});
