import { describe, it } from 'node:test';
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

async function loadReportChartsModule() {
  const result = await esbuild.build({
    entryPoints: [path.join(frontendDir, 'src/components/ReportCharts.jsx')],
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

function buildTwelveMonthsSample() {
  return Array.from({ length: 12 }, (_, idx) => {
    const month = idx + 1;
    const mm = String(month).padStart(2, '0');
    if (month === 4) {
      return {
        year: 2026,
        month,
        label: `2026-${mm}`,
        totalIncome: '999999999999.99',
        totalExpense: '15000.25',
        netCashflow: '999999984999.74',
        transactionCount: 12,
        excludedUnconvertedCount: 1,
      };
    }
    if (month === 5) {
      return {
        year: 2026,
        month,
        label: `2026-${mm}`,
        totalIncome: '1000.00',
        totalExpense: '3500.50',
        netCashflow: '-2500.50',
        transactionCount: 4,
        excludedUnconvertedCount: 0,
      };
    }
    if (month === 6) {
      // Refunds exceeded expenses in month 6 -> negative monthly expense
      return {
        year: 2026,
        month,
        label: `2026-${mm}`,
        totalIncome: '0.00',
        totalExpense: '-250.00',
        netCashflow: '250.00',
        transactionCount: 1,
        excludedUnconvertedCount: 0,
      };
    }
    return {
      year: 2026,
      month,
      label: `2026-${mm}`,
      totalIncome: '0.00',
      totalExpense: '0.00',
      netCashflow: '0.00',
      transactionCount: 0,
      excludedUnconvertedCount: 0,
    };
  });
}

describe('Phase 4 Step 6.3 — Reusable ReportCharts Components & Helpers', () => {
  it('Renders ReportSummaryCards with exact values, counts, null savings rate fallback, negative net cashflow styling, and missing-data safety', async () => {
    const { ReportSummaryCards } = await loadReportChartsModule();

    // 1. Positive summary with savings rate
    const positiveHtml = renderToStaticMarkup(
      React.createElement(ReportSummaryCards, {
        summary: {
          currency: 'INR',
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
            excludedUnconvertedCount: 0,
          },
        },
      })
    );
    assert.ok(positiveHtml.includes('Total Income'));
    assert.ok(positiveHtml.includes('50000.00 INR'));
    assert.ok(positiveHtml.includes('2 income transactions'));
    assert.ok(positiveHtml.includes('Total Expenses'));
    assert.ok(positiveHtml.includes('18250.50 INR'));
    assert.ok(positiveHtml.includes('13 expense transactions'));
    assert.ok(positiveHtml.includes('Net Cashflow'));
    assert.ok(positiveHtml.includes('31749.50 INR'));
    assert.ok(positiveHtml.includes('15 eligible transactions'));
    assert.ok(positiveHtml.includes('Savings Rate'));
    assert.ok(positiveHtml.includes('63.50%'));

    // 2. Negative net cashflow + null savingsRatePercent
    const negativeHtml = renderToStaticMarkup(
      React.createElement(ReportSummaryCards, {
        summary: {
          currency: 'USD',
          totals: {
            totalIncome: '0.00',
            totalExpense: '450.25',
            netCashflow: '-450.25',
            savingsRatePercent: null,
          },
          counts: {
            totalEligibleTransactions: 1,
            incomeTransactions: 0,
            expenseTransactions: 1,
            excludedUnconvertedCount: 0,
          },
        },
      })
    );
    assert.ok(negativeHtml.includes('-450.25 USD'));
    assert.ok(negativeHtml.includes('text-red-700'));
    assert.ok(negativeHtml.includes('border-red-200'));
    assert.ok(negativeHtml.includes('>—</p>'));
    assert.ok(negativeHtml.includes('Unavailable when income is zero or negative'));
    assert.ok(negativeHtml.includes('1 expense transaction'));

    // 3. Missing / null summary renders safely with fallbacks
    const missingHtml = renderToStaticMarkup(
      React.createElement(ReportSummaryCards, { summary: null })
    );
    assert.ok(missingHtml.includes('Total Income'));
    assert.ok(missingHtml.includes('>—</p>'));
  });

  it('Renders ExcludedCurrencyNotice for summary, category, and monthly-trend response shapes and hides when zero', async () => {
    const { ExcludedCurrencyNotice } = await loadReportChartsModule();

    // 1. Hidden when excludedCount === 0 and empty array
    assert.equal(
      renderToStaticMarkup(
        React.createElement(ExcludedCurrencyNotice, {
          excludedCount: 0,
          excludedByCurrency: [],
          targetCurrency: 'INR',
          variant: 'summary',
        })
      ),
      ''
    );

    // 2. Summary shape ({ incomeCount, expenseCount, totalIncomeOriginal, totalExpenseOriginal })
    const summaryNoticeHtml = renderToStaticMarkup(
      React.createElement(ExcludedCurrencyNotice, {
        excludedCount: 3,
        excludedByCurrency: [
          {
            currency: 'EUR',
            incomeCount: 1,
            expenseCount: 2,
            totalIncomeOriginal: '200.00',
            totalExpenseOriginal: '90.50',
          },
        ],
        targetCurrency: 'INR',
        variant: 'summary',
      })
    );
    assert.ok(summaryNoticeHtml.includes('role="note"'));
    assert.ok(summaryNoticeHtml.includes('3 foreign-currency transactions were excluded'));
    assert.ok(summaryNoticeHtml.includes('no usable exchange-rate conversion into INR'));
    assert.ok(summaryNoticeHtml.includes('EUR:'));
    assert.ok(summaryNoticeHtml.includes('1 income (200.00 EUR)'));
    assert.ok(summaryNoticeHtml.includes('2 expenses (90.50 EUR)'));

    // 3. By-category shape ({ currency, transactionCount, totalOriginalAmount })
    const categoryNoticeHtml = renderToStaticMarkup(
      React.createElement(ExcludedCurrencyNotice, {
        excludedCount: 1,
        excludedByCurrency: [
          {
            currency: 'USD',
            transactionCount: 1,
            totalOriginalAmount: '45.00',
          },
        ],
        targetCurrency: 'INR',
        variant: 'category',
      })
    );
    assert.ok(categoryNoticeHtml.includes('1 foreign-currency transaction was excluded'));
    assert.ok(categoryNoticeHtml.includes('USD:'));
    assert.ok(categoryNoticeHtml.includes('1 transaction (45.00 USD)'));

    // 4. Monthly-trend shape ({ incomeCount, expenseCount, totalIncomeOriginal, totalExpenseOriginal })
    const trendNoticeHtml = renderToStaticMarkup(
      React.createElement(ExcludedCurrencyNotice, {
        excludedCount: 2,
        excludedByCurrency: [
          {
            currency: 'GBP',
            incomeCount: 0,
            expenseCount: 2,
            totalIncomeOriginal: '0.00',
            totalExpenseOriginal: '120.00',
          },
        ],
        targetCurrency: 'INR',
        variant: 'trend',
      })
    );
    assert.ok(trendNoticeHtml.includes('2 foreign-currency transactions were excluded'));
    assert.ok(trendNoticeHtml.includes('GBP:'));
    assert.ok(trendNoticeHtml.includes('2 expenses (120.00 GBP)'));
  });

  it('Renders CategoryBreakdownPanel with safe colors, archived badge, Uncategorized bucket, null percentages, clamped bar widths, and empty state', async () => {
    const {
      CategoryBreakdownPanel,
      getSafeCategoryColor,
      clampBarWidthPercent,
      formatReportPercent,
    } = await loadReportChartsModule();

    // Helper checks: color validation & visual width clamping without modifying displayed percent
    assert.equal(getSafeCategoryColor('#10B981'), '#10B981');
    assert.equal(getSafeCategoryColor('javascript:alert(1)'), null);
    assert.equal(getSafeCategoryColor('red; background:url(x)'), null);

    assert.equal(clampBarWidthPercent('145.50'), 100);
    assert.equal(formatReportPercent('145.50'), '145.50%');
    assert.equal(clampBarWidthPercent('-12.00'), 0);
    assert.equal(formatReportPercent('-12.00'), '-12.00%');
    assert.equal(clampBarWidthPercent(null), 0);
    assert.equal(formatReportPercent(null), '—');

    // 1. Populated category breakdown with active, archived, uncategorized, >100% and null %
    const html = renderToStaticMarkup(
      React.createElement(CategoryBreakdownPanel, {
        type: 'EXPENSE',
        report: {
          currency: 'INR',
          type: 'EXPENSE',
          totalAmount: '9500.00',
          totalTransactionCount: 6,
          excludedUnconvertedCount: 1,
          excludedByCurrency: [
            { currency: 'EUR', transactionCount: 1, totalOriginalAmount: '25.00' },
          ],
          categories: [
            {
              categoryId: 'cat-1',
              name: 'Groceries',
              color: '#10B981',
              isArchived: false,
              totalAmount: '10000.00',
              transactionCount: 4,
              percentageOfTotal: '105.26',
            },
            {
              categoryId: 'cat-2',
              name: 'Old Travel',
              color: 'bad-color',
              isArchived: true,
              totalAmount: '-500.00',
              transactionCount: 1,
              percentageOfTotal: null,
            },
            {
              categoryId: null,
              name: 'Uncategorized',
              color: null,
              isArchived: false,
              totalAmount: '0.00',
              transactionCount: 1,
              percentageOfTotal: null,
            },
          ],
        },
      })
    );

    assert.ok(html.includes('Expense Breakdown by Category'));
    assert.ok(html.includes('9500.00 INR'));
    assert.ok(html.includes('6 transactions'));
    assert.ok(html.includes('Groceries'));
    assert.ok(html.includes('#10B981'));
    assert.ok(html.includes('10000.00 INR'));
    assert.ok(html.includes('105.26%')); // unmodified backend percentage
    assert.ok(html.includes('width:100%')); // clamped visual bar width
    assert.ok(html.includes('Old Travel'));
    assert.ok(html.includes('Archived'));
    assert.ok(html.includes('-500.00 INR'));
    assert.equal(html.includes('bad-color'), false); // invalid color stripped
    assert.ok(html.includes('Uncategorized'));
    assert.ok(html.includes('>—</span>')); // null percentage displayed as —
    assert.ok(html.includes('width:0%')); // null/negative bar clamped to 0
    assert.ok(html.includes('1 foreign-currency transaction was excluded'));

    // 2. Empty category breakdown state
    const emptyHtml = renderToStaticMarkup(
      React.createElement(CategoryBreakdownPanel, {
        type: 'INCOME',
        report: {
          currency: 'USD',
          type: 'INCOME',
          totalAmount: '0.00',
          totalTransactionCount: 0,
          excludedUnconvertedCount: 0,
          excludedByCurrency: [],
          categories: [],
        },
      })
    );
    assert.ok(emptyHtml.includes('Income Breakdown by Category'));
    assert.ok(emptyHtml.includes('No income categories for this period'));
  });

  it('Renders MonthlyTrendPanel with 12 months, accessible SVG semantics, selected-month highlighting, exact table strings, negative handling, and empty state', async () => {
    const {
      MonthlyTrendPanel,
      computeTrendChartBars,
      parsePositiveVisualMetric,
    } = await loadReportChartsModule();

    // Negative visual metric clamps to 0 (never turned into positive bar)
    assert.equal(parsePositiveVisualMetric('-250.00'), 0);
    assert.equal(parsePositiveVisualMetric('0.00'), 0);
    assert.equal(parsePositiveVisualMetric('abc'), 0);

    const twelveMonths = buildTwelveMonthsSample();
    const { bars } = computeTrendChartBars(twelveMonths);
    assert.equal(bars.length, 12);
    // Month 6 had negative expense (-250.00) -> visual expense height is strictly 0, flagged hasNegativeValue
    assert.equal(bars[5].expenseHeightPercent, 0);
    assert.equal(bars[5].hasNegativeValue, true);

    const html = renderToStaticMarkup(
      React.createElement(MonthlyTrendPanel, {
        selectedMonth: 4,
        report: {
          currency: 'INR',
          period: { startDate: '2026-01-01', endDate: '2026-12-31' },
          totals: {
            totalIncome: '1000000000999.99',
            totalExpense: '18250.75',
            netCashflow: '999999982749.24',
          },
          excludedUnconvertedCount: 1,
          excludedByCurrency: [
            {
              currency: 'EUR',
              incomeCount: 0,
              expenseCount: 1,
              totalIncomeOriginal: '0.00',
              totalExpenseOriginal: '50.00',
            },
          ],
          months: twelveMonths,
        },
      })
    );

    // SVG accessibility semantics
    assert.ok(html.includes('<svg role="img"'));
    assert.ok(
      html.includes(
        'aria-label="Monthly income and expense trend for 2026 in INR"'
      )
    );
    assert.ok(
      html.includes(
        '<title>Monthly income and expense trend for 2026 in INR</title>'
      )
    );

    // All 12 months present in chart and table
    for (const label of [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ]) {
      assert.ok(html.includes(label), `Expected month "${label}" in trend output`);
    }

    // Selected month highlighted in both SVG and table
    assert.ok(html.includes('data-month="4" data-selected="true"'));
    assert.ok(html.includes('Selected'));

    // Exact backend strings preserved in annual totals & table (zero float precision loss)
    assert.ok(html.includes('1000000000999.99 INR'));
    assert.ok(html.includes('999999999999.99 INR'));
    assert.ok(html.includes('999999984999.74 INR'));
    // Negative net cashflow & negative monthly expense preserved as negative in table
    assert.ok(html.includes('-2500.50 INR'));
    assert.ok(html.includes('-250.00 INR'));
    assert.ok(html.includes('text-red-700'));
    assert.ok(html.includes('Negative monthly net totals'));
    assert.ok(html.includes('1 foreign-currency transaction was excluded'));

    // Empty monthly trend state
    const emptyHtml = renderToStaticMarkup(
      React.createElement(MonthlyTrendPanel, {
        selectedMonth: null,
        report: {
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
      })
    );
    assert.ok(emptyHtml.includes('No monthly trend data available'));

    // Static security & dependency-free verification
    const src = fs.readFileSync(
      path.join(frontendDir, 'src/components/ReportCharts.jsx'),
      'utf8'
    );
    assert.equal(/\bfetch\s*\(/.test(src), false);
    assert.equal(src.includes('localStorage'), false);
    assert.equal(src.includes('sessionStorage'), false);
    assert.equal(src.includes('dangerouslySetInnerHTML'), false);
    assert.equal(src.includes('recharts'), false);
  });
});
