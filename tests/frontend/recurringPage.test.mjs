import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { listRecurringExpenses } from '../../src/frontend/src/services/recurringExpenseService.js';

const frontendDir = path.resolve('src/frontend');
const frontendRequire = createRequire(
  pathToFileURL(path.join(frontendDir, 'package.json'))
);
const esbuild = frontendRequire('esbuild');
const React = frontendRequire('react');
const { renderToStaticMarkup } = frontendRequire('react-dom/server');

async function loadRecurringPageModules() {
  const entryCode = `
    export * as RecurringPageMod from './src/pages/RecurringPage.jsx';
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

const SAMPLE_ACTIVE_RENT = {
  id: 'rec-rent-1',
  title: 'Apartment Rent',
  description: 'Monthly lease payment',
  amount: '999999999999.99',
  currency: 'INR',
  frequency: 'MONTHLY',
  startDate: '2026-01-01',
  nextDueDate: '2026-05-01',
  endDate: '2026-12-31',
  isActive: true,
  categoryId: '11111111-1111-4111-8111-111111111111',
  category: {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Housing',
    type: 'EXPENSE',
    color: '#3B82F6',
    icon: 'home',
    isArchived: false,
  },
};

const SAMPLE_INACTIVE_ARCHIVED = {
  id: 'rec-cable-2',
  title: 'Legacy Cable TV',
  description: null,
  amount: '499.50',
  currency: 'USD',
  frequency: 'YEARLY',
  startDate: '2025-12-31',
  nextDueDate: '2026-12-31',
  endDate: null,
  isActive: false,
  categoryId: '22222222-2222-4222-8222-222222222222',
  category: {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Old Entertainment',
    type: 'EXPENSE',
    color: null,
    icon: null,
    isArchived: true,
  },
};

const SAMPLE_UNCATEGORIZED = {
  id: 'rec-uncat-3',
  title: 'Cloud Backup',
  description: 'Weekly encrypted snapshot',
  amount: '15.00',
  currency: 'EUR',
  frequency: 'WEEKLY',
  startDate: '2026-04-01',
  nextDueDate: '2026-04-08',
  endDate: null,
  isActive: true,
  categoryId: null,
  category: null,
};

describe('Phase 4 Step 5.4 — RecurringPage Helpers, Rendering, Mutations & Concurrency', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('Builds status and frequency filter params cleanly, formats dates without timezone shifts, validates colors, and formats exact amounts', async () => {
    const { RecurringPageMod } = await loadRecurringPageModules();
    const {
      buildRecurringListFilters,
      formatCalendarDate,
      formatExactAmount,
      formatFrequencyLabel,
      getSafeCategoryColor,
      getDeleteResultMessage,
    } = RecurringPageMod;

    // Filter builder (no pagination, search, or userId)
    assert.deepEqual(
      buildRecurringListFilters({ statusFilter: 'all', frequencyFilter: 'ALL' }),
      {}
    );
    assert.deepEqual(
      buildRecurringListFilters({ statusFilter: 'active', frequencyFilter: 'MONTHLY' }),
      { isActive: true, frequency: 'MONTHLY' }
    );
    assert.deepEqual(
      buildRecurringListFilters({ statusFilter: 'inactive', frequencyFilter: 'DAILY' }),
      { isActive: false, frequency: 'DAILY' }
    );
    assert.deepEqual(
      buildRecurringListFilters({ statusFilter: 'all', frequencyFilter: 'WEEKLY' }),
      { frequency: 'WEEKLY' }
    );
    assert.deepEqual(
      buildRecurringListFilters({ statusFilter: 'all', frequencyFilter: 'YEARLY' }),
      { frequency: 'YEARLY' }
    );

    // Calendar date formatting without timezone shift
    assert.equal(formatCalendarDate('2026-01-01'), '1 Jan 2026');
    assert.equal(formatCalendarDate('2025-12-31'), '31 Dec 2025');
    assert.equal(formatCalendarDate('2026-05-01'), '1 May 2026');
    assert.equal(formatCalendarDate(null), '—');
    assert.equal(formatCalendarDate(''), '—');

    // Exact decimal string formatting (zero float precision loss)
    assert.equal(
      formatExactAmount('999999999999.99', 'INR'),
      '999999999999.99 INR'
    );
    assert.equal(formatExactAmount('15.00', 'EUR'), '15.00 EUR');
    assert.equal(formatExactAmount(null, 'INR'), '—');

    // Frequency labels
    assert.equal(formatFrequencyLabel('DAILY'), 'Daily');
    assert.equal(formatFrequencyLabel('WEEKLY'), 'Weekly');
    assert.equal(formatFrequencyLabel('MONTHLY'), 'Monthly');
    assert.equal(formatFrequencyLabel('YEARLY'), 'Yearly');

    // Safe hex color check
    assert.equal(getSafeCategoryColor('#3B82F6'), '#3B82F6');
    assert.equal(getSafeCategoryColor('expression(alert(1))'), null);

    // Authoritative delete messages: deleted vs deactivated
    const deletedMsg = getDeleteResultMessage({
      action: 'deleted',
      recurringExpense: { title: 'Unused App' },
    });
    assert.equal(deletedMsg, '"Unused App" deleted successfully.');

    const deactivatedMsg = getDeleteResultMessage({
      action: 'deactivated',
      recurringExpense: { title: 'Apartment Rent' },
    });
    assert.ok(deactivatedMsg.includes('deactivated'));
    assert.equal(deactivatedMsg.includes('deleted'), false);
  });

  it('Renders RecurringPage shell, card fields, exact amounts, archived/uncategorized badges, and timezone-safe dates', async () => {
    const { RecurringPageMod, AuthContext } = await loadRecurringPageModules();
    const RecurringPage = RecurringPageMod.default;
    const { RecurringExpensesContent } = RecurringPageMod;

    // 1. Page initial shell: heading, filters, Add button, loading spinner, no pagination/search
    const pageHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: AUTH_VALUE },
        React.createElement(RecurringPage)
      )
    );
    assert.ok(pageHtml.includes('>Recurring Expenses</h1>'));
    assert.ok(pageHtml.includes('+ Add Recurring Expense'));
    assert.ok(pageHtml.includes('aria-label="Filter recurring expenses by status"'));
    assert.ok(pageHtml.includes('>All</button>'));
    assert.ok(pageHtml.includes('>Active</button>'));
    assert.ok(pageHtml.includes('>Inactive</button>'));
    assert.ok(pageHtml.includes('All frequencies'));
    assert.ok(pageHtml.includes('Daily'));
    assert.ok(pageHtml.includes('Weekly'));
    assert.ok(pageHtml.includes('Monthly'));
    assert.ok(pageHtml.includes('Yearly'));
    assert.ok(pageHtml.includes('Loading recurring expenses...'));
    assert.equal(pageHtml.includes('type="search"'), false);

    // 2. Populated cards: active + archived inactive + uncategorized
    const cardsHtml = renderToStaticMarkup(
      React.createElement(RecurringExpensesContent, {
        items: [
          SAMPLE_ACTIVE_RENT,
          SAMPLE_INACTIVE_ARCHIVED,
          SAMPLE_UNCATEGORIZED,
        ],
        hasActiveFilters: false,
        hasLoadedOnce: true,
        isLoading: false,
        loadError: '',
      })
    );
    assert.ok(cardsHtml.includes('Apartment Rent'));
    assert.ok(cardsHtml.includes('Monthly lease payment'));
    assert.ok(cardsHtml.includes('999999999999.99 INR'));
    assert.ok(cardsHtml.includes('Monthly'));
    assert.ok(cardsHtml.includes('Housing'));
    assert.ok(cardsHtml.includes('1 Jan 2026'));
    assert.ok(cardsHtml.includes('1 May 2026'));
    assert.ok(cardsHtml.includes('31 Dec 2026'));
    assert.ok(cardsHtml.includes('>Active</span>'));
    assert.ok(cardsHtml.includes('>Deactivate</button>'));

    assert.ok(cardsHtml.includes('Legacy Cable TV'));
    assert.ok(cardsHtml.includes('499.50 USD'));
    assert.ok(cardsHtml.includes('Yearly'));
    assert.ok(cardsHtml.includes('Old Entertainment'));
    assert.ok(cardsHtml.includes('Archived'));
    assert.ok(cardsHtml.includes('31 Dec 2025'));
    assert.ok(cardsHtml.includes('No end date'));
    assert.ok(cardsHtml.includes('>Inactive</span>'));
    assert.ok(cardsHtml.includes('>Activate</button>'));

    assert.ok(cardsHtml.includes('Cloud Backup'));
    assert.ok(cardsHtml.includes('15.00 EUR'));
    assert.ok(cardsHtml.includes('Weekly'));
    assert.ok(cardsHtml.includes('Uncategorized'));
  });

  it('Renders distinct empty states (first-use vs filtered with Reset filters), initial error + retry, and refresh error preserving existing cards', async () => {
    const { RecurringPageMod } = await loadRecurringPageModules();
    const { RecurringExpensesContent } = RecurringPageMod;

    // 1. Initial error + Retry
    const initErrorHtml = renderToStaticMarkup(
      React.createElement(RecurringExpensesContent, {
        items: [],
        hasActiveFilters: false,
        hasLoadedOnce: false,
        isLoading: false,
        loadError: 'Failed to load recurring expenses',
      })
    );
    assert.ok(initErrorHtml.includes('role="alert"'));
    assert.ok(initErrorHtml.includes('Failed to load recurring expenses'));
    assert.ok(initErrorHtml.includes('>Retry</button>'));

    // 2. Refresh error preserves loaded cards below error banner
    const refreshErrorHtml = renderToStaticMarkup(
      React.createElement(RecurringExpensesContent, {
        items: [SAMPLE_ACTIVE_RENT],
        hasActiveFilters: false,
        hasLoadedOnce: true,
        isLoading: false,
        loadError: 'Network error during refresh',
      })
    );
    assert.ok(refreshErrorHtml.includes('Network error during refresh'));
    assert.ok(refreshErrorHtml.includes('>Retry</button>'));
    assert.ok(refreshErrorHtml.includes('Apartment Rent'));
    assert.ok(refreshErrorHtml.includes('999999999999.99 INR'));

    // 3. First-use empty state (no active filters)
    const emptyInitialHtml = renderToStaticMarkup(
      React.createElement(RecurringExpensesContent, {
        items: [],
        hasActiveFilters: false,
        hasLoadedOnce: true,
        isLoading: false,
        loadError: '',
      })
    );
    assert.ok(emptyInitialHtml.includes('No recurring expenses yet'));
    assert.ok(emptyInitialHtml.includes('Add your first recurring expense'));
    assert.equal(emptyInitialHtml.includes('Reset filters'), false);

    // 4. Filtered empty state (with Reset filters)
    const emptyFilteredHtml = renderToStaticMarkup(
      React.createElement(RecurringExpensesContent, {
        items: [],
        hasActiveFilters: true,
        hasLoadedOnce: true,
        isLoading: false,
        loadError: '',
      })
    );
    assert.ok(emptyFilteredHtml.includes('No matching recurring expenses'));
    assert.ok(emptyFilteredHtml.includes('>Reset filters</button>'));
  });

  it('Executes activate/deactivate toggles, prevents duplicate per-item toggles, and surfaces toggle API errors', async () => {
    const { RecurringPageMod, clearCsrfToken } =
      await loadRecurringPageModules();
    const { executeToggleRecurringActive } = RecurringPageMod;
    clearCsrfToken();

    const patchPayloads = [];
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse({ success: true, data: { csrfToken: 'csrf-tog' } });
      }
      const body = JSON.parse(init.body);
      patchPayloads.push({ url: String(url), method: init.method, body });
      const target = String(url).includes(SAMPLE_INACTIVE_ARCHIVED.id)
        ? SAMPLE_INACTIVE_ARCHIVED
        : SAMPLE_ACTIVE_RENT;
      return jsonResponse({
        success: true,
        data: {
          recurringExpense: {
            ...target,
            isActive: body.isActive,
          },
        },
      });
    };

    const togglingIdsRef = { current: new Set() };
    const isMountedRef = { current: true };
    let actionError = '';
    let successMessage = '';
    let refreshCount = 0;

    // 1. Deactivate active item
    const res1 = await executeToggleRecurringActive({
      item: SAMPLE_ACTIVE_RENT,
      togglingIdsRef,
      isMountedRef,
      setTogglingIds: () => {},
      setActionError: (v) => {
        actionError = v;
      },
      setSuccessMessage: (v) => {
        successMessage = v;
      },
      triggerRefresh: () => {
        refreshCount += 1;
      },
    });
    assert.equal(res1.status, 'success');
    assert.deepEqual(patchPayloads[0].body, { isActive: false });
    assert.equal(successMessage, '"Apartment Rent" deactivated successfully.');
    assert.equal(refreshCount, 1);
    assert.equal(actionError, '');

    // 2. Activate inactive item
    const res2 = await executeToggleRecurringActive({
      item: SAMPLE_INACTIVE_ARCHIVED,
      togglingIdsRef,
      isMountedRef,
      setTogglingIds: () => {},
      setActionError: (v) => {
        actionError = v;
      },
      setSuccessMessage: (v) => {
        successMessage = v;
      },
      triggerRefresh: () => {
        refreshCount += 1;
      },
    });
    assert.equal(res2.status, 'success');
    assert.deepEqual(patchPayloads[1].body, { isActive: true });
    assert.equal(successMessage, '"Legacy Cable TV" activated successfully.');
    assert.equal(refreshCount, 2);

    // 3. Duplicate per-item toggle prevention (same ID ignored while in flight)
    let callCount = 0;
    let resolveToggle;
    const lockSetRef = { current: new Set() };
    const firstToggle = executeToggleRecurringActive({
      item: SAMPLE_ACTIVE_RENT,
      togglingIdsRef: lockSetRef,
      isMountedRef: { current: true },
      setTogglingIds: () => {},
      setActionError: () => {},
      setSuccessMessage: () => {},
      triggerRefresh: () => {},
      updateRecurringExpenseFn: () => {
        callCount += 1;
        return new Promise((resolve) => {
          resolveToggle = () => resolve({ ...SAMPLE_ACTIVE_RENT, isActive: false });
        });
      },
    });

    const dupToggle = await executeToggleRecurringActive({
      item: SAMPLE_ACTIVE_RENT,
      togglingIdsRef: lockSetRef,
      isMountedRef: { current: true },
      setTogglingIds: () => {},
      setActionError: () => {},
      setSuccessMessage: () => {},
      triggerRefresh: () => {},
      updateRecurringExpenseFn: () => {
        callCount += 1;
        return Promise.resolve({});
      },
    });
    assert.equal(dupToggle.status, 'ignored');
    assert.equal(lockSetRef.current.has(SAMPLE_ACTIVE_RENT.id), true);
    resolveToggle();
    await firstToggle;
    assert.equal(callCount, 1);
    assert.equal(lockSetRef.current.has(SAMPLE_ACTIVE_RENT.id), false);

    // 4. Toggle API error surfaces error without triggering refresh
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse({ success: true, data: { csrfToken: 'csrf-tog2' } });
      }
      return jsonResponse({ success: false, message: 'Recurring expense not found' }, 404);
    };
    const errRes = await executeToggleRecurringActive({
      item: SAMPLE_ACTIVE_RENT,
      togglingIdsRef,
      isMountedRef,
      setTogglingIds: () => {},
      setActionError: (v) => {
        actionError = v;
      },
      setSuccessMessage: () => {},
      triggerRefresh: () => {
        refreshCount += 1;
      },
    });
    assert.equal(errRes.status, 'error');
    assert.equal(actionError, 'Recurring expense not found');
    assert.equal(refreshCount, 2);
  });

  it('Executes delete confirmation for deleted vs deactivated outcomes, displays delete errors, and prevents duplicate deletes', async () => {
    const { RecurringPageMod, clearCsrfToken } =
      await loadRecurringPageModules();
    const { executeRecurringDelete } = RecurringPageMod;
    clearCsrfToken();

    let serverMode = 'deleted';
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse({ success: true, data: { csrfToken: 'csrf-del' } });
      }
      if (serverMode === 'deleted') {
        return jsonResponse({
          success: true,
          data: { action: 'deleted', recurringExpense: SAMPLE_UNCATEGORIZED },
        });
      }
      if (serverMode === 'deactivated') {
        return jsonResponse({
          success: true,
          data: {
            action: 'deactivated',
            recurringExpense: { ...SAMPLE_ACTIVE_RENT, isActive: false },
          },
        });
      }
      return jsonResponse({ success: false, message: 'Recurring expense not found' }, 404);
    };

    const isDeletingRef = { current: false };
    const isMountedRef = { current: true };
    let deleteTarget = SAMPLE_UNCATEGORIZED;
    let deleteError = '';
    let successMessage = '';
    let refreshCount = 0;

    // 1. Unused record -> action: "deleted"
    const resDeleted = await executeRecurringDelete({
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
      setSuccessMessage: (v) => {
        successMessage = v;
      },
      triggerRefresh: () => {
        refreshCount += 1;
      },
    });
    assert.equal(resDeleted.status, 'success');
    assert.equal(deleteTarget, null);
    assert.equal(successMessage, '"Cloud Backup" deleted successfully.');
    assert.equal(refreshCount, 1);

    // 2. Linked record -> action: "deactivated" (never claims permanent deletion)
    serverMode = 'deactivated';
    deleteTarget = SAMPLE_ACTIVE_RENT;
    const resDeactivated = await executeRecurringDelete({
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
      setSuccessMessage: (v) => {
        successMessage = v;
      },
      triggerRefresh: () => {
        refreshCount += 1;
      },
    });
    assert.equal(resDeactivated.status, 'success');
    assert.equal(deleteTarget, null);
    assert.ok(successMessage.includes('deactivated'));
    assert.equal(successMessage.includes('deleted'), false);
    assert.equal(refreshCount, 2);

    // 3. Delete error preserves dialog target and shows error message
    serverMode = 'error';
    deleteTarget = SAMPLE_ACTIVE_RENT;
    const resErr = await executeRecurringDelete({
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
    assert.equal(resErr.status, 'error');
    assert.equal(deleteError, 'Recurring expense not found');
    assert.equal(deleteTarget?.id, SAMPLE_ACTIVE_RENT.id);
    assert.equal(refreshCount, 2);

    // 4. Duplicate delete prevention via synchronous isDeletingRef lock
    let delCalls = 0;
    let resolveDel;
    const dupLock = { current: false };
    const firstDel = executeRecurringDelete({
      deleteTarget: SAMPLE_UNCATEGORIZED,
      isDeletingRef: dupLock,
      isMountedRef: { current: true },
      setIsDeleting: () => {},
      setDeleteError: () => {},
      setDeleteTarget: () => {},
      setSuccessMessage: () => {},
      triggerRefresh: () => {},
      deleteRecurringExpenseFn: () => {
        delCalls += 1;
        return new Promise((resolve) => {
          resolveDel = () =>
            resolve({ action: 'deleted', recurringExpense: SAMPLE_UNCATEGORIZED });
        });
      },
    });
    const secondDel = await executeRecurringDelete({
      deleteTarget: SAMPLE_UNCATEGORIZED,
      isDeletingRef: dupLock,
      isMountedRef: { current: true },
      setIsDeleting: () => {},
      setDeleteError: () => {},
      setDeleteTarget: () => {},
      setSuccessMessage: () => {},
      triggerRefresh: () => {},
      deleteRecurringExpenseFn: () => {
        delCalls += 1;
        return Promise.resolve({});
      },
    });
    assert.equal(secondDel.status, 'ignored');
    resolveDel();
    await firstDel;
    assert.equal(delCalls, 1);
    assert.equal(dupLock.current, false);
  });

  it('Protects against stale and aborted listRecurringExpenses responses and preserves existing cards on refresh error', async () => {
    const { RecurringPageMod } = await loadRecurringPageModules();
    const { executeRecurringFetch } = RecurringPageMod;

    // 1. Real AbortController cancellation via recurringExpenseService
    globalThis.fetch = async (url, init) => {
      const isMonthly = String(url).includes('frequency=MONTHLY');
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(
            jsonResponse({
              success: true,
              data: {
                recurringExpenses: [
                  { id: isMonthly ? 'rec-old' : 'rec-fresh' },
                ],
              },
            })
          );
        }, isMonthly ? 60 : 5);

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
    const stalePromise = listRecurringExpenses(
      { frequency: 'MONTHLY' },
      { signal: staleCtrl.signal }
    );
    staleCtrl.abort();

    const freshPromise = listRecurringExpenses(
      { frequency: 'WEEKLY' },
      { signal: freshCtrl.signal }
    );
    await assert.rejects(() => stalePromise, (err) => err.name === 'AbortError');
    const freshRows = await freshPromise;
    assert.equal(freshRows[0].id, 'rec-fresh');

    // 2. Monotonic requestIdRef ignores out-of-order stale response
    const requestIdRef = { current: 0 };
    const isMountedRef = { current: true };
    const hasLoadedOnceRef = { current: false };
    let itemsState = [];
    let loadError = '';
    let resolveSlow;
    let resolveFast;

    const slowFetch = executeRecurringFetch({
      statusFilter: 'active',
      frequencyFilter: 'ALL',
      controller: new AbortController(),
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading: () => {},
      setIsRefreshing: () => {},
      setLoadError: (v) => {
        loadError = v;
      },
      setItems: (v) => {
        itemsState = v;
      },
      setHasLoadedOnce: () => {},
      listRecurringExpensesFn: () =>
        new Promise((resolve) => {
          resolveSlow = () => resolve([{ id: 'stale-item' }]);
        }),
    });

    const fastFetch = executeRecurringFetch({
      statusFilter: 'all',
      frequencyFilter: 'ALL',
      controller: new AbortController(),
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading: () => {},
      setIsRefreshing: () => {},
      setLoadError: (v) => {
        loadError = v;
      },
      setItems: (v) => {
        itemsState = v;
      },
      setHasLoadedOnce: () => {},
      listRecurringExpensesFn: () =>
        new Promise((resolve) => {
          resolveFast = () => resolve([SAMPLE_ACTIVE_RENT]);
        }),
    });

    resolveFast();
    const fastRes = await fastFetch;
    assert.equal(fastRes.status, 'success');
    assert.equal(itemsState[0].id, SAMPLE_ACTIVE_RENT.id);

    resolveSlow();
    const slowRes = await slowFetch;
    assert.equal(slowRes.status, 'stale');
    assert.equal(itemsState[0].id, SAMPLE_ACTIVE_RENT.id);

    // 3. Refresh failure preserves existing itemsState
    const failRes = await executeRecurringFetch({
      statusFilter: 'all',
      frequencyFilter: 'ALL',
      controller: new AbortController(),
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading: () => {},
      setIsRefreshing: () => {},
      setLoadError: (v) => {
        loadError = v;
      },
      setItems: (v) => {
        itemsState = v;
      },
      setHasLoadedOnce: () => {},
      listRecurringExpensesFn: () => Promise.reject(new Error('Outage')),
    });
    assert.equal(failRes.status, 'error');
    assert.equal(loadError, 'Unable to load recurring expenses. Please try again.');
    assert.equal(itemsState[0].id, SAMPLE_ACTIVE_RENT.id);
  });

  it('Enforces security invariants, modal integration, active EXPENSE category loading, and synchronous mutation locks', () => {
    const src = fs.readFileSync(
      path.join(frontendDir, 'src/pages/RecurringPage.jsx'),
      'utf8'
    );

    assert.equal(/\bfetch\s*\(/.test(src), false);
    assert.equal(src.includes('localStorage'), false);
    assert.equal(src.includes('sessionStorage'), false);
    assert.equal(src.includes('dangerouslySetInnerHTML'), false);
    assert.equal(src.includes('innerHTML'), false);
    const nonCommentSrc = src
      .split('\n')
      .filter((line) => {
        const t = line.trim();
        return !t.startsWith('//') && !t.startsWith('*');
      })
      .join('\n');
    assert.equal(nonCommentSrc.includes('userId'), false);
    assert.equal(nonCommentSrc.includes('toISOString'), false);

    assert.ok(src.includes('new AbortController()'));
    assert.ok(src.includes('requestIdRef'));
    assert.ok(src.includes('togglingIdsRef = useRef(new Set())'));
    assert.ok(src.includes('isDeletingRef = useRef(false)'));
    assert.ok(src.includes("type: 'EXPENSE', includeArchived: false"));
    assert.ok(src.includes('<RecurringExpenseFormModal'));
    assert.ok(src.includes('<ConfirmDialog'));
    assert.ok(
      src.includes('If this recurring expense has linked transactions, it will be deactivated instead')
    );
  });
});
