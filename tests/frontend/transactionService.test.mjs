import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiError,
  clearCsrfToken,
} from '../../src/frontend/src/services/apiClient.js';
import {
  createTransaction,
  deleteTransaction,
  listTransactions,
  toNegativeRefundAmountString,
  updateTransaction,
} from '../../src/frontend/src/services/transactionService.js';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const TX_ID = '11111111-2222-4333-8444-555555555555';
const CAT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const PARENT_ID = '99999999-8888-4777-8666-555555555555';
const CSRF_TOKEN = 'c'.repeat(64);

describe('Phase 4 Step 3.1 — Frontend Transaction Service', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearCsrfToken();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearCsrfToken();
  });

  it('Builds listTransactions URL with all supported filters, pagination, sort, omits unsupported/spoofed params, and forwards AbortSignal', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse(200, {
        success: true,
        message: 'Transactions retrieved successfully',
        data: {
          transactions: [
            {
              id: TX_ID,
              type: 'EXPENSE',
              kind: 'STANDARD',
              originalAmount: '450.50',
              originalCurrency: 'INR',
              baseCurrency: 'INR',
              convertedAmount: '450.50',
              exchangeRate: '1.00000000',
              exchangeRateDate: null,
              transactionDate: '2026-04-10',
              description: 'Weekly groceries',
              category: { id: CAT_ID, name: 'Groceries', type: 'EXPENSE', color: '#10B981', icon: 'cart', isArchived: false },
            },
          ],
          pagination: {
            page: 2,
            limit: 10,
            total: 15,
            totalPages: 2,
            hasNextPage: false,
            hasPreviousPage: true,
          },
        },
      });
    };

    // 1. No filters -> bare /transactions
    const bare = await listTransactions();
    assert.equal(bare.transactions.length, 1);
    assert.equal(bare.pagination.total, 15);
    assert.ok(calls[0].url.endsWith('/api/transactions'));
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[0].init.credentials, 'include');

    // 2. All supported query params + AbortSignal; unsupported/spoofed params omitted
    const controller = new AbortController();
    await listTransactions(
      {
        page: 2,
        limit: 10,
        sortOrder: 'asc',
        type: 'EXPENSE',
        kind: 'REFUND',
        categoryId: CAT_ID,
        startDate: '2026-04-01',
        endDate: '2026-04-30',
        userId: 'spoofed-user-id',
        search: 'unsupported-search',
        unknownParam: 'nope',
      },
      { signal: controller.signal }
    );

    const parsedUrl = new URL(calls[1].url);
    assert.equal(parsedUrl.pathname, '/api/transactions');
    assert.equal(parsedUrl.searchParams.get('page'), '2');
    assert.equal(parsedUrl.searchParams.get('limit'), '10');
    assert.equal(parsedUrl.searchParams.get('sortOrder'), 'asc');
    assert.equal(parsedUrl.searchParams.get('type'), 'EXPENSE');
    assert.equal(parsedUrl.searchParams.get('kind'), 'REFUND');
    assert.equal(parsedUrl.searchParams.get('categoryId'), CAT_ID);
    assert.equal(parsedUrl.searchParams.get('startDate'), '2026-04-01');
    assert.equal(parsedUrl.searchParams.get('endDate'), '2026-04-30');
    assert.equal(parsedUrl.searchParams.has('userId'), false);
    assert.equal(parsedUrl.searchParams.has('search'), false);
    assert.equal(parsedUrl.searchParams.has('unknownParam'), false);
    assert.equal(calls[1].init.signal, controller.signal);

    // 3. Empty/whitespace filter values are omitted cleanly
    await listTransactions({
      type: '',
      kind: '   ',
      categoryId: '',
      startDate: '',
      endDate: undefined,
      page: '',
    });
    assert.ok(calls[2].url.endsWith('/api/transactions'));
  });

  it('Sends POST /transactions with strict allowlist, preserves exact financial strings, and never sends userId', async () => {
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
        message: 'Transaction created successfully',
        data: {
          transaction: {
            id: TX_ID,
            type: 'EXPENSE',
            kind: 'STANDARD',
            originalAmount: '999999999999.99',
            originalCurrency: 'USD',
            baseCurrency: 'INR',
            exchangeRate: '84.12345678',
          },
        },
      });
    };

    const created = await createTransaction({
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '  999999999999.99  ',
      originalCurrency: 'USD',
      baseCurrency: 'INR',
      exchangeRate: ' 84.12345678 ',
      exchangeRateDate: '2026-04-10',
      transactionDate: '2026-04-10',
      description: '  Cloud invoice  ',
      notes: '   ',
      paymentMethod: ' Card ',
      categoryId: CAT_ID,
      parentTransactionId: null,
      userId: 'spoofed-user',
      extraField: 'should-not-pass',
    });

    assert.equal(created.id, TX_ID);
    assert.equal(calls[0].method, 'POST');
    assert.ok(calls[0].url.endsWith('/api/transactions'));
    assert.equal(calls[0].credentials, 'include');
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);
    assert.deepEqual(calls[0].body, {
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '999999999999.99',
      originalCurrency: 'USD',
      baseCurrency: 'INR',
      exchangeRate: '84.12345678',
      exchangeRateDate: '2026-04-10',
      transactionDate: '2026-04-10',
      description: 'Cloud invoice',
      notes: null,
      paymentMethod: 'Card',
      categoryId: CAT_ID,
      parentTransactionId: null,
    });
    assert.equal('userId' in calls[0].body, false);
    assert.equal('extraField' in calls[0].body, false);
    assert.equal('convertedAmount' in calls[0].body, false);
    assert.equal('recurringExpenseId' in calls[0].body, false);
  });

  it('Preserves PATCH omission semantics vs explicit null and never leaks userId or unsupported fields', async () => {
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
        message: 'Transaction updated successfully',
        data: { transaction: { id: TX_ID, description: 'Updated' } },
      });
    };

    // 1. Omitted fields must NOT be sent (and must NOT be converted to null)
    const updated = await updateTransaction(TX_ID, {
      description: '  Updated desc  ',
      originalAmount: '125.05',
      notes: undefined,
      userId: 'spoofed-user',
      unknownKey: 'blocked',
    });
    assert.equal(updated.id, TX_ID);
    assert.equal(calls[0].method, 'PATCH');
    assert.ok(calls[0].url.endsWith(`/api/transactions/${TX_ID}`));
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);
    assert.deepEqual(calls[0].body, {
      description: 'Updated desc',
      originalAmount: '125.05',
    });
    assert.equal('notes' in calls[0].body, false);
    assert.equal('categoryId' in calls[0].body, false);
    assert.equal('recurringExpenseId' in calls[0].body, false);
    assert.equal('exchangeRate' in calls[0].body, false);
    assert.equal('userId' in calls[0].body, false);

    // 2. Explicit null values ARE preserved when intentionally clearing nullable fields
    await updateTransaction(TX_ID, {
      categoryId: null,
      notes: null,
      paymentMethod: null,
      exchangeRate: null,
      convertedAmount: null,
      exchangeRateDate: null,
      parentTransactionId: PARENT_ID,
    });
    assert.deepEqual(calls[1].body, {
      categoryId: null,
      notes: null,
      paymentMethod: null,
      exchangeRate: null,
      convertedAmount: null,
      exchangeRateDate: null,
      parentTransactionId: PARENT_ID,
    });
  });

  it('Sends DELETE /transactions/:id and propagates backend ApiError (400 and 409)', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, { success: true, data: { csrfToken: CSRF_TOKEN } });
      }
      calls.push({ url: String(url), method: init.method, headers: init.headers });
      if (calls.length === 1) {
        return jsonResponse(200, {
          success: true,
          message: 'Transaction deleted successfully',
          data: { transaction: { id: TX_ID } },
        });
      }
      if (calls.length === 2) {
        return jsonResponse(409, {
          success: false,
          message: 'Cannot delete a transaction that has linked refund or adjustment transactions',
        });
      }
      return jsonResponse(400, {
        success: false,
        message: 'Cumulative refund amount exceeds the parent expense refundable amount',
        errors: [{ field: 'originalAmount', message: 'Exceeds refundable balance' }],
      });
    };

    const deleted = await deleteTransaction(TX_ID);
    assert.equal(deleted.id, TX_ID);
    assert.equal(calls[0].method, 'DELETE');
    assert.ok(calls[0].url.endsWith(`/api/transactions/${TX_ID}`));
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);

    await assert.rejects(
      () => deleteTransaction(PARENT_ID),
      (err) =>
        err instanceof ApiError &&
        err.status === 409 &&
        err.message.includes('linked refund or adjustment')
    );

    await assert.rejects(
      () =>
        createTransaction({
          type: 'EXPENSE',
          kind: 'REFUND',
          originalAmount: '-999.00',
          transactionDate: '2026-04-12',
          description: 'Over-refund',
          parentTransactionId: PARENT_ID,
        }),
      (err) =>
        err instanceof ApiError &&
        err.status === 400 &&
        err.message.includes('Cumulative refund amount exceeds') &&
        err.errors[0].field === 'originalAmount'
    );
  });

  it('Converts positive refund decimal strings to negative strings without floating-point math and rejects invalid inputs', () => {
    // Valid positive decimal strings (including large 12-integer-digit values safe from float loss)
    assert.equal(toNegativeRefundAmountString('50'), '-50');
    assert.equal(toNegativeRefundAmountString(' 50.5 '), '-50.5');
    assert.equal(toNegativeRefundAmountString('0.01'), '-0.01');
    assert.equal(toNegativeRefundAmountString('125.75'), '-125.75');
    assert.equal(
      toNegativeRefundAmountString('999999999999.99'),
      '-999999999999.99'
    );

    // Invalid: zero, negative, excessive decimals, excessive integer digits, non-strings, malformed
    const invalidInputs = [
      '0',
      '0.0',
      '0.00',
      '000.00',
      '-10',
      '-10.00',
      '+10.00',
      '10.123',
      '0.001',
      '10.',
      '.50',
      '1234567890123.00',
      '1e5',
      'abc',
      '',
      '   ',
      50,
      null,
      undefined,
    ];

    for (const bad of invalidInputs) {
      assert.throws(
        () => toNegativeRefundAmountString(bad),
        Error,
        `Expected toNegativeRefundAmountString(${JSON.stringify(bad)}) to throw`
      );
    }
  });
});
