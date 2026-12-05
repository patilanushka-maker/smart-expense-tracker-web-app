import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiError,
  clearCsrfToken,
} from '../../src/frontend/src/services/apiClient.js';
import {
  createBudget,
  deleteBudget,
  listBudgets,
  updateBudget,
} from '../../src/frontend/src/services/budgetService.js';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const BUDGET_ID = '11111111-2222-4333-8444-555555555555';
const CAT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const CSRF_TOKEN = 'b'.repeat(64);

describe('Phase 4 Step 4.2 — Frontend Budget Service', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearCsrfToken();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearCsrfToken();
  });

  it('Builds GET /budgets URLs with valid filters, omits invalid/unknown/userId params, and forwards AbortSignal', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse(200, {
        success: true,
        message: 'Budgets retrieved successfully',
        data: {
          budgets: [
            {
              id: BUDGET_ID,
              scope: 'overall',
              categoryId: null,
              month: 4,
              year: 2026,
              limitAmount: '25000.00',
              currency: 'INR',
              alertThresholdPercent: 80,
            },
          ],
        },
      });
    };

    // 1. Bare /budgets when no filters provided
    const list1 = await listBudgets();
    assert.equal(list1.length, 1);
    assert.ok(calls[0].url.endsWith('/api/budgets'));
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[0].init.credentials, 'include');

    // 2. Valid filters + AbortSignal; userId & unknown params excluded
    const controller = new AbortController();
    await listBudgets(
      {
        month: 4,
        year: 2026,
        categoryId: CAT_ID,
        scope: 'category',
        userId: 'spoofed-user-id',
        extra: 'ignored',
      },
      { signal: controller.signal }
    );
    const parsedUrl = new URL(calls[1].url);
    assert.equal(parsedUrl.pathname, '/api/budgets');
    assert.equal(parsedUrl.searchParams.get('month'), '4');
    assert.equal(parsedUrl.searchParams.get('year'), '2026');
    assert.equal(parsedUrl.searchParams.get('categoryId'), CAT_ID);
    assert.equal(parsedUrl.searchParams.get('scope'), 'category');
    assert.equal(parsedUrl.searchParams.has('userId'), false);
    assert.equal(parsedUrl.searchParams.has('extra'), false);
    assert.equal(calls[1].init.signal, controller.signal);

    // 3. Invalid filter values are omitted cleanly
    await listBudgets({
      month: 13,
      year: 1999,
      categoryId: '   ',
      scope: 'all',
    });
    assert.ok(calls[2].url.endsWith('/api/budgets'));

    await listBudgets({
      month: '4.5',
      year: 'abc',
      scope: 'overall',
    });
    assert.ok(calls[3].url.endsWith('/api/budgets?scope=overall'));
  });

  it('Sends POST /budgets with strict allowlist, JSON integers, exact decimal string limitAmount, and explicit null overall categoryId', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, { success: true, data: { csrfToken: CSRF_TOKEN } });
      }
      calls.push({
        url: String(url),
        method: init.method,
        headers: init.headers,
        credentials: init.credentials,
        body: JSON.parse(init.body),
      });
      return jsonResponse(201, {
        success: true,
        message: 'Budget created successfully',
        data: { budget: { id: BUDGET_ID, scope: 'overall', categoryId: null } },
      });
    };

    const created = await createBudget({
      month: '4',
      year: '2026',
      limitAmount: '  999999999999.99  ',
      categoryId: null,
      currency: ' INR ',
      alertThresholdPercent: '85',
      userId: 'spoofed-user',
      summary: { spentAmount: '0.00' },
    });

    assert.equal(created.id, BUDGET_ID);
    assert.equal(calls[0].method, 'POST');
    assert.ok(calls[0].url.endsWith('/api/budgets'));
    assert.equal(calls[0].credentials, 'include');
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);
    assert.deepEqual(calls[0].body, {
      month: 4,
      year: 2026,
      limitAmount: '999999999999.99',
      categoryId: null,
      currency: 'INR',
      alertThresholdPercent: 85,
    });
    assert.equal(typeof calls[0].body.month, 'number');
    assert.equal(typeof calls[0].body.year, 'number');
    assert.equal(typeof calls[0].body.alertThresholdPercent, 'number');
    assert.equal(typeof calls[0].body.limitAmount, 'string');
    assert.equal('userId' in calls[0].body, false);
    assert.equal('summary' in calls[0].body, false);

    // Invalid integer input is NOT silently truncated to a valid integer
    await createBudget({
      month: '4.5',
      year: 2026,
      limitAmount: '1000.00',
      categoryId: CAT_ID,
      alertThresholdPercent: 80,
    });
    assert.equal(calls[1].body.month, '4.5');
    assert.equal(calls[1].body.categoryId, CAT_ID);
  });

  it('Preserves PATCH omission vs explicit null categoryId and strict allowlisting', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, { success: true, data: { csrfToken: CSRF_TOKEN } });
      }
      calls.push({
        url: String(url),
        method: init.method,
        headers: init.headers,
        body: JSON.parse(init.body),
      });
      return jsonResponse(200, {
        success: true,
        message: 'Budget updated successfully',
        data: { budget: { id: BUDGET_ID, limitAmount: '12000.50' } },
      });
    };

    // 1. Omitted categoryId stays omitted (unchanged); userId & unknown keys stripped
    const updated = await updateBudget(BUDGET_ID, {
      limitAmount: ' 12000.50 ',
      alertThresholdPercent: 90,
      categoryId: undefined,
      userId: 'spoofed-user',
      scope: 'category',
    });
    assert.equal(updated.id, BUDGET_ID);
    assert.equal(calls[0].method, 'PATCH');
    assert.ok(calls[0].url.endsWith(`/api/budgets/${BUDGET_ID}`));
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);
    assert.deepEqual(calls[0].body, {
      limitAmount: '12000.50',
      alertThresholdPercent: 90,
    });
    assert.equal('categoryId' in calls[0].body, false);
    assert.equal('month' in calls[0].body, false);
    assert.equal('year' in calls[0].body, false);
    assert.equal('userId' in calls[0].body, false);
    assert.equal('scope' in calls[0].body, false);

    // 2. Explicit categoryId: null is preserved (switching to overall budget)
    await updateBudget(BUDGET_ID, { categoryId: null, month: 5, year: 2026 });
    assert.deepEqual(calls[1].body, {
      categoryId: null,
      month: 5,
      year: 2026,
    });
  });

  it('Sends DELETE /budgets/:id and propagates backend ApiError including 409 duplicate budget conflicts', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, { success: true, data: { csrfToken: CSRF_TOKEN } });
      }
      calls.push({ url: String(url), method: init.method, headers: init.headers });
      if (init.method === 'DELETE') {
        return jsonResponse(200, {
          success: true,
          message: 'Budget deleted successfully',
          data: { budget: { id: BUDGET_ID, scope: 'overall' } },
        });
      }
      return jsonResponse(409, {
        success: false,
        message: 'An overall budget already exists for this month and year',
      });
    };

    const deleted = await deleteBudget(BUDGET_ID);
    assert.equal(deleted.id, BUDGET_ID);
    assert.equal(calls[0].method, 'DELETE');
    assert.ok(calls[0].url.endsWith(`/api/budgets/${BUDGET_ID}`));
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);

    await assert.rejects(
      () =>
        createBudget({
          month: 4,
          year: 2026,
          limitAmount: '25000.00',
          categoryId: null,
        }),
      (err) =>
        err instanceof ApiError &&
        err.status === 409 &&
        err.message.includes('An overall budget already exists')
    );
  });
});
