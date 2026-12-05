import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const frontendDir = path.resolve('src/frontend');
const backendDir = path.resolve('src/backend');
const frontendReq = createRequire(
  pathToFileURL(path.join(frontendDir, 'package.json'))
);
const backendReq = createRequire(
  pathToFileURL(path.join(backendDir, 'package.json'))
);

backendReq('dotenv').config({ path: path.join(backendDir, '.env') });
const esbuild = frontendReq('esbuild');
const React = frontendReq('react');
const { renderToStaticMarkup } = frontendReq('react-dom/server');
const createApp = backendReq('./src/app');
const { getPrismaClient, disconnectDatabase } = backendReq('./src/config/db');

async function loadFrontendBundle() {
  const entryCode = `
    export * as AuthSvc from './src/services/authService.js';
    export * as CategorySvc from './src/services/categoryService.js';
    export * as TxSvc from './src/services/transactionService.js';
    export * as ReportSvc from './src/services/reportService.js';
    export { clearCsrfToken } from './src/services/apiClient.js';
    export * as ReportsPage from './src/pages/ReportsPage.jsx';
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
        name: 'resolve-react',
        setup(build) {
          build.onResolve({ filter: /^react(\/.*)?$/ }, (args) => ({
            path: pathToFileURL(frontendReq.resolve(args.path)).href,
            external: true,
          }));
        },
      },
    ],
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`
  );
}

describe('Phase 4 Step 6.4 — Reports & Analytics Frontend-to-Backend Integration', () => {
  const realFetch = globalThis.fetch;
  const cookieJar = new Map();
  let server;
  let baseUrl;
  let userId = null;
  let bundle;

  function captureCookies(res) {
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [];
    for (const raw of setCookies) {
      const [pair, ...attrs] = raw.split(';').map((s) => s.trim());
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const lower = attrs.map((a) => a.toLowerCase());
      if (value === '' || lower.some((a) => a === 'max-age=0')) {
        cookieJar.delete(name);
      } else {
        cookieJar.set(name, value);
      }
    }
  }

  before(async () => {
    bundle = await loadFrontendBundle();
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    globalThis.fetch = async (url, init = {}) => {
      const targetUrl = String(url).replace('http://localhost:5000', baseUrl);
      const headers = new Headers(init.headers || {});
      headers.set('Origin', 'http://localhost:5173');
      const cookieHeader = Array.from(cookieJar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
      if (cookieHeader) {
        headers.set('Cookie', cookieHeader);
      }
      const res = await realFetch(targetUrl, { ...init, headers });
      captureCookies(res);
      return res;
    };

    bundle.clearCsrfToken();

    const email = `int.reports.ui.${crypto.randomBytes(4).toString('hex')}@example.test`;
    const user = await bundle.AuthSvc.registerUser({
      name: 'Reports UI Integration Tester',
      email,
      password: 'SyntheticPass123!',
      baseCurrency: 'INR',
    });
    userId = user.id;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    if (userId) {
      const prisma = getPrismaClient();
      await prisma.transaction.deleteMany({
        where: { userId, parentTransactionId: { not: null } },
      });
      await prisma.transaction.deleteMany({ where: { userId } });
      await prisma.category.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('Verifies summary, expense & income category breakdowns, archived & uncategorized rows, monthly trends, refunds/adjustments, currency exclusions, and rendered UI reconciliation', async () => {
    const { CategorySvc, TxSvc, ReportSvc, ReportsPage } = bundle;

    // 1. Seed synthetic categories (active expense, soon-to-be-archived expense, active income)
    const groceriesCat = await CategorySvc.createCategory({
      name: 'Groceries',
      type: 'EXPENSE',
      color: '#10B981',
    });
    const oldTravelCat = await CategorySvc.createCategory({
      name: 'Old Travel',
      type: 'EXPENSE',
      color: '#3B82F6',
    });
    const salaryCat = await CategorySvc.createCategory({
      name: 'Salary',
      type: 'INCOME',
      color: '#10B981',
    });

    // 2. Seed April 2026 transactions: income, expense, refund, archived-category expense, uncategorized + signed adjustment, unconverted EUR
    await TxSvc.createTransaction({
      type: 'INCOME',
      kind: 'STANDARD',
      originalAmount: '50000.00',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      transactionDate: '2026-04-01',
      description: 'April Salary',
      categoryId: salaryCat.id,
    });

    const groceriesTx = await TxSvc.createTransaction({
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '8000.00',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      transactionDate: '2026-04-05',
      description: 'Supermarket groceries',
      categoryId: groceriesCat.id,
    });

    await TxSvc.createTransaction({
      type: 'EXPENSE',
      kind: 'REFUND',
      originalAmount: '-500.50',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      transactionDate: '2026-04-06',
      description: 'Groceries item refund',
      categoryId: groceriesCat.id,
      parentTransactionId: groceriesTx.id,
    });

    await TxSvc.createTransaction({
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '3000.00',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      transactionDate: '2026-04-08',
      description: 'Train ticket',
      categoryId: oldTravelCat.id,
    });

    // Archive Old Travel now that it is referenced
    const delCatRes = await CategorySvc.deleteCategory(oldTravelCat.id);
    assert.equal(delCatRes.action, 'archived');

    await TxSvc.createTransaction({
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '1200.25',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      transactionDate: '2026-04-10',
      description: 'Misc uncategorized purchase',
    });

    await TxSvc.createTransaction({
      type: 'EXPENSE',
      kind: 'ADJUSTMENT',
      originalAmount: '-200.25',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      transactionDate: '2026-04-12',
      description: 'Cashback adjustment',
    });

    await TxSvc.createTransaction({
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '45.00',
      originalCurrency: 'EUR',
      baseCurrency: 'INR',
      transactionDate: '2026-04-15',
      description: 'Unconverted Euro snack',
    });

    // Seed May 2026 expense (zero income -> negative monthly net cashflow)
    await TxSvc.createTransaction({
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '2500.00',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      transactionDate: '2026-05-03',
      description: 'May groceries',
      categoryId: groceriesCat.id,
    });

    // 3. Execute parallel frontend fetch via ReportsPage.executeReportsFetch for April 2026 INR (EXPENSE)
    let summaryReport = null;
    let categoryReport = null;
    let trendReport = null;

    const aprilRes = await ReportsPage.executeReportsFetch({
      month: 4,
      year: 2026,
      currency: 'INR',
      categoryType: 'EXPENSE',
      controller: new AbortController(),
      requestIdRef: { current: 0 },
      isMountedRef: { current: true },
      hasLoadedOnceRef: { current: false },
      setIsLoading: () => {},
      setIsRefreshing: () => {},
      setLoadError: () => {},
      setSummaryReport: (v) => {
        summaryReport = v;
      },
      setCategoryReport: (v) => {
        categoryReport = v;
      },
      setTrendReport: (v) => {
        trendReport = v;
      },
      setHasLoadedOnce: () => {},
    });

    assert.equal(aprilRes.status, 'success');

    // Verify exact backend reconciliation on Summary
    assert.equal(summaryReport.currency, 'INR');
    assert.equal(summaryReport.totals.totalIncome, '50000.00');
    assert.equal(summaryReport.totals.totalExpense, '11499.50');
    assert.equal(summaryReport.totals.netCashflow, '38500.50');
    assert.equal(summaryReport.totals.savingsRatePercent, '77.00');
    assert.equal(summaryReport.counts.excludedUnconvertedCount, 1);
    assert.deepEqual(summaryReport.excludedByCurrency, [
      {
        currency: 'EUR',
        incomeCount: 0,
        expenseCount: 1,
        totalIncomeOriginal: '0.00',
        totalExpenseOriginal: '45.00',
      },
    ]);

    // Verify Expense By-Category (active Groceries, archived Old Travel, Uncategorized)
    assert.equal(categoryReport.totalAmount, '11499.50');
    assert.equal(categoryReport.excludedUnconvertedCount, 1);
    assert.equal(categoryReport.categories.length, 3);
    assert.equal(categoryReport.categories[0].name, 'Groceries');
    assert.equal(categoryReport.categories[0].totalAmount, '7499.50');
    assert.equal(categoryReport.categories[1].name, 'Old Travel');
    assert.equal(categoryReport.categories[1].isArchived, true);
    assert.equal(categoryReport.categories[1].totalAmount, '3000.00');
    assert.equal(categoryReport.categories[2].categoryId, null);
    assert.equal(categoryReport.categories[2].name, 'Uncategorized');
    assert.equal(categoryReport.categories[2].totalAmount, '1000.00');

    // Verify 2026 Monthly Trend (12 months, April positive, May negative, exact annual totals)
    assert.equal(trendReport.months.length, 12);
    assert.equal(trendReport.totals.totalIncome, '50000.00');
    assert.equal(trendReport.totals.totalExpense, '13999.50');
    assert.equal(trendReport.totals.netCashflow, '36000.50');
    assert.equal(trendReport.months[3].netCashflow, '38500.50'); // April
    assert.equal(trendReport.months[4].netCashflow, '-2500.00'); // May

    // 4. Verify Income By-Category breakdown
    const incomeCategoryReport = await ReportSvc.getByCategoryReport({
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      currency: 'INR',
      type: 'INCOME',
    });
    assert.equal(incomeCategoryReport.type, 'INCOME');
    assert.equal(incomeCategoryReport.totalAmount, '50000.00');
    assert.equal(incomeCategoryReport.categories.length, 1);
    assert.equal(incomeCategoryReport.categories[0].name, 'Salary');
    assert.equal(incomeCategoryReport.categories[0].percentageOfTotal, '100.00');

    // 5. Verify EUR currency view (shows 45.00 EUR expense, null savingsRate, excludes INR items)
    const eurSummary = await ReportSvc.getSummaryReport({
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      currency: 'EUR',
    });
    assert.equal(eurSummary.totals.totalIncome, '0.00');
    assert.equal(eurSummary.totals.totalExpense, '45.00');
    assert.equal(eurSummary.totals.netCashflow, '-45.00');
    assert.equal(eurSummary.totals.savingsRatePercent, null);
    assert.equal(eurSummary.counts.excludedUnconvertedCount, 6);

    // 6. Render actual backend responses through ReportsPage.ReportsContent
    const renderedHtml = renderToStaticMarkup(
      React.createElement(ReportsPage.ReportsContent, {
        summaryReport,
        categoryReport,
        trendReport,
        selectedMonth: 4,
        selectedCurrency: 'INR',
        categoryType: 'EXPENSE',
        hasLoadedOnce: true,
        isLoading: false,
        loadError: '',
        onCategoryTypeChange: () => {},
      })
    );
    assert.ok(renderedHtml.includes('50000.00 INR'));
    assert.ok(renderedHtml.includes('11499.50 INR'));
    assert.ok(renderedHtml.includes('38500.50 INR'));
    assert.ok(renderedHtml.includes('77.00%'));
    assert.ok(renderedHtml.includes('Groceries'));
    assert.ok(renderedHtml.includes('Old Travel'));
    assert.ok(renderedHtml.includes('Archived'));
    assert.ok(renderedHtml.includes('Uncategorized'));
    assert.ok(renderedHtml.includes('-2500.00 INR'));
    assert.ok(renderedHtml.includes('45.00 EUR'));
    assert.ok(renderedHtml.includes('data-month="4" data-selected="true"'));
  });
});
