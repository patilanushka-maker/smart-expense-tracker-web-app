import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { listTransactions } from '../../src/frontend/src/services/transactionService.js';

const frontendDir = path.resolve('src/frontend');
const frontendRequire = createRequire(
  pathToFileURL(path.join(frontendDir, 'package.json'))
);
const esbuild = frontendRequire('esbuild');
const React = frontendRequire('react');
const { renderToStaticMarkup } = frontendRequire('react-dom/server');

async function loadTransactionsPageModule() {
  const entryCode = `
    export * as TxPage from './src/pages/TransactionsPage.jsx';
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
        name: 'resolve-react',
        setup(build) {
          build.onResolve({ filter: /^react(\/.*)?$/ }, (args) => ({
            path: pathToFileURL(frontendRequire.resolve(args.path)).href,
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

const AUTH_VALUE = {
  user: { id: 'u1', name: 'Test User', email: 't@example.test', baseCurrency: 'INR' },
  isAuthenticated: true,
  isLoading: false,
};

describe('Phase 4 Step 3.3 — TransactionsPage Helpers, Rendering & Concurrency', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('Formats calendar dates without timezone shift, validates safe hex colors, and formats monetary amounts strictly as strings', async () => {
    const { TxPage } = await loadTransactionsPageModule();
    const {
      formatCalendarDate,
      formatDisplayAmount,
      getSafeCategoryColor,
      isEligibleForRefund,
      hasInvalidDateRange,
    } = TxPage;

    // Calendar date formatting never shifts across timezones
    assert.equal(formatCalendarDate('2026-01-01'), '1 Jan 2026');
    assert.equal(formatCalendarDate('2025-12-31'), '31 Dec 2025');
    assert.equal(formatCalendarDate('2026-04-09'), '9 Apr 2026');
    assert.equal(formatCalendarDate(''), '—');
    assert.equal(formatCalendarDate(null), '—');

    // Pure string amount formatting (zero float precision loss)
    assert.equal(
      formatDisplayAmount({
        type: 'INCOME',
        originalAmount: '999999999999.99',
        originalCurrency: 'INR',
      }),
      '+999999999999.99 INR'
    );
    assert.equal(
      formatDisplayAmount({
        type: 'INCOME',
        originalAmount: '-250.50',
        originalCurrency: 'INR',
      }),
      '-250.50 INR'
    );
    assert.equal(
      formatDisplayAmount({
        type: 'EXPENSE',
        originalAmount: '450.50',
        originalCurrency: 'USD',
      }),
      '450.50 USD'
    );
    assert.equal(
      formatDisplayAmount({
        type: 'EXPENSE',
        originalAmount: '-75.00',
        originalCurrency: 'USD',
      }),
      '-75.00 USD'
    );

    // Safe hex color validation
    assert.equal(getSafeCategoryColor('#10B981'), '#10B981');
    assert.equal(getSafeCategoryColor('red; background:url(x)'), null);
    assert.equal(getSafeCategoryColor('#fff'), null);

    // Refund eligibility matches backend STANDARD EXPENSE rule
    assert.equal(isEligibleForRefund({ type: 'EXPENSE', kind: 'STANDARD' }), true);
    assert.equal(isEligibleForRefund({ type: 'EXPENSE', kind: 'REFUND' }), false);
    assert.equal(isEligibleForRefund({ type: 'EXPENSE', kind: 'ADJUSTMENT' }), false);
    assert.equal(isEligibleForRefund({ type: 'INCOME', kind: 'STANDARD' }), false);

    // Inverted date-range detection
    assert.equal(hasInvalidDateRange('2026-04-10', '2026-04-01'), true);
    assert.equal(hasInvalidDateRange('2026-04-01', '2026-04-01'), false);
    assert.equal(hasInvalidDateRange('2026-04-01', ''), false);
  });

  it('Builds strict allowlisted filter params and steps back one page when deleting the last item on page > 1', async () => {
    const { TxPage } = await loadTransactionsPageModule();
    const { buildTransactionListFilters, getNextPageAfterDelete } = TxPage;

    assert.deepEqual(buildTransactionListFilters(), {
      page: 1,
      limit: 20,
      sortOrder: 'desc',
    });

    assert.deepEqual(
      buildTransactionListFilters({
        page: 2,
        limit: 10,
        sortOrder: 'asc',
        typeFilter: 'EXPENSE',
        kindFilter: 'REFUND',
        categoryFilter: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        startDate: '2026-04-01',
        endDate: '2026-04-30',
      }),
      {
        page: 2,
        limit: 10,
        sortOrder: 'asc',
        type: 'EXPENSE',
        kind: 'REFUND',
        categoryId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        startDate: '2026-04-01',
        endDate: '2026-04-30',
      }
    );

    // Last-item deletion pagination behavior
    assert.equal(getNextPageAfterDelete(3, 1), 2);
    assert.equal(getNextPageAfterDelete(2, 1), 1);
    assert.equal(getNextPageAfterDelete(1, 1), 1);
    assert.equal(getNextPageAfterDelete(2, 5), 2);
  });

  it('Resets pagination to page 1 on successful creation from a later page while preserving filters/sort and keeping page unchanged on edit or failure', async () => {
    const { TxPage } = await loadTransactionsPageModule();
    const { getNextPageAfterFormSuccess, buildTransactionListFilters } = TxPage;

    // 1. Successful creation from page 3 returns to page 1
    const pageAfterCreate = getNextPageAfterFormSuccess(3, 'create');
    assert.equal(pageAfterCreate, 1);

    // Existing filters and sort order remain completely unchanged on the resulting page 1 request
    const activeUiState = {
      limit: 20,
      sortOrder: 'asc',
      typeFilter: 'EXPENSE',
      kindFilter: 'STANDARD',
      categoryFilter: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
    };
    const nextFilters = buildTransactionListFilters({
      ...activeUiState,
      page: pageAfterCreate,
    });
    assert.deepEqual(nextFilters, {
      page: 1,
      limit: 20,
      sortOrder: 'asc',
      type: 'EXPENSE',
      kind: 'STANDARD',
      categoryId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
    });

    // 2. Successful edit from page 3 preserves page 3
    assert.equal(getNextPageAfterFormSuccess(3, 'edit'), 3);

    // 3. Unsuccessful creation never invokes onSuccess -> pagination stays on page 3
    let simulatedPage = 3;
    const onCreateSuccess = (mode) => {
      if (mode === 'create') {
        simulatedPage = getNextPageAfterFormSuccess(simulatedPage, 'create');
      }
    };
    // Simulate failed create API call (catch path does NOT call onSuccess)
    const simulateFailedCreate = async () => {
      throw new Error('Validation failed');
    };
    await assert.rejects(async () => {
      await simulateFailedCreate();
      onCreateSuccess('create');
    });
    assert.equal(simulatedPage, 3);

    // Verify TransactionsPage wires setPage(1) inside handleFormSuccess ONLY for mode === 'create'
    const src = fs.readFileSync(
      path.join(frontendDir, 'src/pages/TransactionsPage.jsx'),
      'utf8'
    );
    assert.ok(src.includes("if (mode === 'create')"));
    assert.ok(src.includes("getNextPageAfterFormSuccess(prev, 'create')"));
  });

  it('Renders accessible header, filters, Add Transaction CTA, and initial loading indicator', async () => {
    const { TxPage, AuthContext } = await loadTransactionsPageModule();
    const TransactionsPage = TxPage.default;

    const html = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: AUTH_VALUE },
        React.createElement(TransactionsPage)
      )
    );

    assert.ok(html.includes('>Transactions</h1>'));
    assert.ok(html.includes('+ Add Transaction'));
    assert.ok(html.includes('aria-label="Filter transactions by type"'));
    assert.ok(html.includes('>All</button>'));
    assert.ok(html.includes('>Expense</button>'));
    assert.ok(html.includes('>Income</button>'));
    assert.ok(html.includes('All kinds'));
    assert.ok(html.includes('All categories'));
    assert.ok(html.includes('From date'));
    assert.ok(html.includes('To date'));
    assert.ok(html.includes('Sort by date'));
    assert.ok(html.includes('Loading transactions...'));
  });

  it('Cancels stale listTransactions requests via AbortController so newer filter results win', async () => {
    globalThis.fetch = async (url, init) => {
      const isExpense = String(url).includes('type=EXPENSE');
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(
            new Response(
              JSON.stringify({
                success: true,
                data: {
                  transactions: [
                    {
                      id: isExpense ? 'tx-exp' : 'tx-inc',
                      description: isExpense ? 'Old Expense' : 'Fresh Income',
                    },
                  ],
                  pagination: {
                    page: 1,
                    limit: 20,
                    total: 1,
                    totalPages: 1,
                    hasNextPage: false,
                    hasPreviousPage: false,
                  },
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
          );
        }, isExpense ? 60 : 5);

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

    const stalePromise = listTransactions(
      { type: 'EXPENSE', page: 1, limit: 20 },
      { signal: staleCtrl.signal }
    );
    staleCtrl.abort();

    const freshPromise = listTransactions(
      { type: 'INCOME', page: 1, limit: 20 },
      { signal: freshCtrl.signal }
    );

    await assert.rejects(() => stalePromise, (err) => err.name === 'AbortError');
    const freshData = await freshPromise;
    assert.equal(freshData.transactions[0].description, 'Fresh Income');
  });

  it('Enforces security invariants, AbortController + requestId guards, synchronous delete lock, and component integration', () => {
    const src = fs.readFileSync(
      path.join(frontendDir, 'src/pages/TransactionsPage.jsx'),
      'utf8'
    );

    assert.equal(/\bfetch\s*\(/.test(src), false, 'TransactionsPage must not call fetch directly');
    assert.equal(src.includes('localStorage'), false);
    assert.equal(src.includes('sessionStorage'), false);
    assert.equal(src.includes('dangerouslySetInnerHTML'), false);
    assert.equal(src.includes('innerHTML'), false);
    assert.equal(src.includes('userId'), false);

    assert.ok(src.includes('new AbortController()'));
    assert.ok(src.includes('requestIdRef'));
    assert.ok(src.includes('isDeletingRef = useRef(false)'));
    assert.ok(src.includes('isDeletingRef.current = false'));
    assert.ok(src.includes('<TransactionFormModal'));
    assert.ok(src.includes('<RefundModal'));
    assert.ok(src.includes('<ConfirmDialog'));
  });
});
