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

async function loadFrontendModules() {
  const entryCode = `
    export * as TxModal from './src/components/TransactionFormModal.jsx';
    export * as RefundModalMod from './src/components/RefundModal.jsx';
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
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

const CAT_EXP_ACTIVE = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Groceries',
  type: 'EXPENSE',
  isArchived: false,
};
const CAT_INC_ACTIVE = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Salary',
  type: 'INCOME',
  isArchived: false,
};
const CAT_EXP_ARCHIVED = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Old Travel',
  type: 'EXPENSE',
  isArchived: true,
};
const CAT_EXP_OTHER_ARCHIVED = {
  id: '44444444-4444-4444-8444-444444444444',
  name: 'Legacy Dining',
  type: 'EXPENSE',
  isArchived: true,
};

const AUTH_VALUE = {
  user: { id: 'u1', name: 'Test User', email: 't@example.test', baseCurrency: 'INR' },
  isAuthenticated: true,
  isLoading: false,
};

describe('Phase 4 Step 3.2 — TransactionFormModal & RefundModal', () => {
  it('Computes browser-local calendar date YYYY-MM-DD (never UTC toISOString shift) and validates real dates', async () => {
    const { TxModal } = await loadFrontendModules();
    const { getLocalTodayDateString, isValidDateInput } = TxModal;

    // Construct a local Date explicitly: 2026-03-01 at 00:30 local time (would be Feb 28 in UTC for positive offsets)
    const localEarlyMorning = new Date(2026, 2, 1, 0, 30, 0);
    assert.equal(getLocalTodayDateString(localEarlyMorning), '2026-03-01');

    const localYearEnd = new Date(2025, 11, 31, 23, 55, 0);
    assert.equal(getLocalTodayDateString(localYearEnd), '2025-12-31');

    assert.equal(isValidDateInput('2026-04-15'), true);
    assert.equal(isValidDateInput('2024-02-29'), true);
    assert.equal(isValidDateInput('2026-02-30'), false);
    assert.equal(isValidDateInput('2025-02-29'), false);
    assert.equal(isValidDateInput(''), false);
  });

  it('Filters active categories by type and preserves only the existing archived category in edit mode', async () => {
    const { TxModal } = await loadFrontendModules();
    const { getSelectableCategories } = TxModal;

    const allCats = [
      CAT_EXP_ACTIVE,
      CAT_INC_ACTIVE,
      CAT_EXP_ARCHIVED,
      CAT_EXP_OTHER_ARCHIVED,
    ];

    // Create mode EXPENSE: only active EXPENSE categories (zero archived)
    const expCreate = getSelectableCategories(allCats, 'EXPENSE', null);
    assert.deepEqual(
      expCreate.map((c) => c.id),
      [CAT_EXP_ACTIVE.id]
    );

    // Create mode INCOME: only active INCOME categories
    const incCreate = getSelectableCategories(allCats, 'INCOME', null);
    assert.deepEqual(
      incCreate.map((c) => c.id),
      [CAT_INC_ACTIVE.id]
    );

    // Edit mode with existing archived category: preserves THAT archived category, excludes OTHER archived ones
    const editWithArchived = getSelectableCategories(allCats, 'EXPENSE', {
      categoryId: CAT_EXP_ARCHIVED.id,
      category: CAT_EXP_ARCHIVED,
    });
    assert.deepEqual(
      editWithArchived.map((c) => c.id),
      [CAT_EXP_ARCHIVED.id, CAT_EXP_ACTIVE.id]
    );
    assert.equal(
      editWithArchived.some((c) => c.id === CAT_EXP_OTHER_ARCHIVED.id),
      false
    );
  });

  it('Builds strict create payloads for same-currency and cross-currency (with and without FX rate, never computing convertedAmount)', async () => {
    const { TxModal } = await loadFrontendModules();
    const { buildTransactionCreatePayload } = TxModal;

    // Same-currency STANDARD
    const sameCurrency = buildTransactionCreatePayload(
      {
        type: 'EXPENSE',
        kind: 'STANDARD',
        originalAmount: ' 450.50 ',
        originalCurrency: 'INR',
        exchangeRate: '84.50', // ignored when same-currency
        exchangeRateDate: '2026-04-01',
        transactionDate: '2026-04-10',
        description: '  Groceries  ',
        categoryId: CAT_EXP_ACTIVE.id,
        paymentMethod: ' UPI ',
        notes: '   ',
      },
      'INR'
    );
    assert.deepEqual(sameCurrency, {
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '450.50',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      transactionDate: '2026-04-10',
      description: 'Groceries',
      categoryId: CAT_EXP_ACTIVE.id,
      paymentMethod: 'UPI',
    });
    assert.equal('exchangeRate' in sameCurrency, false);
    assert.equal('convertedAmount' in sameCurrency, false);
    assert.equal('notes' in sameCurrency, false);

    // Cross-currency without FX rate -> omits exchangeRate (never invents 1)
    const crossNoRate = buildTransactionCreatePayload(
      {
        type: 'EXPENSE',
        kind: 'ADJUSTMENT',
        originalAmount: '-12.25',
        originalCurrency: 'USD',
        exchangeRate: '',
        exchangeRateDate: '',
        transactionDate: '2026-04-11',
        description: 'FX fee rebate',
        categoryId: '',
        paymentMethod: '',
        notes: 'Bank credit',
      },
      'INR'
    );
    assert.deepEqual(crossNoRate, {
      type: 'EXPENSE',
      kind: 'ADJUSTMENT',
      originalAmount: '-12.25',
      originalCurrency: 'USD',
      baseCurrency: 'INR',
      transactionDate: '2026-04-11',
      description: 'FX fee rebate',
      notes: 'Bank credit',
    });
    assert.equal('exchangeRate' in crossNoRate, false);

    // Cross-currency with FX rate -> sends exact rate string, never convertedAmount
    const crossWithRate = buildTransactionCreatePayload(
      {
        type: 'INCOME',
        kind: 'STANDARD',
        originalAmount: '100.00',
        originalCurrency: 'USD',
        exchangeRate: ' 84.25000000 ',
        exchangeRateDate: '2026-04-12',
        transactionDate: '2026-04-12',
        description: 'Client invoice',
        categoryId: CAT_INC_ACTIVE.id,
        paymentMethod: '',
        notes: '',
      },
      'INR'
    );
    assert.deepEqual(crossWithRate, {
      type: 'INCOME',
      kind: 'STANDARD',
      originalAmount: '100.00',
      originalCurrency: 'USD',
      baseCurrency: 'INR',
      transactionDate: '2026-04-12',
      description: 'Client invoice',
      categoryId: CAT_INC_ACTIVE.id,
      exchangeRate: '84.25000000',
      exchangeRateDate: '2026-04-12',
    });
    assert.equal('convertedAmount' in crossWithRate, false);
  });

  it('Enforces all PATCH preservation rules: omission vs explicit null, FX preservation/clearing, REFUND/parent/recurring protection', async () => {
    const { TxModal } = await loadFrontendModules();
    const { buildTransactionPatchPayload } = TxModal;

    const existingCrossFx = {
      id: 'tx-1',
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '20.00',
      originalCurrency: 'USD',
      baseCurrency: 'INR',
      exchangeRate: '84.50000000',
      exchangeRateDate: '2026-04-01',
      transactionDate: '2026-04-01',
      description: 'Cloud tool',
      categoryId: CAT_EXP_ACTIVE.id,
      paymentMethod: 'Card',
      notes: 'Monthly plan',
      recurringExpenseId: 'rec-1',
      parentTransactionId: null,
    };

    const baseForm = {
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '20.00',
      originalCurrency: 'USD',
      exchangeRate: '84.50000000',
      exchangeRateDate: '2026-04-01',
      transactionDate: '2026-04-01',
      description: 'Cloud tool',
      categoryId: CAT_EXP_ACTIVE.id,
      paymentMethod: 'Card',
      notes: 'Monthly plan',
    };

    // 1. Editing unrelated description preserves FX, notes, paymentMethod, categoryId, recurringExpenseId (omitted!)
    const unrelatedPatch = buildTransactionPatchPayload(existingCrossFx, {
      ...baseForm,
      description: 'Updated cloud tool',
    });
    assert.deepEqual(unrelatedPatch, { description: 'Updated cloud tool' });
    assert.equal('exchangeRate' in unrelatedPatch, false);
    assert.equal('exchangeRateDate' in unrelatedPatch, false);
    assert.equal('recurringExpenseId' in unrelatedPatch, false);
    assert.equal('kind' in unrelatedPatch, false);

    // 2. Deliberately clearing FX rate sends explicit null for BOTH exchangeRate and exchangeRateDate
    const clearedFxPatch = buildTransactionPatchPayload(existingCrossFx, {
      ...baseForm,
      exchangeRate: '',
      exchangeRateDate: '2026-04-01',
    });
    assert.deepEqual(clearedFxPatch, {
      exchangeRate: null,
      exchangeRateDate: null,
    });

    // 3. Switching from cross-currency back to same-currency clears stale FX fields
    const toSameCurrencyPatch = buildTransactionPatchPayload(existingCrossFx, {
      ...baseForm,
      originalCurrency: 'INR',
      exchangeRate: '',
      exchangeRateDate: '',
    });
    assert.deepEqual(toSameCurrencyPatch, {
      originalCurrency: 'INR',
      exchangeRate: null,
      exchangeRateDate: null,
    });

    // 4. Intentionally clearing nullable fields sends explicit null only for cleared fields
    const clearNullablePatch = buildTransactionPatchPayload(existingCrossFx, {
      ...baseForm,
      categoryId: '',
      notes: '   ',
    });
    assert.deepEqual(clearNullablePatch, {
      categoryId: null,
      notes: null,
    });
    assert.equal('paymentMethod' in clearNullablePatch, false);

    // 5. Editing an existing REFUND preserves type, kind, and parentTransactionId (never sent or converted to STANDARD)
    const existingRefund = {
      ...existingCrossFx,
      kind: 'REFUND',
      originalAmount: '-10.00',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      exchangeRate: '1.00000000',
      exchangeRateDate: null,
      parentTransactionId: 'parent-exp-1',
    };
    const refundEditPatch = buildTransactionPatchPayload(existingRefund, {
      type: 'INCOME', // even if tampered, must be ignored for REFUND
      kind: 'STANDARD',
      originalAmount: '-12.00',
      originalCurrency: 'INR',
      exchangeRate: '',
      exchangeRateDate: '',
      transactionDate: '2026-04-01',
      description: 'Updated refund',
      categoryId: CAT_EXP_ACTIVE.id,
      paymentMethod: 'Card',
      notes: 'Monthly plan',
    });
    assert.deepEqual(refundEditPatch, {
      originalAmount: '-12.00',
      description: 'Updated refund',
    });
    assert.equal('type' in refundEditPatch, false);
    assert.equal('kind' in refundEditPatch, false);
    assert.equal('parentTransactionId' in refundEditPatch, false);
    assert.equal('recurringExpenseId' in refundEditPatch, false);
  });

  it('Builds RefundModal payloads accurately for same-currency, cross-currency with FX, and cross-currency without FX', async () => {
    const { RefundModalMod } = await loadFrontendModules();
    const { buildRefundPayload, getRefundFxContext, resolveRefundCategoryId } =
      RefundModalMod;

    // 1. Same-currency parent expense (INR -> INR): preserves currencies, omits FX & convertedAmount
    const sameCurrencyParent = {
      id: 'parent-inr',
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '500.00',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      exchangeRate: '1.00000000',
      exchangeRateDate: null,
      transactionDate: '2026-04-04',
      description: 'Local groceries',
      categoryId: CAT_EXP_ACTIVE.id,
      category: CAT_EXP_ACTIVE,
    };
    assert.equal(getRefundFxContext(sameCurrencyParent).mode, 'same-currency');
    const sameCurrencyPayload = buildRefundPayload(sameCurrencyParent, {
      refundAmount: ' 125.50 ',
      transactionDate: '2026-04-06',
      description: 'Damaged items refund',
      notes: '',
    });
    assert.deepEqual(sameCurrencyPayload, {
      type: 'EXPENSE',
      kind: 'REFUND',
      originalAmount: '-125.50',
      originalCurrency: 'INR',
      baseCurrency: 'INR',
      transactionDate: '2026-04-06',
      description: 'Damaged items refund',
      categoryId: CAT_EXP_ACTIVE.id,
      parentTransactionId: 'parent-inr',
    });
    assert.equal(typeof sameCurrencyPayload.originalAmount, 'string');
    assert.equal('exchangeRate' in sameCurrencyPayload, false);
    assert.equal('exchangeRateDate' in sameCurrencyPayload, false);
    assert.equal('convertedAmount' in sameCurrencyPayload, false);

    // 2. Cross-currency parent WITH explicit exchangeRate & exchangeRateDate: preserves both exactly, never computes convertedAmount
    const crossWithFxParent = {
      id: 'parent-usd-fx',
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '300.00',
      originalCurrency: 'USD',
      baseCurrency: 'INR',
      exchangeRate: '84.25000000',
      exchangeRateDate: '2026-04-05',
      convertedAmount: '25275.00',
      transactionDate: '2026-04-05',
      description: 'Hotel booking',
      categoryId: CAT_EXP_ACTIVE.id,
      category: CAT_EXP_ACTIVE,
    };
    assert.deepEqual(getRefundFxContext(crossWithFxParent), {
      mode: 'cross-currency-with-fx',
      exchangeRate: '84.25000000',
      exchangeRateDate: '2026-04-05',
    });
    const crossWithFxPayload = buildRefundPayload(crossWithFxParent, {
      refundAmount: ' 75.50 ',
      transactionDate: '2026-04-08',
      description: 'Partial hotel refund',
      notes: '  Cancellation credit  ',
    });
    assert.deepEqual(crossWithFxPayload, {
      type: 'EXPENSE',
      kind: 'REFUND',
      originalAmount: '-75.50',
      originalCurrency: 'USD',
      baseCurrency: 'INR',
      exchangeRate: '84.25000000',
      exchangeRateDate: '2026-04-05',
      transactionDate: '2026-04-08',
      description: 'Partial hotel refund',
      categoryId: CAT_EXP_ACTIVE.id,
      parentTransactionId: 'parent-usd-fx',
      notes: 'Cancellation credit',
    });
    assert.equal(typeof crossWithFxPayload.originalAmount, 'string');
    assert.equal(typeof crossWithFxPayload.exchangeRate, 'string');
    assert.equal('convertedAmount' in crossWithFxPayload, false);

    // 3. Cross-currency parent WITHOUT exchangeRate: never invents a rate or convertedAmount
    const crossNoFxParent = {
      id: 'parent-eur-nofx',
      type: 'EXPENSE',
      kind: 'STANDARD',
      originalAmount: '90.00',
      originalCurrency: 'EUR',
      baseCurrency: 'INR',
      exchangeRate: null,
      exchangeRateDate: null,
      convertedAmount: null,
      transactionDate: '2026-04-05',
      description: 'Euro rail pass',
      categoryId: CAT_EXP_ACTIVE.id,
      category: CAT_EXP_ACTIVE,
    };
    assert.deepEqual(getRefundFxContext(crossNoFxParent), {
      mode: 'cross-currency-no-fx',
      exchangeRate: null,
      exchangeRateDate: null,
    });
    const crossNoFxPayload = buildRefundPayload(crossNoFxParent, {
      refundAmount: '30.00',
      transactionDate: '2026-04-09',
      description: 'Partial rail refund',
      notes: '',
    });
    assert.deepEqual(crossNoFxPayload, {
      type: 'EXPENSE',
      kind: 'REFUND',
      originalAmount: '-30.00',
      originalCurrency: 'EUR',
      baseCurrency: 'INR',
      transactionDate: '2026-04-09',
      description: 'Partial rail refund',
      categoryId: CAT_EXP_ACTIVE.id,
      parentTransactionId: 'parent-eur-nofx',
    });
    assert.equal('exchangeRate' in crossNoFxPayload, false);
    assert.equal('exchangeRateDate' in crossNoFxPayload, false);
    assert.equal('convertedAmount' in crossNoFxPayload, false);

    // Archived parent category MUST resolve to null so backend accepts the refund
    assert.equal(
      resolveRefundCategoryId({
        ...crossWithFxParent,
        categoryId: CAT_EXP_ARCHIVED.id,
        category: CAT_EXP_ARCHIVED,
      }),
      null
    );

    // Invalid/zero/negative refund amounts throw cleanly via toNegativeRefundAmountString
    assert.throws(() =>
      buildRefundPayload(crossWithFxParent, {
        refundAmount: '-20.00',
        transactionDate: '2026-04-08',
        description: 'Invalid',
        notes: '',
      })
    );
    assert.throws(() =>
      buildRefundPayload(crossWithFxParent, {
        refundAmount: '0.00',
        transactionDate: '2026-04-08',
        description: 'Invalid',
        notes: '',
      })
    );
  });

  it('Renders TransactionFormModal (create, cross-currency edit, refund edit) and RefundModal with accessible dialog semantics', async () => {
    const { TxModal, RefundModalMod, AuthContext } = await loadFrontendModules();
    const TransactionFormModal = TxModal.default;
    const RefundModal = RefundModalMod.default;

    const wrapAuth = (el) =>
      React.createElement(AuthContext.Provider, { value: AUTH_VALUE }, el);

    // Create mode: STANDARD and ADJUSTMENT options, no FX section when currency === baseCurrency (INR)
    const createHtml = renderToStaticMarkup(
      wrapAuth(
        React.createElement(TransactionFormModal, {
          isOpen: true,
          mode: 'create',
          categories: [CAT_EXP_ACTIVE, CAT_INC_ACTIVE],
        })
      )
    );
    assert.ok(createHtml.includes('role="dialog"'));
    assert.ok(createHtml.includes('aria-modal="true"'));
    assert.ok(createHtml.includes('Add transaction'));
    assert.ok(createHtml.includes('value="STANDARD"'));
    assert.ok(createHtml.includes('value="ADJUSTMENT"'));
    assert.ok(createHtml.includes('Groceries'));
    assert.equal(createHtml.includes('Salary'), false); // filtered out while EXPENSE selected
    assert.equal(createHtml.includes('Cross-currency conversion'), false);

    // Edit mode cross-currency with archived category: shows FX explanation + archived category label
    const editCrossHtml = renderToStaticMarkup(
      wrapAuth(
        React.createElement(TransactionFormModal, {
          isOpen: true,
          mode: 'edit',
          categories: [CAT_EXP_ACTIVE],
          transaction: {
            id: 'tx-2',
            type: 'EXPENSE',
            kind: 'STANDARD',
            originalAmount: '50.00',
            originalCurrency: 'USD',
            baseCurrency: 'INR',
            exchangeRate: '84.50000000',
            exchangeRateDate: '2026-04-01',
            transactionDate: '2026-04-01',
            description: 'Flight',
            categoryId: CAT_EXP_ARCHIVED.id,
            category: CAT_EXP_ARCHIVED,
          },
        })
      )
    );
    assert.ok(editCrossHtml.includes('Edit transaction'));
    assert.ok(editCrossHtml.includes('Cross-currency conversion (USD → INR)'));
    assert.ok(editCrossHtml.includes('Leaving the exchange rate blank saves this transaction without conversion'));
    assert.ok(editCrossHtml.includes('Old Travel (Archived)'));
    assert.equal(editCrossHtml.includes('name="kind"'), false); // kind preserved read-only

    // Edit mode existing REFUND: type and kind locked read-only, no parent reassignment field
    const editRefundHtml = renderToStaticMarkup(
      wrapAuth(
        React.createElement(TransactionFormModal, {
          isOpen: true,
          mode: 'edit',
          categories: [CAT_EXP_ACTIVE],
          transaction: {
            id: 'tx-ref',
            type: 'EXPENSE',
            kind: 'REFUND',
            originalAmount: '-25.00',
            originalCurrency: 'INR',
            baseCurrency: 'INR',
            transactionDate: '2026-04-09',
            description: 'Refund: Flight',
            parentTransactionId: 'tx-2',
          },
        })
      )
    );
    assert.ok(editRefundHtml.includes('Edit refund transaction'));
    assert.ok(editRefundHtml.includes('Expense (Refund)'));
    assert.ok(editRefundHtml.includes('Refund (preserved)'));
    assert.equal(editRefundHtml.includes('name="parentTransactionId"'), false);

    // RefundModal: same-currency, cross-currency with FX, and cross-currency without FX notices
    const refundHtml = renderToStaticMarkup(
      React.createElement(RefundModal, {
        isOpen: true,
        parentTransaction: {
          id: 'tx-parent',
          description: 'Laptop stand',
          originalAmount: '1500.00',
          originalCurrency: 'INR',
          baseCurrency: 'INR',
          transactionDate: '2026-04-02',
          category: CAT_EXP_ACTIVE,
        },
      })
    );
    assert.ok(refundHtml.includes('role="dialog"'));
    assert.ok(refundHtml.includes('aria-modal="true"'));
    assert.ok(refundHtml.includes('Record refund'));
    assert.ok(refundHtml.includes('Laptop stand'));
    assert.ok(refundHtml.includes('1500.00'));
    assert.ok(refundHtml.includes('2026-04-02'));
    assert.ok(refundHtml.includes('Refund amount (INR)'));
    assert.equal(refundHtml.includes('Preserving parent exchange rate'), false);
    assert.equal(refundHtml.includes('no stored exchange rate'), false);

    const refundWithFxHtml = renderToStaticMarkup(
      React.createElement(RefundModal, {
        isOpen: true,
        parentTransaction: {
          id: 'tx-parent-fx',
          description: 'US SaaS plan',
          originalAmount: '50.00',
          originalCurrency: 'USD',
          baseCurrency: 'INR',
          exchangeRate: '84.50000000',
          exchangeRateDate: '2026-04-02',
          transactionDate: '2026-04-02',
          category: CAT_EXP_ACTIVE,
        },
      })
    );
    assert.ok(refundWithFxHtml.includes('Preserving parent exchange rate'));
    assert.ok(refundWithFxHtml.includes('84.50000000'));
    assert.ok(refundWithFxHtml.includes('2026-04-02'));

    const refundNoFxHtml = renderToStaticMarkup(
      React.createElement(RefundModal, {
        isOpen: true,
        parentTransaction: {
          id: 'tx-parent-nofx',
          description: 'Euro ticket',
          originalAmount: '40.00',
          originalCurrency: 'EUR',
          baseCurrency: 'INR',
          exchangeRate: null,
          exchangeRateDate: null,
          transactionDate: '2026-04-02',
          category: CAT_EXP_ACTIVE,
        },
      })
    );
    assert.ok(refundNoFxHtml.includes('no stored exchange rate'));
    assert.ok(refundNoFxHtml.includes('No rate will be invented'));
    assert.ok(refundNoFxHtml.includes('will not reduce INR budgets or reports'));
  });

  it('Enforces security invariants, synchronous useRef locks, Escape/Tab handlers, and zero direct fetch/storage/float-conversion', () => {
    const txModalSrc = fs.readFileSync(
      path.join(frontendDir, 'src/components/TransactionFormModal.jsx'),
      'utf8'
    );
    const refundModalSrc = fs.readFileSync(
      path.join(frontendDir, 'src/components/RefundModal.jsx'),
      'utf8'
    );

    for (const [name, src] of [
      ['TransactionFormModal.jsx', txModalSrc],
      ['RefundModal.jsx', refundModalSrc],
    ]) {
      assert.equal(/\bfetch\s*\(/.test(src), false, `${name} must not call fetch directly`);
      assert.equal(src.includes('localStorage'), false, `${name} must not use localStorage`);
      assert.equal(src.includes('sessionStorage'), false, `${name} must not use sessionStorage`);
      assert.equal(src.includes('dangerouslySetInnerHTML'), false, `${name} must not use dangerouslySetInnerHTML`);
      const nonCommentSrc = src
        .split('\n')
        .filter((line) => {
          const t = line.trim();
          return !t.startsWith('//') && !t.startsWith('*');
        })
        .join('\n');
      assert.equal(nonCommentSrc.includes('toISOString'), false, `${name} must not call toISOString for local date default`);
      assert.ok(src.includes('isSubmittingRef = useRef(false)'), `${name} must use synchronous useRef lock`);
      assert.ok(src.includes('isSubmittingRef.current = false'), `${name} must release lock in finally`);
      assert.ok(src.includes("event.key === 'Escape'"), `${name} must support Escape key`);
      assert.ok(src.includes("event.key === 'Tab'"), `${name} must trap Tab focus`);
      assert.ok(src.includes("document.body.style.overflow = 'hidden'"), `${name} must lock background scroll`);
    }
  });
});
