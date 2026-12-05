import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const frontendDir = path.resolve('src/frontend');
const frontendRequire = createRequire(
  pathToFileURL(path.join(frontendDir, 'package.json'))
);
const esbuild = frontendRequire('esbuild');
const React = frontendRequire('react');
const { renderToStaticMarkup } = frontendRequire('react-dom/server');

async function loadReportsPageModules() {
  const entryCode = `
    export * as ReportsPageMod from './src/pages/ReportsPage.jsx';
    export { AuthContext } from './src/context/AuthContext.jsx';
  `;
  const result = await esbuild.build({
    stdin: {
      contents: entryCode,
      resolveDir: frontendDir,
      loader: 'jsx',
    },
    bundle: true,
    write: false,
    format: 'esm',
    jsx: 'automatic',
    platform: 'neutral',
    external: ['react', 'react/jsx-runtime', 'react-dom'],
    plugins: [
      {
        name: 'resolve-frontend-react',
        setup(build) {
          build.onResolve({ filter: /^react(\/.*)?$/ }, (args) => ({
            path: pathToFileURL(frontendRequire.resolve(args.path)).href,
            external: true,
          }));
        },
      },
    ],
  });

  const code = result.outputFiles[0].text;
  return import(
    `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  );
}

const AUTH_USD = {
  user: {
    id: 'user-1',
    name: 'Anushka',
    email: 'anushka@example.test',
    baseCurrency: 'USD',
  },
  isAuthenticated: true,
  isLoading: false,
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SAMPLE_SUMMARY = {
  currency: 'INR',
  period: { startDate: '2026-04-01', endDate: '2026-04-30' },
  totals: {
    totalIncome: '50000.00',
    totalExpense: '18250.50',
    netCashflow: '31749.50',
    savingsRatePercent: '63.50',
  },
  counts: {
    totalEligibleTransactions: 10,
    incomeTransactions: 2,
    expenseTransactions: 8,
    excludedUnconvertedCount: 1,
  },
  excludedByCurrency: [
    {
      currency: 'EUR',
      incomeCount: 0,
      expenseCount: 1,
      totalIncomeOriginal: '0.00',
      totalExpenseOriginal: '45.00',
    },
  ],
};

const SAMPLE_BY_CATEGORY = {
  currency: 'INR',
  type: 'EXPENSE',
  period: { startDate: '2026-04-01', endDate: '2026-04-30' },
  totalAmount: '18250.50',
  totalTransactionCount: 8,
  excludedUnconvertedCount: 1,
  excludedByCurrency: [
    { currency: 'EUR', transactionCount: 1, totalOriginalAmount: '45.00' },
  ],
  categories: [
    {
      categoryId: 'cat-1',
      name: 'Groceries',
      color: '#10B981',
      isArchived: false,
      totalAmount: '12000.00',
      transactionCount: 5,
      percentageOfTotal: '65.75',
    },
    {
      categoryId: null,
      name: 'Uncategorized',
      color: null,
      isArchived: false,
      totalAmount: '6250.50',
      transactionCount: 3,
      percentageOfTotal: '34.25',
    },
  ],
};

const SAMPLE_TREND = {
  currency: 'INR',
  period: { startDate: '2026-01-01', endDate: '2026-12-31' },
  totals: {
    totalIncome: '50000.00',
    totalExpense: '18250.50',
    netCashflow: '31749.50',
  },
  excludedUnconvertedCount: 1,
  excludedByCurrency: [
    {
      currency: 'EUR',
      incomeCount: 0,
      expenseCount: 1,
      totalIncomeOriginal: '0.00',
      totalExpenseOriginal: '45.00',
    },
  ],
  months: Array.from({ length: 12 }, (_, idx) => {
    const month = idx + 1;
    const mm = String(month).padStart(2, '0');
    return {
      year: 2026,
      month,
      label: `2026-${mm}`,
      totalIncome: month === 4 ? '50000.00' : '0.00',
      totalExpense: month === 4 ? '18250.50' : '0.00',
      netCashflow: month === 4 ? '31749.50' : '0.00',
      transactionCount: month === 4 ? 10 : 0,
      excludedUnconvertedCount: month === 4 ? 1 : 0,
    };
  }),
};

describe('Phase 4 Step 6.4 — ReportsPage Helpers, Rendering, Parallel Fetch & Concurrency', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('Computes local initial month/year, navigates with rollover & 2000–2100 boundaries, and builds exact leap-year calendar ranges and report params', async () => {
    const { ReportsPageMod } = await loadReportsPageModules();
    const {
      getInitialLocalPeriod,
      canNavigatePreviousMonth,
      canNavigateNextMonth,
      getPreviousMonthPeriod,
      getNextMonthPeriod,
      getMonthCalendarBounds,
      buildReportRequestParams,
      formatMonthYearHeading,
    } = ReportsPageMod;

    // 1. Browser-local calendar month/year (Jan 1 00:10 local must NOT shift to Dec of prior year)
    const earlyJan = new Date(2026, 0, 1, 0, 10, 0);
    assert.deepEqual(getInitialLocalPeriod(earlyJan), { month: 1, year: 2026 });

    // 2. Previous/next month rollover
    assert.deepEqual(getPreviousMonthPeriod(1, 2026), { month: 12, year: 2025 });
    assert.deepEqual(getNextMonthPeriod(12, 2026), { month: 1, year: 2027 });
    assert.deepEqual(getPreviousMonthPeriod(4, 2026), { month: 3, year: 2026 });
    assert.deepEqual(getNextMonthPeriod(4, 2026), { month: 5, year: 2026 });

    // 3. Supported year boundaries 2000–2100
    assert.equal(canNavigatePreviousMonth(1, 2000), false);
    assert.deepEqual(getPreviousMonthPeriod(1, 2000), { month: 1, year: 2000 });
    assert.equal(canNavigateNextMonth(12, 2100), false);
    assert.deepEqual(getNextMonthPeriod(12, 2100), { month: 12, year: 2100 });

    // 4. Explicit Gregorian calendar date bounds (including leap years)
    assert.deepEqual(getMonthCalendarBounds(2, 2024), {
      startDate: '2024-02-01',
      endDate: '2024-02-29',
    });
    assert.deepEqual(getMonthCalendarBounds(2, 2025), {
      startDate: '2025-02-01',
      endDate: '2025-02-28',
    });
    assert.deepEqual(getMonthCalendarBounds(4, 2026), {
      startDate: '2026-04-01',
      endDate: '2026-04-30',
    });
    assert.deepEqual(getMonthCalendarBounds(12, 2026), {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });

    // 5. Request param builder preserves currency & month/year across EXPENSE/INCOME switches
    assert.deepEqual(
      buildReportRequestParams({
        month: 4,
        year: 2026,
        currency: 'USD',
        categoryType: 'INCOME',
      }),
      {
        summaryParams: {
          startDate: '2026-04-01',
          endDate: '2026-04-30',
          currency: 'USD',
        },
        byCategoryParams: {
          startDate: '2026-04-01',
          endDate: '2026-04-30',
          currency: 'USD',
          type: 'INCOME',
        },
        monthlyTrendParams: {
          year: 2026,
          currency: 'USD',
        },
      }
    );

    assert.equal(formatMonthYearHeading(4, 2026), 'April 2026');
  });

  it('Renders ReportsPage shell with authenticated baseCurrency default, controls, initial loading, populated reports, empty, initial error, and refresh error states', async () => {
    const { ReportsPageMod, AuthContext } = await loadReportsPageModules();
    const ReportsPage = ReportsPageMod.default;
    const { ReportsContent } = ReportsPageMod;

    // 1. Initial shell uses authenticated user's baseCurrency (USD) & renders loading state
    const shellHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: AUTH_USD },
        React.createElement(ReportsPage)
      )
    );
    assert.ok(shellHtml.includes('>Reports &amp; Analytics</h1>'));
    assert.ok(shellHtml.includes('aria-label="Previous month"'));
    assert.ok(shellHtml.includes('aria-label="Next month"'));
    assert.ok(shellHtml.includes('<option value="USD" selected="">USD</option>'));
    assert.ok(shellHtml.includes('Loading reports...'));

    // 2. Populated reports body (summary, excluded notice, category breakdown with toggle, 12-month trend with month 4 highlighted)
    const loadedHtml = renderToStaticMarkup(
      React.createElement(ReportsContent, {
        summaryReport: SAMPLE_SUMMARY,
        categoryReport: SAMPLE_BY_CATEGORY,
        trendReport: SAMPLE_TREND,
        selectedMonth: 4,
        selectedCurrency: 'INR',
        categoryType: 'EXPENSE',
        hasLoadedOnce: true,
        isLoading: false,
        loadError: '',
        onCategoryTypeChange: () => {},
      })
    );
    assert.ok(loadedHtml.includes('50000.00 INR'));
    assert.ok(loadedHtml.includes('18250.50 INR'));
    assert.ok(loadedHtml.includes('31749.50 INR'));
    assert.ok(loadedHtml.includes('63.50%'));
    assert.ok(loadedHtml.includes('Groceries'));
    assert.ok(loadedHtml.includes('Uncategorized'));
    assert.ok(loadedHtml.includes('aria-label="Category breakdown type"'));
    assert.ok(loadedHtml.includes('data-month="4" data-selected="true"'));
    assert.ok(loadedHtml.includes('1 foreign-currency transaction was excluded'));

    // 3. Initial error + Retry
    const initErrHtml = renderToStaticMarkup(
      React.createElement(ReportsContent, {
        summaryReport: null,
        categoryReport: null,
        trendReport: null,
        selectedMonth: 4,
        selectedCurrency: 'INR',
        categoryType: 'EXPENSE',
        hasLoadedOnce: false,
        isLoading: false,
        loadError: 'Unable to load reports.',
      })
    );
    assert.ok(initErrHtml.includes('role="alert"'));
    assert.ok(initErrHtml.includes('Unable to load reports.'));
    assert.ok(initErrHtml.includes('>Retry</button>'));

    // 4. Refresh error preserves previously loaded reports below error banner
    const refreshErrHtml = renderToStaticMarkup(
      React.createElement(ReportsContent, {
        summaryReport: SAMPLE_SUMMARY,
        categoryReport: SAMPLE_BY_CATEGORY,
        trendReport: SAMPLE_TREND,
        selectedMonth: 4,
        selectedCurrency: 'INR',
        categoryType: 'EXPENSE',
        hasLoadedOnce: true,
        isLoading: false,
        loadError: 'Temporary network issue',
      })
    );
    assert.ok(refreshErrHtml.includes('Temporary network issue'));
    assert.ok(refreshErrHtml.includes('>Retry</button>'));
    assert.ok(refreshErrHtml.includes('50000.00 INR'));
    assert.ok(refreshErrHtml.includes('Groceries'));

    // 5. Empty period reports render empty states cleanly
    const emptyHtml = renderToStaticMarkup(
      React.createElement(ReportsContent, {
        summaryReport: {
          currency: 'INR',
          totals: {
            totalIncome: '0.00',
            totalExpense: '0.00',
            netCashflow: '0.00',
            savingsRatePercent: null,
          },
          counts: {
            totalEligibleTransactions: 0,
            incomeTransactions: 0,
            expenseTransactions: 0,
            excludedUnconvertedCount: 0,
          },
          excludedByCurrency: [],
        },
        categoryReport: {
          currency: 'INR',
          type: 'EXPENSE',
          totalAmount: '0.00',
          totalTransactionCount: 0,
          excludedUnconvertedCount: 0,
          excludedByCurrency: [],
          categories: [],
        },
        trendReport: {
          currency: 'INR',
          totals: {
            totalIncome: '0.00',
            totalExpense: '0.00',
            netCashflow: '0.00',
          },
          excludedUnconvertedCount: 0,
          excludedByCurrency: [],
          months: [],
        },
        selectedMonth: 4,
        selectedCurrency: 'INR',
        categoryType: 'EXPENSE',
        hasLoadedOnce: true,
        isLoading: false,
        loadError: '',
      })
    );
    assert.ok(emptyHtml.includes('No expense categories for this period'));
    assert.ok(emptyHtml.includes('No monthly trend data available'));
  });

  it('Fetches all three reports in parallel via reportService with explicit date bounds & year, preserves data on refresh error, and protects against stale/aborted/unmounted responses', async () => {
    const { ReportsPageMod } = await loadReportsPageModules();
    const { executeReportsFetch } = ReportsPageMod;

    // 1. Live service call verification (mocked fetch) — checks all 3 endpoints & query strings
    const requestedUrls = [];
    globalThis.fetch = async (url, init) => {
      const urlStr = String(url);
      requestedUrls.push({ url: urlStr, signal: init.signal });
      if (urlStr.includes('/reports/summary')) {
        return jsonResponse({ success: true, data: SAMPLE_SUMMARY });
      }
      if (urlStr.includes('/reports/by-category')) {
        return jsonResponse({ success: true, data: SAMPLE_BY_CATEGORY });
      }
      return jsonResponse({ success: true, data: SAMPLE_TREND });
    };

    const controller1 = new AbortController();
    const requestIdRef = { current: 0 };
    const isMountedRef = { current: true };
    const hasLoadedOnceRef = { current: false };
    let summaryState = null;
    let categoryState = null;
    let trendState = null;
    let loadError = '';
    const loadingStates = [];
    const refreshingStates = [];

    const firstRes = await executeReportsFetch({
      month: 4,
      year: 2026,
      currency: 'INR',
      categoryType: 'EXPENSE',
      controller: controller1,
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading: (v) => loadingStates.push(v),
      setIsRefreshing: (v) => refreshingStates.push(v),
      setLoadError: (v) => {
        loadError = v;
      },
      setSummaryReport: (v) => {
        summaryState = v;
      },
      setCategoryReport: (v) => {
        categoryState = v;
      },
      setTrendReport: (v) => {
        trendState = v;
      },
      setHasLoadedOnce: () => {},
    });

    assert.equal(firstRes.status, 'success');
    assert.equal(requestedUrls.length, 3);
    assert.ok(
      requestedUrls.every((r) => r.signal === controller1.signal),
      'All three parallel requests must share the AbortController signal'
    );
    const summaryUrl = new URL(
      requestedUrls.find((r) => r.url.includes('/reports/summary')).url
    );
    assert.equal(summaryUrl.searchParams.get('startDate'), '2026-04-01');
    assert.equal(summaryUrl.searchParams.get('endDate'), '2026-04-30');
    assert.equal(summaryUrl.searchParams.get('currency'), 'INR');

    const catUrl = new URL(
      requestedUrls.find((r) => r.url.includes('/reports/by-category')).url
    );
    assert.equal(catUrl.searchParams.get('startDate'), '2026-04-01');
    assert.equal(catUrl.searchParams.get('endDate'), '2026-04-30');
    assert.equal(catUrl.searchParams.get('type'), 'EXPENSE');

    const trendUrl = new URL(
      requestedUrls.find((r) => r.url.includes('/reports/monthly-trend')).url
    );
    assert.equal(trendUrl.searchParams.get('year'), '2026');
    assert.equal(trendUrl.searchParams.get('currency'), 'INR');
    assert.equal(trendUrl.searchParams.has('startDate'), false);

    assert.deepEqual(loadingStates, [true, false]);
    assert.equal(summaryState.totals.totalIncome, '50000.00');
    assert.equal(categoryState.categories.length, 2);
    assert.equal(trendState.months.length, 12);

    // 2. Refresh error preserves previously loaded summary/category/trend state
    const refreshErrRes = await executeReportsFetch({
      month: 5,
      year: 2026,
      currency: 'USD',
      categoryType: 'INCOME',
      controller: new AbortController(),
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading: () => {},
      setIsRefreshing: (v) => refreshingStates.push(v),
      setLoadError: (v) => {
        loadError = v;
      },
      setSummaryReport: (v) => {
        summaryState = v;
      },
      setCategoryReport: (v) => {
        categoryState = v;
      },
      setTrendReport: (v) => {
        trendState = v;
      },
      setHasLoadedOnce: () => {},
      getSummaryReportFn: () => Promise.reject(new Error('Network down')),
      getByCategoryReportFn: () => Promise.resolve(null),
      getMonthlyTrendReportFn: () => Promise.resolve(null),
    });
    assert.equal(refreshErrRes.status, 'error');
    assert.equal(loadError, 'Unable to load reports. Please try again.');
    assert.equal(summaryState.totals.totalIncome, '50000.00'); // preserved!
    assert.equal(categoryState.categories.length, 2); // preserved!
    assert.equal(trendState.months.length, 12); // preserved!

    // 3. Monotonic requestIdRef ignores out-of-order stale response
    let resolveStale;
    let resolveFresh;
    const stalePromise = executeReportsFetch({
      month: 3,
      year: 2026,
      currency: 'INR',
      categoryType: 'EXPENSE',
      controller: new AbortController(),
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading: () => {},
      setIsRefreshing: () => {},
      setLoadError: () => {},
      setSummaryReport: (v) => {
        summaryState = v;
      },
      setCategoryReport: () => {},
      setTrendReport: () => {},
      setHasLoadedOnce: () => {},
      getSummaryReportFn: () =>
        new Promise((r) => {
          resolveStale = () => r({ totals: { totalIncome: '111.00' } });
        }),
      getByCategoryReportFn: () => Promise.resolve(SAMPLE_BY_CATEGORY),
      getMonthlyTrendReportFn: () => Promise.resolve(SAMPLE_TREND),
    });

    const freshPromise = executeReportsFetch({
      month: 6,
      year: 2026,
      currency: 'INR',
      categoryType: 'EXPENSE',
      controller: new AbortController(),
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading: () => {},
      setIsRefreshing: () => {},
      setLoadError: () => {},
      setSummaryReport: (v) => {
        summaryState = v;
      },
      setCategoryReport: () => {},
      setTrendReport: () => {},
      setHasLoadedOnce: () => {},
      getSummaryReportFn: () =>
        new Promise((r) => {
          resolveFresh = () => r({ totals: { totalIncome: '9999.00' } });
        }),
      getByCategoryReportFn: () => Promise.resolve(SAMPLE_BY_CATEGORY),
      getMonthlyTrendReportFn: () => Promise.resolve(SAMPLE_TREND),
    });

    resolveFresh();
    const freshOut = await freshPromise;
    assert.equal(freshOut.status, 'success');
    assert.equal(summaryState.totals.totalIncome, '9999.00');

    resolveStale();
    const staleOut = await stalePromise;
    assert.equal(staleOut.status, 'stale');
    assert.equal(summaryState.totals.totalIncome, '9999.00');

    // 4. Aborted & unmounted guards prevent state updates (StrictMode / unmount safety)
    const abortCtrl = new AbortController();
    let postUnmountWrites = 0;
    const unmountMountedRef = { current: true };
    let resolveUnmount;
    const unmountPromise = executeReportsFetch({
      month: 7,
      year: 2026,
      currency: 'INR',
      categoryType: 'EXPENSE',
      controller: abortCtrl,
      requestIdRef,
      isMountedRef: unmountMountedRef,
      hasLoadedOnceRef,
      setIsLoading: () => {},
      setIsRefreshing: (v) => {
        if (v === false) postUnmountWrites += 1;
      },
      setLoadError: () => {},
      setSummaryReport: () => {
        postUnmountWrites += 1;
      },
      setCategoryReport: () => {
        postUnmountWrites += 1;
      },
      setTrendReport: () => {
        postUnmountWrites += 1;
      },
      setHasLoadedOnce: () => {
        postUnmountWrites += 1;
      },
      getSummaryReportFn: () =>
        new Promise((r) => {
          resolveUnmount = () => r(SAMPLE_SUMMARY);
        }),
      getByCategoryReportFn: () => Promise.resolve(SAMPLE_BY_CATEGORY),
      getMonthlyTrendReportFn: () => Promise.resolve(SAMPLE_TREND),
    });
    unmountMountedRef.current = false;
    abortCtrl.abort();
    resolveUnmount();
    const unmountOut = await unmountPromise;
    assert.equal(unmountOut.status, 'stale');
    assert.equal(postUnmountWrites, 0);
  });

  it('Enforces security invariants, reportService exclusivity, AbortController + requestId guards, and zero unsafe APIs', () => {
    const src = fs.readFileSync(
      path.join(frontendDir, 'src/pages/ReportsPage.jsx'),
      'utf8'
    );

    assert.equal(/\bfetch\s*\(/.test(src), false);
    assert.equal(src.includes('localStorage'), false);
    assert.equal(src.includes('sessionStorage'), false);
    assert.equal(src.includes('dangerouslySetInnerHTML'), false);
    assert.equal(src.includes('innerHTML'), false);
    assert.equal(src.includes('recharts'), false);
    const nonCommentSrc = src
      .split('\n')
      .filter((line) => {
        const t = line.trim();
        return !t.startsWith('//') && !t.startsWith('*');
      })
      .join('\n');
    assert.equal(nonCommentSrc.includes('toISOString'), false);
    assert.equal(nonCommentSrc.includes('userId'), false);

    assert.ok(src.includes("from '../services/reportService.js'"));
    assert.ok(src.includes('new AbortController()'));
    assert.ok(src.includes('requestIdRef'));
    assert.ok(src.includes('isMountedRef'));
    assert.ok(src.includes('<ReportSummaryCards'));
    assert.ok(src.includes('<CategoryBreakdownPanel'));
    assert.ok(src.includes('<MonthlyTrendPanel'));
  });
});
