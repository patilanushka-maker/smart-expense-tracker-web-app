import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from '../config/env.js';
import { useAuth } from '../hooks/useAuth.js';
import { ApiError } from '../services/apiClient.js';
import { createBudget, updateBudget } from '../services/budgetService.js';
import ErrorBanner from './ErrorBanner.jsx';

export const BUDGET_MONTHS = [
  { value: 1, label: 'January' },
  { value: 2, label: 'February' },
  { value: 3, label: 'March' },
  { value: 4, label: 'April' },
  { value: 5, label: 'May' },
  { value: 6, label: 'June' },
  { value: 7, label: 'July' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'October' },
  { value: 11, label: 'November' },
  { value: 12, label: 'December' },
];

export const DEFAULT_ALERT_THRESHOLD_PERCENT = 80;

const POSITIVE_MONEY_REGEX = /^\d{1,12}(\.\d{1,2})?$/;
const UNSIGNED_INT_REGEX = /^\d+$/;
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const MAPPED_FIELDS = new Set([
  'month',
  'year',
  'limitAmount',
  'currency',
  'categoryId',
  'alertThresholdPercent',
]);

/**
 * Strictly parses an unsigned integer value (integer number or digit-only string)
 * without ever silently rounding or truncating decimals (e.g. "80.5" -> null).
 * @param {string | number | null | undefined} value
 * @returns {number | null}
 */
export function parseStrictInteger(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!UNSIGNED_INT_REGEX.test(trimmed)) {
      return null;
    }
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Validates a positive DECIMAL(14,2) string (> 0) using pure string checks
 * with zero JavaScript floating-point math.
 * @param {string} value
 * @returns {boolean}
 */
export function isValidPositiveMoneyString(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (!POSITIVE_MONEY_REGEX.test(trimmed)) {
    return false;
  }
  return /[1-9]/.test(trimmed);
}

/**
 * Returns selectable EXPENSE categories for a budget:
 * - Only active EXPENSE categories are offered for new assignments.
 * - In edit mode, if the existing budget is linked to an archived EXPENSE
 *   category (or one missing from the active list), preserves that single
 *   category option using budget.category without exposing other archived ones.
 */
export function getSelectableBudgetCategories(
  categories = [],
  existingBudget = null
) {
  const safeList = Array.isArray(categories) ? categories : [];
  const activeExpenseCategories = safeList.filter(
    (cat) => cat && !cat.isArchived && cat.type === 'EXPENSE'
  );

  const existingCategory = existingBudget?.category;
  if (
    existingCategory &&
    existingCategory.id &&
    existingCategory.type === 'EXPENSE' &&
    !activeExpenseCategories.some((cat) => cat.id === existingCategory.id)
  ) {
    return [existingCategory, ...activeExpenseCategories];
  }

  return activeExpenseCategories;
}

/**
 * Computes initial form state for Create and Edit modes using summary-independent
 * budget properties (never relying on budget.summary).
 */
export function createInitialBudgetFormState({
  isEditMode = false,
  budget = null,
  defaultMonth,
  defaultYear,
  defaultCurrency = DEFAULT_CURRENCY,
  defaultScope = 'category',
  now = new Date(),
} = {}) {
  if (isEditMode && budget) {
    const hasCategory =
      budget.categoryId !== null && budget.categoryId !== undefined && budget.categoryId !== '';
    return {
      month:
        budget.month !== undefined && budget.month !== null
          ? String(budget.month)
          : String(now.getMonth() + 1),
      year:
        budget.year !== undefined && budget.year !== null
          ? String(budget.year)
          : String(now.getFullYear()),
      limitAmount:
        typeof budget.limitAmount === 'string'
          ? budget.limitAmount
          : budget.limitAmount !== undefined && budget.limitAmount !== null
            ? String(budget.limitAmount)
            : '',
      currency: budget.currency || defaultCurrency || DEFAULT_CURRENCY,
      scope: hasCategory ? 'category' : 'overall',
      categoryId: hasCategory ? String(budget.categoryId) : '',
      alertThresholdPercent:
        budget.alertThresholdPercent !== undefined &&
        budget.alertThresholdPercent !== null
          ? String(budget.alertThresholdPercent)
          : String(DEFAULT_ALERT_THRESHOLD_PERCENT),
    };
  }

  const parsedDefaultMonth = parseStrictInteger(defaultMonth);
  const resolvedMonth =
    parsedDefaultMonth !== null &&
    parsedDefaultMonth >= 1 &&
    parsedDefaultMonth <= 12
      ? parsedDefaultMonth
      : now.getMonth() + 1;

  const parsedDefaultYear = parseStrictInteger(defaultYear);
  const resolvedYear =
    parsedDefaultYear !== null &&
    parsedDefaultYear >= 2000 &&
    parsedDefaultYear <= 2100
      ? parsedDefaultYear
      : now.getFullYear();

  return {
    month: String(resolvedMonth),
    year: String(resolvedYear),
    limitAmount: '',
    currency: defaultCurrency || DEFAULT_CURRENCY,
    scope: defaultScope === 'overall' ? 'overall' : 'category',
    categoryId: '',
    alertThresholdPercent: String(DEFAULT_ALERT_THRESHOLD_PERCENT),
  };
}

/**
 * Validates budget form state without silently rounding or truncating invalid
 * values. Backend Zod validation remains authoritative.
 */
export function validateBudgetFormState(formState) {
  const errors = {};

  const parsedMonth = parseStrictInteger(formState.month);
  if (parsedMonth === null || parsedMonth < 1 || parsedMonth > 12) {
    errors.month = 'Month must be a whole number between 1 and 12';
  }

  const yearStr = typeof formState.year === 'string' ? formState.year.trim() : '';
  if (yearStr === '') {
    errors.year = 'Year is required';
  } else {
    const parsedYear = parseStrictInteger(yearStr);
    if (parsedYear === null || parsedYear < 2000 || parsedYear > 2100) {
      errors.year = 'Year must be a whole number between 2000 and 2100';
    }
  }

  const limitStr =
    typeof formState.limitAmount === 'string' ? formState.limitAmount.trim() : '';
  if (limitStr === '') {
    errors.limitAmount = 'Budget limit is required';
  } else if (!POSITIVE_MONEY_REGEX.test(limitStr)) {
    errors.limitAmount =
      'Enter a positive amount with up to 12 integer digits and 2 decimal places';
  } else if (!isValidPositiveMoneyString(limitStr)) {
    errors.limitAmount = 'Budget limit must be greater than 0';
  }

  const currencyStr =
    typeof formState.currency === 'string' ? formState.currency.trim() : '';
  if (currencyStr === '') {
    errors.currency = 'Currency is required';
  }

  if (formState.scope === 'category') {
    const categoryIdStr =
      typeof formState.categoryId === 'string' ? formState.categoryId.trim() : '';
    if (categoryIdStr === '') {
      errors.categoryId = 'Select an expense category or switch to Overall budget';
    }
  }

  const thresholdStr =
    typeof formState.alertThresholdPercent === 'string'
      ? formState.alertThresholdPercent.trim()
      : '';
  if (thresholdStr === '') {
    errors.alertThresholdPercent = 'Alert threshold is required';
  } else {
    const parsedThreshold = parseStrictInteger(thresholdStr);
    if (parsedThreshold === null || parsedThreshold < 1 || parsedThreshold > 100) {
      errors.alertThresholdPercent =
        'Alert threshold must be a whole number between 1 and 100';
    }
  }

  return errors;
}

/**
 * Builds the strict POST /api/budgets payload from create form state.
 * - Sends month, year, and alertThresholdPercent as JSON integers.
 * - Keeps limitAmount as an exact trimmed decimal string.
 * - Sends explicit categoryId: null for overall budgets.
 * - Never sends userId or unsupported fields.
 */
export function buildBudgetCreatePayload(formState) {
  const parsedMonth = parseStrictInteger(formState.month);
  const parsedYear = parseStrictInteger(formState.year);
  const parsedThreshold = parseStrictInteger(formState.alertThresholdPercent);

  return {
    month: parsedMonth !== null ? parsedMonth : String(formState.month ?? '').trim(),
    year: parsedYear !== null ? parsedYear : String(formState.year ?? '').trim(),
    limitAmount: String(formState.limitAmount ?? '').trim(),
    currency: String(formState.currency ?? '').trim(),
    categoryId:
      formState.scope === 'overall'
        ? null
        : String(formState.categoryId ?? '').trim() || null,
    alertThresholdPercent:
      parsedThreshold !== null
        ? parsedThreshold
        : String(formState.alertThresholdPercent ?? '').trim(),
  };
}

/**
 * Builds a minimal PATCH /api/budgets/:id payload respecting PATCH omission
 * semantics:
 * - Sends only fields changed by the user.
 * - Changing from category scope to overall scope sends explicit categoryId: null.
 * - Editing an existing overall budget without changing scope omits categoryId
 *   so the backend preserves categoryId: null.
 * - Editing an existing budget with an archived category without changing category
 *   omits categoryId so the backend preserves the archived category.
 */
export function buildBudgetPatchPayload(existingBudget, formState) {
  const patch = {};

  const parsedMonth = parseStrictInteger(formState.month);
  const nextMonth =
    parsedMonth !== null ? parsedMonth : String(formState.month ?? '').trim();
  if (nextMonth !== existingBudget.month) {
    patch.month = nextMonth;
  }

  const parsedYear = parseStrictInteger(formState.year);
  const nextYear =
    parsedYear !== null ? parsedYear : String(formState.year ?? '').trim();
  if (nextYear !== existingBudget.year) {
    patch.year = nextYear;
  }

  const nextLimitAmount = String(formState.limitAmount ?? '').trim();
  const prevLimitAmount = String(existingBudget.limitAmount ?? '').trim();
  if (nextLimitAmount !== prevLimitAmount) {
    patch.limitAmount = nextLimitAmount;
  }

  const nextCurrency = String(formState.currency ?? '').trim();
  if (nextCurrency !== existingBudget.currency) {
    patch.currency = nextCurrency;
  }

  const prevCategoryId = existingBudget.categoryId ?? null;
  const nextCategoryId =
    formState.scope === 'overall'
      ? null
      : String(formState.categoryId ?? '').trim() || null;
  if (nextCategoryId !== prevCategoryId) {
    patch.categoryId = nextCategoryId;
  }

  const parsedThreshold = parseStrictInteger(formState.alertThresholdPercent);
  const nextThreshold =
    parsedThreshold !== null
      ? parsedThreshold
      : String(formState.alertThresholdPercent ?? '').trim();
  if (nextThreshold !== existingBudget.alertThresholdPercent) {
    patch.alertThresholdPercent = nextThreshold;
  }

  return patch;
}

function mapFieldErrors(errors = []) {
  const mapped = {};
  for (const item of errors) {
    if (item?.field && MAPPED_FIELDS.has(item.field) && !mapped[item.field]) {
      mapped[item.field] = item.message;
    }
  }
  return mapped;
}

/**
 * Safe cancellation helper shared by Cancel button, Close button, backdrop click,
 * and Escape key handler: blocks closing while a submission is in flight.
 */
export function handleBudgetDialogCancel({ isSubmittingRef, onClose }) {
  if (!isSubmittingRef.current) {
    onClose?.();
    return true;
  }
  return false;
}

/**
 * Executes form validation, synchronous duplicate-submit locking, budgetService
 * persistence, error mapping, and unmount-safe state updates.
 * Exported so unit tests can exercise the exact submission lifecycle directly.
 */
export async function executeBudgetSubmit({
  isEditMode,
  budget,
  formState,
  isSubmittingRef,
  isMountedRef,
  setIsSubmitting,
  setErrorMessage,
  setFieldErrors,
  setGeneralErrors,
  onSuccess,
  createBudgetFn = createBudget,
  updateBudgetFn = updateBudget,
}) {
  if (isSubmittingRef.current) {
    return { status: 'ignored' };
  }

  setErrorMessage('');
  setFieldErrors({});
  setGeneralErrors([]);

  const localErrors = validateBudgetFormState(formState);
  if (Object.keys(localErrors).length > 0) {
    setFieldErrors(localErrors);
    setErrorMessage('Please correct the highlighted fields.');
    return { status: 'validation_error', errors: localErrors };
  }

  isSubmittingRef.current = true;
  setIsSubmitting(true);

  try {
    let savedBudget;
    if (isEditMode && budget) {
      const patch = buildBudgetPatchPayload(budget, formState);
      if (Object.keys(patch).length === 0) {
        if (isMountedRef.current) {
          setErrorMessage('No changes to save.');
        }
        return { status: 'no_changes' };
      }
      savedBudget = await updateBudgetFn(budget.id, patch);
    } else {
      const payload = buildBudgetCreatePayload(formState);
      savedBudget = await createBudgetFn(payload);
    }

    if (isMountedRef.current) {
      onSuccess?.(savedBudget, isEditMode ? 'edit' : 'create');
    }
    return { status: 'success', budget: savedBudget };
  } catch (err) {
    if (!isMountedRef.current) {
      return { status: 'unmounted_error' };
    }
    if (err instanceof ApiError) {
      setErrorMessage(err.message);
      setFieldErrors(mapFieldErrors(err.errors));
      setGeneralErrors(
        (err.errors || []).filter((item) => !MAPPED_FIELDS.has(item?.field))
      );
    } else {
      setErrorMessage(
        isEditMode
          ? 'Unable to save budget changes. Please try again.'
          : 'Unable to create budget. Please try again.'
      );
    }
    return { status: 'error', error: err };
  } finally {
    isSubmittingRef.current = false;
    if (isMountedRef.current) {
      setIsSubmitting(false);
    }
  }
}

export default function BudgetFormModal({
  isOpen,
  mode,
  budget = null,
  defaultMonth,
  defaultYear,
  defaultScope = 'category',
  categories = [],
  isLoadingCategories = false,
  onClose,
  onSuccess,
}) {
  const { user } = useAuth();
  const isEditMode = mode ? mode === 'edit' : Boolean(budget);
  const defaultCurrency = user?.baseCurrency || DEFAULT_CURRENCY;

  const titleId = useId();
  const descriptionId = useId();
  const monthSelectId = useId();
  const yearInputId = useId();
  const limitInputId = useId();
  const currencySelectId = useId();
  const scopeGroupId = useId();
  const scopeCategoryId = useId();
  const scopeOverallId = useId();
  const categorySelectId = useId();
  const thresholdInputId = useId();

  const dialogRef = useRef(null);
  const limitInputRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);

  onCloseRef.current = onClose;

  const [formState, setFormState] = useState(() =>
    createInitialBudgetFormState({
      isEditMode,
      budget,
      defaultMonth,
      defaultYear,
      defaultCurrency,
      defaultScope,
    })
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [generalErrors, setGeneralErrors] = useState([]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Re-initialize form values whenever modal opens for a create or edit target
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setFormState(
      createInitialBudgetFormState({
        isEditMode,
        budget,
        defaultMonth,
        defaultYear,
        defaultCurrency,
        defaultScope,
      })
    );
    setErrorMessage('');
    setFieldErrors({});
    setGeneralErrors([]);
  }, [
    isOpen,
    isEditMode,
    budget,
    defaultMonth,
    defaultYear,
    defaultCurrency,
    defaultScope,
  ]);

  // Accessible dialog focus management, Escape-to-cancel, Tab focus trap, and scroll lock
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    previousFocusRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    limitInputRef.current?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        if (!isSubmittingRef.current) {
          event.preventDefault();
          handleBudgetDialogCancel({
            isSubmittingRef,
            onClose: onCloseRef.current,
          });
        }
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll(FOCUSABLE_SELECTOR)
        );
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (
        previousFocusRef.current &&
        typeof previousFocusRef.current.focus === 'function'
      ) {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen]);

  const selectableCategories = useMemo(
    () =>
      getSelectableBudgetCategories(categories, isEditMode ? budget : null),
    [categories, isEditMode, budget]
  );

  const currencyOptions = useMemo(() => {
    const exists = SUPPORTED_CURRENCIES.some(
      (c) => c.code === formState.currency
    );
    if (formState.currency && !exists) {
      return [
        { code: formState.currency, label: formState.currency },
        ...SUPPORTED_CURRENCIES,
      ];
    }
    return SUPPORTED_CURRENCIES;
  }, [formState.currency]);

  if (!isOpen) {
    return null;
  }

  const isSelectedArchivedCategory =
    isEditMode &&
    formState.scope === 'category' &&
    Boolean(budget?.category?.isArchived) &&
    formState.categoryId === budget?.category?.id;

  function updateField(field, value) {
    setFormState((prev) => ({
      ...prev,
      [field]: value,
    }));
  }

  function handleScopeChange(nextScope) {
    setFormState((prev) => ({
      ...prev,
      scope: nextScope,
    }));
    if (nextScope === 'overall' && fieldErrors.categoryId) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.categoryId;
        return next;
      });
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    await executeBudgetSubmit({
      isEditMode,
      budget,
      formState,
      isSubmittingRef,
      isMountedRef,
      setIsSubmitting,
      setErrorMessage,
      setFieldErrors,
      setGeneralErrors,
      onSuccess,
    });
  }

  function handleCancel() {
    handleBudgetDialogCancel({
      isSubmittingRef,
      onClose: onCloseRef.current,
    });
  }

  function handleBackdropClick(event) {
    if (event.target === event.currentTarget) {
      handleCancel();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4"
      onClick={handleBackdropClick}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="my-8 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id={titleId}
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              {isEditMode ? 'Edit budget' : 'Create budget'}
            </h2>
            <p id={descriptionId} className="mt-1 text-sm text-slate-600">
              {isEditMode
                ? 'Update your monthly budget limit, period, scope, or alert threshold.'
                : 'Set a monthly spending limit for an expense category or your overall spending.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            disabled={isSubmitting}
            aria-label="Close budget dialog"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <ErrorBanner message={errorMessage} errors={generalErrors} />

          {/* Scope selector: Category vs Overall */}
          <fieldset disabled={isSubmitting}>
            <legend
              id={scopeGroupId}
              className="block text-sm font-medium text-slate-700"
            >
              Budget scope
            </legend>
            <div
              role="radiogroup"
              aria-labelledby={scopeGroupId}
              className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2"
            >
              <label
                htmlFor={scopeCategoryId}
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm transition-colors ${
                  formState.scope === 'category'
                    ? 'border-emerald-600 bg-emerald-50/70 text-slate-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                } ${isSubmitting ? 'cursor-not-allowed opacity-60' : ''}`}
              >
                <input
                  id={scopeCategoryId}
                  name="scope"
                  type="radio"
                  value="category"
                  checked={formState.scope === 'category'}
                  disabled={isSubmitting}
                  onChange={() => handleScopeChange('category')}
                  className="mt-0.5 h-4 w-4 border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  <span className="block font-medium">Category budget</span>
                  <span className="block text-xs text-slate-500">
                    Track one expense category
                  </span>
                </span>
              </label>

              <label
                htmlFor={scopeOverallId}
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm transition-colors ${
                  formState.scope === 'overall'
                    ? 'border-emerald-600 bg-emerald-50/70 text-slate-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                } ${isSubmitting ? 'cursor-not-allowed opacity-60' : ''}`}
              >
                <input
                  id={scopeOverallId}
                  name="scope"
                  type="radio"
                  value="overall"
                  checked={formState.scope === 'overall'}
                  disabled={isSubmitting}
                  onChange={() => handleScopeChange('overall')}
                  className="mt-0.5 h-4 w-4 border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  <span className="block font-medium">Overall budget</span>
                  <span className="block text-xs text-slate-500">
                    Track all monthly expenses
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          {/* Expense Category (Category scope only) */}
          {formState.scope === 'category' ? (
            <div>
              <label
                htmlFor={categorySelectId}
                className="block text-sm font-medium text-slate-700"
              >
                Expense category
              </label>
              <select
                id={categorySelectId}
                name="categoryId"
                required
                disabled={isSubmitting || isLoadingCategories}
                value={formState.categoryId}
                onChange={(e) => updateField('categoryId', e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              >
                <option value="">
                  {isLoadingCategories
                    ? 'Loading expense categories...'
                    : selectableCategories.length === 0
                      ? 'No active expense categories available'
                      : 'Select an expense category'}
                </option>
                {selectableCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.isArchived ? `${cat.name} (Archived)` : cat.name}
                  </option>
                ))}
              </select>
              {fieldErrors.categoryId && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.categoryId}
                </p>
              )}
              {isSelectedArchivedCategory && (
                <p className="mt-1 text-xs text-amber-700">
                  This category is archived. It stays selected while editing
                  other fields, or you can switch to an active expense category
                  or an overall budget.
                </p>
              )}
              {!isLoadingCategories && selectableCategories.length === 0 && (
                <p className="mt-1 text-xs text-slate-500">
                  Create an expense category first, or choose Overall budget.
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              An overall budget tracks all eligible expense transactions for the
              selected month, year, and currency across every category.
            </div>
          )}

          {/* Month & Year row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={monthSelectId}
                className="block text-sm font-medium text-slate-700"
              >
                Month
              </label>
              <select
                id={monthSelectId}
                name="month"
                required
                disabled={isSubmitting}
                value={formState.month}
                onChange={(e) => updateField('month', e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              >
                {BUDGET_MONTHS.map((m) => (
                  <option key={m.value} value={String(m.value)}>
                    {m.label}
                  </option>
                ))}
              </select>
              {fieldErrors.month && (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.month}</p>
              )}
            </div>

            <div>
              <label
                htmlFor={yearInputId}
                className="block text-sm font-medium text-slate-700"
              >
                Year
              </label>
              <input
                id={yearInputId}
                name="year"
                type="text"
                inputMode="numeric"
                required
                disabled={isSubmitting}
                value={formState.year}
                onChange={(e) => updateField('year', e.target.value)}
                placeholder="2026"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.year ? (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.year}</p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  Whole year from 2000 to 2100.
                </p>
              )}
            </div>
          </div>

          {/* Budget Limit & Currency row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={limitInputId}
                className="block text-sm font-medium text-slate-700"
              >
                Budget limit
              </label>
              <input
                ref={limitInputRef}
                id={limitInputId}
                name="limitAmount"
                type="text"
                inputMode="decimal"
                required
                disabled={isSubmitting}
                value={formState.limitAmount}
                onChange={(e) => updateField('limitAmount', e.target.value)}
                placeholder="5000.00"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.limitAmount ? (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.limitAmount}
                </p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  Exact positive amount (up to 2 decimal places).
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={currencySelectId}
                className="block text-sm font-medium text-slate-700"
              >
                Currency
              </label>
              <select
                id={currencySelectId}
                name="currency"
                required
                disabled={isSubmitting}
                value={formState.currency}
                onChange={(e) => updateField('currency', e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              >
                {currencyOptions.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
              {fieldErrors.currency && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.currency}
                </p>
              )}
            </div>
          </div>

          {/* Alert Threshold Percentage */}
          <div>
            <label
              htmlFor={thresholdInputId}
              className="block text-sm font-medium text-slate-700"
            >
              Alert threshold (%)
            </label>
            <input
              id={thresholdInputId}
              name="alertThresholdPercent"
              type="text"
              inputMode="numeric"
              required
              disabled={isSubmitting}
              value={formState.alertThresholdPercent}
              onChange={(e) =>
                updateField('alertThresholdPercent', e.target.value)
              }
              placeholder="80"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
            />
            {fieldErrors.alertThresholdPercent ? (
              <p className="mt-1 text-xs text-red-600">
                {fieldErrors.alertThresholdPercent}
              </p>
            ) : (
              <p className="mt-1 text-xs text-slate-500">
                Whole percentage from 1 to 100 (default 80%). Triggers a warning
                once spending reaches this share of your limit.
              </p>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={handleCancel}
              disabled={isSubmitting}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting
                ? isEditMode
                  ? 'Saving...'
                  : 'Creating...'
                : isEditMode
                  ? 'Save'
                  : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
