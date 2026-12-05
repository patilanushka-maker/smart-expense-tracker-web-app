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

async function loadBudgetModalModules() {
  const entryCode = `
    export * as BudgetModalMod from './src/components/BudgetFormModal.jsx';
    export { default as ErrorBanner } from './src/components/ErrorBanner.jsx';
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

const CAT_EXP_GROCERIES = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Groceries',
  type: 'EXPENSE',
  isArchived: false,
};
const CAT_EXP_RENT = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Rent',
  type: 'EXPENSE',
  isArchived: false,
};
const CAT_INC_SALARY = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Salary',
  type: 'INCOME',
  isArchived: false,
};
const CAT_EXP_ARCHIVED_OLD_TRAVEL = {
  id: '44444444-4444-4444-8444-444444444444',
  name: 'Old Travel',
  type: 'EXPENSE',
  isArchived: true,
};
const CAT_EXP_ARCHIVED_OTHER = {
  id: '55555555-5555-4555-8555-555555555555',
  name: 'Legacy Dining',
  type: 'EXPENSE',
  isArchived: true,
};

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

describe('Phase 4 Step 4.3 — BudgetFormModal Component & Submission Tests', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('Initializes create-mode defaults with selected month/year, user base currency, and threshold 80, and populates edit-mode from summary-independent budget fields', async () => {
    const { BudgetModalMod } = await loadBudgetModalModules();
    const { createInitialBudgetFormState } = BudgetModalMod;

    // Create mode with parent-selected month/year and user base currency
    const createState = createInitialBudgetFormState({
      isEditMode: false,
      defaultMonth: 4,
      defaultYear: 2026,
      defaultCurrency: 'USD',
    });
    assert.deepEqual(createState, {
      month: '4',
      year: '2026',
      limitAmount: '',
      currency: 'USD',
      scope: 'category',
      categoryId: '',
      alertThresholdPercent: '80',
    });

    // Create mode falls back to local current month/year when omitted
    const fixedLocalDate = new Date(2026, 10, 15, 0, 15, 0); // Nov 15, 2026 local
    const fallbackState = createInitialBudgetFormState({
      isEditMode: false,
      defaultCurrency: 'INR',
      now: fixedLocalDate,
    });
    assert.equal(fallbackState.month, '11');
    assert.equal(fallbackState.year, '2026');
    assert.equal(fallbackState.currency, 'INR');
    assert.equal(fallbackState.alertThresholdPercent, '80');

    // Edit mode populates every field from summary-independent properties (ignoring summary)
    const editCategoryState = createInitialBudgetFormState({
      isEditMode: true,
      defaultMonth: 1,
      defaultYear: 2025,
      defaultCurrency: 'INR',
      budget: {
        id: 'budget-1',
        categoryId: CAT_EXP_GROCERIES.id,
        scope: 'category',
        month: 7,
        year: 2026,
        limitAmount: '12500.75',
        currency: 'EUR',
        alertThresholdPercent: 90,
        category: CAT_EXP_GROCERIES,
        summary: {
          limitAmount: '99999.99', // intentionally different to prove summary is not used
          spentAmount: '3000.00',
          alertThresholdPercent: 50,
        },
      },
    });
    assert.deepEqual(editCategoryState, {
      month: '7',
      year: '2026',
      limitAmount: '12500.75',
      currency: 'EUR',
      scope: 'category',
      categoryId: CAT_EXP_GROCERIES.id,
      alertThresholdPercent: '90',
    });

    // Edit mode for overall budget (categoryId: null) selects overall scope
    const editOverallState = createInitialBudgetFormState({
      isEditMode: true,
      budget: {
        id: 'budget-overall',
        categoryId: null,
        scope: 'overall',
        month: 8,
        year: 2026,
        limitAmount: '50000.00',
        currency: 'INR',
        alertThresholdPercent: 75,
        category: null,
      },
    });
    assert.deepEqual(editOverallState, {
      month: '8',
      year: '2026',
      limitAmount: '50000.00',
      currency: 'INR',
      scope: 'overall',
      categoryId: '',
      alertThresholdPercent: '75',
    });
  });

  it('Preserves existing archived category during editing without offering archived or INCOME categories for new assignments', async () => {
    const { BudgetModalMod } = await loadBudgetModalModules();
    const { getSelectableBudgetCategories } = BudgetModalMod;

    const mixedCategories = [
      CAT_EXP_GROCERIES,
      CAT_EXP_RENT,
      CAT_INC_SALARY,
      CAT_EXP_ARCHIVED_OLD_TRAVEL,
      CAT_EXP_ARCHIVED_OTHER,
    ];

    // Create mode: ONLY active EXPENSE categories (no INCOME, no archived)
    const forCreate = getSelectableBudgetCategories(mixedCategories, null);
    assert.deepEqual(
      forCreate.map((c) => c.id),
      [CAT_EXP_GROCERIES.id, CAT_EXP_RENT.id]
    );

    // Edit mode where normal list excludes archived categories: retains ONLY budget.category
    const activeOnlyList = [CAT_EXP_GROCERIES, CAT_EXP_RENT];
    const forEditArchived = getSelectableBudgetCategories(activeOnlyList, {
      id: 'budget-arch',
      categoryId: CAT_EXP_ARCHIVED_OLD_TRAVEL.id,
      category: CAT_EXP_ARCHIVED_OLD_TRAVEL,
    });
    assert.deepEqual(
      forEditArchived.map((c) => c.id),
      [
        CAT_EXP_ARCHIVED_OLD_TRAVEL.id,
        CAT_EXP_GROCERIES.id,
        CAT_EXP_RENT.id,
      ]
    );

    // Edit mode with mixed list: STILL excludes unrelated archived categories
    const forEditArchivedMixed = getSelectableBudgetCategories(mixedCategories, {
      id: 'budget-arch',
      categoryId: CAT_EXP_ARCHIVED_OLD_TRAVEL.id,
      category: CAT_EXP_ARCHIVED_OLD_TRAVEL,
    });
    assert.equal(
      forEditArchivedMixed.some((c) => c.id === CAT_EXP_ARCHIVED_OTHER.id),
      false
    );
    assert.equal(
      forEditArchivedMixed.some((c) => c.id === CAT_INC_SALARY.id),
      false
    );
  });

  it('Builds exact POST and PATCH payloads: decimal strings, JSON integers, explicit categoryId: null on category->overall switch, and PATCH omission semantics', async () => {
    const { BudgetModalMod } = await loadBudgetModalModules();
    const { buildBudgetCreatePayload, buildBudgetPatchPayload } = BudgetModalMod;

    // 1. Create category budget: exact decimal string + integer fields
    const createCat = buildBudgetCreatePayload({
      month: '4',
      year: '2026',
      limitAmount: ' 999999999999.99 ',
      currency: 'INR',
      scope: 'category',
      categoryId: CAT_EXP_GROCERIES.id,
      alertThresholdPercent: '85',
    });
    assert.deepEqual(createCat, {
      month: 4,
      year: 2026,
      limitAmount: '999999999999.99',
      currency: 'INR',
      categoryId: CAT_EXP_GROCERIES.id,
      alertThresholdPercent: 85,
    });
    assert.equal(typeof createCat.limitAmount, 'string');
    assert.equal(Number.isInteger(createCat.month), true);
    assert.equal(Number.isInteger(createCat.year), true);
    assert.equal(Number.isInteger(createCat.alertThresholdPercent), true);
    assert.equal('userId' in createCat, false);
    assert.equal('scope' in createCat, false);

    // 2. Create overall budget: explicit categoryId: null
    const createOverall = buildBudgetCreatePayload({
      month: '12',
      year: '2026',
      limitAmount: '50000.00',
      currency: 'INR',
      scope: 'overall',
      categoryId: CAT_EXP_GROCERIES.id, // ignored when overall scope is chosen
      alertThresholdPercent: '80',
    });
    assert.equal(createOverall.categoryId, null);
    assert.equal('categoryId' in createOverall, true);

    // 3. Edit: switching category budget -> overall sends explicit categoryId: null and omits unchanged fields
    const existingCategoryBudget = {
      id: 'b-cat-1',
      month: 4,
      year: 2026,
      limitAmount: '5000.00',
      currency: 'INR',
      categoryId: CAT_EXP_GROCERIES.id,
      alertThresholdPercent: 80,
      category: CAT_EXP_GROCERIES,
    };
    const switchToOverallPatch = buildBudgetPatchPayload(existingCategoryBudget, {
      month: '4',
      year: '2026',
      limitAmount: '5000.00',
      currency: 'INR',
      scope: 'overall',
      categoryId: CAT_EXP_GROCERIES.id,
      alertThresholdPercent: '80',
    });
    assert.deepEqual(switchToOverallPatch, { categoryId: null });
    assert.equal(Object.keys(switchToOverallPatch).length, 1);

    // 4. Edit: existing overall budget preserves categoryId: null via PATCH omission when editing limit only
    const existingOverallBudget = {
      id: 'b-overall-1',
      month: 4,
      year: 2026,
      limitAmount: '30000.00',
      currency: 'INR',
      categoryId: null,
      alertThresholdPercent: 80,
      category: null,
    };
    const editOverallLimitPatch = buildBudgetPatchPayload(existingOverallBudget, {
      month: '4',
      year: '2026',
      limitAmount: '35000.50',
      currency: 'INR',
      scope: 'overall',
      categoryId: '',
      alertThresholdPercent: '80',
    });
    assert.deepEqual(editOverallLimitPatch, { limitAmount: '35000.50' });
    assert.equal('categoryId' in editOverallLimitPatch, false);
    assert.equal('month' in editOverallLimitPatch, false);
    assert.equal('year' in editOverallLimitPatch, false);
    assert.equal('currency' in editOverallLimitPatch, false);
    assert.equal('alertThresholdPercent' in editOverallLimitPatch, false);

    // 5. Edit: existing budget with archived category omits categoryId when updating threshold only
    const existingArchivedBudget = {
      id: 'b-arch-1',
      month: 4,
      year: 2026,
      limitAmount: '8000.00',
      currency: 'INR',
      categoryId: CAT_EXP_ARCHIVED_OLD_TRAVEL.id,
      alertThresholdPercent: 80,
      category: CAT_EXP_ARCHIVED_OLD_TRAVEL,
    };
    const editArchivedThresholdPatch = buildBudgetPatchPayload(
      existingArchivedBudget,
      {
        month: '4',
        year: '2026',
        limitAmount: '8000.00',
        currency: 'INR',
        scope: 'category',
        categoryId: CAT_EXP_ARCHIVED_OLD_TRAVEL.id,
        alertThresholdPercent: '95',
      }
    );
    assert.deepEqual(editArchivedThresholdPatch, { alertThresholdPercent: 95 });
    assert.equal(Number.isInteger(editArchivedThresholdPatch.alertThresholdPercent), true);
    assert.equal('categoryId' in editArchivedThresholdPatch, false);
  });

  it('Validates required fields and ranges strictly without silently rounding or truncating invalid values', async () => {
    const { BudgetModalMod } = await loadBudgetModalModules();
    const { validateBudgetFormState } = BudgetModalMod;

    // Missing required fields in category scope
    const emptyErrors = validateBudgetFormState({
      month: '',
      year: '',
      limitAmount: '   ',
      currency: '',
      scope: 'category',
      categoryId: '',
      alertThresholdPercent: '',
    });
    assert.ok(emptyErrors.month);
    assert.ok(emptyErrors.year);
    assert.ok(emptyErrors.limitAmount);
    assert.ok(emptyErrors.currency);
    assert.ok(emptyErrors.categoryId);
    assert.ok(emptyErrors.alertThresholdPercent);

    // Invalid ranges & decimal non-integers (must reject, never silently truncate/round)
    const invalidRangeErrors = validateBudgetFormState({
      month: '13',
      year: '2026.5',
      limitAmount: '0.00',
      currency: 'INR',
      scope: 'overall',
      categoryId: '',
      alertThresholdPercent: '80.5',
    });
    assert.ok(invalidRangeErrors.month);
    assert.ok(invalidRangeErrors.year);
    assert.ok(invalidRangeErrors.limitAmount);
    assert.ok(invalidRangeErrors.alertThresholdPercent);
    assert.equal(invalidRangeErrors.categoryId, undefined); // not required for overall scope

    // Out-of-bounds year, threshold, negative/3-decimal limitAmount
    const moreInvalid = validateBudgetFormState({
      month: '0',
      year: '1999',
      limitAmount: '100.123',
      currency: 'INR',
      scope: 'overall',
      categoryId: '',
      alertThresholdPercent: '101',
    });
    assert.ok(moreInvalid.month);
    assert.ok(moreInvalid.year);
    assert.ok(moreInvalid.limitAmount);
    assert.ok(moreInvalid.alertThresholdPercent);

    // Negative limit rejected
    const negLimit = validateBudgetFormState({
      month: '4',
      year: '2026',
      limitAmount: '-50.00',
      currency: 'INR',
      scope: 'overall',
      categoryId: '',
      alertThresholdPercent: '80',
    });
    assert.ok(negLimit.limitAmount);

    // Valid overall & category forms produce zero errors
    assert.deepEqual(
      validateBudgetFormState({
        month: '4',
        year: '2026',
        limitAmount: '5000.50',
        currency: 'INR',
        scope: 'overall',
        categoryId: '',
        alertThresholdPercent: '100',
      }),
      {}
    );
    assert.deepEqual(
      validateBudgetFormState({
        month: '1',
        year: '2000',
        limitAmount: '0.01',
        currency: 'USD',
        scope: 'category',
        categoryId: CAT_EXP_GROCERIES.id,
        alertThresholdPercent: '1',
      }),
      {}
    );
  });

  it('Executes successful create and edit callbacks through budgetService and handles no-change edits without sending an empty PATCH', async () => {
    const { BudgetModalMod, clearCsrfToken } = await loadBudgetModalModules();
    const { executeBudgetSubmit } = BudgetModalMod;
    clearCsrfToken();

    const requests = [];
    globalThis.fetch = async (url, init = {}) => {
      const urlStr = String(url);
      if (urlStr.endsWith('/auth/csrf-token')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-test-token' },
        });
      }
      requests.push({
        url: urlStr,
        method: init.method,
        body: init.body ? JSON.parse(init.body) : null,
      });
      if (init.method === 'POST') {
        return jsonResponse(
          {
            success: true,
            data: {
              budget: {
                id: 'created-budget-1',
                ...JSON.parse(init.body),
                scope: 'category',
              },
            },
          },
          201
        );
      }
      return jsonResponse({
        success: true,
        data: {
          budget: {
            id: 'existing-budget-1',
            month: 4,
            year: 2026,
            limitAmount: '5000.00',
            currency: 'INR',
            categoryId: null,
            scope: 'overall',
            alertThresholdPercent: 80,
          },
        },
      });
    };

    const successCalls = [];
    const submittingHistory = [];
    let errorMessage = '';
    let fieldErrors = {};
    let generalErrors = [];
    const isSubmittingRef = { current: false };
    const isMountedRef = { current: true };

    // 1. Successful create
    const createResult = await executeBudgetSubmit({
      isEditMode: false,
      budget: null,
      formState: {
        month: '4',
        year: '2026',
        limitAmount: '5000.25',
        currency: 'INR',
        scope: 'category',
        categoryId: CAT_EXP_GROCERIES.id,
        alertThresholdPercent: '80',
      },
      isSubmittingRef,
      isMountedRef,
      setIsSubmitting: (v) => submittingHistory.push(v),
      setErrorMessage: (v) => {
        errorMessage = v;
      },
      setFieldErrors: (v) => {
        fieldErrors = v;
      },
      setGeneralErrors: (v) => {
        generalErrors = v;
      },
      onSuccess: (saved, actionMode) => successCalls.push({ saved, actionMode }),
    });

    assert.equal(createResult.status, 'success');
    assert.deepEqual(submittingHistory, [true, false]);
    assert.equal(isSubmittingRef.current, false);
    assert.equal(errorMessage, '');
    assert.deepEqual(fieldErrors, {});
    assert.deepEqual(generalErrors, []);
    assert.equal(successCalls.length, 1);
    assert.equal(successCalls[0].actionMode, 'create');
    assert.equal(successCalls[0].saved.id, 'created-budget-1');
    assert.equal(requests[0].method, 'POST');
    assert.deepEqual(requests[0].body, {
      month: 4,
      year: 2026,
      limitAmount: '5000.25',
      currency: 'INR',
      categoryId: CAT_EXP_GROCERIES.id,
      alertThresholdPercent: 80,
    });

    // 2. Successful edit switching category -> overall sends explicit categoryId: null
    const editResult = await executeBudgetSubmit({
      isEditMode: true,
      budget: {
        id: 'existing-budget-1',
        month: 4,
        year: 2026,
        limitAmount: '5000.00',
        currency: 'INR',
        categoryId: CAT_EXP_GROCERIES.id,
        alertThresholdPercent: 80,
      },
      formState: {
        month: '4',
        year: '2026',
        limitAmount: '5000.00',
        currency: 'INR',
        scope: 'overall',
        categoryId: CAT_EXP_GROCERIES.id,
        alertThresholdPercent: '80',
      },
      isSubmittingRef,
      isMountedRef,
      setIsSubmitting: () => {},
      setErrorMessage: (v) => {
        errorMessage = v;
      },
      setFieldErrors: () => {},
      setGeneralErrors: () => {},
      onSuccess: (saved, actionMode) => successCalls.push({ saved, actionMode }),
    });

    assert.equal(editResult.status, 'success');
    assert.equal(successCalls.length, 2);
    assert.equal(successCalls[1].actionMode, 'edit');
    assert.equal(requests[1].method, 'PATCH');
    assert.deepEqual(requests[1].body, { categoryId: null });

    // 3. No-change edit does not send an empty PATCH
    const noChangeResult = await executeBudgetSubmit({
      isEditMode: true,
      budget: {
        id: 'existing-budget-1',
        month: 4,
        year: 2026,
        limitAmount: '5000.00',
        currency: 'INR',
        categoryId: null,
        alertThresholdPercent: 80,
      },
      formState: {
        month: '4',
        year: '2026',
        limitAmount: '5000.00',
        currency: 'INR',
        scope: 'overall',
        categoryId: '',
        alertThresholdPercent: '80',
      },
      isSubmittingRef,
      isMountedRef,
      setIsSubmitting: () => {},
      setErrorMessage: (v) => {
        errorMessage = v;
      },
      setFieldErrors: () => {},
      setGeneralErrors: () => {},
      onSuccess: () => {
        throw new Error('onSuccess must not be called when no changes exist');
      },
    });
    assert.equal(noChangeResult.status, 'no_changes');
    assert.equal(errorMessage, 'No changes to save.');
    assert.equal(requests.length, 2);
  });

  it('Preserves entered form values and displays backend ApiError on failure, prevents duplicate concurrent submissions, and avoids state updates after unmount', async () => {
    const { BudgetModalMod, ErrorBanner, clearCsrfToken } =
      await loadBudgetModalModules();
    const { executeBudgetSubmit } = BudgetModalMod;
    clearCsrfToken();

    // 1. API failure (409 duplicate budget + field error) preserves entered formState and surfaces ErrorBanner content
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-err-token' },
        });
      }
      return jsonResponse(
        {
          success: false,
          message: 'A budget for this category, month, and year already exists',
          errors: [
            { field: 'categoryId', message: 'Duplicate category budget' },
            { field: 'nonMapped', message: 'Check existing April 2026 budgets' },
          ],
        },
        409
      );
    };

    const enteredFormState = {
      month: '4',
      year: '2026',
      limitAmount: '15000.50',
      currency: 'INR',
      scope: 'category',
      categoryId: CAT_EXP_GROCERIES.id,
      alertThresholdPercent: '85',
    };
    const snapshotBefore = { ...enteredFormState };
    let errorMessage = '';
    let fieldErrors = {};
    let generalErrors = [];
    let onSuccessCalled = false;
    const isSubmittingRef = { current: false };
    const isMountedRef = { current: true };

    const failResult = await executeBudgetSubmit({
      isEditMode: false,
      budget: null,
      formState: enteredFormState,
      isSubmittingRef,
      isMountedRef,
      setIsSubmitting: () => {},
      setErrorMessage: (v) => {
        errorMessage = v;
      },
      setFieldErrors: (v) => {
        fieldErrors = v;
      },
      setGeneralErrors: (v) => {
        generalErrors = v;
      },
      onSuccess: () => {
        onSuccessCalled = true;
      },
    });

    assert.equal(failResult.status, 'error');
    assert.equal(onSuccessCalled, false);
    assert.equal(isSubmittingRef.current, false);
    assert.deepEqual(enteredFormState, snapshotBefore); // entered values preserved untouched
    assert.equal(
      errorMessage,
      'A budget for this category, month, and year already exists'
    );
    assert.deepEqual(fieldErrors, { categoryId: 'Duplicate category budget' });
    assert.deepEqual(generalErrors, [
      { field: 'nonMapped', message: 'Check existing April 2026 budgets' },
    ]);

    const bannerHtml = renderToStaticMarkup(
      React.createElement(ErrorBanner, {
        message: errorMessage,
        errors: generalErrors,
      })
    );
    assert.ok(bannerHtml.includes('role="alert"'));
    assert.ok(
      bannerHtml.includes(
        'A budget for this category, month, and year already exists'
      )
    );
    assert.ok(bannerHtml.includes('Check existing April 2026 budgets'));

    // 2. Duplicate submission prevention via synchronous useRef lock
    let postCallCount = 0;
    let resolveInFlight;
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-dup-token' },
        });
      }
      postCallCount += 1;
      return new Promise((resolve) => {
        resolveInFlight = () =>
          resolve(
            jsonResponse(
              {
                success: true,
                data: { budget: { id: 'b-single', limitAmount: '15000.50' } },
              },
              201
            )
          );
      });
    };

    const sharedLockRef = { current: false };
    const firstSubmit = executeBudgetSubmit({
      isEditMode: false,
      budget: null,
      formState: enteredFormState,
      isSubmittingRef: sharedLockRef,
      isMountedRef: { current: true },
      setIsSubmitting: () => {},
      setErrorMessage: () => {},
      setFieldErrors: () => {},
      setGeneralErrors: () => {},
      onSuccess: () => {},
    });

    // Immediately fire second concurrent submit while first is in flight
    const secondSubmit = await executeBudgetSubmit({
      isEditMode: false,
      budget: null,
      formState: enteredFormState,
      isSubmittingRef: sharedLockRef,
      isMountedRef: { current: true },
      setIsSubmitting: () => {},
      setErrorMessage: () => {},
      setFieldErrors: () => {},
      setGeneralErrors: () => {},
      onSuccess: () => {},
    });

    assert.equal(secondSubmit.status, 'ignored');
    assert.equal(sharedLockRef.current, true);

    // Wait a tick for CSRF/POST fetch setup, then resolve in-flight request
    await new Promise((r) => setTimeout(r, 10));
    resolveInFlight();
    const firstResult = await firstSubmit;
    assert.equal(firstResult.status, 'success');
    assert.equal(postCallCount, 1);
    assert.equal(sharedLockRef.current, false);

    // 3. Unmount safety: avoids state updates and onSuccess after unmount
    const mountedRef = { current: true };
    let postUnmountCalls = 0;
    const unmountLockRef = { current: false };
    let resolveUnmountRequest;
    const unmountSubmit = executeBudgetSubmit({
      isEditMode: false,
      budget: null,
      formState: enteredFormState,
      isSubmittingRef: unmountLockRef,
      isMountedRef: mountedRef,
      setIsSubmitting: (val) => {
        if (val === false) postUnmountCalls += 1;
      },
      setErrorMessage: () => {},
      setFieldErrors: () => {},
      setGeneralErrors: () => {},
      onSuccess: () => {
        postUnmountCalls += 1;
      },
      createBudgetFn: () =>
        new Promise((resolve) => {
          resolveUnmountRequest = () => resolve({ id: 'b-unmount' });
        }),
    });

    // Simulate component unmount while request is pending
    mountedRef.current = false;
    resolveUnmountRequest();
    await unmountSubmit;
    assert.equal(postUnmountCalls, 0);
    assert.equal(unmountLockRef.current, false);
  });

  it('Handles cancellation guards, renders accessible Create/Edit/Overall/Archived modal states, and satisfies security and modal invariants', async () => {
    const { BudgetModalMod, AuthContext } = await loadBudgetModalModules();
    const BudgetFormModal = BudgetModalMod.default;
    const { handleBudgetDialogCancel } = BudgetModalMod;

    // 1. Cancellation guard allows cancel when idle, blocks while submitting
    let closeCount = 0;
    assert.equal(
      handleBudgetDialogCancel({
        isSubmittingRef: { current: false },
        onClose: () => {
          closeCount += 1;
        },
      }),
      true
    );
    assert.equal(closeCount, 1);

    assert.equal(
      handleBudgetDialogCancel({
        isSubmittingRef: { current: true },
        onClose: () => {
          closeCount += 1;
        },
      }),
      false
    );
    assert.equal(closeCount, 1);

    const wrapAuth = (el) =>
      React.createElement(AuthContext.Provider, { value: AUTH_VALUE }, el);

    // 2. Closed modal renders nothing
    assert.equal(
      renderToStaticMarkup(
        wrapAuth(React.createElement(BudgetFormModal, { isOpen: false }))
      ),
      ''
    );

    // 3. Create mode: accessible dialog semantics, selected month/year, user base currency, threshold 80, active EXPENSE categories only
    const createHtml = renderToStaticMarkup(
      wrapAuth(
        React.createElement(BudgetFormModal, {
          isOpen: true,
          mode: 'create',
          defaultMonth: 4,
          defaultYear: 2026,
          categories: [
            CAT_EXP_GROCERIES,
            CAT_EXP_RENT,
            CAT_INC_SALARY,
            CAT_EXP_ARCHIVED_OLD_TRAVEL,
          ],
        })
      )
    );
    assert.ok(createHtml.includes('role="dialog"'));
    assert.ok(createHtml.includes('aria-modal="true"'));
    assert.ok(createHtml.includes('aria-labelledby='));
    assert.ok(createHtml.includes('aria-describedby='));
    assert.ok(createHtml.includes('Create budget'));
    assert.ok(createHtml.includes('role="radiogroup"'));
    assert.ok(createHtml.includes('Category budget'));
    assert.ok(createHtml.includes('Overall budget'));
    assert.ok(createHtml.includes('<option value="4" selected="">April</option>'));
    assert.ok(createHtml.includes('name="year"') && createHtml.includes('value="2026"'));
    assert.ok(createHtml.includes('<option value="INR" selected="">'));
    assert.ok(
      createHtml.includes('name="alertThresholdPercent"') &&
        createHtml.includes('value="80"')
    );
    assert.ok(createHtml.includes('Groceries'));
    assert.ok(createHtml.includes('Rent'));
    assert.equal(createHtml.includes('Salary'), false); // INCOME excluded
    assert.equal(createHtml.includes('Old Travel'), false); // archived excluded in create mode
    assert.ok(createHtml.includes('>Cancel</button>'));
    assert.ok(createHtml.includes('>Create</button>'));

    // 4. Edit mode with archived category: preserves archived category option & notice while excluding other archived categories
    const editArchivedHtml = renderToStaticMarkup(
      wrapAuth(
        React.createElement(BudgetFormModal, {
          isOpen: true,
          mode: 'edit',
          categories: [CAT_EXP_GROCERIES, CAT_EXP_ARCHIVED_OTHER],
          budget: {
            id: 'b-edit-arch',
            month: 6,
            year: 2026,
            limitAmount: '12345.67',
            currency: 'USD',
            categoryId: CAT_EXP_ARCHIVED_OLD_TRAVEL.id,
            alertThresholdPercent: 90,
            category: CAT_EXP_ARCHIVED_OLD_TRAVEL,
          },
        })
      )
    );
    assert.ok(editArchivedHtml.includes('Edit budget'));
    assert.ok(editArchivedHtml.includes('value="12345.67"'));
    assert.ok(editArchivedHtml.includes('<option value="6" selected="">June</option>'));
    assert.ok(editArchivedHtml.includes('<option value="USD" selected="">'));
    assert.ok(editArchivedHtml.includes('value="90"'));
    assert.ok(
      editArchivedHtml.includes(
        `<option value="${CAT_EXP_ARCHIVED_OLD_TRAVEL.id}" selected="">Old Travel (Archived)</option>`
      )
    );
    assert.ok(editArchivedHtml.includes('This category is archived.'));
    assert.equal(editArchivedHtml.includes('Legacy Dining'), false);
    assert.ok(editArchivedHtml.includes('>Save</button>'));

    // 5. Edit mode for overall budget: overall scope checked, category dropdown hidden
    const editOverallHtml = renderToStaticMarkup(
      wrapAuth(
        React.createElement(BudgetFormModal, {
          isOpen: true,
          mode: 'edit',
          categories: [CAT_EXP_GROCERIES],
          budget: {
            id: 'b-edit-overall',
            month: 5,
            year: 2026,
            limitAmount: '40000.00',
            currency: 'INR',
            categoryId: null,
            alertThresholdPercent: 75,
            category: null,
          },
        })
      )
    );
    assert.equal(editOverallHtml.includes('name="categoryId"'), false);
    assert.ok(
      editOverallHtml.includes(
        'An overall budget tracks all eligible expense transactions'
      )
    );
    assert.ok(editOverallHtml.includes('value="40000.00"'));

    // 6. Static security, service exclusivity, and modal convention checks
    const modalSrc = fs.readFileSync(
      path.join(frontendDir, 'src/components/BudgetFormModal.jsx'),
      'utf8'
    );
    assert.equal(/\bfetch\s*\(/.test(modalSrc), false, 'Must not call fetch directly');
    assert.equal(
      modalSrc.includes('categoryService'),
      false,
      'Must use budgetService exclusively for API requests'
    );
    assert.equal(modalSrc.includes('localStorage'), false);
    assert.equal(modalSrc.includes('sessionStorage'), false);
    assert.equal(modalSrc.includes('dangerouslySetInnerHTML'), false);
    assert.equal(modalSrc.includes('parseFloat'), false);
    assert.equal(modalSrc.includes('toISOString'), false);
    assert.ok(modalSrc.includes("from '../services/budgetService.js'"));
    assert.ok(modalSrc.includes('isSubmittingRef = useRef(false)'));
    assert.ok(modalSrc.includes('isSubmittingRef.current = false'));
    assert.ok(modalSrc.includes('isMountedRef'));
    assert.ok(modalSrc.includes("event.key === 'Escape'"));
    assert.ok(modalSrc.includes("event.key === 'Tab'"));
    assert.ok(modalSrc.includes("document.body.style.overflow = 'hidden'"));
  });
});
