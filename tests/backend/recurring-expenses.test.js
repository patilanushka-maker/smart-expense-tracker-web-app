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

describe('Phase 3 Step 5 — Recurring Expenses API', () => {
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

  let billsCatA;
  let incomeCatA;
  let archivedCatA;
  let billsCatB;

  let monthlyId;
  let unusedWeeklyId;
  let userBRecurringId;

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
        name: `Recurring Tester ${label}`,
        email: `rec.${label}.${runId}@example.test`,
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
    billsCatA = await prisma.category.create({
      data: { userId: userA.id, name: 'Utilities', type: 'EXPENSE' },
    });
    incomeCatA = await prisma.category.create({
      data: { userId: userA.id, name: 'Salary', type: 'INCOME' },
    });
    archivedCatA = await prisma.category.create({
      data: { userId: userA.id, name: 'Old Gym', type: 'EXPENSE', isArchived: true },
    });
    billsCatB = await prisma.category.create({
      data: { userId: userB.id, name: 'Utilities', type: 'EXPENSE' },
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

  it('Rejects unauthenticated requests on all Recurring Expenses endpoints with 401 and enforces CSRF', async () => {
    const fakeId = crypto.randomUUID();
    const jar = new TestCookieJar();
    const csrfRes = await apiRequest('/api/auth/csrf-token', { jar });
    const csrf = csrfRes.json.data.csrfToken;

    for (const res of [
      await apiRequest('/api/recurring-expenses'),
      await apiRequest('/api/recurring-expenses', {
        method: 'POST',
        jar,
        csrf,
        body: {
          title: 'Unauth Bill',
          amount: '100.00',
          frequency: 'MONTHLY',
          startDate: '2026-12-01',
        },
      }),
      await apiRequest(`/api/recurring-expenses/${fakeId}`),
      await apiRequest(`/api/recurring-expenses/${fakeId}`, {
        method: 'PATCH',
        jar,
        csrf,
        body: { title: 'Updated' },
      }),
      await apiRequest(`/api/recurring-expenses/${fakeId}`, {
        method: 'DELETE',
        jar,
        csrf,
      }),
    ]) {
      assert.equal(res.status, 401);
    }

    const noCsrf = await apiRequest('/api/recurring-expenses', {
      method: 'POST',
      jar: jarA,
      body: {
        title: 'No CSRF Bill',
        amount: '100.00',
        frequency: 'MONTHLY',
        startDate: '2026-12-01',
      },
    });
    assert.equal(noCsrf.status, 403);
  });

  it('Rejects invalid amounts, currencies, frequencies, dates, date ordering, spoofed userId, and invalid categories', async () => {
    const badBodies = [
      { title: '', amount: '100.00', frequency: 'MONTHLY', startDate: '2026-12-01' },
      { title: 'Zero', amount: '0.00', frequency: 'MONTHLY', startDate: '2026-12-01' },
      { title: 'Negative', amount: '-50.00', frequency: 'MONTHLY', startDate: '2026-12-01' },
      { title: 'Float', amount: 99.99, frequency: 'MONTHLY', startDate: '2026-12-01' },
      { title: 'Bad Currency', amount: '100.00', currency: 'BTC', frequency: 'MONTHLY', startDate: '2026-12-01' },
      { title: 'Bad Freq', amount: '100.00', frequency: 'BIWEEKLY', startDate: '2026-12-01' },
      { title: 'Bad Calendar Date', amount: '100.00', frequency: 'MONTHLY', startDate: '2026-02-30' },
      { title: 'End Before Start', amount: '100.00', frequency: 'MONTHLY', startDate: '2026-12-10', endDate: '2026-12-05' },
      { title: 'Due Before Start', amount: '100.00', frequency: 'MONTHLY', startDate: '2026-12-10', nextDueDate: '2026-12-09' },
      { title: 'Spoofed User', amount: '100.00', frequency: 'MONTHLY', startDate: '2026-12-01', userId: userB.id },
      { title: 'Archived Cat', amount: '100.00', frequency: 'MONTHLY', startDate: '2026-12-01', categoryId: archivedCatA.id },
      { title: 'Income Cat', amount: '100.00', frequency: 'MONTHLY', startDate: '2026-12-01', categoryId: incomeCatA.id },
    ];

    for (const body of badBodies) {
      const r = await apiRequest('/api/recurring-expenses', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body,
      });
      assert.equal(r.status, 400, `Expected 400 for ${JSON.stringify(body)}`);
    }

    // Cross-user category -> 404
    const crossCat = await apiRequest('/api/recurring-expenses', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        title: 'Cross Cat Bill',
        amount: '100.00',
        frequency: 'MONTHLY',
        startDate: '2026-12-01',
        categoryId: billsCatB.id,
      },
    });
    assert.equal(crossCat.status, 404);
  });

  it('Creates recurring expenses across all four frequencies (DAILY, WEEKLY, MONTHLY, YEARLY) and filters accurately', async () => {
    const dailyRes = await apiRequest('/api/recurring-expenses', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        title: 'Daily Synthetic Transit',
        amount: '65.50',
        frequency: 'DAILY',
        startDate: '2026-12-01',
      },
    });
    assert.equal(dailyRes.status, 201);
    assert.equal(dailyRes.json.data.recurringExpense.amount, '65.50');
    assert.equal(dailyRes.json.data.recurringExpense.currency, 'INR');
    assert.equal(dailyRes.json.data.recurringExpense.nextDueDate, '2026-12-01');
    assert.equal(dailyRes.json.data.recurringExpense.isActive, true);

    const weeklyRes = await apiRequest('/api/recurring-expenses', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        title: 'Weekly Synthetic Laundry',
        description: 'Campus laundry pass',
        amount: '250.00',
        frequency: 'WEEKLY',
        startDate: '2026-12-01',
        nextDueDate: '2026-12-08',
        endDate: '2027-06-01',
        categoryId: billsCatA.id,
      },
    });
    assert.equal(weeklyRes.status, 201);
    unusedWeeklyId = weeklyRes.json.data.recurringExpense.id;

    const monthlyRes = await apiRequest('/api/recurring-expenses', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        title: 'Monthly Synthetic Broadband',
        amount: '999.99',
        frequency: 'MONTHLY',
        startDate: '2026-12-01',
        nextDueDate: '2027-01-01',
        categoryId: billsCatA.id,
      },
    });
    assert.equal(monthlyRes.status, 201);
    monthlyId = monthlyRes.json.data.recurringExpense.id;

    const yearlyRes = await apiRequest('/api/recurring-expenses', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        title: 'Yearly Cloud Domain',
        amount: '14.95',
        currency: 'USD',
        frequency: 'YEARLY',
        startDate: '2026-12-05',
        nextDueDate: '2027-12-05',
        isActive: false,
      },
    });
    assert.equal(yearlyRes.status, 201);
    assert.equal(yearlyRes.json.data.recurringExpense.currency, 'USD');
    assert.equal(yearlyRes.json.data.recurringExpense.isActive, false);

    // User B recurring expense for isolation checks
    const bRes = await apiRequest('/api/recurring-expenses', {
      method: 'POST',
      jar: jarB,
      csrf: csrfB,
      body: {
        title: 'User B Rent',
        amount: '15000.00',
        frequency: 'MONTHLY',
        startDate: '2026-12-01',
      },
    });
    assert.equal(bRes.status, 201);
    userBRecurringId = bRes.json.data.recurringExpense.id;

    // List & filter checks
    const allA = await apiRequest('/api/recurring-expenses', { jar: jarA });
    assert.equal(allA.status, 200);
    assert.equal(allA.json.data.recurringExpenses.length, 4);

    const activeOnly = await apiRequest('/api/recurring-expenses?isActive=true', { jar: jarA });
    assert.equal(activeOnly.json.data.recurringExpenses.length, 3);
    assert.ok(activeOnly.json.data.recurringExpenses.every((r) => r.isActive === true));

    const inactiveOnly = await apiRequest('/api/recurring-expenses?isActive=false', { jar: jarA });
    assert.equal(inactiveOnly.json.data.recurringExpenses.length, 1);
    assert.equal(inactiveOnly.json.data.recurringExpenses[0].frequency, 'YEARLY');

    const monthlyOnly = await apiRequest('/api/recurring-expenses?frequency=MONTHLY', { jar: jarA });
    assert.equal(monthlyOnly.json.data.recurringExpenses.length, 1);
    assert.equal(monthlyOnly.json.data.recurringExpenses[0].id, monthlyId);

    // User B sees ONLY User B's record
    const allB = await apiRequest('/api/recurring-expenses', { jar: jarB });
    assert.equal(allB.json.data.recurringExpenses.length, 1);
    assert.equal(allB.json.data.recurringExpenses[0].id, userBRecurringId);
  });

  it('Retrieves, partially updates with full resulting-state validation, toggles active status, and enforces isolation', async () => {
    const getRes = await apiRequest(`/api/recurring-expenses/${monthlyId}`, { jar: jarA });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.json.data.recurringExpense.title, 'Monthly Synthetic Broadband');

    // Invalid resulting date state on PATCH: moving startDate past existing nextDueDate (2027-01-01) -> 400
    const badStartPatch = await apiRequest(`/api/recurring-expenses/${monthlyId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { startDate: '2027-02-01' },
    });
    assert.equal(badStartPatch.status, 400);

    // Valid partial update: amount, nextDueDate, and deactivate -> reactivate
    const patchDeactivate = await apiRequest(`/api/recurring-expenses/${monthlyId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: {
        amount: '1099.50',
        nextDueDate: '2027-02-01',
        isActive: false,
      },
    });
    assert.equal(patchDeactivate.status, 200);
    assert.equal(patchDeactivate.json.data.recurringExpense.amount, '1099.50');
    assert.equal(patchDeactivate.json.data.recurringExpense.nextDueDate, '2027-02-01');
    assert.equal(patchDeactivate.json.data.recurringExpense.isActive, false);

    const patchReactivate = await apiRequest(`/api/recurring-expenses/${monthlyId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { isActive: true },
    });
    assert.equal(patchReactivate.status, 200);
    assert.equal(patchReactivate.json.data.recurringExpense.isActive, true);

    // Cross-user isolation: User B gets 404 on GET, PATCH, DELETE of User A's recurring expense
    assert.equal((await apiRequest(`/api/recurring-expenses/${monthlyId}`, { jar: jarB })).status, 404);
    assert.equal(
      (
        await apiRequest(`/api/recurring-expenses/${monthlyId}`, {
          method: 'PATCH',
          jar: jarB,
          csrf: csrfB,
          body: { title: 'Tampered' },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await apiRequest(`/api/recurring-expenses/${monthlyId}`, {
          method: 'DELETE',
          jar: jarB,
          csrf: csrfB,
        })
      ).status,
      404
    );
  });

  it('Physically deletes unused recurring expenses, deactivates when linked to transactions without deleting transactions, and handles concurrent DELETEs safely', async () => {
    const prisma = getPrismaClient();

    // 1. Concurrent DELETE on unused weekly recurring expense -> exact [200, 404] (no 500!)
    const [d1, d2] = await Promise.all([
      apiRequest(`/api/recurring-expenses/${unusedWeeklyId}`, {
        method: 'DELETE',
        jar: jarA,
        csrf: csrfA,
      }),
      apiRequest(`/api/recurring-expenses/${unusedWeeklyId}`, {
        method: 'DELETE',
        jar: jarA,
        csrf: csrfA,
      }),
    ]);
    assert.deepEqual([d1.status, d2.status].sort((a, b) => a - b), [200, 404]);
    const winner = d1.status === 200 ? d1 : d2;
    assert.equal(winner.json.data.action, 'deleted');

    const afterUnusedDel = await apiRequest(`/api/recurring-expenses/${unusedWeeklyId}`, {
      jar: jarA,
    });
    assert.equal(afterUnusedDel.status, 404);

    // 2. Link a transaction to monthlyId, then DELETE monthlyId -> must DEACTIVATE and keep transaction intact
    const txRes = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '1099.50',
        transactionDate: '2026-12-05',
        description: 'December synthetic broadband payment',
        categoryId: billsCatA.id,
        recurringExpenseId: monthlyId,
      },
    });
    assert.equal(txRes.status, 201);
    const linkedTxId = txRes.json.data.transaction.id;

    const delLinked = await apiRequest(`/api/recurring-expenses/${monthlyId}`, {
      method: 'DELETE',
      jar: jarA,
      csrf: csrfA,
    });
    assert.equal(delLinked.status, 200);
    assert.equal(delLinked.json.data.action, 'deactivated');
    assert.equal(delLinked.json.data.recurringExpense.isActive, false);

    // Verify linked transaction still exists and still references monthlyId untouched!
    const txAfter = await prisma.transaction.findUnique({ where: { id: linkedTxId } });
    assert.ok(txAfter, 'Linked transaction must NOT be deleted');
    assert.equal(txAfter.recurringExpenseId, monthlyId);
    assert.equal(txAfter.originalAmount.toFixed(2), '1099.50');

    // 3. Historical linked transaction remains readable via GET and updatable via PATCH
    //    after its recurring expense is deactivated, preserving recurringExpenseId
    const histGet = await apiRequest(`/api/transactions/${linkedTxId}`, { jar: jarA });
    assert.equal(histGet.status, 200);
    assert.equal(histGet.json.data.transaction.recurringExpenseId, monthlyId);

    const histPatch = await apiRequest(`/api/transactions/${linkedTxId}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: {
        description: 'Updated description after recurring deactivation',
        notes: 'Historical audit note preserved',
      },
    });
    assert.equal(histPatch.status, 200);
    assert.equal(histPatch.json.data.transaction.recurringExpenseId, monthlyId);
    assert.equal(
      histPatch.json.data.transaction.description,
      'Updated description after recurring deactivation'
    );

    // 4. Reject linking a NEW transaction to the now-inactive recurring expense -> 400
    const linkInactiveNew = await apiRequest('/api/transactions', {
      method: 'POST',
      jar: jarA,
      csrf: csrfA,
      body: {
        type: 'EXPENSE',
        originalAmount: '1099.50',
        transactionDate: '2026-12-06',
        description: 'Should fail: inactive recurring expense',
        recurringExpenseId: monthlyId,
      },
    });
    assert.equal(linkInactiveNew.status, 400);
    assert.match(linkInactiveNew.json.message, /inactive recurring expense/i);

    // 5. Reject PATCH attaching an unlinked transaction to an inactive recurring expense -> 400
    const unlinkedTx = (
      await apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          type: 'EXPENSE',
          originalAmount: '50.00',
          transactionDate: '2026-12-06',
          description: 'Standalone expense',
        },
      })
    ).json.data.transaction;

    const patchAttachInactive = await apiRequest(`/api/transactions/${unlinkedTx.id}`, {
      method: 'PATCH',
      jar: jarA,
      csrf: csrfA,
      body: { recurringExpenseId: monthlyId },
    });
    assert.equal(patchAttachInactive.status, 400);
    assert.match(patchAttachInactive.json.message, /inactive recurring expense/i);
  });

  it('Handles concurrent transaction linking and recurring-expense deletion without orphaned records', async () => {
    const prisma = getPrismaClient();

    const freshRec = (
      await apiRequest('/api/recurring-expenses', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          title: 'Concurrent Race Bill',
          amount: '300.00',
          frequency: 'MONTHLY',
          startDate: '2026-12-01',
        },
      })
    ).json.data.recurringExpense;

    const [txRes, delRes] = await Promise.all([
      apiRequest('/api/transactions', {
        method: 'POST',
        jar: jarA,
        csrf: csrfA,
        body: {
          type: 'EXPENSE',
          originalAmount: '300.00',
          transactionDate: '2026-12-05',
          description: 'Concurrent link race transaction',
          recurringExpenseId: freshRec.id,
        },
      }),
      apiRequest(`/api/recurring-expenses/${freshRec.id}`, {
        method: 'DELETE',
        jar: jarA,
        csrf: csrfA,
      }),
    ]);

    // Neither request may crash with 500
    assert.notEqual(txRes.status, 500);
    assert.notEqual(delRes.status, 500);
    assert.equal(delRes.status, 200);

    const recRow = await prisma.recurringExpense.findUnique({
      where: { id: freshRec.id },
    });
    const linkedTxs = await prisma.transaction.findMany({
      where: { userId: userA.id, recurringExpenseId: freshRec.id },
    });

    if (txRes.status === 201) {
      // Transaction won: recurring expense MUST be deactivated (not deleted) and link intact
      assert.equal(delRes.json.data.action, 'deactivated');
      assert.ok(recRow, 'Recurring expense must still exist when transaction succeeded');
      assert.equal(recRow.isActive, false);
      assert.equal(linkedTxs.length, 1);
    } else {
      // Delete won: recurring expense deleted, transaction cleanly rejected (404 or 409), 0 orphans
      assert.ok([400, 404, 409].includes(txRes.status));
      assert.equal(delRes.json.data.action, 'deleted');
      assert.equal(recRow, null);
      assert.equal(linkedTxs.length, 0);
    }
  });
});
