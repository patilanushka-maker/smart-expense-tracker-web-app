import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ApiError } from '../../src/frontend/src/services/apiClient.js';
import {
  getByCategoryReport,
  getMonthlyTrendReport,
  getSummaryReport,
} from '../../src/frontend/src/services/reportService.js';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Phase 4 Step 6.2 — Frontend Report Service', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('Calls GET /reports/summary with strict allowlisting, omits empty/undefined/userId params without inventing defaults, and forwards AbortSignal', async () => {
    const calls = [];
    const sampleSummary = {
      currency: 'INR',
      period: { startDate: '2026-04-01', endDate: '2026-04-30' },
      totals: {
        totalIncome: '50000.00',
        totalExpense: '18250.50',
        netCashflow: '31749.50',
        savingsRatePercent: '63.50',
      },
      counts: {
        totalEligibleTransactions: 15,
        incomeTransactions: 2,
        expenseTransactions: 13,
        excludedUnconvertedCount: 1,
      },
      excludedByCurrency: [],
    };

    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse(200, {
        success: true,
        message: 'Summary report generated successfully',
        data: sampleSummary,
      });
    };

    // 1. Bare endpoint when called with no args (no invented defaults)
    const bareData = await getSummaryReport();
    assert.deepEqual(bareData, sampleSummary);
    assert.ok(calls[0].url.endsWith('/api/reports/summary'));
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[0].init.credentials, 'include');

    // 2. Allowlisted params + AbortSignal; omits userId, type, year, and unknown params
    const controller = new AbortController();
    await getSummaryReport(
      {
        startDate: ' 2026-04-01 ',
        endDate: ' 2026-04-30 ',
        currency: ' USD ',
        userId: 'spoofed-user',
        type: 'EXPENSE',
        year: 2026,
        extra: 'ignored',
      },
      { signal: controller.signal }
    );
    const parsed = new URL(calls[1].url);
    assert.equal(parsed.pathname, '/api/reports/summary');
    assert.equal(parsed.searchParams.get('startDate'), '2026-04-01');
    assert.equal(parsed.searchParams.get('endDate'), '2026-04-30');
    assert.equal(parsed.searchParams.get('currency'), 'USD');
    assert.equal(parsed.searchParams.has('userId'), false);
    assert.equal(parsed.searchParams.has('type'), false);
    assert.equal(parsed.searchParams.has('year'), false);
    assert.equal(parsed.searchParams.has('extra'), false);
    assert.equal(calls[1].init.signal, controller.signal);

    // 3. Omits undefined, null, and whitespace-only values
    await getSummaryReport({
      startDate: '   ',
      endDate: undefined,
      currency: null,
    });
    assert.ok(calls[2].url.endsWith('/api/reports/summary'));
  });

  it('Calls GET /reports/by-category with strict allowlisting (startDate, endDate, currency, type), forwards AbortSignal, and unwraps envelope', async () => {
    const calls = [];
    const sampleByCategory = {
      currency: 'INR',
      type: 'EXPENSE',
      period: { startDate: '2026-04-01', endDate: '2026-04-30' },
      totalAmount: '18250.50',
      totalTransactionCount: 13,
      excludedUnconvertedCount: 0,
      excludedByCurrency: [],
      categories: [
        {
          categoryId: null,
          name: 'Uncategorized',
          color: null,
          icon: null,
          isArchived: false,
          totalAmount: '1250.50',
          transactionCount: 2,
          percentageOfTotal: '6.85',
        },
      ],
    };

    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse(200, {
        success: true,
        message: 'Category breakdown report generated successfully',
        data: sampleByCategory,
      });
    };

    // 1. Bare endpoint (no invented type/date/currency defaults)
    const bare = await getByCategoryReport();
    assert.deepEqual(bare, sampleByCategory);
    assert.ok(calls[0].url.endsWith('/api/reports/by-category'));
    assert.equal(calls[0].init.method, 'GET');

    // 2. All 4 allowlisted params + AbortSignal; omits userId, year, categoryId, arbitrary keys
    const controller = new AbortController();
    await getByCategoryReport(
      {
        startDate: '2026-04-01',
        endDate: '2026-04-30',
        currency: 'EUR',
        type: 'INCOME',
        userId: 'spoofed-user',
        year: 2026,
        categoryId: '11111111-1111-4111-8111-111111111111',
      },
      { signal: controller.signal }
    );
    const parsed = new URL(calls[1].url);
    assert.equal(parsed.pathname, '/api/reports/by-category');
    assert.equal(parsed.searchParams.get('startDate'), '2026-04-01');
    assert.equal(parsed.searchParams.get('endDate'), '2026-04-30');
    assert.equal(parsed.searchParams.get('currency'), 'EUR');
    assert.equal(parsed.searchParams.get('type'), 'INCOME');
    assert.equal(parsed.searchParams.has('userId'), false);
    assert.equal(parsed.searchParams.has('year'), false);
    assert.equal(parsed.searchParams.has('categoryId'), false);
    assert.equal(calls[1].init.signal, controller.signal);

    // 3. Omits invalid type & empty optional params
    await getByCategoryReport({
      startDate: '',
      endDate: '   ',
      currency: undefined,
      type: 'TRANSFER',
    });
    assert.ok(calls[2].url.endsWith('/api/reports/by-category'));
  });

  it('Calls GET /reports/monthly-trend cleanly for year vs custom date range, refuses combining both, and forwards AbortSignal', async () => {
    const calls = [];
    const sampleTrend = {
      currency: 'INR',
      period: { startDate: '2026-01-01', endDate: '2026-12-31' },
      totals: {
        totalIncome: '120000.00',
        totalExpense: '60000.00',
        netCashflow: '60000.00',
      },
      excludedUnconvertedCount: 0,
      excludedByCurrency: [],
      months: [],
    };

    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse(200, {
        success: true,
        message: 'Monthly trend report generated successfully',
        data: sampleTrend,
      });
    };

    // 1. Bare endpoint with no defaults invented
    const bare = await getMonthlyTrendReport();
    assert.deepEqual(bare, sampleTrend);
    assert.ok(calls[0].url.endsWith('/api/reports/monthly-trend'));
    assert.equal(calls[0].init.method, 'GET');

    // 2. Year mode + currency + AbortSignal (no startDate/endDate, no userId)
    const ctrlYear = new AbortController();
    await getMonthlyTrendReport(
      {
        year: 2026,
        currency: 'INR',
        userId: 'spoofed',
        type: 'EXPENSE',
      },
      { signal: ctrlYear.signal }
    );
    const urlYear = new URL(calls[1].url);
    assert.equal(urlYear.pathname, '/api/reports/monthly-trend');
    assert.equal(urlYear.searchParams.get('year'), '2026');
    assert.equal(urlYear.searchParams.get('currency'), 'INR');
    assert.equal(urlYear.searchParams.has('startDate'), false);
    assert.equal(urlYear.searchParams.has('endDate'), false);
    assert.equal(urlYear.searchParams.has('userId'), false);
    assert.equal(urlYear.searchParams.has('type'), false);
    assert.equal(calls[1].init.signal, ctrlYear.signal);

    // 3. Custom date-range mode + currency (no year)
    const ctrlRange = new AbortController();
    await getMonthlyTrendReport(
      {
        startDate: '2025-07-01',
        endDate: '2026-06-30',
        currency: 'USD',
        year: '',
      },
      { signal: ctrlRange.signal }
    );
    const urlRange = new URL(calls[2].url);
    assert.equal(urlRange.searchParams.get('startDate'), '2025-07-01');
    assert.equal(urlRange.searchParams.get('endDate'), '2026-06-30');
    assert.equal(urlRange.searchParams.get('currency'), 'USD');
    assert.equal(urlRange.searchParams.has('year'), false);
    assert.equal(calls[2].init.signal, ctrlRange.signal);

    // 4. Combining year AND custom date range is rejected before issuing any network request
    const callsBeforeConflict = calls.length;
    await assert.rejects(
      () =>
        getMonthlyTrendReport({
          year: 2026,
          startDate: '2026-01-01',
          endDate: '2026-06-30',
        }),
      /Cannot combine year with startDate\/endDate/
    );
    assert.equal(calls.length, callsBeforeConflict);
  });

  it('Propagates 400 and 401 ApiError responses and enforces zero direct fetch or browser storage usage', async () => {
    let errorMode = 400;
    globalThis.fetch = async () => {
      if (errorMode === 400) {
        return jsonResponse(400, {
          success: false,
          message: 'Validation failed',
          errors: [
            {
              field: 'startDate',
              message: 'startDate must be on or before endDate',
            },
          ],
        });
      }
      return jsonResponse(401, {
        success: false,
        message: 'Authentication required',
      });
    };

    // 1. 400 validation error with field errors
    await assert.rejects(
      () =>
        getSummaryReport({
          startDate: '2026-05-01',
          endDate: '2026-04-01',
        }),
      (err) =>
        err instanceof ApiError &&
        err.status === 400 &&
        err.message === 'Validation failed' &&
        err.errors.length === 1 &&
        err.errors[0].field === 'startDate'
    );

    // 2. 401 unauthorized error
    errorMode = 401;
    await assert.rejects(
      () => getByCategoryReport({ type: 'EXPENSE' }),
      (err) =>
        err instanceof ApiError &&
        err.status === 401 &&
        err.message === 'Authentication required'
    );

    // 3. Static security checks: apiClient only, no direct fetch or web storage
    const serviceSrc = fs.readFileSync(
      path.resolve('src/frontend/src/services/reportService.js'),
      'utf8'
    );
    assert.equal(/\bfetch\s*\(/.test(serviceSrc), false);
    assert.equal(serviceSrc.includes('localStorage'), false);
    assert.equal(serviceSrc.includes('sessionStorage'), false);
    assert.equal(serviceSrc.includes('document.cookie'), false);
    assert.ok(serviceSrc.includes("from './apiClient.js'"));
  });
});
