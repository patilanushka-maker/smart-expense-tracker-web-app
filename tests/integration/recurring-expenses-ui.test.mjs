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
    export * as RecurringSvc from './src/services/recurringExpenseService.js';
    export { clearCsrfToken } from './src/services/apiClient.js';
    export * as RecurringModal from './src/components/RecurringExpenseFormModal.jsx';
    export * as RecurringPage from './src/pages/RecurringPage.jsx';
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

describe('Phase 4 Step 5.4 — Recurring Expenses Frontend-to-Backend Integration', () => {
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

    const email = `int.recurring.ui.${crypto.randomBytes(4).toString('hex')}@example.test`;
    const user = await bundle.AuthSvc.registerUser({
      name: 'Recurring UI Integration Tester',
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
      await prisma.recurringExpense.deleteMany({ where: { userId } });
      await prisma.category.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('Verifies create, list/filter, edit, activate/deactivate, unused delete, and linked deactivate while keeping linked transactions intact', async () => {
    const { CategorySvc, TxSvc, RecurringSvc, RecurringModal, RecurringPage } =
      bundle;

    // 1. Create EXPENSE category
    const housingCat = await CategorySvc.createCategory({
      name: 'Housing',
      type: 'EXPENSE',
      color: '#3B82F6',
    });

    // 2. Create recurring expenses via RecurringExpenseFormModal payload builder
    const rentPayload = RecurringModal.buildRecurringCreatePayload({
      title: 'Apartment Rent',
      amount: '18500.50',
      currency: 'INR',
      frequency: 'MONTHLY',
      categoryId: housingCat.id,
      startDate: '2026-04-01',
      nextDueDate: '', // omitted -> backend defaults to startDate
      endDate: '2027-03-31',
      description: 'Monthly lease',
      isActive: true,
    });
    assert.equal('nextDueDate' in rentPayload, false);
    const createdRent = await RecurringSvc.createRecurringExpense(rentPayload);
    assert.equal(createdRent.title, 'Apartment Rent');
    assert.equal(createdRent.amount, '18500.50');
    assert.equal(createdRent.startDate, '2026-04-01');
    assert.equal(createdRent.nextDueDate, '2026-04-01');
    assert.equal(createdRent.endDate, '2027-03-31');
    assert.equal(createdRent.isActive, true);

    const backupPayload = RecurringModal.buildRecurringCreatePayload({
      title: 'Cloud Backup',
      amount: '250.00',
      currency: 'INR',
      frequency: 'WEEKLY',
      categoryId: '',
      startDate: '2026-04-02',
      nextDueDate: '2026-04-09',
      endDate: '',
      description: '',
      isActive: true,
    });
    const createdBackup =
      await RecurringSvc.createRecurringExpense(backupPayload);
    assert.equal(createdBackup.categoryId, null);
    assert.equal(createdBackup.endDate, null);

    // 3. List and filter (unfiltered, frequency, active/inactive)
    const allItems = await RecurringSvc.listRecurringExpenses();
    assert.equal(allItems.length, 2);

    const monthlyOnly = await RecurringSvc.listRecurringExpenses(
      RecurringPage.buildRecurringListFilters({
        statusFilter: 'active',
        frequencyFilter: 'MONTHLY',
      })
    );
    assert.equal(monthlyOnly.length, 1);
    assert.equal(monthlyOnly[0].id, createdRent.id);

    // Render returned items through RecurringExpensesContent
    const renderedHtml = renderToStaticMarkup(
      React.createElement(RecurringPage.RecurringExpensesContent, {
        items: allItems,
        hasActiveFilters: false,
        hasLoadedOnce: true,
        isLoading: false,
        loadError: '',
      })
    );
    assert.ok(renderedHtml.includes('Apartment Rent'));
    assert.ok(renderedHtml.includes('18500.50 INR'));
    assert.ok(renderedHtml.includes('Housing'));
    assert.ok(renderedHtml.includes('Cloud Backup'));
    assert.ok(renderedHtml.includes('Uncategorized'));
    assert.ok(renderedHtml.includes('No end date'));

    // 4. Edit fields via buildRecurringPatchPayload (update amount, clear description & endDate)
    const editPatch = RecurringModal.buildRecurringPatchPayload(createdRent, {
      title: 'Apartment Rent',
      amount: '19000.75',
      currency: 'INR',
      frequency: 'MONTHLY',
      categoryId: housingCat.id,
      startDate: '2026-04-01',
      nextDueDate: '2026-05-01',
      endDate: '',
      description: '',
      isActive: true,
    });
    assert.deepEqual(editPatch, {
      amount: '19000.75',
      nextDueDate: '2026-05-01',
      endDate: null,
      description: null,
    });
    const updatedRent = await RecurringSvc.updateRecurringExpense(
      createdRent.id,
      editPatch
    );
    assert.equal(updatedRent.amount, '19000.75');
    assert.equal(updatedRent.nextDueDate, '2026-05-01');
    assert.equal(updatedRent.endDate, null);
    assert.equal(updatedRent.description, null);

    // 5. Activate / deactivate via executeToggleRecurringActive
    const togglingIdsRef = { current: new Set() };
    let toggleMsg = '';
    const deactRes = await RecurringPage.executeToggleRecurringActive({
      item: updatedRent,
      togglingIdsRef,
      isMountedRef: { current: true },
      setTogglingIds: () => {},
      setActionError: () => {},
      setSuccessMessage: (m) => {
        toggleMsg = m;
      },
      triggerRefresh: () => {},
    });
    assert.equal(deactRes.status, 'success');
    assert.equal(deactRes.recurringExpense.isActive, false);
    assert.equal(toggleMsg, '"Apartment Rent" deactivated successfully.');

    const inactiveList = await RecurringSvc.listRecurringExpenses({
      isActive: false,
    });
    assert.equal(inactiveList.length, 1);
    assert.equal(inactiveList[0].id, updatedRent.id);

    const reactRes = await RecurringPage.executeToggleRecurringActive({
      item: deactRes.recurringExpense,
      togglingIdsRef,
      isMountedRef: { current: true },
      setTogglingIds: () => {},
      setActionError: () => {},
      setSuccessMessage: (m) => {
        toggleMsg = m;
      },
      triggerRefresh: () => {},
    });
    assert.equal(reactRes.status, 'success');
    assert.equal(reactRes.recurringExpense.isActive, true);
    assert.equal(toggleMsg, '"Apartment Rent" activated successfully.');

    // 6. Delete unused record (Cloud Backup) -> action: "deleted"
    let deleteMsg = '';
    const unusedDel = await RecurringPage.executeRecurringDelete({
      deleteTarget: createdBackup,
      isDeletingRef: { current: false },
      isMountedRef: { current: true },
      setIsDeleting: () => {},
      setDeleteError: () => {},
      setDeleteTarget: () => {},
      setSuccessMessage: (m) => {
        deleteMsg = m;
      },
      triggerRefresh: () => {},
    });
    assert.equal(unusedDel.status, 'success');
    assert.equal(unusedDel.result.action, 'deleted');
    assert.equal(deleteMsg, '"Cloud Backup" deleted successfully.');

    // 7. Link a real transaction to Apartment Rent, then DELETE -> action: "deactivated" & transaction intact
    const linkedTx = await TxSvc.createTransaction({
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '19000.75',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      transactionDate: '2026-04-05',
      description: 'April Rent Payment',
      categoryId: housingCat.id,
      recurringExpenseId: updatedRent.id,
    });
    assert.equal(linkedTx.recurringExpenseId, updatedRent.id);

    const linkedDel = await RecurringPage.executeRecurringDelete({
      deleteTarget: reactRes.recurringExpense,
      isDeletingRef: { current: false },
      isMountedRef: { current: true },
      setIsDeleting: () => {},
      setDeleteError: () => {},
      setDeleteTarget: () => {},
      setSuccessMessage: (m) => {
        deleteMsg = m;
      },
      triggerRefresh: () => {},
    });
    assert.equal(linkedDel.status, 'success');
    assert.equal(linkedDel.result.action, 'deactivated');
    assert.equal(linkedDel.result.recurringExpense.isActive, false);
    assert.ok(deleteMsg.includes('deactivated'));
    assert.equal(deleteMsg.includes('deleted'), false);

    // Confirm linked transaction remains completely intact in PostgreSQL
    const txAfter = await TxSvc.listTransactions({ page: 1, limit: 10 });
    assert.equal(txAfter.transactions.length, 1);
    assert.equal(txAfter.transactions[0].id, linkedTx.id);
    assert.equal(txAfter.transactions[0].recurringExpenseId, updatedRent.id);
    assert.equal(txAfter.transactions[0].originalAmount, '19000.75');
  });
});
