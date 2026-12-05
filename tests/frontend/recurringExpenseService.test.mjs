import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ApiError,
  clearCsrfToken,
} from '../../src/frontend/src/services/apiClient.js';
import {
  createRecurringExpense,
  deleteRecurringExpense,
  listRecurringExpenses,
  updateRecurringExpense,
} from '../../src/frontend/src/services/recurringExpenseService.js';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const RECURRING_ID = '11111111-2222-4333-8444-555555555555';
const CAT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const CSRF_TOKEN = 'r'.repeat(64);

describe('Phase 4 Step 5.2 — Frontend Recurring Expense Service', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearCsrfToken();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearCsrfToken();
  });

  it('Lists recurring expenses with no filters, serializes frequency/isActive/categoryId filters, omits unknown/userId params, and forwards AbortSignal', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse(200, {
        success: true,
        message: 'Recurring expenses retrieved successfully',
        data: {
          recurringExpenses: [
            {
              id: RECURRING_ID,
              title: 'Apartment Rent',
              amount: '18000.00',
              currency: 'INR',
              frequency: 'MONTHLY',
              startDate: '2026-04-01',
              endDate: null,
              nextDueDate: '2026-05-01',
              isActive: true,
              categoryId: CAT_ID,
            },
          ],
        },
      });
    };

    // 1. No filters -> bare /api/recurring-expenses
    const list1 = await listRecurringExpenses();
    assert.equal(list1.length, 1);
    assert.equal(list1[0].id, RECURRING_ID);
    assert.ok(calls[0].url.endsWith('/api/recurring-expenses'));
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[0].init.credentials, 'include');

    // 2. Frequency + active boolean + categoryId + AbortSignal; omits userId & unsupported params
    const controller = new AbortController();
    await listRecurringExpenses(
      {
        frequency: 'MONTHLY',
        isActive: true,
        categoryId: CAT_ID,
        userId: 'spoofed-user-id',
        page: 1,
        search: 'rent',
      },
      { signal: controller.signal }
    );
    const urlActive = new URL(calls[1].url);
    assert.equal(urlActive.pathname, '/api/recurring-expenses');
    assert.equal(urlActive.searchParams.get('frequency'), 'MONTHLY');
    assert.equal(urlActive.searchParams.get('isActive'), 'true');
    assert.equal(urlActive.searchParams.get('categoryId'), CAT_ID);
    assert.equal(urlActive.searchParams.has('userId'), false);
    assert.equal(urlActive.searchParams.has('page'), false);
    assert.equal(urlActive.searchParams.has('search'), false);
    assert.equal(calls[1].init.signal, controller.signal);

    // 3. Inactive boolean (false -> "false") and WEEKLY frequency
    await listRecurringExpenses({
      frequency: 'WEEKLY',
      isActive: false,
    });
    const urlInactive = new URL(calls[2].url);
    assert.equal(urlInactive.searchParams.get('frequency'), 'WEEKLY');
    assert.equal(urlInactive.searchParams.get('isActive'), 'false');

    // 4. Invalid / unsupported filter values omitted cleanly
    await listRecurringExpenses({
      frequency: 'QUARTERLY',
      isActive: 'all',
      categoryId: '   ',
    });
    assert.ok(calls[3].url.endsWith('/api/recurring-expenses'));
  });

  it('Sends POST /recurring-expenses with strict allowlist, exact decimal amount string, optional nullable fields, and never sends userId', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, {
          success: true,
          data: { csrfToken: CSRF_TOKEN },
        });
      }
      calls.push({
        url: String(url),
        method: init.method,
        headers: init.headers,
        credentials: init.credentials,
        signal: init.signal,
        body: JSON.parse(init.body),
      });
      return jsonResponse(201, {
        success: true,
        message: 'Recurring expense created successfully',
        data: {
          recurringExpense: {
            id: RECURRING_ID,
            ...JSON.parse(init.body),
          },
        },
      });
    };

    const controller = new AbortController();
    const created = await createRecurringExpense(
      {
        title: '  Cloud Hosting  ',
        description: '  Monthly VPS  ',
        amount: '  999999999999.99  ',
        currency: ' USD ',
        frequency: 'MONTHLY',
        startDate: ' 2026-04-01 ',
        endDate: null,
        nextDueDate: ' 2026-05-01 ',
        categoryId: CAT_ID,
        isActive: true,
        userId: 'spoofed-user',
        category: { id: CAT_ID, name: 'Infra' },
        autoGenerate: true,
      },
      { signal: controller.signal }
    );

    assert.equal(created.id, RECURRING_ID);
    assert.equal(calls[0].method, 'POST');
    assert.ok(calls[0].url.endsWith('/api/recurring-expenses'));
    assert.equal(calls[0].credentials, 'include');
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);
    assert.equal(calls[0].signal, controller.signal);
    assert.deepEqual(calls[0].body, {
      title: 'Cloud Hosting',
      description: 'Monthly VPS',
      amount: '999999999999.99',
      currency: 'USD',
      frequency: 'MONTHLY',
      startDate: '2026-04-01',
      endDate: null,
      nextDueDate: '2026-05-01',
      categoryId: CAT_ID,
      isActive: true,
    });
    assert.equal(typeof calls[0].body.amount, 'string');
    assert.equal(typeof calls[0].body.isActive, 'boolean');
    assert.equal('userId' in calls[0].body, false);
    assert.equal('category' in calls[0].body, false);
    assert.equal('autoGenerate' in calls[0].body, false);

    // Optional blank nullable fields normalize to null while omitted fields stay omitted
    await createRecurringExpense({
      title: 'Gym',
      amount: '1500.00',
      frequency: 'MONTHLY',
      startDate: '2026-04-01',
      description: '   ',
      endDate: '',
      categoryId: '',
      nextDueDate: undefined,
    });
    assert.deepEqual(calls[1].body, {
      title: 'Gym',
      amount: '1500.00',
      frequency: 'MONTHLY',
      startDate: '2026-04-01',
      description: null,
      endDate: null,
      categoryId: null,
    });
    assert.equal('nextDueDate' in calls[1].body, false);
    assert.equal('isActive' in calls[1].body, false);
  });

  it('Preserves PATCH omission vs explicit null, supports active/inactive boolean updates, and strips unknown/userId fields', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, {
          success: true,
          data: { csrfToken: CSRF_TOKEN },
        });
      }
      calls.push({
        url: String(url),
        method: init.method,
        headers: init.headers,
        signal: init.signal,
        body: JSON.parse(init.body),
      });
      return jsonResponse(200, {
        success: true,
        message: 'Recurring expense updated successfully',
        data: {
          recurringExpense: {
            id: RECURRING_ID,
            ...JSON.parse(init.body),
          },
        },
      });
    };

    // 1. Omitted (undefined) fields stay omitted; explicit nulls clear nullable fields
    const controller = new AbortController();
    const updated = await updateRecurringExpense(
      RECURRING_ID,
      {
        amount: ' 2250.50 ',
        description: null,
        endDate: null,
        categoryId: undefined,
        title: undefined,
        userId: 'spoofed-user',
        extraField: 'ignored',
      },
      { signal: controller.signal }
    );

    assert.equal(updated.id, RECURRING_ID);
    assert.equal(calls[0].method, 'PATCH');
    assert.ok(calls[0].url.endsWith(`/api/recurring-expenses/${RECURRING_ID}`));
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);
    assert.equal(calls[0].signal, controller.signal);
    assert.deepEqual(calls[0].body, {
      amount: '2250.50',
      description: null,
      endDate: null,
    });
    assert.equal('categoryId' in calls[0].body, false);
    assert.equal('title' in calls[0].body, false);
    assert.equal('userId' in calls[0].body, false);
    assert.equal('extraField' in calls[0].body, false);

    // 2. Active/inactive boolean toggle updates
    await updateRecurringExpense(RECURRING_ID, { isActive: false });
    assert.deepEqual(calls[1].body, { isActive: false });
    assert.equal(calls[1].body.isActive, false);

    await updateRecurringExpense(RECURRING_ID, {
      isActive: true,
      categoryId: null,
    });
    assert.deepEqual(calls[2].body, { isActive: true, categoryId: null });
  });

  it('Preserves DELETE { action, recurringExpense } for both deleted and deactivated outcomes and propagates ApiError details', async () => {
    const calls = [];
    let mode = 'deleted';
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, {
          success: true,
          data: { csrfToken: CSRF_TOKEN },
        });
      }
      calls.push({
        url: String(url),
        method: init.method,
        headers: init.headers,
        signal: init.signal,
      });
      if (mode === 'deleted') {
        return jsonResponse(200, {
          success: true,
          message: 'Recurring expense deleted successfully',
          data: {
            action: 'deleted',
            recurringExpense: {
              id: RECURRING_ID,
              title: 'Unused Subscription',
              isActive: true,
            },
          },
        });
      }
      if (mode === 'deactivated') {
        return jsonResponse(200, {
          success: true,
          message:
            'Recurring expense has linked transactions and has been deactivated',
          data: {
            action: 'deactivated',
            recurringExpense: {
              id: RECURRING_ID,
              title: 'Linked Rent',
              isActive: false,
            },
          },
        });
      }
      if (mode === 'not_found') {
        return jsonResponse(404, {
          success: false,
          message: 'Recurring expense not found',
        });
      }
      return jsonResponse(400, {
        success: false,
        message: 'Validation failed',
        errors: [
          {
            field: 'endDate',
            message: 'endDate cannot be before startDate',
          },
        ],
      });
    };

    // 1. DELETE -> physically deleted
    const controller = new AbortController();
    const deletedResult = await deleteRecurringExpense(RECURRING_ID, {
      signal: controller.signal,
    });
    assert.deepEqual(deletedResult, {
      action: 'deleted',
      recurringExpense: {
        id: RECURRING_ID,
        title: 'Unused Subscription',
        isActive: true,
      },
    });
    assert.equal(calls[0].method, 'DELETE');
    assert.ok(calls[0].url.endsWith(`/api/recurring-expenses/${RECURRING_ID}`));
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);
    assert.equal(calls[0].signal, controller.signal);

    // 2. DELETE -> deactivated when linked transactions exist
    mode = 'deactivated';
    const deactivatedResult = await deleteRecurringExpense(RECURRING_ID);
    assert.deepEqual(deactivatedResult, {
      action: 'deactivated',
      recurringExpense: {
        id: RECURRING_ID,
        title: 'Linked Rent',
        isActive: false,
      },
    });

    // 3. Propagates 404 ApiError
    mode = 'not_found';
    await assert.rejects(
      () => deleteRecurringExpense(RECURRING_ID),
      (err) =>
        err instanceof ApiError &&
        err.status === 404 &&
        err.message === 'Recurring expense not found'
    );

    // 4. Propagates 400 ApiError with field errors
    mode = 'validation_error';
    await assert.rejects(
      () =>
        createRecurringExpense({
          title: 'Invalid dates',
          amount: '500.00',
          frequency: 'MONTHLY',
          startDate: '2026-05-10',
          endDate: '2026-05-01',
        }),
      (err) =>
        err instanceof ApiError &&
        err.status === 400 &&
        err.errors.length === 1 &&
        err.errors[0].field === 'endDate'
    );

    // 5. Static check: service uses apiClient exclusively (no direct fetch)
    const serviceSrc = fs.readFileSync(
      path.resolve('src/frontend/src/services/recurringExpenseService.js'),
      'utf8'
    );
    assert.equal(/\bfetch\s*\(/.test(serviceSrc), false);
    assert.ok(serviceSrc.includes("from './apiClient.js'"));
  });
});
