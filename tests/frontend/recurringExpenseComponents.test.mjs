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

async function loadRecurringModalModules() {
  const entryCode = `
    export * as RecurringModalMod from './src/components/RecurringExpenseFormModal.jsx';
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

const CAT_EXP_RENT = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Rent',
  type: 'EXPENSE',
  isArchived: false,
};
const CAT_EXP_UTILITIES = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Utilities',
  type: 'EXPENSE',
  isArchived: false,
};
const CAT_INC_SALARY = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Salary',
  type: 'INCOME',
  isArchived: false,
};
const CAT_EXP_ARCHIVED_OLD = {
  id: '44444444-4444-4444-8444-444444444444',
  name: 'Old Cable TV',
  type: 'EXPENSE',
  isArchived: true,
};
const CAT_EXP_ARCHIVED_OTHER = {
  id: '55555555-5555-4555-8555-555555555555',
  name: 'Legacy Gym',
  type: 'EXPENSE',
  isArchived: true,
};

const AUTH_VALUE = {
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

describe('Phase 4 Step 5.3 — RecurringExpenseFormModal Component & Submission Tests', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('Initializes create defaults using local calendar date, user baseCurrency (INR fallback), MONTHLY frequency, blank nextDueDate, and isActive true, and populates edit fields', async () => {
    const { RecurringModalMod } = await loadRecurringModalModules();
    const { createInitialRecurringFormState, getLocalTodayDateString } =
      RecurringModalMod;

    // Local calendar date (never UTC shifted)
    const earlyMorningLocal = new Date(2026, 2, 1, 0, 20, 0); // Mar 1, 2026 local
    assert.equal(getLocalTodayDateString(earlyMorningLocal), '2026-03-01');

    // Create defaults with user currency
    const createState = createInitialRecurringFormState({
      isEditMode: false,
      defaultCurrency: 'USD',
      now: earlyMorningLocal,
    });
    assert.deepEqual(createState, {
      title: '',
      amount: '',
      currency: 'USD',
      frequency: 'MONTHLY',
      categoryId: '',
      startDate: '2026-03-01',
      nextDueDate: '',
      endDate: '',
      description: '',
      isActive: true,
    });

    // Fallback currency defaults to INR
    const fallbackCreate = createInitialRecurringFormState({
      isEditMode: false,
      defaultCurrency: undefined,
      now: earlyMorningLocal,
    });
    assert.equal(fallbackCreate.currency, 'INR');

    // Edit populates every field faithfully from existing record
    const editState = createInitialRecurringFormState({
      isEditMode: true,
      defaultCurrency: 'INR',
      recurringExpense: {
        id: 'rec-1',
        title: 'Fiber Internet',
        description: 'Act Fibernet 300Mbps',
        amount: '1199.50',
        currency: 'EUR',
        frequency: 'WEEKLY',
        startDate: '2026-01-10',
        nextDueDate: '2026-04-10',
        endDate: '2026-12-31',
        categoryId: CAT_EXP_UTILITIES.id,
        category: CAT_EXP_UTILITIES,
        isActive: false,
      },
    });
    assert.deepEqual(editState, {
      title: 'Fiber Internet',
      amount: '1199.50',
      currency: 'EUR',
      frequency: 'WEEKLY',
      categoryId: CAT_EXP_UTILITIES.id,
      startDate: '2026-01-10',
      nextDueDate: '2026-04-10',
      endDate: '2026-12-31',
      description: 'Act Fibernet 300Mbps',
      isActive: false,
    });
  });

  it('Validates title, exact decimal amount strings, supported currency/frequency, Gregorian dates, date ordering, and description length without rounding or truncating', async () => {
    const { RecurringModalMod } = await loadRecurringModalModules();
    const { validateRecurringFormState, isValidCalendarDate } =
      RecurringModalMod;

    // Gregorian calendar checks
    assert.equal(isValidCalendarDate('2024-02-29'), true);
    assert.equal(isValidCalendarDate('2025-02-29'), false);
    assert.equal(isValidCalendarDate('2026-02-30'), false);
    assert.equal(isValidCalendarDate('2026-04-15'), true);

    // Required & invalid fields
    const emptyErrors = validateRecurringFormState({
      title: '   ',
      amount: '',
      currency: 'BTC',
      frequency: 'QUARTERLY',
      categoryId: '',
      startDate: '',
      nextDueDate: '',
      endDate: '',
      description: '',
      isActive: true,
    });
    assert.ok(emptyErrors.title);
    assert.ok(emptyErrors.amount);
    assert.ok(emptyErrors.currency);
    assert.ok(emptyErrors.frequency);
    assert.ok(emptyErrors.startDate);
    assert.equal(emptyErrors.nextDueDate, undefined); // blank nextDueDate allowed in create mode

    // Edit mode requires nextDueDate
    const editMissingDue = validateRecurringFormState(
      {
        title: 'Rent',
        amount: '18000.00',
        currency: 'INR',
        frequency: 'MONTHLY',
        categoryId: '',
        startDate: '2026-04-01',
        nextDueDate: '',
        endDate: '',
        description: '',
        isActive: true,
      },
      { isEditMode: true }
    );
    assert.ok(editMissingDue.nextDueDate);

    // Exact amount checks (zero float math, never silently round/truncate)
    for (const badAmount of ['0', '0.00', '-50.00', '100.123', '1234567890123.00', 'abc']) {
      const errs = validateRecurringFormState({
        title: 'Test',
        amount: badAmount,
        currency: 'INR',
        frequency: 'MONTHLY',
        categoryId: '',
        startDate: '2026-04-01',
        nextDueDate: '',
        endDate: '',
        description: '',
        isActive: true,
      });
      assert.ok(errs.amount, `Expected invalid amount error for "${badAmount}"`);
    }

    // Ordering & length limits (no silent truncation)
    const orderAndLengthErrors = validateRecurringFormState({
      title: 'A'.repeat(121),
      amount: '999999999999.99',
      currency: 'INR',
      frequency: 'MONTHLY',
      categoryId: '',
      startDate: '2026-05-10',
      nextDueDate: '2026-05-09',
      endDate: '2026-05-01',
      description: 'B'.repeat(256),
      isActive: true,
    });
    assert.ok(orderAndLengthErrors.title);
    assert.equal(orderAndLengthErrors.amount, undefined); // 12 integer digits + 2 decimals valid
    assert.ok(orderAndLengthErrors.nextDueDate);
    assert.ok(orderAndLengthErrors.endDate);
    assert.ok(orderAndLengthErrors.description);

    // Invalid calendar dates in nextDueDate & endDate
    const badCalErrors = validateRecurringFormState({
      title: 'Plan',
      amount: '500.00',
      currency: 'INR',
      frequency: 'YEARLY',
      categoryId: '',
      startDate: '2026-02-30',
      nextDueDate: '2025-02-29',
      endDate: '2026-04-31',
      description: '',
      isActive: true,
    });
    assert.ok(badCalErrors.startDate);
    assert.ok(badCalErrors.nextDueDate);
    assert.ok(badCalErrors.endDate);

    // Fully valid create form
    assert.deepEqual(
      validateRecurringFormState({
        title: 'Cloud Storage',
        amount: '999999999999.99',
        currency: 'INR',
        frequency: 'MONTHLY',
        categoryId: CAT_EXP_RENT.id,
        startDate: '2026-04-01',
        nextDueDate: '2026-04-01',
        endDate: '2026-12-31',
        description: 'Annual backup plan',
        isActive: true,
      }),
      {}
    );
  });

  it('Preserves existing archived EXPENSE category in edit mode while excluding INCOME and archived categories from new assignments', async () => {
    const { RecurringModalMod } = await loadRecurringModalModules();
    const { getSelectableRecurringCategories } = RecurringModalMod;

    const mixed = [
      CAT_EXP_RENT,
      CAT_EXP_UTILITIES,
      CAT_INC_SALARY,
      CAT_EXP_ARCHIVED_OLD,
      CAT_EXP_ARCHIVED_OTHER,
    ];

    // Create mode: ONLY active EXPENSE categories
    assert.deepEqual(
      getSelectableRecurringCategories(mixed, null).map((c) => c.id),
      [CAT_EXP_RENT.id, CAT_EXP_UTILITIES.id]
    );

    // Edit mode when active list excludes archived categories: retains ONLY existing archived category
    const editFromActiveList = getSelectableRecurringCategories(
      [CAT_EXP_RENT, CAT_EXP_UTILITIES],
      {
        id: 'rec-arch',
        categoryId: CAT_EXP_ARCHIVED_OLD.id,
        category: CAT_EXP_ARCHIVED_OLD,
      }
    );
    assert.deepEqual(
      editFromActiveList.map((c) => c.id),
      [CAT_EXP_ARCHIVED_OLD.id, CAT_EXP_RENT.id, CAT_EXP_UTILITIES.id]
    );

    // Edit mode with mixed list: STILL excludes unrelated archived and INCOME categories
    const editFromMixed = getSelectableRecurringCategories(mixed, {
      id: 'rec-arch',
      categoryId: CAT_EXP_ARCHIVED_OLD.id,
      category: CAT_EXP_ARCHIVED_OLD,
    });
    assert.equal(
      editFromMixed.some((c) => c.id === CAT_EXP_ARCHIVED_OTHER.id),
      false
    );
    assert.equal(
      editFromMixed.some((c) => c.id === CAT_INC_SALARY.id),
      false
    );
  });

  it('Builds strict POST payloads (omitting blank nextDueDate, normalizing blank nullable fields) and minimal PATCH payloads (omission vs explicit null)', async () => {
    const { RecurringModalMod } = await loadRecurringModalModules();
    const { buildRecurringCreatePayload, buildRecurringPatchPayload } =
      RecurringModalMod;

    // 1. POST with blank nextDueDate and blank optional nullable fields
    const createMinimal = buildRecurringCreatePayload({
      title: '  House Rent  ',
      amount: ' 999999999999.99 ',
      currency: 'INR',
      frequency: 'MONTHLY',
      categoryId: '',
      startDate: '2026-04-01',
      nextDueDate: '   ',
      endDate: '',
      description: '   ',
      isActive: true,
    });
    assert.deepEqual(createMinimal, {
      title: 'House Rent',
      amount: '999999999999.99',
      currency: 'INR',
      frequency: 'MONTHLY',
      startDate: '2026-04-01',
      description: null,
      endDate: null,
      categoryId: null,
      isActive: true,
    });
    assert.equal('nextDueDate' in createMinimal, false);
    assert.equal(typeof createMinimal.amount, 'string');
    assert.equal('userId' in createMinimal, false);

    // 2. POST with explicit nextDueDate, endDate, description, categoryId
    const createFull = buildRecurringCreatePayload({
      title: 'Gym',
      amount: '1500.00',
      currency: 'USD',
      frequency: 'YEARLY',
      categoryId: CAT_EXP_RENT.id,
      startDate: '2026-04-01',
      nextDueDate: '2026-05-01',
      endDate: '2027-04-01',
      description: 'Annual membership',
      isActive: false,
    });
    assert.equal(createFull.nextDueDate, '2026-05-01');
    assert.equal(createFull.endDate, '2027-04-01');
    assert.equal(createFull.description, 'Annual membership');
    assert.equal(createFull.categoryId, CAT_EXP_RENT.id);
    assert.equal(createFull.isActive, false);

    // 3. PATCH: editing title only preserves unchanged archived category, description, endDate via omission
    const existingItem = {
      id: 'rec-arch',
      title: 'Cable TV',
      description: 'Basic package',
      amount: '499.00',
      currency: 'INR',
      frequency: 'MONTHLY',
      startDate: '2026-01-01',
      nextDueDate: '2026-05-01',
      endDate: '2026-12-31',
      categoryId: CAT_EXP_ARCHIVED_OLD.id,
      category: CAT_EXP_ARCHIVED_OLD,
      isActive: true,
    };
    const titleOnlyPatch = buildRecurringPatchPayload(existingItem, {
      title: 'Cable TV Plus',
      description: 'Basic package',
      amount: '499.00',
      currency: 'INR',
      frequency: 'MONTHLY',
      startDate: '2026-01-01',
      nextDueDate: '2026-05-01',
      endDate: '2026-12-31',
      categoryId: CAT_EXP_ARCHIVED_OLD.id,
      isActive: true,
    });
    assert.deepEqual(titleOnlyPatch, { title: 'Cable TV Plus' });
    assert.equal('categoryId' in titleOnlyPatch, false);
    assert.equal('description' in titleOnlyPatch, false);
    assert.equal('endDate' in titleOnlyPatch, false);

    // 4. PATCH: clearing description, endDate, and categoryId sends explicit null
    const clearNullablesPatch = buildRecurringPatchPayload(existingItem, {
      title: 'Cable TV',
      description: '   ',
      amount: '499.00',
      currency: 'INR',
      frequency: 'MONTHLY',
      startDate: '2026-01-01',
      nextDueDate: '2026-05-01',
      endDate: '',
      categoryId: '',
      isActive: false,
    });
    assert.deepEqual(clearNullablesPatch, {
      description: null,
      endDate: null,
      categoryId: null,
      isActive: false,
    });
  });

  it('Executes successful create/edit callbacks through recurringExpenseService and handles no-change edits without sending an empty PATCH', async () => {
    const { RecurringModalMod, clearCsrfToken } =
      await loadRecurringModalModules();
    const { executeRecurringSubmit } = RecurringModalMod;
    clearCsrfToken();

    const requests = [];
    globalThis.fetch = async (url, init = {}) => {
      const urlStr = String(url);
      if (urlStr.endsWith('/auth/csrf-token')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-rec-modal' },
        });
      }
      const parsedBody = init.body ? JSON.parse(init.body) : null;
      requests.push({ url: urlStr, method: init.method, body: parsedBody });
      if (init.method === 'POST') {
        return jsonResponse(
          {
            success: true,
            data: {
              recurringExpense: {
                id: 'rec-created-1',
                ...parsedBody,
                nextDueDate: parsedBody.nextDueDate || parsedBody.startDate,
              },
            },
          },
          201
        );
      }
      return jsonResponse({
        success: true,
        data: {
          recurringExpense: {
            id: 'rec-existing-1',
            title: 'Internet',
            amount: '1299.00',
            ...parsedBody,
          },
        },
      });
    };

    const successCalls = [];
    const submittingHistory = [];
    let errorMessage = '';
    const isSubmittingRef = { current: false };
    const isMountedRef = { current: true };

    // 1. Create success (omitting blank nextDueDate)
    const createRes = await executeRecurringSubmit({
      isEditMode: false,
      recurringExpense: null,
      formState: {
        title: 'Internet',
        amount: '999.50',
        currency: 'INR',
        frequency: 'MONTHLY',
        categoryId: CAT_EXP_UTILITIES.id,
        startDate: '2026-04-01',
        nextDueDate: '',
        endDate: '',
        description: '',
        isActive: true,
      },
      isSubmittingRef,
      isMountedRef,
      setIsSubmitting: (v) => submittingHistory.push(v),
      setErrorMessage: (v) => {
        errorMessage = v;
      },
      setFieldErrors: () => {},
      setGeneralErrors: () => {},
      onSuccess: (saved, mode) => successCalls.push({ saved, mode }),
    });

    assert.equal(createRes.status, 'success');
    assert.deepEqual(submittingHistory, [true, false]);
    assert.equal(successCalls.length, 1);
    assert.equal(successCalls[0].mode, 'create');
    assert.equal(requests[0].method, 'POST');
    assert.equal('nextDueDate' in requests[0].body, false);
    assert.equal(requests[0].body.amount, '999.50');

    // 2. Edit success (sending only changed amount + explicit null endDate)
    const existing = {
      id: 'rec-existing-1',
      title: 'Internet',
      description: 'Fiber',
      amount: '999.50',
      currency: 'INR',
      frequency: 'MONTHLY',
      startDate: '2026-04-01',
      nextDueDate: '2026-05-01',
      endDate: '2026-12-31',
      categoryId: CAT_EXP_UTILITIES.id,
      isActive: true,
    };
    const editRes = await executeRecurringSubmit({
      isEditMode: true,
      recurringExpense: existing,
      formState: {
        title: 'Internet',
        description: 'Fiber',
        amount: '1299.00',
        currency: 'INR',
        frequency: 'MONTHLY',
        startDate: '2026-04-01',
        nextDueDate: '2026-05-01',
        endDate: '',
        categoryId: CAT_EXP_UTILITIES.id,
        isActive: true,
      },
      isSubmittingRef,
      isMountedRef,
      setIsSubmitting: () => {},
      setErrorMessage: (v) => {
        errorMessage = v;
      },
      setFieldErrors: () => {},
      setGeneralErrors: () => {},
      onSuccess: (saved, mode) => successCalls.push({ saved, mode }),
    });

    assert.equal(editRes.status, 'success');
    assert.equal(successCalls.length, 2);
    assert.equal(successCalls[1].mode, 'edit');
    assert.equal(requests[1].method, 'PATCH');
    assert.deepEqual(requests[1].body, { amount: '1299.00', endDate: null });

    // 3. No-change edit displays message without sending empty PATCH
    const noChangeRes = await executeRecurringSubmit({
      isEditMode: true,
      recurringExpense: existing,
      formState: {
        title: 'Internet',
        description: 'Fiber',
        amount: '999.50',
        currency: 'INR',
        frequency: 'MONTHLY',
        startDate: '2026-04-01',
        nextDueDate: '2026-05-01',
        endDate: '2026-12-31',
        categoryId: CAT_EXP_UTILITIES.id,
        isActive: true,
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
        throw new Error('onSuccess must not run for no-change edits');
      },
    });
    assert.equal(noChangeRes.status, 'no_changes');
    assert.equal(errorMessage, 'No changes to save.');
    assert.equal(requests.length, 2);
  });

  it('Preserves entered form values on API failure with ErrorBanner, prevents duplicate concurrent submissions, and avoids updates after unmount', async () => {
    const { RecurringModalMod, ErrorBanner, clearCsrfToken } =
      await loadRecurringModalModules();
    const { executeRecurringSubmit } = RecurringModalMod;
    clearCsrfToken();

    // 1. API failure preserves entered form values and maps field + general errors
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-rec-err' },
        });
      }
      return jsonResponse(
        {
          success: false,
          message: 'Cannot assign an archived category to a recurring expense',
          errors: [
            { field: 'categoryId', message: 'Selected category is archived' },
            { field: 'other', message: 'Restore category before assigning' },
          ],
        },
        400
      );
    };

    const enteredFormState = {
      title: 'Water Bill',
      amount: '450.25',
      currency: 'INR',
      frequency: 'MONTHLY',
      categoryId: CAT_EXP_UTILITIES.id,
      startDate: '2026-04-01',
      nextDueDate: '2026-05-01',
      endDate: '',
      description: 'Municipal supply',
      isActive: true,
    };
    const snapshotBefore = { ...enteredFormState };
    let errorMessage = '';
    let fieldErrors = {};
    let generalErrors = [];
    let onSuccessCalled = false;

    const failRes = await executeRecurringSubmit({
      isEditMode: false,
      recurringExpense: null,
      formState: enteredFormState,
      isSubmittingRef: { current: false },
      isMountedRef: { current: true },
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

    assert.equal(failRes.status, 'error');
    assert.equal(onSuccessCalled, false);
    assert.deepEqual(enteredFormState, snapshotBefore);
    assert.equal(
      errorMessage,
      'Cannot assign an archived category to a recurring expense'
    );
    assert.deepEqual(fieldErrors, {
      categoryId: 'Selected category is archived',
    });
    assert.deepEqual(generalErrors, [
      { field: 'other', message: 'Restore category before assigning' },
    ]);

    const bannerHtml = renderToStaticMarkup(
      React.createElement(ErrorBanner, {
        message: errorMessage,
        errors: generalErrors,
      })
    );
    assert.ok(bannerHtml.includes('role="alert"'));
    assert.ok(bannerHtml.includes('Cannot assign an archived category'));
    assert.ok(bannerHtml.includes('Restore category before assigning'));

    // 2. Duplicate concurrent submission prevention via synchronous useRef lock
    let createCalls = 0;
    let resolveInFlight;
    const lockRef = { current: false };
    const first = executeRecurringSubmit({
      isEditMode: false,
      recurringExpense: null,
      formState: enteredFormState,
      isSubmittingRef: lockRef,
      isMountedRef: { current: true },
      setIsSubmitting: () => {},
      setErrorMessage: () => {},
      setFieldErrors: () => {},
      setGeneralErrors: () => {},
      onSuccess: () => {},
      createRecurringExpenseFn: () => {
        createCalls += 1;
        return new Promise((resolve) => {
          resolveInFlight = () => resolve({ id: 'rec-once' });
        });
      },
    });

    const second = await executeRecurringSubmit({
      isEditMode: false,
      recurringExpense: null,
      formState: enteredFormState,
      isSubmittingRef: lockRef,
      isMountedRef: { current: true },
      setIsSubmitting: () => {},
      setErrorMessage: () => {},
      setFieldErrors: () => {},
      setGeneralErrors: () => {},
      onSuccess: () => {},
      createRecurringExpenseFn: () => {
        createCalls += 1;
        return Promise.resolve({ id: 'rec-dup' });
      },
    });

    assert.equal(second.status, 'ignored');
    assert.equal(lockRef.current, true);
    resolveInFlight();
    await first;
    assert.equal(createCalls, 1);
    assert.equal(lockRef.current, false);

    // 3. Unmount safety: avoids post-unmount state updates and callbacks
    const mountedRef = { current: true };
    let postUnmountCount = 0;
    let resolveUnmount;
    const unmountSubmit = executeRecurringSubmit({
      isEditMode: false,
      recurringExpense: null,
      formState: enteredFormState,
      isSubmittingRef: { current: false },
      isMountedRef: mountedRef,
      setIsSubmitting: (val) => {
        if (val === false) postUnmountCount += 1;
      },
      setErrorMessage: () => {},
      setFieldErrors: () => {},
      setGeneralErrors: () => {},
      onSuccess: () => {
        postUnmountCount += 1;
      },
      createRecurringExpenseFn: () =>
        new Promise((resolve) => {
          resolveUnmount = () => resolve({ id: 'rec-unmount' });
        }),
    });
    mountedRef.current = false;
    resolveUnmount();
    await unmountSubmit;
    assert.equal(postUnmountCount, 0);
  });

  it('Enforces cancellation guards, renders accessible Create/Edit/Archived modal markup, and satisfies static security and modal invariants', async () => {
    const { RecurringModalMod, AuthContext } =
      await loadRecurringModalModules();
    const RecurringExpenseFormModal = RecurringModalMod.default;
    const { handleRecurringDialogCancel } = RecurringModalMod;

    // 1. Cancel guard
    let closeCount = 0;
    assert.equal(
      handleRecurringDialogCancel({
        isSubmittingRef: { current: false },
        onClose: () => {
          closeCount += 1;
        },
      }),
      true
    );
    assert.equal(closeCount, 1);
    assert.equal(
      handleRecurringDialogCancel({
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

    // 2. Closed modal renders empty markup
    assert.equal(
      renderToStaticMarkup(
        wrapAuth(
          React.createElement(RecurringExpenseFormModal, { isOpen: false })
        )
      ),
      ''
    );

    // 3. Create mode: dialog semantics, user baseCurrency USD, MONTHLY default, active EXPENSE only, isActive checked
    const createHtml = renderToStaticMarkup(
      wrapAuth(
        React.createElement(RecurringExpenseFormModal, {
          isOpen: true,
          mode: 'create',
          categories: [
            CAT_EXP_RENT,
            CAT_EXP_UTILITIES,
            CAT_INC_SALARY,
            CAT_EXP_ARCHIVED_OLD,
          ],
        })
      )
    );
    assert.ok(createHtml.includes('role="dialog"'));
    assert.ok(createHtml.includes('aria-modal="true"'));
    assert.ok(createHtml.includes('aria-labelledby='));
    assert.ok(createHtml.includes('aria-describedby='));
    assert.ok(createHtml.includes('Add recurring expense'));
    assert.ok(createHtml.includes('<option value="USD" selected="">'));
    assert.ok(createHtml.includes('<option value="MONTHLY" selected="">Monthly</option>'));
    assert.ok(createHtml.includes('value="DAILY"'));
    assert.ok(createHtml.includes('value="WEEKLY"'));
    assert.ok(createHtml.includes('value="YEARLY"'));
    assert.ok(createHtml.includes('Rent'));
    assert.ok(createHtml.includes('Utilities'));
    assert.equal(createHtml.includes('Salary'), false);
    assert.equal(createHtml.includes('Old Cable TV'), false);
    assert.ok(createHtml.includes('Defaults to start date if blank.'));
    assert.ok(createHtml.includes('name="isActive"') && createHtml.includes('checked=""'));
    assert.ok(createHtml.includes('>Cancel</button>'));
    assert.ok(createHtml.includes('>Create</button>'));

    // 4. Edit mode with archived category + inactive status
    const editHtml = renderToStaticMarkup(
      wrapAuth(
        React.createElement(RecurringExpenseFormModal, {
          isOpen: true,
          mode: 'edit',
          categories: [CAT_EXP_RENT, CAT_EXP_ARCHIVED_OTHER],
          recurringExpense: {
            id: 'rec-edit-1',
            title: 'Legacy Cable',
            description: 'Paused subscription',
            amount: '649.75',
            currency: 'INR',
            frequency: 'YEARLY',
            startDate: '2025-01-01',
            nextDueDate: '2026-01-01',
            endDate: '2027-01-01',
            categoryId: CAT_EXP_ARCHIVED_OLD.id,
            category: CAT_EXP_ARCHIVED_OLD,
            isActive: false,
          },
        })
      )
    );
    assert.ok(editHtml.includes('Edit recurring expense'));
    assert.ok(editHtml.includes('value="Legacy Cable"'));
    assert.ok(editHtml.includes('value="649.75"'));
    assert.ok(editHtml.includes('<option value="INR" selected="">'));
    assert.ok(editHtml.includes('<option value="YEARLY" selected="">Yearly</option>'));
    assert.ok(
      editHtml.includes(
        `<option value="${CAT_EXP_ARCHIVED_OLD.id}" selected="">Old Cable TV (Archived)</option>`
      )
    );
    assert.ok(editHtml.includes('This category is archived.'));
    assert.equal(editHtml.includes('Legacy Gym'), false);
    assert.ok(editHtml.includes('Paused subscription'));
    assert.ok(editHtml.includes('>Save</button>'));

    // 5. Static security, service exclusivity, and modal convention checks
    // (Note: static checks verify handler wiring; live focus trapping & scroll locking require a real browser)
    const modalSrc = fs.readFileSync(
      path.join(frontendDir, 'src/components/RecurringExpenseFormModal.jsx'),
      'utf8'
    );
    assert.equal(/\bfetch\s*\(/.test(modalSrc), false);
    assert.equal(modalSrc.includes('categoryService'), false);
    assert.equal(modalSrc.includes('localStorage'), false);
    assert.equal(modalSrc.includes('sessionStorage'), false);
    assert.equal(modalSrc.includes('dangerouslySetInnerHTML'), false);
    assert.equal(modalSrc.includes('parseFloat'), false);
    const nonCommentSrc = modalSrc
      .split('\n')
      .filter((line) => {
        const t = line.trim();
        return !t.startsWith('//') && !t.startsWith('*');
      })
      .join('\n');
    assert.equal(nonCommentSrc.includes('toISOString'), false);
    assert.ok(modalSrc.includes("from '../services/recurringExpenseService.js'"));
    assert.ok(modalSrc.includes('isSubmittingRef = useRef(false)'));
    assert.ok(modalSrc.includes('isSubmittingRef.current = false'));
    assert.ok(modalSrc.includes('isMountedRef'));
    assert.ok(modalSrc.includes("event.key === 'Escape'"));
    assert.ok(modalSrc.includes("event.key === 'Tab'"));
    assert.ok(modalSrc.includes("document.body.style.overflow = 'hidden'"));
  });
});
