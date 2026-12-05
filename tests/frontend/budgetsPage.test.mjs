import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { listBudgets } from '../../src/frontend/src/services/budgetService.js';

const frontendDir = path.resolve('src/frontend');
const frontendRequire = createRequire(
  pathToFileURL(path.join(frontendDir, 'package.json'))
);
const esbuild = frontendRequire('esbuild');
const React = frontendRequire('react');
const { renderToStaticMarkup } = frontendRequire('react-dom/server');

async function loadBudgetsPageModules() {
  const entryCode = `
    export * as BudgetsPageMod from './src/pages/BudgetsPage.jsx';
    export { AuthContext } from './src/context/AuthContext.jsx';
    export { clearCsrfToken } from './src/services/apiClient.js';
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

const AUTH_VALUE = {
  user: {
    id: 'user-1',
    name: 'Anushka',
    email: 'anushka@example.test',
    baseCurrency: 'INR',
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

const SAMPLE_OVERALL_BUDGET = {
  id: 'b-overall-1',
  categoryId: null,
  scope: 'overall',
  month: 4,
  year: 2026,
  limitAmount: '50000.00',
  currency: 'INR',
  alertThresholdPercent: 80,
  category: null,
  summary: {
    limitAmount: '50000.00',
    spentAmount: '42000.00',
    remainingAmount: '8000.00',
    percentageUsed: '84.00',
    alertThresholdPercent: 80,
    isAlertThresholdReached: true,
    isExceeded: false,
    eligibleTransactionCount: 12,
    excludedUnconvertedCount: 2,
  },
};

const SAMPLE_CATEGORY_BUDGET_EXCEEDED = {
  id: 'b-cat-1',
  categoryId: '11111111-1111-4111-8111-111111111111',
  scope: 'category',
  month: 4,
  year: 2026,
  limitAmount: '5000.00',
  currency: 'INR',
  alertThresholdPercent: 80,
  category: {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Groceries',
    type: 'EXPENSE',
    color: '#10B981',
    icon: 'cart',
    isArchived: false,
  },
  summary: {
    limitAmount: '5000.00',
    spentAmount: '6250.50',
    remainingAmount: '-1250.50',
    percentageUsed: '125.01',
    alertThresholdPercent: 80,
    isAlertThresholdReached: true,
    isExceeded: true,
    eligibleTransactionCount: 7,
    excludedUnconvertedCount: 0,
  },
};

const SAMPLE_ARCHIVED_CATEGORY_BUDGET = {
  id: 'b-cat-arch',
  categoryId: '22222222-2222-4222-8222-222222222222',
  scope: 'category',
  month: 4,
  year: 2026,
  limitAmount: '2000.00',
  currency: 'USD',
  alertThresholdPercent: 80,
  category: {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Old Travel',
    type: 'EXPENSE',
    color: null,
    icon: null,
    isArchived: true,
  },
  summary: {
    limitAmount: '2000.00',
    spentAmount: '-200.00',
    remainingAmount: '2200.00',
    percentageUsed: '-10.00',
    alertThresholdPercent: 80,
    isAlertThresholdReached: false,
    isExceeded: false,
    eligibleTransactionCount: 1,
    excludedUnconvertedCount: 1,
  },
};

describe('Phase 4 Step 4.4 — BudgetsPage Helpers, Rendering, Mutations & Concurrency', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('Selects initial local month/year, navigates previous/next with year rollover, enforces 2000–2100 boundaries, and builds scope filters', async () => {
    const { BudgetsPageMod } = await loadBudgetsPageModules();
    const {
      getInitialLocalPeriod,
      canNavigatePreviousMonth,
      canNavigateNextMonth,
      getPreviousMonthPeriod,
      getNextMonthPeriod,
      formatMonthYearHeading,
      buildBudgetListFilters,
    } = BudgetsPageMod;

    // Initial local calendar period (Jan 1 00:15 local would be Dec 31 UTC for positive offsets)
    const localEarlyMorning = new Date(2026, 0, 1, 0, 15, 0);
    assert.deepEqual(getInitialLocalPeriod(localEarlyMorning), {
      month: 1,
      year: 2026,
    });

    // Previous / next month navigation including year rollovers
    assert.deepEqual(getPreviousMonthPeriod(4, 2026), { month: 3, year: 2026 });
    assert.deepEqual(getPreviousMonthPeriod(1, 2026), { month: 12, year: 2025 });
    assert.deepEqual(getNextMonthPeriod(4, 2026), { month: 5, year: 2026 });
    assert.deepEqual(getNextMonthPeriod(12, 2026), { month: 1, year: 2027 });

    // Supported year boundaries 2000–2100
    assert.equal(canNavigatePreviousMonth(1, 2000), false);
    assert.equal(canNavigatePreviousMonth(2, 2000), true);
    assert.deepEqual(getPreviousMonthPeriod(1, 2000), { month: 1, year: 2000 });

    assert.equal(canNavigateNextMonth(12, 2100), false);
    assert.equal(canNavigateNextMonth(11, 2100), true);
    assert.deepEqual(getNextMonthPeriod(12, 2100), { month: 12, year: 2100 });

    // Month/year heading
    assert.equal(formatMonthYearHeading(4, 2026), 'April 2026');
    assert.equal(formatMonthYearHeading(12, 2025), 'December 2025');

    // Scope filtering
    assert.deepEqual(
      buildBudgetListFilters({ month: 4, year: 2026, scopeFilter: 'all' }),
      { month: 4, year: 2026 }
    );
    assert.deepEqual(
      buildBudgetListFilters({ month: 4, year: 2026, scopeFilter: 'overall' }),
      { month: 4, year: 2026, scope: 'overall' }
    );
    assert.deepEqual(
      buildBudgetListFilters({ month: 4, year: 2026, scopeFilter: 'category' }),
      { month: 4, year: 2026, scope: 'category' }
    );
  });

  it('Enforces status priority (Exceeded > Alert > On track), clamps progress bar width 0–100 without altering displayed percentage, and formats exact money strings', async () => {
    const { BudgetsPageMod } = await loadBudgetsPageModules();
    const {
      getBudgetStatus,
      getClampedProgressWidthPercent,
      formatDisplayedPercentage,
      formatMoneyString,
      getSafeCategoryColor,
    } = BudgetsPageMod;

    // Status priority: 1. Exceeded, 2. Alert threshold reached, 3. On track
    assert.equal(
      getBudgetStatus({ isExceeded: true, isAlertThresholdReached: true }).label,
      'Exceeded'
    );
    assert.equal(
      getBudgetStatus({ isExceeded: true, isAlertThresholdReached: false }).label,
      'Exceeded'
    );
    assert.equal(
      getBudgetStatus({ isExceeded: false, isAlertThresholdReached: true }).label,
      'Alert threshold reached'
    );
    assert.equal(
      getBudgetStatus({ isExceeded: false, isAlertThresholdReached: false }).label,
      'On track'
    );
    assert.equal(getBudgetStatus(null).label, 'On track');

    // Progress width clamping (0–100) NEVER modifies displayed backend percentage
    assert.equal(getClampedProgressWidthPercent('125.01'), 100);
    assert.equal(formatDisplayedPercentage('125.01'), '125.01%');

    assert.equal(getClampedProgressWidthPercent('-10.00'), 0);
    assert.equal(formatDisplayedPercentage('-10.00'), '-10.00%');

    assert.equal(getClampedProgressWidthPercent('62.50'), 62.5);
    assert.equal(formatDisplayedPercentage('62.50'), '62.50%');

    assert.equal(getClampedProgressWidthPercent(null), 0);
    assert.equal(formatDisplayedPercentage(null), '—');

    // Exact decimal string formatting (zero JS float rounding on 12-digit values)
    assert.equal(
      formatMoneyString('999999999999.99', 'INR'),
      '999999999999.99 INR'
    );
    assert.equal(formatMoneyString('-1250.50', 'INR'), '-1250.50 INR');
    assert.equal(formatMoneyString(null, 'INR'), '—');

    // Safe hex color validation
    assert.equal(getSafeCategoryColor('#10B981'), '#10B981');
    assert.equal(getSafeCategoryColor('javascript:alert(1)'), null);
  });

  it('Renders BudgetsPage shell, overall & category cards, backend summary metrics, clamped bars with unmodified percentages, excluded-unconverted notices, and nullable fallbacks', async () => {
    const { BudgetsPageMod, AuthContext } = await loadBudgetsPageModules();
    const BudgetsPage = BudgetsPageMod.default;
    const { BudgetsContent, BudgetCard } = BudgetsPageMod;

    // 1. Page initial shell: heading, month nav, scope filters, Create CTA, initial loading spinner
    const pageHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: AUTH_VALUE },
        React.createElement(BudgetsPage)
      )
    );
    assert.ok(pageHtml.includes('>Budgets</h1>'));
    assert.ok(pageHtml.includes('+ Create Budget'));
    assert.ok(pageHtml.includes('aria-label="Previous month"'));
    assert.ok(pageHtml.includes('aria-label="Next month"'));
    assert.ok(pageHtml.includes('aria-label="Filter budgets by scope"'));
    assert.ok(pageHtml.includes('>All</button>'));
    assert.ok(pageHtml.includes('>Overall</button>'));
    assert.ok(pageHtml.includes('>Category</button>'));
    assert.ok(pageHtml.includes('Loading budgets...'));
    assert.equal(pageHtml.toLowerCase().includes('annual budget'), false);

    // 2. Populated overall + category cards
    const cardsHtml = renderToStaticMarkup(
      React.createElement(BudgetsContent, {
        budgets: [
          SAMPLE_OVERALL_BUDGET,
          SAMPLE_CATEGORY_BUDGET_EXCEEDED,
          SAMPLE_ARCHIVED_CATEGORY_BUDGET,
        ],
        selectedMonth: 4,
        selectedYear: 2026,
        scopeFilter: 'all',
        hasLoadedOnce: true,
        isLoading: false,
        loadError: '',
        isDeleting: false,
        deleteTargetId: null,
      })
    );
    // Sections & titles
    assert.ok(cardsHtml.includes('Overall Monthly Budget'));
    assert.ok(cardsHtml.includes('Category Budgets'));
    assert.ok(cardsHtml.includes('Groceries'));
    assert.ok(cardsHtml.includes('Old Travel'));
    assert.ok(cardsHtml.includes('Archived'));
    // Exact monetary figures & status priority badges
    assert.ok(cardsHtml.includes('50000.00 INR'));
    assert.ok(cardsHtml.includes('42000.00 INR'));
    assert.ok(cardsHtml.includes('8000.00 INR'));
    assert.ok(cardsHtml.includes('Alert threshold reached'));
    assert.ok(cardsHtml.includes('6250.50 INR'));
    assert.ok(cardsHtml.includes('-1250.50 INR'));
    assert.ok(cardsHtml.includes('Exceeded'));
    assert.ok(cardsHtml.includes('On track'));
    // Unmodified >100% and negative percentages alongside clamped progress widths
    assert.ok(cardsHtml.includes('125.01% used'));
    assert.ok(cardsHtml.includes('width:100%'));
    assert.ok(cardsHtml.includes('-10.00% used'));
    assert.ok(cardsHtml.includes('width:0%'));
    // Excluded unconverted notices (plural 2 and singular 1)
    assert.ok(
      cardsHtml.includes('2 unconverted foreign-currency expenses were excluded')
    );
    assert.ok(
      cardsHtml.includes('1 unconverted foreign-currency expense was excluded')
    );
    // Eligible transaction counts
    assert.ok(cardsHtml.includes('12 eligible expense transactions'));
    assert.ok(cardsHtml.includes('1 eligible expense transaction'));

    // 3. Safe handling of missing / nullable category and summary fields
    const nullableCardHtml = renderToStaticMarkup(
      React.createElement(BudgetCard, {
        budget: {
          id: 'b-partial',
          categoryId: '33333333-3333-4333-8333-333333333333',
          scope: 'category',
          month: 4,
          year: 2026,
          limitAmount: '1000.00',
          currency: 'INR',
          alertThresholdPercent: 80,
          category: null,
          summary: null,
        },
      })
    );
    assert.ok(nullableCardHtml.includes('Category Budget'));
    assert.ok(nullableCardHtml.includes('1000.00 INR'));
    assert.ok(nullableCardHtml.includes('On track'));
    assert.ok(nullableCardHtml.includes('—% used') || nullableCardHtml.includes('— used'));
    assert.equal(nullableCardHtml.includes('unconverted'), false);
  });

  it('Renders distinct empty states (empty month vs filtered scope), initial error + retry, and refresh error preserving existing cards', async () => {
    const { BudgetsPageMod } = await loadBudgetsPageModules();
    const { BudgetsContent } = BudgetsPageMod;

    // 1. Initial load failure with Retry button
    const initErrorHtml = renderToStaticMarkup(
      React.createElement(BudgetsContent, {
        budgets: [],
        selectedMonth: 4,
        selectedYear: 2026,
        scopeFilter: 'all',
        hasLoadedOnce: false,
        isLoading: false,
        loadError: 'Unable to load budgets.',
      })
    );
    assert.ok(initErrorHtml.includes('role="alert"'));
    assert.ok(initErrorHtml.includes('Unable to load budgets.'));
    assert.ok(initErrorHtml.includes('>Retry</button>'));

    // 2. Refresh error preserves previously loaded cards below the error banner
    const refreshErrorHtml = renderToStaticMarkup(
      React.createElement(BudgetsContent, {
        budgets: [SAMPLE_OVERALL_BUDGET],
        selectedMonth: 4,
        selectedYear: 2026,
        scopeFilter: 'all',
        hasLoadedOnce: true,
        isLoading: false,
        loadError: 'Network error during refresh',
      })
    );
    assert.ok(refreshErrorHtml.includes('Network error during refresh'));
    assert.ok(refreshErrorHtml.includes('>Retry</button>'));
    assert.ok(refreshErrorHtml.includes('Overall Monthly Budget'));
    assert.ok(refreshErrorHtml.includes('50000.00 INR'));

    // 3. First-use empty state for selected month (no scope filter)
    const emptyMonthHtml = renderToStaticMarkup(
      React.createElement(BudgetsContent, {
        budgets: [],
        selectedMonth: 5,
        selectedYear: 2026,
        scopeFilter: 'all',
        hasLoadedOnce: true,
        isLoading: false,
        loadError: '',
      })
    );
    assert.ok(emptyMonthHtml.includes('No budgets for May 2026'));
    assert.ok(emptyMonthHtml.includes('Create your first budget'));
    assert.equal(emptyMonthHtml.includes('Show all scopes'), false);

    // 4. Empty state caused by active scope filter
    const emptyFilteredHtml = renderToStaticMarkup(
      React.createElement(BudgetsContent, {
        budgets: [],
        selectedMonth: 5,
        selectedYear: 2026,
        scopeFilter: 'overall',
        hasLoadedOnce: true,
        isLoading: false,
        loadError: '',
      })
    );
    assert.ok(emptyFilteredHtml.includes('No matching budgets'));
    assert.ok(emptyFilteredHtml.includes('No overall budgets found for May 2026'));
    assert.ok(emptyFilteredHtml.includes('Show all scopes'));
  });

  it('Computes post-save navigation: navigates to created budget month, resets conflicting scope filter, and preserves period/filters on edit', async () => {
    const { BudgetsPageMod } = await loadBudgetsPageModules();
    const { getPostSaveNavigationState } = BudgetsPageMod;

    // 1. Created budget in a different month/year -> navigates to that period, preserves matching scope
    assert.deepEqual(
      getPostSaveNavigationState({
        savedBudget: { month: 7, year: 2026, categoryId: 'cat-1', scope: 'category' },
        mode: 'create',
        currentMonth: 4,
        currentYear: 2026,
        currentScopeFilter: 'category',
      }),
      { month: 7, year: 2026, scopeFilter: 'category' }
    );

    // 2. Created overall budget while filtering by 'category' -> resets scopeFilter to 'all' so created budget is visible
    assert.deepEqual(
      getPostSaveNavigationState({
        savedBudget: { month: 4, year: 2026, categoryId: null, scope: 'overall' },
        mode: 'create',
        currentMonth: 4,
        currentYear: 2026,
        currentScopeFilter: 'category',
      }),
      { month: 4, year: 2026, scopeFilter: 'all' }
    );

    // 3. Edit mode preserves current month/year and active scopeFilter while triggering refresh
    assert.deepEqual(
      getPostSaveNavigationState({
        savedBudget: { month: 4, year: 2026, categoryId: null, scope: 'overall' },
        mode: 'edit',
        currentMonth: 4,
        currentYear: 2026,
        currentScopeFilter: 'all',
      }),
      { month: 4, year: 2026, scopeFilter: 'all' }
    );
  });

  it('Executes delete confirmation safely without assuming DELETE returns category/summary, displays backend errors, and prevents duplicate delete requests', async () => {
    const { BudgetsPageMod, clearCsrfToken } = await loadBudgetsPageModules();
    const { executeBudgetDelete } = BudgetsPageMod;
    clearCsrfToken();

    // 1. Successful delete where backend returns { budget } WITHOUT category or summary
    let deleteFetchCount = 0;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse({ success: true, data: { csrfToken: 'csrf-del-1' } });
      }
      if (init.method === 'DELETE') {
        deleteFetchCount += 1;
        return jsonResponse({
          success: true,
          data: {
            budget: {
              id: SAMPLE_CATEGORY_BUDGET_EXCEEDED.id,
              categoryId: SAMPLE_CATEGORY_BUDGET_EXCEEDED.categoryId,
              scope: 'category',
              month: 4,
              year: 2026,
              limitAmount: '5000.00',
              currency: 'INR',
              alertThresholdPercent: 80,
              // Intentionally NO category and NO summary (matches backend DELETE contract)
            },
          },
        });
      }
      throw new Error('Unexpected fetch');
    };

    const isDeletingRef = { current: false };
    const isMountedRef = { current: true };
    let deleteTarget = SAMPLE_CATEGORY_BUDGET_EXCEEDED;
    let deleteError = '';
    let successMessage = '';
    let refreshCount = 0;
    const deletingStates = [];

    const delSuccess = await executeBudgetDelete({
      deleteTarget,
      isDeletingRef,
      isMountedRef,
      setIsDeleting: (v) => deletingStates.push(v),
      setDeleteError: (v) => {
        deleteError = v;
      },
      setDeleteTarget: (v) => {
        deleteTarget = v;
      },
      setSuccessMessage: (v) => {
        successMessage = v;
      },
      triggerRefresh: () => {
        refreshCount += 1;
      },
    });

    assert.equal(delSuccess.status, 'success');
    assert.equal(deleteFetchCount, 1);
    assert.deepEqual(deletingStates, [true, false]);
    assert.equal(isDeletingRef.current, false);
    assert.equal(deleteTarget, null);
    assert.equal(deleteError, '');
    assert.equal(refreshCount, 1);
    assert.equal(successMessage, '"Groceries" (April 2026) deleted successfully.');

    // 2. Delete failure shows backend error and keeps dialog target open
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse({ success: true, data: { csrfToken: 'csrf-del-2' } });
      }
      return jsonResponse({ success: false, message: 'Budget not found' }, 404);
    };

    deleteTarget = SAMPLE_OVERALL_BUDGET;
    const delFail = await executeBudgetDelete({
      deleteTarget,
      isDeletingRef,
      isMountedRef,
      setIsDeleting: () => {},
      setDeleteError: (v) => {
        deleteError = v;
      },
      setDeleteTarget: (v) => {
        deleteTarget = v;
      },
      setSuccessMessage: () => {},
      triggerRefresh: () => {
        refreshCount += 1;
      },
    });

    assert.equal(delFail.status, 'error');
    assert.equal(deleteError, 'Budget not found');
    assert.equal(deleteTarget?.id, SAMPLE_OVERALL_BUDGET.id); // stays open on failure
    assert.equal(refreshCount, 1); // no refresh on failure

    // 3. Duplicate concurrent delete prevention via synchronous isDeletingRef lock
    let concurrentCalls = 0;
    let resolveDelete;
    const dupLockRef = { current: false };

    const firstDel = executeBudgetDelete({
      deleteTarget: SAMPLE_OVERALL_BUDGET,
      isDeletingRef: dupLockRef,
      isMountedRef: { current: true },
      setIsDeleting: () => {},
      setDeleteError: () => {},
      setDeleteTarget: () => {},
      setSuccessMessage: () => {},
      triggerRefresh: () => {},
      deleteBudgetFn: () => {
        concurrentCalls += 1;
        return new Promise((resolve) => {
          resolveDelete = () => resolve({ id: SAMPLE_OVERALL_BUDGET.id, month: 4, year: 2026 });
        });
      },
    });

    const secondDel = await executeBudgetDelete({
      deleteTarget: SAMPLE_OVERALL_BUDGET,
      isDeletingRef: dupLockRef,
      isMountedRef: { current: true },
      setIsDeleting: () => {},
      setDeleteError: () => {},
      setDeleteTarget: () => {},
      setSuccessMessage: () => {},
      triggerRefresh: () => {},
      deleteBudgetFn: () => {
        concurrentCalls += 1;
        return Promise.resolve({});
      },
    });

    assert.equal(secondDel.status, 'ignored');
    assert.equal(dupLockRef.current, true);
    resolveDelete();
    await firstDel;
    assert.equal(concurrentCalls, 1);
    assert.equal(dupLockRef.current, false);
  });

  it('Protects against stale and aborted listBudgets responses and preserves existing budgets on refresh error', async () => {
    const { BudgetsPageMod } = await loadBudgetsPageModules();
    const { executeBudgetsFetch } = BudgetsPageMod;

    // 1. Real AbortController cancellation via budgetService.listBudgets
    globalThis.fetch = async (url, init) => {
      const isMarch = String(url).includes('month=3');
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(
            jsonResponse({
              success: true,
              data: {
                budgets: [
                  {
                    id: isMarch ? 'b-march' : 'b-april',
                    month: isMarch ? 3 : 4,
                    year: 2026,
                  },
                ],
              },
            })
          );
        }, isMarch ? 60 : 5);

        init.signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    };

    const staleCtrl = new AbortController();
    const freshCtrl = new AbortController();

    const stalePromise = listBudgets(
      { month: 3, year: 2026 },
      { signal: staleCtrl.signal }
    );
    staleCtrl.abort();

    const freshPromise = listBudgets(
      { month: 4, year: 2026 },
      { signal: freshCtrl.signal }
    );

    await assert.rejects(() => stalePromise, (err) => err.name === 'AbortError');
    const freshBudgets = await freshPromise;
    assert.equal(freshBudgets[0].id, 'b-april');

    // 2. Monotonic requestIdRef ignores an out-of-order stale response even without AbortError
    const requestIdRef = { current: 0 };
    const isMountedRef = { current: true };
    const hasLoadedOnceRef = { current: false };
    let budgetsState = [];
    let loadError = '';
    let resolveSlow;
    let resolveFast;

    const slowFetch = executeBudgetsFetch({
      month: 3,
      year: 2026,
      scopeFilter: 'all',
      controller: new AbortController(),
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading: () => {},
      setIsRefreshing: () => {},
      setLoadError: (v) => {
        loadError = v;
      },
      setBudgets: (v) => {
        budgetsState = v;
      },
      setHasLoadedOnce: () => {},
      listBudgetsFn: () =>
        new Promise((resolve) => {
          resolveSlow = () => resolve([{ id: 'stale-march-budget' }]);
        }),
    });

    const fastFetch = executeBudgetsFetch({
      month: 4,
      year: 2026,
      scopeFilter: 'all',
      controller: new AbortController(),
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading: () => {},
      setIsRefreshing: () => {},
      setLoadError: (v) => {
        loadError = v;
      },
      setBudgets: (v) => {
        budgetsState = v;
      },
      setHasLoadedOnce: () => {},
      listBudgetsFn: () =>
        new Promise((resolve) => {
          resolveFast = () => resolve([SAMPLE_OVERALL_BUDGET]);
        }),
    });

    // Newer request resolves first, then older stale request resolves later
    resolveFast();
    const fastRes = await fastFetch;
    assert.equal(fastRes.status, 'success');
    assert.equal(budgetsState[0].id, SAMPLE_OVERALL_BUDGET.id);

    resolveSlow();
    const slowRes = await slowFetch;
    assert.equal(slowRes.status, 'stale');
    assert.equal(budgetsState[0].id, SAMPLE_OVERALL_BUDGET.id); // stale response did NOT overwrite fresh data!

    // 3. Subsequent refresh error preserves existing budgetsState
    const refreshFailRes = await executeBudgetsFetch({
      month: 5,
      year: 2026,
      scopeFilter: 'all',
      controller: new AbortController(),
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading: () => {},
      setIsRefreshing: () => {},
      setLoadError: (v) => {
        loadError = v;
      },
      setBudgets: (v) => {
        budgetsState = v;
      },
      setHasLoadedOnce: () => {},
      listBudgetsFn: () => Promise.reject(new Error('Temporary outage')),
    });

    assert.equal(refreshFailRes.status, 'error');
    assert.equal(loadError, 'Unable to load budgets. Please try again.');
    assert.equal(budgetsState[0].id, SAMPLE_OVERALL_BUDGET.id); // preserved!
  });

  it('Enforces security invariants, AbortController + requestId guards, synchronous delete lock, and modal integration', () => {
    const src = fs.readFileSync(
      path.join(frontendDir, 'src/pages/BudgetsPage.jsx'),
      'utf8'
    );

    assert.equal(/\bfetch\s*\(/.test(src), false, 'BudgetsPage must not call fetch directly');
    assert.equal(src.includes('localStorage'), false);
    assert.equal(src.includes('sessionStorage'), false);
    assert.equal(src.includes('dangerouslySetInnerHTML'), false);
    assert.equal(src.includes('innerHTML'), false);
    assert.equal(src.includes('userId'), false);
    const nonCommentSrc = src
      .split('\n')
      .filter((line) => {
        const t = line.trim();
        return !t.startsWith('//') && !t.startsWith('*');
      })
      .join('\n');
    assert.equal(nonCommentSrc.includes('toISOString'), false);

    assert.ok(src.includes('new AbortController()'));
    assert.ok(src.includes('requestIdRef'));
    assert.ok(src.includes('isDeletingRef = useRef(false)'));
    assert.ok(src.includes('isDeletingRef.current = false'));
    assert.ok(src.includes('includeArchived: false'));
    assert.ok(src.includes('<BudgetFormModal'));
    assert.ok(src.includes('<ConfirmDialog'));
  });
});
