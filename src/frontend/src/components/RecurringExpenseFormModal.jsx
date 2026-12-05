import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from '../config/env.js';
import { useAuth } from '../hooks/useAuth.js';
import { ApiError } from '../services/apiClient.js';
import {
  createRecurringExpense,
  updateRecurringExpense,
} from '../services/recurringExpenseService.js';
import ErrorBanner from './ErrorBanner.jsx';

export const RECURRENCE_FREQUENCIES = [
  { value: 'DAILY', label: 'Daily' },
  { value: 'WEEKLY', label: 'Weekly' },
  { value: 'MONTHLY', label: 'Monthly' },
  { value: 'YEARLY', label: 'Yearly' },
];

const VALID_FREQUENCY_SET = new Set(RECURRENCE_FREQUENCIES.map((f) => f.value));
const SUPPORTED_CURRENCY_SET = new Set(SUPPORTED_CURRENCIES.map((c) => c.code));
const POSITIVE_MONEY_REGEX = /^\d{1,12}(\.\d{1,2})?$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const MAPPED_FIELDS = new Set([
  'title',
  'description',
  'amount',
  'currency',
  'frequency',
  'startDate',
  'endDate',
  'nextDueDate',
  'categoryId',
  'isActive',
]);

/**
 * Returns the browser's local calendar date in YYYY-MM-DD format
 * (never calling toISOString(), which shifts to UTC).
 * @param {Date} [date]
 * @returns {string}
 */
export function getLocalTodayDateString(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Validates a YYYY-MM-DD string as a real Gregorian calendar date.
 * @param {string} value
 * @returns {boolean}
 */
export function isValidCalendarDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_REGEX.test(value.trim())) {
    return false;
  }
  const [year, month, day] = value
    .trim()
    .split('-')
    .map((n) => Number.parseInt(n, 10));
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Validates a positive DECIMAL(14,2) string (> 0) using pure string checks
 * with zero JavaScript floating-point arithmetic.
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
 * Returns selectable EXPENSE categories for a recurring expense:
 * - Only active EXPENSE categories are offered for new assignments.
 * - Never includes INCOME categories or unrelated archived categories.
 * - In edit mode, if the existing recurring expense belongs to an archived
 *   EXPENSE category (or one excluded from the active list), preserves that
 *   single category via recurringExpense.category.
 */
export function getSelectableRecurringCategories(
  categories = [],
  existingRecurring = null
) {
  const safeList = Array.isArray(categories) ? categories : [];
  const activeExpenseCategories = safeList.filter(
    (cat) => cat && !cat.isArchived && cat.type === 'EXPENSE'
  );

  const existingCategory = existingRecurring?.category;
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
 * Computes initial form state for Create and Edit modes.
 * Create defaults: local today startDate, blank nextDueDate (so backend defaults
 * to startDate), user baseCurrency (INR fallback), MONTHLY frequency, isActive true.
 */
export function createInitialRecurringFormState({
  isEditMode = false,
  recurringExpense = null,
  defaultCurrency = DEFAULT_CURRENCY,
  now = new Date(),
} = {}) {
  if (isEditMode && recurringExpense) {
    return {
      title: recurringExpense.title || '',
      amount:
        typeof recurringExpense.amount === 'string'
          ? recurringExpense.amount
          : recurringExpense.amount !== undefined &&
              recurringExpense.amount !== null
            ? String(recurringExpense.amount)
            : '',
      currency:
        recurringExpense.currency || defaultCurrency || DEFAULT_CURRENCY,
      frequency: recurringExpense.frequency || 'MONTHLY',
      categoryId: recurringExpense.categoryId || '',
      startDate: recurringExpense.startDate || getLocalTodayDateString(now),
      nextDueDate: recurringExpense.nextDueDate || '',
      endDate: recurringExpense.endDate || '',
      description: recurringExpense.description || '',
      isActive:
        typeof recurringExpense.isActive === 'boolean'
          ? recurringExpense.isActive
          : true,
    };
  }

  return {
    title: '',
    amount: '',
    currency: defaultCurrency || DEFAULT_CURRENCY,
    frequency: 'MONTHLY',
    categoryId: '',
    startDate: getLocalTodayDateString(now),
    nextDueDate: '',
    endDate: '',
    description: '',
    isActive: true,
  };
}

/**
 * Validates recurring expense form state clearly without silently rounding or
 * truncating invalid values. Backend Zod & PostgreSQL validation remain
 * authoritative.
 */
export function validateRecurringFormState(
  formState,
  { isEditMode = false, existingCurrency = null } = {}
) {
  const errors = {};

  const titleStr =
    typeof formState.title === 'string' ? formState.title.trim() : '';
  if (titleStr.length === 0) {
    errors.title = 'Title is required';
  } else if (titleStr.length > 120) {
    errors.title = 'Title must not exceed 120 characters';
  }

  const amountStr =
    typeof formState.amount === 'string' ? formState.amount.trim() : '';
  if (amountStr === '') {
    errors.amount = 'Amount is required';
  } else if (!POSITIVE_MONEY_REGEX.test(amountStr)) {
    errors.amount =
      'Enter a positive amount with up to 12 integer digits and 2 decimal places';
  } else if (!isValidPositiveMoneyString(amountStr)) {
    errors.amount = 'Amount must be greater than 0';
  }

  const currencyStr =
    typeof formState.currency === 'string' ? formState.currency.trim() : '';
  if (
    currencyStr === '' ||
    (!SUPPORTED_CURRENCY_SET.has(currencyStr) &&
      currencyStr !== existingCurrency)
  ) {
    errors.currency = 'Select a supported currency';
  }

  const frequencyStr =
    typeof formState.frequency === 'string' ? formState.frequency.trim() : '';
  if (!VALID_FREQUENCY_SET.has(frequencyStr)) {
    errors.frequency = 'Frequency must be Daily, Weekly, Monthly, or Yearly';
  }

  const startStr =
    typeof formState.startDate === 'string' ? formState.startDate.trim() : '';
  const startValid = isValidCalendarDate(startStr);
  if (startStr === '') {
    errors.startDate = 'Start date is required';
  } else if (!startValid) {
    errors.startDate = 'Start date must be a valid calendar date (YYYY-MM-DD)';
  }

  const nextDueStr =
    typeof formState.nextDueDate === 'string'
      ? formState.nextDueDate.trim()
      : '';
  if (nextDueStr === '') {
    if (isEditMode) {
      errors.nextDueDate = 'Next due date is required';
    }
  } else if (!isValidCalendarDate(nextDueStr)) {
    errors.nextDueDate =
      'Next due date must be a valid calendar date (YYYY-MM-DD)';
  } else if (startValid && nextDueStr < startStr) {
    errors.nextDueDate = 'Next due date cannot be before start date';
  }

  const endStr =
    typeof formState.endDate === 'string' ? formState.endDate.trim() : '';
  if (endStr !== '') {
    if (!isValidCalendarDate(endStr)) {
      errors.endDate = 'End date must be a valid calendar date (YYYY-MM-DD)';
    } else if (startValid && endStr < startStr) {
      errors.endDate = 'End date cannot be before start date';
    }
  }

  const descStr =
    typeof formState.description === 'string'
      ? formState.description.trim()
      : '';
  if (descStr.length > 255) {
    errors.description = 'Description must not exceed 255 characters';
  }

  return errors;
}

/**
 * Builds the strict POST /api/recurring-expenses payload from create state:
 * - Omits blank nextDueDate so backend defaults it to startDate.
 * - Normalizes blank optional nullable fields (description, endDate, categoryId)
 *   to null consistently with recurringExpenseService.js.
 * - Preserves exact trimmed decimal amount string and boolean isActive.
 * - Never sends userId or unsupported fields.
 */
export function buildRecurringCreatePayload(formState) {
  const trimmedDesc = String(formState.description ?? '').trim();
  const trimmedEnd = String(formState.endDate ?? '').trim();
  const trimmedCategory = String(formState.categoryId ?? '').trim();
  const trimmedNextDue = String(formState.nextDueDate ?? '').trim();

  const payload = {
    title: String(formState.title ?? '').trim(),
    amount: String(formState.amount ?? '').trim(),
    currency: String(formState.currency ?? '').trim(),
    frequency: String(formState.frequency ?? '').trim(),
    startDate: String(formState.startDate ?? '').trim(),
    description: trimmedDesc === '' ? null : trimmedDesc,
    endDate: trimmedEnd === '' ? null : trimmedEnd,
    categoryId: trimmedCategory === '' ? null : trimmedCategory,
    isActive: Boolean(formState.isActive),
  };

  if (trimmedNextDue !== '') {
    payload.nextDueDate = trimmedNextDue;
  }

  return payload;
}

/**
 * Builds a minimal PATCH /api/recurring-expenses/:id payload respecting PATCH
 * omission vs. explicit-null semantics:
 * - Sends only fields changed by the user.
 * - Clearing description, endDate, or categoryId sends explicit null.
 * - Keeping an unchanged archived category omits categoryId so backend keeps it.
 */
export function buildRecurringPatchPayload(existingItem, formState) {
  const patch = {};

  const nextTitle = String(formState.title ?? '').trim();
  if (nextTitle !== existingItem.title) {
    patch.title = nextTitle;
  }

  const nextDesc =
    String(formState.description ?? '').trim() === ''
      ? null
      : String(formState.description ?? '').trim();
  const prevDesc = existingItem.description ?? null;
  if (nextDesc !== prevDesc) {
    patch.description = nextDesc;
  }

  const nextAmount = String(formState.amount ?? '').trim();
  const prevAmount = String(existingItem.amount ?? '').trim();
  if (nextAmount !== prevAmount) {
    patch.amount = nextAmount;
  }

  const nextCurrency = String(formState.currency ?? '').trim();
  if (nextCurrency !== existingItem.currency) {
    patch.currency = nextCurrency;
  }

  const nextFrequency = String(formState.frequency ?? '').trim();
  if (nextFrequency !== existingItem.frequency) {
    patch.frequency = nextFrequency;
  }

  const nextStart = String(formState.startDate ?? '').trim();
  if (nextStart !== existingItem.startDate) {
    patch.startDate = nextStart;
  }

  const nextEnd =
    String(formState.endDate ?? '').trim() === ''
      ? null
      : String(formState.endDate ?? '').trim();
  const prevEnd = existingItem.endDate ?? null;
  if (nextEnd !== prevEnd) {
    patch.endDate = nextEnd;
  }

  const nextDue = String(formState.nextDueDate ?? '').trim();
  const prevDue = existingItem.nextDueDate ?? '';
  if (nextDue !== prevDue) {
    patch.nextDueDate = nextDue;
  }

  const nextCategoryId =
    String(formState.categoryId ?? '').trim() === ''
      ? null
      : String(formState.categoryId ?? '').trim();
  const prevCategoryId = existingItem.categoryId ?? null;
  if (nextCategoryId !== prevCategoryId) {
    patch.categoryId = nextCategoryId;
  }

  const nextIsActive = Boolean(formState.isActive);
  if (nextIsActive !== Boolean(existingItem.isActive)) {
    patch.isActive = nextIsActive;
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
export function handleRecurringDialogCancel({ isSubmittingRef, onClose }) {
  if (!isSubmittingRef.current) {
    onClose?.();
    return true;
  }
  return false;
}

/**
 * Executes form validation, synchronous duplicate-submit locking,
 * recurringExpenseService persistence, error mapping, and unmount-safe updates.
 * Exported so unit tests can exercise the exact submission lifecycle directly.
 */
export async function executeRecurringSubmit({
  isEditMode,
  recurringExpense,
  formState,
  isSubmittingRef,
  isMountedRef,
  setIsSubmitting,
  setErrorMessage,
  setFieldErrors,
  setGeneralErrors,
  onSuccess,
  createRecurringExpenseFn = createRecurringExpense,
  updateRecurringExpenseFn = updateRecurringExpense,
}) {
  if (isSubmittingRef.current) {
    return { status: 'ignored' };
  }

  setErrorMessage('');
  setFieldErrors({});
  setGeneralErrors([]);

  const localErrors = validateRecurringFormState(formState, {
    isEditMode,
    existingCurrency: isEditMode ? recurringExpense?.currency || null : null,
  });
  if (Object.keys(localErrors).length > 0) {
    setFieldErrors(localErrors);
    setErrorMessage('Please correct the highlighted fields.');
    return { status: 'validation_error', errors: localErrors };
  }

  isSubmittingRef.current = true;
  setIsSubmitting(true);

  try {
    let savedItem;
    if (isEditMode && recurringExpense) {
      const patch = buildRecurringPatchPayload(recurringExpense, formState);
      if (Object.keys(patch).length === 0) {
        if (isMountedRef.current) {
          setErrorMessage('No changes to save.');
        }
        return { status: 'no_changes' };
      }
      savedItem = await updateRecurringExpenseFn(recurringExpense.id, patch);
    } else {
      const payload = buildRecurringCreatePayload(formState);
      savedItem = await createRecurringExpenseFn(payload);
    }

    if (isMountedRef.current) {
      onSuccess?.(savedItem, isEditMode ? 'edit' : 'create');
    }
    return { status: 'success', recurringExpense: savedItem };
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
          ? 'Unable to save recurring expense changes. Please try again.'
          : 'Unable to create recurring expense. Please try again.'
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

export default function RecurringExpenseFormModal({
  isOpen,
  mode,
  recurringExpense = null,
  categories = [],
  isLoadingCategories = false,
  onClose,
  onSuccess,
}) {
  const { user } = useAuth();
  const isEditMode = mode ? mode === 'edit' : Boolean(recurringExpense);
  const defaultCurrency = user?.baseCurrency || DEFAULT_CURRENCY;

  const titleId = useId();
  const descriptionId = useId();
  const titleInputId = useId();
  const amountInputId = useId();
  const currencySelectId = useId();
  const frequencySelectId = useId();
  const categorySelectId = useId();
  const startDateInputId = useId();
  const nextDueDateInputId = useId();
  const endDateInputId = useId();
  const descInputId = useId();
  const isActiveInputId = useId();

  const dialogRef = useRef(null);
  const titleInputRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);

  onCloseRef.current = onClose;

  const [formState, setFormState] = useState(() =>
    createInitialRecurringFormState({
      isEditMode,
      recurringExpense,
      defaultCurrency,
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

  // Re-initialize form values whenever modal opens for create or edit
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setFormState(
      createInitialRecurringFormState({
        isEditMode,
        recurringExpense,
        defaultCurrency,
      })
    );
    setErrorMessage('');
    setFieldErrors({});
    setGeneralErrors([]);
  }, [isOpen, isEditMode, recurringExpense, defaultCurrency]);

  // Accessible dialog focus management, Escape-to-cancel, Tab focus trap, and scroll lock
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    previousFocusRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    titleInputRef.current?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        if (!isSubmittingRef.current) {
          event.preventDefault();
          handleRecurringDialogCancel({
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
      getSelectableRecurringCategories(
        categories,
        isEditMode ? recurringExpense : null
      ),
    [categories, isEditMode, recurringExpense]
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
    Boolean(recurringExpense?.category?.isArchived) &&
    formState.categoryId === recurringExpense?.category?.id;

  function updateField(field, value) {
    setFormState((prev) => ({
      ...prev,
      [field]: value,
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    await executeRecurringSubmit({
      isEditMode,
      recurringExpense,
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
    handleRecurringDialogCancel({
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
        className="my-8 w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id={titleId}
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              {isEditMode ? 'Edit recurring expense' : 'Add recurring expense'}
            </h2>
            <p id={descriptionId} className="mt-1 text-sm text-slate-600">
              {isEditMode
                ? 'Update schedule details, amount, category, or active status.'
                : 'Track a repeating bill or subscription on a daily, weekly, monthly, or yearly cycle.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            disabled={isSubmitting}
            aria-label="Close recurring expense dialog"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <ErrorBanner message={errorMessage} errors={generalErrors} />

          {/* Title */}
          <div>
            <label
              htmlFor={titleInputId}
              className="block text-sm font-medium text-slate-700"
            >
              Title
            </label>
            <input
              ref={titleInputRef}
              id={titleInputId}
              name="title"
              type="text"
              required
              disabled={isSubmitting}
              value={formState.title}
              onChange={(e) => updateField('title', e.target.value)}
              placeholder="e.g. Apartment Rent, Fiber Internet, Music Subscription"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
            />
            {fieldErrors.title && (
              <p className="mt-1 text-xs text-red-600">{fieldErrors.title}</p>
            )}
          </div>

          {/* Amount & Currency */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={amountInputId}
                className="block text-sm font-medium text-slate-700"
              >
                Amount
              </label>
              <input
                id={amountInputId}
                name="amount"
                type="text"
                inputMode="decimal"
                required
                disabled={isSubmitting}
                value={formState.amount}
                onChange={(e) => updateField('amount', e.target.value)}
                placeholder="999.00"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.amount ? (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.amount}</p>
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

          {/* Frequency & Optional Expense Category */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={frequencySelectId}
                className="block text-sm font-medium text-slate-700"
              >
                Frequency
              </label>
              <select
                id={frequencySelectId}
                name="frequency"
                required
                disabled={isSubmitting}
                value={formState.frequency}
                onChange={(e) => updateField('frequency', e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              >
                {RECURRENCE_FREQUENCIES.map((freq) => (
                  <option key={freq.value} value={freq.value}>
                    {freq.label}
                  </option>
                ))}
              </select>
              {fieldErrors.frequency && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.frequency}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={categorySelectId}
                className="block text-sm font-medium text-slate-700"
              >
                Category{' '}
                <span className="font-normal text-slate-500">(optional)</span>
              </label>
              <select
                id={categorySelectId}
                name="categoryId"
                disabled={isSubmitting || isLoadingCategories}
                value={formState.categoryId}
                onChange={(e) => updateField('categoryId', e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              >
                <option value="">
                  {isLoadingCategories
                    ? 'Loading expense categories...'
                    : 'Uncategorized'}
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
                  other fields, or you can choose an active expense category or
                  Uncategorized.
                </p>
              )}
            </div>
          </div>

          {/* Schedule dates: Start date, Next due date, End date */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor={startDateInputId}
                className="block text-sm font-medium text-slate-700"
              >
                Start date
              </label>
              <input
                id={startDateInputId}
                name="startDate"
                type="date"
                required
                disabled={isSubmitting}
                value={formState.startDate}
                onChange={(e) => updateField('startDate', e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.startDate && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.startDate}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={nextDueDateInputId}
                className="block text-sm font-medium text-slate-700"
              >
                Next due date
                {!isEditMode && (
                  <span className="font-normal text-slate-500"> (opt.)</span>
                )}
              </label>
              <input
                id={nextDueDateInputId}
                name="nextDueDate"
                type="date"
                required={isEditMode}
                disabled={isSubmitting}
                value={formState.nextDueDate}
                onChange={(e) => updateField('nextDueDate', e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.nextDueDate ? (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.nextDueDate}
                </p>
              ) : !isEditMode ? (
                <p className="mt-1 text-xs text-slate-500">
                  Defaults to start date if blank.
                </p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor={endDateInputId}
                className="block text-sm font-medium text-slate-700"
              >
                End date{' '}
                <span className="font-normal text-slate-500">(opt.)</span>
              </label>
              <input
                id={endDateInputId}
                name="endDate"
                type="date"
                disabled={isSubmitting}
                value={formState.endDate}
                onChange={(e) => updateField('endDate', e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.endDate ? (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.endDate}
                </p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  Leave blank if ongoing.
                </p>
              )}
            </div>
          </div>

          {/* Optional Description */}
          <div>
            <label
              htmlFor={descInputId}
              className="block text-sm font-medium text-slate-700"
            >
              Description{' '}
              <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <textarea
              id={descInputId}
              name="description"
              rows={2}
              disabled={isSubmitting}
              value={formState.description}
              onChange={(e) => updateField('description', e.target.value)}
              placeholder="Optional billing details or account note (up to 255 characters)"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
            />
            {fieldErrors.description && (
              <p className="mt-1 text-xs text-red-600">
                {fieldErrors.description}
              </p>
            )}
          </div>

          {/* Active status toggle */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <label
              htmlFor={isActiveInputId}
              className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800 select-none"
            >
              <input
                id={isActiveInputId}
                name="isActive"
                type="checkbox"
                checked={formState.isActive}
                disabled={isSubmitting}
                onChange={(e) => updateField('isActive', e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 disabled:cursor-not-allowed"
              />
              <span>Active recurring expense</span>
            </label>
            <p className="mt-1 text-xs text-slate-500">
              Uncheck to mark this schedule inactive without deleting it.
            </p>
            {fieldErrors.isActive && (
              <p className="mt-1 text-xs text-red-600">
                {fieldErrors.isActive}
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
